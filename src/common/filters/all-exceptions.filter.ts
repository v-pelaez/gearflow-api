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
import { REQUEST_ID_HEADER, resolveRequestId } from '../request-id';
import { mapDatabaseError } from './postgres-error';

const fallbackLogger = new Logger('AllExceptionsFilter');

export interface ErrorBody {
  statusCode: number;
  error: string;
  message: string | string[];
  /** Present on allocation conflicts: which models fell short and by how much. */
  shortages?: unknown;
  path: string;
  timestamp: string;
  requestId: string;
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
  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    // pino-http runs after the body parser, so a body-parser error reaches this filter before
    // the request has an id or a logger; fall back instead of crashing or answering "undefined".
    const requestId =
      request.id !== undefined
        ? String(request.id)
        : resolveRequestId(request.headers[REQUEST_ID_HEADER]);
    if (!response.hasHeader('X-Request-Id')) response.setHeader('X-Request-Id', requestId);

    let status: number;
    let message: string | string[];
    let shortages: unknown;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      message = httpMessage(exception);
      const raw = exception.getResponse();
      if (typeof raw === 'object') shortages = (raw as { shortages?: unknown }).shortages;
    } else {
      const mapped = mapDatabaseError(exception);
      if (mapped) {
        ({ status, message } = mapped);
      } else {
        // Details stay in the server log; clients only get a generic message.
        status = HttpStatus.INTERNAL_SERVER_ERROR;
        message = INTERNAL_MESSAGE;
        const logMessage = `Unhandled exception on ${request.method} ${request.originalUrl}`;
        if (request.log) request.log.error({ err: exception }, logMessage);
        else fallbackLogger.error(`${logMessage} (request ${requestId})`, String(exception));
      }
    }

    const body: ErrorBody = {
      statusCode: status,
      error: STATUS_CODES[status] ?? 'Error',
      message,
      ...(shortages !== undefined && { shortages }),
      path: request.originalUrl,
      timestamp: new Date().toISOString(),
      requestId,
    };
    response.status(status).json(body);
  }
}
