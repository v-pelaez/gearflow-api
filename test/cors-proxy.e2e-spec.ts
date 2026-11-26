import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';

const API = '/api/v1';

describe('CORS and TRUST_PROXY', () => {
  let resetThrottler: typeof import('./utils/app').resetThrottler;
  let app: NestExpressApplication;
  const saved = { cors: process.env['CORS_ORIGIN'], proxy: process.env['TRUST_PROXY'] };

  beforeAll(async () => {
    // The config is read when the app module compiles, so set it before creating the app.
    process.env['CORS_ORIGIN'] =
      String.raw`https://app.example.com,/^https:\/\/pr-\d+\.example\.com$/`;
    process.env['TRUST_PROXY'] = '1';
    // ConfigModule validates the environment when AppModule is imported, so import it only now.
    const utils = await import('./utils/app');
    resetThrottler = utils.resetThrottler;
    app = await utils.createTestApp();
  });

  afterAll(async () => {
    await app.close();
    if (saved.cors === undefined) delete process.env['CORS_ORIGIN'];
    else process.env['CORS_ORIGIN'] = saved.cors;
    if (saved.proxy === undefined) delete process.env['TRUST_PROXY'];
    else process.env['TRUST_PROXY'] = saved.proxy;
  });

  beforeEach(() => resetThrottler(app));

  const originHeader = (origin: string) =>
    request(app.getHttpServer())
      .get(`${API}/health`)
      .set('Origin', origin)
      .then((res) => res.headers['access-control-allow-origin']);

  it('allows an exact origin and an anchored-pattern match', async () => {
    expect(await originHeader('https://app.example.com')).toBe('https://app.example.com');
    expect(await originHeader('https://pr-42.example.com')).toBe('https://pr-42.example.com');
  });

  it('does not allow other or look-alike origins', async () => {
    expect(await originHeader('https://evil.test')).toBeUndefined();
    expect(await originHeader('https://pr-42.example.com.attacker.io')).toBeUndefined();
  });

  it('keys the login throttle by the X-Forwarded-For client when TRUST_PROXY=1', async () => {
    const login = (ip: string) =>
      request(app.getHttpServer())
        .post(`${API}/auth/login`)
        .set('X-Forwarded-For', ip)
        .send({ email: 'nobody@b.test', password: 'wrong-password' });

    for (let i = 0; i < 5; i++) await login('203.0.113.1').expect(401);
    await login('203.0.113.1').expect(429);
    // A different client behind the same proxy has its own bucket.
    await login('203.0.113.2').expect(401);
  }, 30_000);
});
