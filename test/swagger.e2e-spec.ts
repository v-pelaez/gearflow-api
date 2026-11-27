import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import { DEMO_PASSWORD, DEMO_USER_EMAILS } from '../src/modules/demo/demo-seed';

const API = '/api/v1';

interface OpenApiDoc {
  info: { description?: string };
  paths: Record<
    string,
    Record<string, { tags?: string[]; summary?: string; responses?: Record<string, unknown> }>
  >;
}

const EXPECTED_ROUTES: [string, string][] = [
  ['get', '/health'],
  ['get', '/health/live'],
  ['post', '/auth/login'],
  ['post', '/auth/refresh'],
  ['post', '/auth/logout'],
  ['get', '/models'],
  ['post', '/models'],
  ['get', '/clients'],
  ['post', '/clients'],
  ['patch', '/clients/{id}'],
  ['get', '/units'],
  ['get', '/units/availability'],
  ['post', '/units'],
  ['patch', '/units/{id}/retire'],
  ['get', '/rentals'],
  ['get', '/rentals/{id}'],
  ['post', '/rentals'],
  ['patch', '/rentals/{id}/confirm'],
  ['patch', '/rentals/{id}/cancel'],
  ['patch', '/rentals/{id}/prepare'],
  ['patch', '/rentals/{id}/dispatch'],
  ['patch', '/rentals/{id}/items/{itemId}/swap'],
  ['patch', '/rentals/{id}/return'],
  ['get', '/maintenance'],
  ['get', '/maintenance/{id}'],
  ['patch', '/maintenance/{id}/complete'],
  ['get', '/audit-logs'],
  ['post', '/web-orders'],
  ['post', '/demo/reset'],
];

describe('Swagger document', () => {
  let app: NestExpressApplication;
  let doc: OpenApiDoc;

  beforeAll(async () => {
    // The demo module is chosen when app.module is first evaluated, so set env before importing.
    process.env['DEMO_MODE'] = 'true';
    process.env['DEMO_RESET_TOKEN'] = 'swagger-test-reset-token';
    const { createTestApp } = await import('./utils/app');
    app = await createTestApp();
    const res = await request(app.getHttpServer()).get('/api/docs-json');
    expect(res.status).toBe(200);
    doc = res.body as OpenApiDoc;
  });

  afterAll(async () => {
    await app.close();
  });

  it.each(EXPECTED_ROUTES)('documents %s %s with a tag and a summary', (method, path) => {
    const operation = doc.paths[`${API}${path}`]?.[method];
    expect(operation).toBeDefined();
    expect(operation?.tags?.length).toBeGreaterThan(0);
    expect(operation?.summary).toBeTruthy();
  });

  it('documents the shared 401, 403 and 400 responses through the composite decorators', () => {
    const audit = doc.paths[`${API}/audit-logs`]?.['get'];
    expect(Object.keys(audit?.responses ?? {})).toEqual(
      expect.arrayContaining(['200', '400', '401', '403']),
    );
    const login = doc.paths[`${API}/auth/login`]?.['post'];
    expect(login?.responses).not.toHaveProperty('403');
  });

  it('documents no route beyond the expected ones', () => {
    const documented = Object.entries(doc.paths).flatMap(([path, ops]) =>
      Object.keys(ops).map((method) => `${method} ${path.slice(API.length)}`),
    );
    expect(documented.sort()).toEqual(EXPECTED_ROUTES.map(([m, p]) => `${m} ${p}`).sort());
  });

  it('serves Scalar at /api/docs with a nonce-based CSP and a self-hosted bundle', async () => {
    const res = await request(app.getHttpServer()).get('/api/docs');
    expect(res.status).toBe(200);
    expect(res.text).toContain('Scalar.createApiReference');
    expect(res.text).toContain('/api/docs/scalar.js');
    expect(res.text).toContain('"preferredSecurityScheme": "bearer"');
    const nonce = /nonce="([^"]+)"/.exec(res.text)?.[1];
    expect(nonce).toBeTruthy();
    expect(String(res.headers['content-security-policy'])).toContain(`'nonce-${nonce}'`);
    const bundle = await request(app.getHttpServer()).get('/api/docs/scalar.js');
    expect(bundle.status).toBe(200);
    expect(bundle.headers['content-type']).toContain('javascript');
  });

  it('keeps helmet default CSP on other routes', async () => {
    const res = await request(app.getHttpServer()).get(`${API}/health`);
    const csp = String(res.headers['content-security-policy']);
    expect(csp).toContain("script-src 'self';");
    expect(csp).not.toContain('nonce-');
  });

  it('shows the demo credentials and the guided flow in the description', () => {
    const description = doc.info.description ?? '';
    for (const email of DEMO_USER_EMAILS) expect(description).toContain(email);
    expect(description).toContain(DEMO_PASSWORD);
    expect(description).toContain('409');
  });
});
