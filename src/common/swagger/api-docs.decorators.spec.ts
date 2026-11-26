import 'reflect-metadata';
import { ROLES_KEY } from '../decorators/roles.decorator';
import { ApiAuth, ApiPaginated, RolesWithDocs } from './api-docs.decorators';

class PageDto {}

class Sample {
  @ApiAuth()
  @RolesWithDocs('ADMIN')
  @ApiPaginated(PageDto)
  list(): void {}
}

describe('composite Swagger decorators', () => {
  const handler = Sample.prototype.list;

  it('keeps the Roles metadata that RolesGuard reads', () => {
    expect(Reflect.getMetadata(ROLES_KEY, handler)).toEqual(['ADMIN']);
  });

  it('documents 200, 400, 401 and 403 on the handler', () => {
    const responses = Reflect.getMetadata('swagger/apiResponse', handler) as Record<
      string,
      unknown
    >;
    expect(Object.keys(responses).sort()).toEqual(['200', '400', '401', '403']);
  });
});
