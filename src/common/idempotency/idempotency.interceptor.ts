import {
  BadRequestException,
  CallHandler,
  ConflictException,
  ExecutionContext,
  Injectable,
  NestInterceptor,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request, Response } from 'express';
import { createHash } from 'node:crypto';
import { catchError, from, mergeMap, Observable, of, throwError } from 'rxjs';
import { PRISMA_UNIQUE_VIOLATION } from '../filters/postgres-error';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { AuthUser } from '../decorators/current-user.decorator';
import {
  IDEMPOTENCY_KEY_HEADER,
  IDEMPOTENCY_KEY_MAX_LENGTH,
  IDEMPOTENCY_REQUIRED_KEY,
} from './constants';

export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ACQUIRE_ATTEMPTS = 3;

/** Sorted keys make the hash independent of the client's property order. */
function canonicalize(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonicalize);
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([k, v]) => [k, canonicalize(v)]),
    );
  }
  return value;
}

export function hashRequestBody(body: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify(canonicalize(body ?? {})))
    .digest('hex');
}

type Acquired = { kind: 'owner'; id: string } | { kind: 'replay'; status: number; body: unknown };

@Injectable()
export class IdempotencyInterceptor implements NestInterceptor {
  constructor(
    private readonly prisma: PrismaService,
    private readonly reflector: Reflector,
  ) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const http = context.switchToHttp();
    const request = http.getRequest<Request & { user: AuthUser }>();
    const response = http.getResponse<Response>();

    const raw = request.headers[IDEMPOTENCY_KEY_HEADER.toLowerCase()];
    if (raw === undefined) {
      const required = this.reflector.get<boolean | undefined>(
        IDEMPOTENCY_REQUIRED_KEY,
        context.getHandler(),
      );
      if (required) throw new BadRequestException(`${IDEMPOTENCY_KEY_HEADER} header is required`);
      return next.handle();
    }
    const key = Array.isArray(raw) ? raw.join(',') : raw;
    if (key.length === 0 || key.length > IDEMPOTENCY_KEY_MAX_LENGTH) {
      throw new BadRequestException(
        `${IDEMPOTENCY_KEY_HEADER} must be between 1 and ${IDEMPOTENCY_KEY_MAX_LENGTH} characters`,
      );
    }

    const userId = request.user.id;
    const requestHash = hashRequestBody(request.body);

    return from(this.acquire(userId, key, requestHash)).pipe(
      mergeMap((acquired) => {
        if (acquired.kind === 'replay') {
          response.status(acquired.status);
          response.setHeader('Idempotent-Replayed', 'true');
          return of(acquired.body);
        }
        return next.handle().pipe(
          mergeMap((body) =>
            from(this.complete(acquired.id, response.statusCode, body)).pipe(
              mergeMap(() => of(body)),
            ),
          ),
          // Releasing the key on failure lets the client fix the request and retry.
          catchError((error: unknown) =>
            from(this.release(acquired.id)).pipe(mergeMap(() => throwError(() => error))),
          ),
        );
      }),
    );
  }

  private async acquire(userId: string, key: string, requestHash: string): Promise<Acquired> {
    for (let attempt = 0; attempt < MAX_ACQUIRE_ATTEMPTS; attempt++) {
      // Lazy cleanup (no cron): expired rows of this user, which also frees an expired reused key.
      await this.prisma.idempotencyKey.deleteMany({
        where: { userId, createdAt: { lt: new Date(Date.now() - IDEMPOTENCY_TTL_MS) } },
      });
      try {
        const row = await this.prisma.idempotencyKey.create({
          data: { userId, key, requestHash, status: 'IN_PROGRESS' },
          select: { id: true },
        });
        return { kind: 'owner', id: row.id };
      } catch (error) {
        // The unique (userId, key) index decides concurrent races.
        if (
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          error.code !== PRISMA_UNIQUE_VIOLATION
        ) {
          throw error;
        }
      }
      const existing = await this.prisma.idempotencyKey.findUnique({
        where: { userId_key: { userId, key } },
      });
      if (!existing) continue; // released between the insert and the read: try again
      if (existing.requestHash !== requestHash) {
        throw new UnprocessableEntityException(
          `${IDEMPOTENCY_KEY_HEADER} was already used with a different request body`,
        );
      }
      if (existing.status === 'COMPLETED' && existing.responseStatus !== null) {
        return { kind: 'replay', status: existing.responseStatus, body: existing.responseBody };
      }
      throw new ConflictException(
        `A request with this ${IDEMPOTENCY_KEY_HEADER} is still in progress`,
      );
    }
    throw new ConflictException(`Could not acquire ${IDEMPOTENCY_KEY_HEADER}, retry the request`);
  }

  private async complete(id: string, responseStatus: number, body: unknown): Promise<void> {
    await this.prisma.idempotencyKey.update({
      where: { id },
      data: {
        status: 'COMPLETED',
        responseStatus,
        // Round-trip through JSON so Dates etc. are stored exactly as the client received them.
        responseBody: JSON.parse(JSON.stringify(body ?? null)) as Prisma.InputJsonValue,
      },
    });
  }

  private async release(id: string): Promise<void> {
    await this.prisma.idempotencyKey.deleteMany({ where: { id } });
  }
}
