import type { NestExpressApplication } from '@nestjs/platform-express';
import request from 'supertest';
import {
  DEMO_PASSWORD,
  DEMO_USER_EMAILS,
  PLAYGROUND_CLIENT_ID,
  PLAYGROUND_MODEL_ID,
  PLAYGROUND_UNIT_ID,
  seedDemoData,
} from '../src/modules/demo/demo-seed';
import { PrismaService } from '../src/prisma/prisma.service';
import { truncateAll } from './utils/db';

const API = '/api/v1';
const TOKEN = 'demo-reset-token-for-tests';
const HOUR_MS = 3_600_000;

type TestAppFactory = typeof import('./utils/app');

// The demo module is chosen when app.module is first evaluated, so env is set before a fresh import.
async function loadApp(
  demo: boolean,
): Promise<{ app: NestExpressApplication; utils: TestAppFactory }> {
  process.env['DEMO_MODE'] = demo ? 'true' : 'false';
  process.env['DEMO_RESET_TOKEN'] = TOKEN;
  const utils = await import('./utils/app');
  return { app: await utils.createTestApp(), utils };
}

async function snapshot(prisma: PrismaService): Promise<unknown> {
  return {
    users: await prisma.user.findMany({ orderBy: { id: 'asc' } }),
    clients: await prisma.client.findMany({ orderBy: { id: 'asc' } }),
    models: await prisma.equipmentModel.findMany({ orderBy: { id: 'asc' } }),
    units: await prisma.equipmentUnit.findMany({ orderBy: { id: 'asc' } }),
    orders: await prisma.rentalOrder.findMany({ orderBy: { id: 'asc' } }),
    items: await prisma.rentalOrderItem.findMany({ orderBy: { id: 'asc' } }),
  };
}

describe('Demo mode (enabled)', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  let utils: TestAppFactory;

  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ app, utils } = await loadApp(true));
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    utils.resetThrottler(app);
    await truncateAll(prisma);
  });

  it('seeds the described dataset', async () => {
    await prisma.$transaction((tx) => seedDemoData(tx));
    expect(await prisma.user.count()).toBe(5);
    expect(await prisma.client.count()).toBe(3);
    expect(await prisma.equipmentModel.count()).toBe(5);
    const units = await prisma.equipmentUnit.count();
    expect(units).toBeGreaterThanOrEqual(8);
    expect(units).toBeLessThanOrEqual(11);
    const orders = await prisma.rentalOrder.findMany({ include: { items: true } });
    expect(orders.map((o) => o.status).sort()).toEqual([
      'CONFIRMED',
      'CONFIRMED',
      'CONFIRMED',
      'DISPATCHED',
      'DRAFT',
    ]);
    for (const o of orders.filter((x) => x.status !== 'DRAFT')) {
      expect(o.items.length).toBeGreaterThan(0);
      expect(o.items.every((i) => i.isActive)).toBe(true);
    }
  });

  it('keeps the playground unit free on the race dates but not empty', async () => {
    await prisma.$transaction((tx) => seedDemoData(tx));
    const day = 86_400_000;
    const now = new Date();
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const items = await prisma.rentalOrderItem.findMany({
      where: { equipmentUnitId: PLAYGROUND_UNIT_ID, isActive: true },
    });
    expect(items.length).toBeGreaterThanOrEqual(2);
    const from = today + 10 * day;
    const until = today + 14 * day;
    for (const i of items) {
      expect(i.blockedUntil.getTime() <= from || i.blockedFrom.getTime() >= until).toBe(true);
    }
  });

  describe('GET /demo', () => {
    it('serves the playground page with the default helmet CSP and no inline code', async () => {
      const res = await http().get('/demo');
      expect(res.status).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
      const baseline = await http().get(`${API}/health`);
      expect(res.headers['content-security-policy']).toBe(
        baseline.headers['content-security-policy'],
      );
      expect(res.headers['content-security-policy']).toContain("default-src 'self'");
      expect(res.text).toContain('src="/demo/app.js"');
      expect(res.text).not.toMatch(/<script(?![^>]*\ssrc=)/i);
      expect(res.text).not.toMatch(/<style[\s>]/i);
      expect(res.text).not.toMatch(/\sstyle=/i);
      expect(res.text).not.toMatch(/\son[a-z]+=/i);
    });

    it('serves the script and stylesheet from the same origin', async () => {
      expect((await http().get('/demo/app.js')).status).toBe(200);
      expect((await http().get('/demo/styles.css')).status).toBe(200);
    });
  });

  it('lets the playground race end with one winner and a clean unit', async () => {
    await prisma.$transaction((tx) => seedDemoData(tx));
    const login = await http()
      .post(`${API}/auth/login`)
      .send({ email: 'manager@gearflow.demo', password: DEMO_PASSWORD });
    const auth = `Bearer ${login.body.accessToken as string}`;
    const day = 86_400_000;
    const now = new Date();
    const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
    const date = (offset: number): string =>
      new Date(today + offset * day).toISOString().slice(0, 10);
    const payload = {
      clientId: PLAYGROUND_CLIENT_ID,
      startDate: date(10),
      endDate: date(13),
      items: [{ modelId: PLAYGROUND_MODEL_ID, quantity: 1 }],
    };

    // Sequential: concurrent creates skip units another transaction is allocating (the race is on confirm).
    const drafts = [];
    for (let i = 0; i < 5; i++) {
      drafts.push(await http().post(`${API}/rentals`).set('Authorization', auth).send(payload));
    }
    expect(drafts.map((d) => d.status)).toEqual([201, 201, 201, 201, 201]);
    const ids = drafts.map((d) => d.body.id as string);

    const confirms = await Promise.all(
      ids.map((id) => http().patch(`${API}/rentals/${id}/confirm`).set('Authorization', auth)),
    );
    expect(confirms.filter((r) => r.status === 200)).toHaveLength(1);
    expect(confirms.filter((r) => r.status === 409)).toHaveLength(4);

    for (const id of ids) {
      const res = await http().patch(`${API}/rentals/${id}/cancel`).set('Authorization', auth);
      expect(res.status).toBe(200);
    }
    const list = await http()
      .get(`${API}/rentals?clientId=${PLAYGROUND_CLIENT_ID}&status=CONFIRMED&limit=100`)
      .set('Authorization', auth);
    expect(list.body.data).toHaveLength(2);
  });

  it('seeding twice yields identical data', async () => {
    await prisma.$transaction((tx) => seedDemoData(tx));
    const first = await snapshot(prisma);
    await prisma.$transaction((tx) => seedDemoData(tx));
    expect(await snapshot(prisma)).toEqual(first);
  });

  it('lets every demo user log in', async () => {
    await prisma.$transaction((tx) => seedDemoData(tx));
    for (const email of DEMO_USER_EMAILS) {
      const res = await http().post(`${API}/auth/login`).send({ email, password: DEMO_PASSWORD });
      expect(res.status).toBe(200);
    }
  });

  it('re-seeds on bootstrap when lastResetAt is missing', async () => {
    const second = await utils.createTestApp();
    try {
      expect(await prisma.user.count()).toBe(5);
    } finally {
      await second.close();
    }
  });

  it('re-seeds on bootstrap when lastResetAt is older than 12h, and not when fresh', async () => {
    await prisma.$transaction((tx) => seedDemoData(tx));
    await prisma.client.create({
      data: { companyName: 'Marker', taxId: 'MARKER-1', contactEmail: 'm@marker.test' },
    });

    await prisma.demoState.update({
      where: { id: 1 },
      data: { lastResetAt: new Date(Date.now() - 1 * HOUR_MS) },
    });
    await (await utils.createTestApp()).close();
    expect(await prisma.client.count({ where: { taxId: 'MARKER-1' } })).toBe(1);

    await prisma.demoState.update({
      where: { id: 1 },
      data: { lastResetAt: new Date(Date.now() - 13 * HOUR_MS) },
    });
    await (await utils.createTestApp()).close();
    expect(await prisma.client.count({ where: { taxId: 'MARKER-1' } })).toBe(0);
    expect(await prisma.client.count()).toBe(3);
  });

  describe('POST /demo/reset', () => {
    it('rejects a missing or wrong token with 401', async () => {
      expect((await http().post(`${API}/demo/reset`)).status).toBe(401);
      const wrong = await http().post(`${API}/demo/reset`).set('X-Demo-Reset-Token', 'nope');
      expect(wrong.status).toBe(401);
    });

    it('resets with the right token', async () => {
      await prisma.client.create({
        data: { companyName: 'Marker', taxId: 'MARKER-2', contactEmail: 'm@marker.test' },
      });
      const res = await http().post(`${API}/demo/reset`).set('X-Demo-Reset-Token', TOKEN);
      expect(res.status).toBe(200);
      expect(await prisma.client.count({ where: { taxId: 'MARKER-2' } })).toBe(0);
      expect(await prisma.user.count()).toBe(5);
    });
  });
});

// Obviously fake: the real id only ever lives in the server's environment.
const FAKE_WEBSITE_ID = '00000000-0000-4000-8000-000000000000';
const UMAMI_ORIGIN = 'https://stats.vpelaez.com';
const SCRIPT_TAG = `<script defer src="${UMAMI_ORIGIN}/script.js" data-website-id="${FAKE_WEBSITE_ID}"></script>`;
const PAGE_URLS = ['/demo', '/demo/', '/demo/index.html', '/demo?ref=x', '/DEMO'];

function directives(header: string | undefined): Record<string, string> {
  return Object.fromEntries(
    (header ?? '').split(';').map((part) => {
      const [name = '', ...values] = part.trim().split(' ');
      return [name, values.join(' ')];
    }),
  );
}

describe.each([
  { name: 'production with a website id', env: 'production', id: FAKE_WEBSITE_ID, on: true },
  { name: 'production without a website id', env: 'production', id: '', on: false },
  { name: 'a website id outside production', env: 'development', id: FAKE_WEBSITE_ID, on: false },
])('Demo analytics: $name', ({ env, id, on }) => {
  let app: NestExpressApplication;
  let baseline: string;

  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    vi.stubEnv('NODE_ENV', env);
    vi.stubEnv('UMAMI_WEBSITE_ID', id);
    vi.resetModules();
    ({ app } = await loadApp(true));
    baseline = (await http().get(`${API}/health`)).headers['content-security-policy'] as string;
  });

  afterAll(async () => {
    await app.close();
    vi.unstubAllEnvs();
  });

  it.each(PAGE_URLS)('serves %s with the matching script tag and CSP', async (url) => {
    const res = await http().get(url);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toContain('text/html');
    expect(res.text).toContain('src="/demo/app.js"');
    const csp = res.headers['content-security-policy'] as string;
    if (on) {
      expect(res.text).toContain(SCRIPT_TAG);
      expect(directives(csp)).toEqual({
        ...directives(baseline),
        'script-src': `'self' ${UMAMI_ORIGIN}`,
        'connect-src': `'self' ${UMAMI_ORIGIN}`,
      });
    } else {
      expect(res.text).not.toContain(UMAMI_ORIGIN);
      expect(res.text).not.toContain('data-website-id');
      expect(csp).toBe(baseline);
    }
  });

  it('never serves the page under another spelling', async () => {
    expect((await http().get('/demo/%69ndex.html')).status).toBe(404);
  });

  it('leaves the policy of every other route unchanged', async () => {
    expect(baseline).toContain("script-src 'self';");
    expect(baseline).not.toContain(UMAMI_ORIGIN);
    for (const url of ['/demo/app.js', '/demo/styles.css']) {
      const res = await http().get(url);
      expect(res.status).toBe(200);
      expect(res.headers['content-security-policy']).toBe(baseline);
    }
    const docs = await http().get('/api/docs');
    expect(docs.status).toBe(200);
    const csp = (docs.headers['content-security-policy'] as string).replace(
      /'nonce-[^']+'/,
      "'nonce'",
    );
    expect(directives(csp)).toEqual({
      ...directives(baseline),
      'script-src': "'self' 'nonce'",
    });
  });
});

describe('Demo mode (disabled)', () => {
  let app: NestExpressApplication;

  beforeAll(async () => {
    vi.resetModules();
    ({ app } = await loadApp(false));
  });

  afterAll(async () => {
    await app.close();
  });

  it('does not serve the playground', async () => {
    const res = await request(app.getHttpServer()).get('/demo');
    expect(res.status).toBe(404);
    expect((await request(app.getHttpServer()).get('/demo/app.js')).status).toBe(404);
  });

  it('has no /demo/reset route', async () => {
    const res = await request(app.getHttpServer())
      .post(`${API}/demo/reset`)
      .set('X-Demo-Reset-Token', TOKEN);
    expect(res.status).toBe(404);
  });
});
