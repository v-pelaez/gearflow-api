import { randomUUID } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import * as argon2 from 'argon2';
import type { UserRole } from '../../generated/prisma/enums';
import { AppConfigService } from '../../config/app-config.service';
import { PrismaService } from '../../prisma/prisma.service';

export interface TokenPayload {
  sub: string;
  role: UserRole;
  sid: string;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

type Expiry = JwtSignOptions['expiresIn'];

@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: AppConfigService,
    private readonly prisma: PrismaService,
  ) {}

  /** Creates a new session (refresh_tokens row) and returns its token pair. */
  async issuePair(user: { id: string; role: UserRole }): Promise<TokenPair> {
    // The row id is the session id embedded in both JWTs, so it must exist before signing.
    const sid = randomUUID();
    const payload: TokenPayload = { sub: user.id, role: user.role, sid };
    const refreshExpiresIn = this.config.get('JWT_REFRESH_EXPIRES_IN');

    const [accessToken, refreshToken] = await Promise.all([
      this.jwt.signAsync(payload, {
        secret: this.config.get('JWT_ACCESS_SECRET'),
        expiresIn: this.config.get('JWT_ACCESS_EXPIRES_IN') as Expiry,
      }),
      this.jwt.signAsync(payload, {
        secret: this.config.get('JWT_REFRESH_SECRET'),
        expiresIn: refreshExpiresIn as Expiry,
      }),
    ]);

    const { exp } = this.jwt.decode<{ exp: number }>(refreshToken);
    await this.prisma.refreshToken.create({
      data: {
        id: sid,
        userId: user.id,
        tokenHash: await argon2.hash(refreshToken),
        expiresAt: new Date(exp * 1000),
      },
    });
    return { accessToken, refreshToken };
  }

  /** Validates and consumes a refresh token, then issues a new pair on a new session row. */
  async rotate(refreshToken: string): Promise<TokenPair> {
    const payload = await this.verifyRefresh(refreshToken);
    const row = await this.prisma.refreshToken.findUnique({ where: { id: payload.sid } });
    const now = new Date();
    if (
      !row ||
      row.userId !== payload.sub ||
      row.revokedAt !== null ||
      row.expiresAt <= now ||
      !(await argon2.verify(row.tokenHash, refreshToken))
    ) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    // Conditional update: of two concurrent refreshes of the same token only one sees count 1.
    const { count } = await this.prisma.refreshToken.updateMany({
      where: { id: row.id, revokedAt: null },
      data: { revokedAt: now },
    });
    if (count !== 1) throw new UnauthorizedException('Invalid refresh token');

    return this.issuePair({ id: payload.sub, role: payload.role });
  }

  /** Revokes a single session; other sessions of the same user are untouched. */
  async revoke(sessionId: string, userId: string): Promise<void> {
    await this.prisma.refreshToken.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  private async verifyRefresh(token: string): Promise<TokenPayload> {
    try {
      return await this.jwt.verifyAsync<TokenPayload>(token, {
        secret: this.config.get('JWT_REFRESH_SECRET'),
      });
    } catch {
      throw new UnauthorizedException('Invalid refresh token');
    }
  }
}
