import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { IsString } from 'class-validator';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { paginate } from '../src/common/pagination';
import { PaginationQueryDto } from '../src/common/pagination';
import { AuditService } from '../src/modules/audit/audit.service';
import { PrismaService } from '../src/prisma/prisma.service';
import { Public } from '../src/common/decorators/public.decorator';
import { truncateAll } from './utils/db';

class EchoDto {
  @IsString()
  name!: string;
}

/** Test-only routes that trigger real database failures through Prisma. */
@Public()
@Controller('test-only')
class ThrowawayController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  @Get('overlap')
  async overlap(
    @Query('unitId') unitId: string,
    @Query('orderId') orderId: string,
    @Query('orderId2') orderId2: string,
  ): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`
        INSERT INTO rental_order_items (id, rental_order_id, equipment_unit_id, blocked_from, blocked_until, is_active)
        VALUES (gen_random_uuid(), ${orderId}::uuid, ${unitId}::uuid, '2026-01-01'::date, '2026-01-06'::date, true)`;
      await tx.$executeRaw`
        INSERT INTO rental_order_items (id, rental_order_id, equipment_unit_id, blocked_from, blocked_until, is_active)
        VALUES (gen_random_uuid(), ${orderId2}::uuid, ${unitId}::uuid, '2026-01-04'::date, '2026-01-08'::date, true)`;
    });
  }

  @Get('unique')
  async unique(): Promise<void> {
    const data = { email: 'dup@b.test', passwordHash: 'x', role: 'ADMIN' as const };
    await this.prisma.user.create({ data });
    await this.prisma.user.create({ data });
  }

  @Get('missing')
  async missing(): Promise<unknown> {
    return this.prisma.user.findUniqueOrThrow({
      where: { id: '00000000-0000-4000-8000-000000000000' },
    });
  }

  @Get('check')
  async check(@Query('clientId') clientId: string, @Query('userId') userId: string): Promise<void> {
    await this.prisma.$executeRaw`
      INSERT INTO rental_orders (id, client_id, start_date, end_date, created_by_id, updated_at)
      VALUES (gen_random_uuid(), ${clientId}::uuid, '2026-02-10'::date, '2026-02-01'::date, ${userId}::uuid, now())`;
  }

  @Get('unexpected')
  unexpected(): void {
    throw new Error('secret internal detail');
  }

  @Post('echo')
  echo(@Body() dto: EchoDto): EchoDto {
    return dto;
  }

  @Get('users')
  users(@Query() query: PaginationQueryDto): Promise<unknown> {
    return paginate(
      query,
      ({ skip, take }) => this.prisma.user.findMany({ skip, take, orderBy: { email: 'asc' } }),
      () => this.prisma.user.count(),
    );
  }

  @Get('audit')
  async auditRoute(@Query('fail') fail: string): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      await this.audit.record(tx, {
        entityType: 'Test',
        entityId: 'e1',
        action: 'CREATE',
        newState: { a: 1 },
        metadata: { source: 'e2e' },
      });
      if (fail === 'true') throw new Error('rollback me');
    });
  }
}

describe('common: error filter, pagination, audit', () => {
  let app: NestExpressApplication;
  let prisma: PrismaService;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
      controllers: [ThrowawayController],
    }).compile();
    app = moduleRef.createNestApplication<NestExpressApplication>();
    await configureApp(app);
    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  beforeEach(async () => {
    await truncateAll(prisma);
  });

  function expectShape(body: Record<string, unknown>, statusCode: number, path: string): void {
    expect(Object.keys(body).sort()).toEqual([
      'error',
      'message',
      'path',
      'requestId',
      'statusCode',
      'timestamp',
    ]);
    expect(body['statusCode']).toBe(statusCode);
    expect(body['path']).toBe(path);
    expect(typeof body['error']).toBe('string');
    expect(Number.isNaN(Date.parse(String(body['timestamp'])))).toBe(false);
  }

  describe('request id', () => {
    it('echoes a valid incoming X-Request-Id', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/health')
        .set('X-Request-Id', 'trace-abc_123')
        .expect(200);
      expect(res.headers['x-request-id']).toBe('trace-abc_123');
    });

    it('replaces an invalid incoming id with a UUID', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/health')
        .set('X-Request-Id', 'x'.repeat(129))
        .expect(200);
      expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    });

    it('sets the header on 404 responses and matches the error body', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/nope')
        .set('X-Request-Id', 'missing-1')
        .expect(404);
      expect(res.headers['x-request-id']).toBe('missing-1');
      expect((res.body as Record<string, unknown>)['requestId']).toBe('missing-1');
    });

    it('sets the header and body id when the body parser rejects the request', async () => {
      const res = await request(app.getHttpServer())
        .post('/api/v1/auth/login')
        .set('Content-Type', 'application/json')
        .send('{ not json')
        .expect(400);
      const requestId = (res.body as Record<string, unknown>)['requestId'];
      expect(requestId).not.toBe('undefined');
      expect(res.headers['x-request-id']).toBe(requestId);
    });

    it('matches the header on a 500 error body', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/test-only/unexpected')
        .expect(500);
      expect((res.body as Record<string, unknown>)['requestId']).toBe(res.headers['x-request-id']);
    });
  });

  it('maps a real 23P01 exclusion violation to 409', async () => {
    const user = await prisma.user.create({
      data: { email: 'a@b.test', passwordHash: 'x', role: 'ADMIN' },
    });
    const client = await prisma.client.create({
      data: { companyName: 'Acme', taxId: 'T1', contactEmail: 'c@acme.test' },
    });
    const model = await prisma.equipmentModel.create({
      data: { sku: 'SKU1', name: 'Drill', category: 'Tools', maintenanceDays: 2 },
    });
    const unit = await prisma.equipmentUnit.create({
      data: { modelId: model.id, serialNumber: 'SN1' },
    });
    const order = await prisma.rentalOrder.create({
      data: {
        clientId: client.id,
        createdById: user.id,
        startDate: new Date('2026-01-01'),
        endDate: new Date('2026-01-09'),
      },
    });
    const order2 = await prisma.rentalOrder.create({
      data: {
        clientId: client.id,
        createdById: user.id,
        startDate: order.startDate,
        endDate: order.endDate,
      },
    });
    const url = `/api/v1/test-only/overlap?unitId=${unit.id}&orderId=${order.id}&orderId2=${order2.id}`;
    const res = await request(app.getHttpServer()).get(url).expect(409);
    expectShape(res.body as Record<string, unknown>, 409, url);
    expect(res.body).toMatchObject({
      error: 'Conflict',
      message: 'The equipment unit is already booked for an overlapping period',
    });
  });

  it('maps a real check violation to 400', async () => {
    const user = await prisma.user.create({
      data: { email: 'a@b.test', passwordHash: 'x', role: 'ADMIN' },
    });
    const client = await prisma.client.create({
      data: { companyName: 'Acme', taxId: 'T1', contactEmail: 'c@acme.test' },
    });
    const url = `/api/v1/test-only/check?clientId=${client.id}&userId=${user.id}`;
    const res = await request(app.getHttpServer()).get(url).expect(400);
    expectShape(res.body as Record<string, unknown>, 400, url);
  });

  it('maps a unique violation to 409', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/test-only/unique').expect(409);
    expectShape(res.body as Record<string, unknown>, 409, '/api/v1/test-only/unique');
  });

  it('maps P2025 to 404', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/test-only/missing').expect(404);
    expectShape(res.body as Record<string, unknown>, 404, '/api/v1/test-only/missing');
  });

  it('hides internals of unexpected errors behind a 500', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/test-only/unexpected').expect(500);
    expectShape(res.body as Record<string, unknown>, 500, '/api/v1/test-only/unexpected');
    expect(JSON.stringify(res.body)).not.toContain('secret internal detail');
  });

  it('uses the shape for unknown routes', async () => {
    const res = await request(app.getHttpServer()).get('/api/v1/nope').expect(404);
    expectShape(res.body as Record<string, unknown>, 404, '/api/v1/nope');
  });

  it('uses the shape for invalid DTOs with a message array', async () => {
    const res = await request(app.getHttpServer())
      .post('/api/v1/test-only/echo')
      .send({})
      .expect(400);
    expectShape(res.body as Record<string, unknown>, 400, '/api/v1/test-only/echo');
    expect(Array.isArray((res.body as { message: unknown }).message)).toBe(true);
  });

  it('paginates with defaults and clamps limit to 100', async () => {
    await prisma.user.createMany({
      data: Array.from({ length: 3 }, (_, i) => ({
        email: `u${i}@b.test`,
        passwordHash: 'x',
        role: 'ADMIN' as const,
      })),
    });
    const defaults = await request(app.getHttpServer()).get('/api/v1/test-only/users').expect(200);
    expect(defaults.body).toMatchObject({ meta: { total: 3, page: 1, limit: 20, totalPages: 1 } });

    const clamped = await request(app.getHttpServer())
      .get('/api/v1/test-only/users?limit=1000')
      .expect(200);
    expect((clamped.body as { meta: { limit: number } }).meta.limit).toBe(100);

    const paged = await request(app.getHttpServer())
      .get('/api/v1/test-only/users?limit=2&page=2')
      .expect(200);
    expect(paged.body).toMatchObject({ meta: { total: 3, page: 2, limit: 2, totalPages: 2 } });
    expect((paged.body as { data: unknown[] }).data).toHaveLength(1);

    await request(app.getHttpServer()).get('/api/v1/test-only/users?page=0').expect(400);
  });

  it('AuditService commits with the caller transaction', async () => {
    await request(app.getHttpServer()).get('/api/v1/test-only/audit').expect(200);
    const rows = await prisma.auditLog.findMany();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      entityType: 'Test',
      previousState: null,
      metadata: { source: 'e2e' },
    });
  });

  it('AuditService rolls back with the caller transaction', async () => {
    await request(app.getHttpServer()).get('/api/v1/test-only/audit?fail=true').expect(500);
    expect(await prisma.auditLog.count()).toBe(0);
  });
});
