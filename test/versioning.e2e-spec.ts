import { Controller, Get } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { Public } from '../src/common/decorators/public.decorator';
import { createTestApp } from './utils/app';

// Test-only controllers: the app itself has no v2 route yet.
@Public()
@Controller('versioning-probe')
class ProbeV1Controller {
  @Get()
  get(): { version: string } {
    return { version: 'v1' };
  }
}

@Public()
@Controller({ path: 'versioning-probe', version: '2' })
class ProbeV2Controller {
  @Get()
  get(): { version: string } {
    return { version: 'v2' };
  }
}

describe('URI versioning', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    app = await createTestApp({ controllers: [ProbeV1Controller, ProbeV2Controller] });
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves v1 and v2 handlers on the same path side by side', async () => {
    const v1 = await request(app.getHttpServer()).get('/api/v1/versioning-probe').expect(200);
    const v2 = await request(app.getHttpServer()).get('/api/v2/versioning-probe').expect(200);
    expect(v1.body).toEqual({ version: 'v1' });
    expect(v2.body).toEqual({ version: 'v2' });
  });

  it('does not answer on the unversioned path', async () => {
    await request(app.getHttpServer()).get('/api/versioning-probe').expect(404);
  });

  it('keeps the Swagger UI and JSON outside versioning', async () => {
    await request(app.getHttpServer()).get('/api/docs-json').expect(200);
    await request(app.getHttpServer()).get('/api/docs').expect(200);
  });
});
