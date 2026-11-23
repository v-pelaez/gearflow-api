import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { STATUS_CODES } from 'node:http';
import { mapDatabaseError } from './postgres-error';

export interface ErrorBody {
  statusCode: number;
  error: string;
  message: string | string[];
  path: string;
  timestamp: string;
}

const INTERNAL_MESSAGE = 'Internal server error';

function httpMessage(exception: HttpException): string | string[] {
  const body = exception.getResponse();
  if (typeof body === 'string') return body;
  const message = (body as { message?: unknown }).message;
  if (typeof message === 'string') return message;
  if (Array.isArray(message) && message.every((m) => typeof m === 'string')) return message;
  return exception.message;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    let status: number;
    let message: string | string[];

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      message = httpMessage(exception);
    } else {
      const mapped = mapDatabaseError(exception);
      if (mapped) {
        ({ status, message } = mapped);
      } else {
        // Details stay in the server log; clients only get a generic message.
        status = HttpStatus.INTERNAL_SERVER_ERROR;
        message = INTERNAL_MESSAGE;
        this.logger.error(
          `Unhandled exception on ${request.method} ${request.originalUrl}`,
          exception instanceof Error ? exception.stack : String(exception),
        );
      }
    }

    const body: ErrorBody = {
      statusCode: status,
      error: STATUS_CODES[status] ?? 'Error',
      message,
      path: request.originalUrl,
      timestamp: new Date().toISOString(),
    };
    response.status(status).json(body);
  }
}
