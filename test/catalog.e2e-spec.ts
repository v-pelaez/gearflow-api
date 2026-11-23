import type { NestExpressApplication } from '@nestjs/platform-express';
import * as argon2 from 'argon2';
import request from 'supertest';
import type { UserRole } from '../src/generated/prisma/enums';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp, resetThrottler } from './utils/app';
import { truncateAll } from './utils/db';

const API = '/api/v1';
const PASSWORD = 'correct-horse-battery';

interface Page<T> {
  data: T[];
  meta: { total: number; page: number; limit: number; totalPages: number };
}
interface ModelBody {
  id: string;
  sku: string;
  name: string;
  category: string;
  maintenanceDays: number;
}
interface ClientBody {
  id: string;
  companyName: string;
  taxId: string;
  contactEmail: string;
  isActive: boolean;
}

describe('Catalog', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;
  const tokens = {} as Record<UserRole, string>;

  const http = () => request(app.getHttpServer());
  const auth = (role: UserRole) => ({ Authorization: `Bearer ${tokens[role]}` });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    resetThrottler(app);
    await truncateAll(prisma);
    const passwordHash = await argon2.hash(PASSWORD);
    for (const role of ['ADMIN', 'MANAGER', 'WAREHOUSE'] as const) {
      const email = `${role.toLowerCase()}@gearflow.test`;
      await prisma.user.create({ data: { email, passwordHash, role } });
      const res = await http().post(`${API}/auth/login`).send({ email, password: PASSWORD });
      tokens[role] = (res.body as { accessToken: string }).accessToken;
    }
  });

  describe('models', () => {
    const create = (body: object, role: UserRole = 'MANAGER') =>
      http().post(`${API}/models`).set(auth(role)).send(body);
    const drill = { sku: 'DRL-001', name: 'Hammer Drill', category: 'drills', maintenanceDays: 2 };

    it('creates a model and rejects duplicate sku with 409', async () => {
      const res = await create(drill).expect(201);
      expect(res.body).toMatchObject(drill);
      await create(drill, 'ADMIN').expect(409);
    });

    it('rejects invalid bodies with 400', async () => {
      await create({ ...drill, maintenanceDays: -1 }).expect(400);
      await create({ ...drill, maintenanceDays: 1.5 }).expect(400);
      await create({ ...drill, sku: undefined }).expect(400);
      await create({ ...drill, extra: 'x' }).expect(400);
    });

    it('forbids WAREHOUSE from creating and requires authentication', async () => {
      await create(drill, 'WAREHOUSE').expect(403);
      await http().post(`${API}/models`).send(drill).expect(401);
      await http().get(`${API}/models`).expect(401);
    });

    it('lists with pagination, category and search filters for any role', async () => {
      await create(drill).expect(201);
      await create({ sku: 'SAW-001', name: 'Circular Saw', category: 'saws', maintenanceDays: 1 });
      await create({
        sku: 'DRL-002',
        name: 'Rotary Drill',
        category: 'drills',
        maintenanceDays: 3,
      });

      const all = await http().get(`${API}/models`).set(auth('WAREHOUSE')).expect(200);
      expect((all.body as Page<ModelBody>).meta).toEqual({
        total: 3,
        page: 1,
        limit: 20,
        totalPages: 1,
      });

      const drills = await http().get(`${API}/models?category=drills`).set(auth('MANAGER'));
      expect((drills.body as Page<ModelBody>).data.map((m) => m.sku).sort()).toEqual([
        'DRL-001',
        'DRL-002',
      ]);

      const bySku = await http().get(`${API}/models?search=saw-0`).set(auth('MANAGER'));
      expect((bySku.body as Page<ModelBody>).data.map((m) => m.sku)).toEqual(['SAW-001']);

      const byName = await http().get(`${API}/models?search=ROTARY`).set(auth('MANAGER'));
      expect((byName.body as Page<ModelBody>).data.map((m) => m.sku)).toEqual(['DRL-002']);

      const paged = await http().get(`${API}/models?limit=2&page=2`).set(auth('MANAGER'));
      const body = paged.body as Page<ModelBody>;
      expect(body.data).toHaveLength(1);
      expect(body.meta).toEqual({ total: 3, page: 2, limit: 2, totalPages: 2 });
    });
  });

  describe('clients', () => {
    const acme = { companyName: 'Acme', taxId: 'B111', contactEmail: 'ops@acme.test' };
    const create = (body: object, role: UserRole = 'MANAGER') =>
      http().post(`${API}/clients`).set(auth(role)).send(body);

    it('creates a client active by default and rejects duplicate taxId with 409', async () => {
      const res = await create(acme).expect(201);
      expect(res.body).toMatchObject({ ...acme, isActive: true });
      await create({ ...acme, companyName: 'Other' }, 'ADMIN').expect(409);
    });

    it('rejects invalid bodies with 400', async () => {
      await create({ ...acme, contactEmail: 'not-an-email' }).expect(400);
      await create({ ...acme, taxId: undefined }).expect(400);
    });

    it('forbids WAREHOUSE on every client route', async () => {
      await create(acme, 'WAREHOUSE').expect(403);
      await http().get(`${API}/clients`).set(auth('WAREHOUSE')).expect(403);
      await http()
        .patch(`${API}/clients/019a0000-0000-7000-8000-000000000000`)
        .set(auth('WAREHOUSE'))
        .send({ isActive: false })
        .expect(403);
    });

    it('updates partially, deactivates and filters by isActive', async () => {
      const a = (await create(acme)).body as ClientBody;
      await create({ companyName: 'Beta', taxId: 'B222', contactEmail: 'b@beta.test' });

      const patched = await http()
        .patch(`${API}/clients/${a.id}`)
        .set(auth('ADMIN'))
        .send({ isActive: false, companyName: 'Acme Ltd' })
        .expect(200);
      expect(patched.body).toMatchObject({
        taxId: 'B111',
        companyName: 'Acme Ltd',
        contactEmail: 'ops@acme.test',
        isActive: false,
      });

      const inactive = await http().get(`${API}/clients?isActive=false`).set(auth('MANAGER'));
      expect((inactive.body as Page<ClientBody>).data.map((c) => c.id)).toEqual([a.id]);
      const active = await http().get(`${API}/clients?isActive=true`).set(auth('MANAGER'));
      expect((active.body as Page<ClientBody>).data.map((c) => c.taxId)).toEqual(['B222']);
      const all = await http().get(`${API}/clients`).set(auth('MANAGER')).expect(200);
      expect((all.body as Page<ClientBody>).meta.total).toBe(2);
      await http().get(`${API}/clients?isActive=maybe`).set(auth('MANAGER')).expect(400);
    });

    it('returns 404 for an unknown id and 400 for a malformed one', async () => {
      await http()
        .patch(`${API}/clients/019a0000-0000-7000-8000-000000000000`)
        .set(auth('MANAGER'))
        .send({ isActive: false })
        .expect(404);
      await http().patch(`${API}/clients/nope`).set(auth('MANAGER')).send({}).expect(400);
      const a = (await create(acme)).body as ClientBody;
      await http()
        .patch(`${API}/clients/${a.id}`)
        .set(auth('MANAGER'))
        .send({ taxId: 'X' })
        .expect(400);
    });
  });
});
