import { applyDecorators, type Type } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { UserRole } from '../../generated/prisma/enums';
import { Roles } from '../decorators/roles.decorator';

// The Swagger CLI plugin cannot infer these responses: they come from guards and pipes,
// not from the handler's signature, so they are declared once here.

/** Bearer-protected controller or route: documents the scheme and the 401 from the JWT guard. */
export const ApiAuth = (): MethodDecorator & ClassDecorator =>
  applyDecorators(
    ApiBearerAuth(),
    ApiUnauthorizedResponse({ description: 'Missing or invalid access token' }),
  );

/** `@Roles(...)` plus the 403 it can produce, so the two cannot drift apart. */
export const RolesWithDocs = (...roles: UserRole[]): MethodDecorator & ClassDecorator =>
  applyDecorators(Roles(...roles), ApiForbiddenResponse({ description: 'Role not allowed' }));

/** Paginated list endpoint: 200 with the page DTO and the 400 for bad query parameters. */
export const ApiPaginated = (dto: Type<unknown>): MethodDecorator & ClassDecorator =>
  applyDecorators(
    ApiOkResponse({ type: dto }),
    ApiBadRequestResponse({ description: 'Invalid query parameters' }),
  );

/** 400 for a body rejected by the global ValidationPipe. */
export const ApiInvalidPayload = (): MethodDecorator & ClassDecorator =>
  ApiBadRequestResponse({ description: 'Invalid payload' });
