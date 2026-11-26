import {
  ConflictException,
  Injectable,
  NotFoundException,
  BadRequestException,
} from '@nestjs/common';
import { paginate } from '../../common/pagination';
import { Prisma } from '../../generated/prisma/client';
import type { RentalOrderStatus } from '../../generated/prisma/enums';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { availableUnitsQuery } from '../units/availability.query';
import { allocateUnits, lockModelUnits, retryOnExclusionViolation } from './domain/allocation';
import {
  computeBlockedRange,
  computeExpectedEndAt,
  requiresMaintenance,
} from './domain/booking-range';
import { assertTransition, InvalidTransitionError } from './domain/rental-transitions';
import type { CreateRentalDto } from './dto/create-rental.dto';
import type { ListRentalsQueryDto } from './dto/list-rentals-query.dto';
import type { ReturnRentalDto } from './dto/return-rental.dto';
import type { SwapUnitDto } from './dto/swap-unit.dto';

const ENTITY_TYPE = 'RentalOrder';

const orderWithItems = {
  client: { select: { id: true, companyName: true, isActive: true } },
  items: {
    orderBy: { equipmentUnitId: 'asc' },
    include: {
      equipmentUnit: {
        select: {
          id: true,
          serialNumber: true,
          status: true,
          modelId: true,
          model: { select: { maintenanceDays: true } },
        },
      },
    },
  },
} satisfies Prisma.RentalOrderInclude;

type OrderWithItems = Prisma.RentalOrderGetPayload<{ include: typeof orderWithItems }>;

/** Everything a transition callback may touch; the order row is already locked. */
export interface TransitionContext {
  tx: Prisma.TransactionClient;
  order: OrderWithItems;
}

interface TransitionOptions {
  orderId: string;
  to: RentalOrderStatus;
  actorId: string;
  action: string;
  /** Runs inside the transaction, after the transition was validated and before the status write. */
  apply?: (ctx: TransitionContext) => Promise<Prisma.InputJsonObject | void>;
}

const parseDate = (value: string): Date => new Date(`${value}T00:00:00.000Z`);
const isoDate = (value: Date): string => value.toISOString().slice(0, 10);

@Injectable()
export class RentalsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async create(dto: CreateRentalDto, actorId: string) {
    const startDate = parseDate(dto.startDate);
    const endDate = parseDate(dto.endDate);
    if (startDate > endDate) {
      throw new BadRequestException('startDate must not be after endDate');
    }

    const modelIds = dto.items.map((i) => i.modelId);
    if (new Set(modelIds).size !== modelIds.length) {
      throw new BadRequestException('items must not repeat an equipment model');
    }

    // Each attempt needs a fresh transaction: a 23P01 aborts the one it happened in.
    return retryOnExclusionViolation(() =>
      this.prisma.$transaction(async (tx) => {
        const client = await tx.client.findUnique({ where: { id: dto.clientId } });
        if (!client) throw new NotFoundException('Client not found');
        if (!client.isActive) throw new ConflictException('Client is not active');

        const order = await this.insertDraft(tx, {
          clientId: client.id,
          startDate,
          endDate,
          items: dto.items,
          source: 'STAFF',
          actorId,
        });
        return this.present(order);
      }),
    );
  }

  /**
   * Web channel entry point: allocates, activates the blocked ranges and confirms in a single
   * transaction, so a shortage leaves nothing behind. The client is resolved by tax ID.
   */
  async createConfirmedWebOrder(
    input: {
      taxId: string;
      startDate: string;
      endDate: string;
      items: { modelId: string; quantity: number }[];
      notes?: string | undefined;
    },
    actorId: string,
  ) {
    const startDate = parseDate(input.startDate);
    const endDate = parseDate(input.endDate);
    if (startDate > endDate) {
      throw new BadRequestException('startDate must not be after endDate');
    }
    const modelIds = input.items.map((i) => i.modelId);
    if (new Set(modelIds).size !== modelIds.length) {
      throw new BadRequestException('items must not repeat an equipment model');
    }

    return retryOnExclusionViolation(() =>
      this.prisma.$transaction(async (tx) => {
        const client = await tx.client.findUnique({ where: { taxId: input.taxId.trim() } });
        if (!client) throw new NotFoundException('Client not found');
        if (!client.isActive) throw new ConflictException('Client is not active');

        const metadata = { source: 'WEB' };
        const draft = await this.insertDraft(tx, {
          clientId: client.id,
          startDate,
          endDate,
          items: input.items,
          source: 'WEB',
          notes: input.notes,
          actorId,
          metadata,
        });

        // Items are activated in unit-id order so concurrent requests lock rows consistently.
        for (const item of [...draft.items].sort((a, b) =>
          a.equipmentUnitId < b.equipmentUnitId ? -1 : 1,
        )) {
          await tx.rentalOrderItem.update({ where: { id: item.id }, data: { isActive: true } });
        }
        await tx.rentalOrder.update({ where: { id: draft.id }, data: { status: 'CONFIRMED' } });
        const confirmed = await tx.rentalOrder.findUniqueOrThrow({
          where: { id: draft.id },
          include: orderWithItems,
        });
        await this.audit.record(tx, {
          entityType: ENTITY_TYPE,
          entityId: draft.id,
          action: 'CONFIRMED',
          previousState: this.snapshot(draft),
          newState: this.snapshot(confirmed),
          performedById: actorId,
          metadata,
        });
        return this.present(confirmed);
      }),
    );
  }

  /** Allocates units and inserts a DRAFT order with inactive items plus its CREATED audit row. */
  private async insertDraft(
    tx: Prisma.TransactionClient,
    input: {
      clientId: string;
      startDate: Date;
      endDate: Date;
      items: readonly { modelId: string; quantity: number }[];
      source: 'STAFF' | 'WEB';
      notes?: string | undefined;
      actorId: string;
      metadata?: Prisma.InputJsonObject;
    },
  ): Promise<OrderWithItems> {
    const allocations = await allocateUnits(tx, {
      startDate: isoDate(input.startDate),
      endDate: isoDate(input.endDate),
      lines: input.items,
    });
    const unitIds = allocations.flatMap((a) => a.unitIds);
    const units = await tx.equipmentUnit.findMany({
      where: { id: { in: unitIds } },
      orderBy: { id: 'asc' },
      include: { model: { select: { maintenanceDays: true } } },
    });

    const order = await tx.rentalOrder.create({
      data: {
        clientId: input.clientId,
        startDate: input.startDate,
        endDate: input.endDate,
        source: input.source,
        createdById: input.actorId,
        ...(input.notes !== undefined && { notes: input.notes }),
        items: {
          create: units.map((unit) => ({
            equipmentUnitId: unit.id,
            isActive: false,
            ...computeBlockedRange(input.startDate, input.endDate, unit.model.maintenanceDays),
          })),
        },
      },
      include: orderWithItems,
    });
    await this.audit.record(tx, {
      entityType: ENTITY_TYPE,
      entityId: order.id,
      action: 'CREATED',
      newState: this.snapshot(order),
      performedById: input.actorId,
      ...(input.metadata && { metadata: input.metadata }),
    });
    return order;
  }

  async list(query: ListRentalsQueryDto) {
    if (query.from && query.to && query.from > query.to) {
      throw new BadRequestException('from must not be after to');
    }
    const where: Prisma.RentalOrderWhereInput = {
      ...(query.status && { status: query.status }),
      ...(query.clientId && { clientId: query.clientId }),
      ...(query.source && { source: query.source }),
      // Overlap test: the order starts before the window ends and ends after it starts.
      ...(query.to && { startDate: { lte: parseDate(query.to) } }),
      ...(query.from && { endDate: { gte: parseDate(query.from) } }),
    };
    const result = await paginate(
      query,
      ({ skip, take }) =>
        this.prisma.rentalOrder.findMany({
          where,
          skip,
          take,
          orderBy: [{ startDate: 'desc' }, { id: 'desc' }],
        }),
      () => this.prisma.rentalOrder.count({ where }),
    );
    return { ...result, data: result.data.map((o) => this.presentSummary(o)) };
  }

  async findOne(id: string) {
    const order = await this.prisma.rentalOrder.findUnique({
      where: { id },
      include: orderWithItems,
    });
    if (!order) throw new NotFoundException('Rental order not found');
    return this.present(order);
  }

  confirm(orderId: string, actorId: string) {
    // The retry reopens the transaction and re-reads availability after losing a race (23P01).
    return retryOnExclusionViolation(() =>
      this.transition({
        orderId,
        to: 'CONFIRMED',
        actorId,
        action: 'CONFIRMED',
        apply: async ({ tx, order }) => {
          const startDate = isoDate(order.startDate);
          const endDate = isoDate(order.endDate);

          const free = new Set<string>();
          const modelIds = [...new Set(order.items.map((i) => i.equipmentUnit.modelId))];
          // Locking before the free check keeps it from reading a state a concurrent confirm is about to change.
          await lockModelUnits(tx, modelIds);
          for (const modelId of modelIds) {
            const rows = await tx.$queryRaw<{ id: string }[]>(
              availableUnitsQuery(startDate, endDate, modelId),
            );
            for (const row of rows) free.add(row.id);
          }

          // The order's own items are inactive, so they never block themselves in the query.
          const lost = order.items.filter((i) => !free.has(i.equipmentUnitId));
          const finalUnit = new Map(order.items.map((i) => [i.id, i.equipmentUnitId]));
          const reallocated: { itemId: string; fromUnitId: string; toUnitId: string }[] = [];
          if (lost.length > 0) {
            const byModel = new Map<string, typeof lost>();
            for (const item of lost) {
              const list = byModel.get(item.equipmentUnit.modelId) ?? [];
              list.push(item);
              byModel.set(item.equipmentUnit.modelId, list);
            }
            const lines = [...byModel].map(([modelId, items]) => ({
              modelId,
              quantity: items.length,
            }));
            // Excluding every unit of the order keeps the kept ones from being picked twice.
            const allocations = await allocateUnits(tx, {
              startDate,
              endDate,
              lines,
              excludeUnitIds: order.items.map((i) => i.equipmentUnitId),
            });
            for (const allocation of allocations) {
              byModel.get(allocation.modelId)!.forEach((item, index) => {
                const toUnitId = allocation.unitIds[index]!;
                finalUnit.set(item.id, toUnitId);
                reallocated.push({ itemId: item.id, fromUnitId: item.equipmentUnitId, toUnitId });
              });
            }
          }

          const toUnits = await tx.equipmentUnit.findMany({
            where: { id: { in: [...finalUnit.values()] } },
            select: { id: true, model: { select: { maintenanceDays: true } } },
          });
          const maintenanceDays = new Map(toUnits.map((u) => [u.id, u.model.maintenanceDays]));

          // Updates run in unit-id order so concurrent confirms lock rows in the same order and
          // cannot deadlock; the exclusion constraint then rejects the loser with 23P01.
          const updates = order.items
            .map((item) => ({ item, unitId: finalUnit.get(item.id)! }))
            .sort((a, b) => (a.unitId < b.unitId ? -1 : a.unitId > b.unitId ? 1 : 0));
          for (const { item, unitId } of updates) {
            await tx.rentalOrderItem.update({
              where: { id: item.id },
              data: {
                equipmentUnitId: unitId,
                isActive: true,
                ...computeBlockedRange(
                  order.startDate,
                  order.endDate,
                  maintenanceDays.get(unitId) ?? 0,
                ),
              },
            });
          }
          return { reallocated };
        },
      }),
    );
  }

  cancel(orderId: string, actorId: string) {
    return this.transition({
      orderId,
      to: 'CANCELLED',
      actorId,
      action: 'CANCELLED',
      apply: async ({ tx, order }) => {
        await tx.rentalOrderItem.updateMany({
          where: { rentalOrderId: order.id },
          data: { isActive: false },
        });
      },
    });
  }

  prepare(orderId: string, actorId: string) {
    return this.transition({
      orderId,
      to: 'PREPARING',
      actorId,
      action: 'PREPARING',
      apply: ({ order }) => {
        // Known limitation (docs/adr/0028-maintenance-overrun-returns-409.md): a maintenance that
        // overruns its expected end is only detected here, as a 409, instead of being prevented at confirmation.
        const blocked = order.items.filter((i) => i.equipmentUnit.status !== 'OPERATIONAL');
        if (blocked.length > 0) {
          const serials = blocked.map((i) => i.equipmentUnit.serialNumber).join(', ');
          throw new ConflictException(
            `Units not operational: ${serials}. Cancel the order and rebook with other units.`,
          );
        }
        return Promise.resolve();
      },
    });
  }

  dispatch(orderId: string, actorId: string) {
    return this.transition({
      orderId,
      to: 'DISPATCHED',
      actorId,
      action: 'DISPATCHED',
      apply: async ({ tx, order }) => {
        await tx.rentalOrder.update({
          where: { id: order.id },
          data: { checkedOutAt: new Date() },
        });
      },
    });
  }

  returnOrder(orderId: string, dto: ReturnRentalDto, actorId: string) {
    return this.transition({
      orderId,
      to: 'RETURNED',
      actorId,
      action: 'RETURNED',
      apply: async ({ tx, order }) => {
        const conditions = new Map(dto.items.map((i) => [i.unitId, i.returnCondition]));
        const expected = new Set(order.items.map((i) => i.equipmentUnitId));
        const extra = [...conditions.keys()].filter((id) => !expected.has(id));
        const missing = [...expected].filter((id) => !conditions.has(id));
        if (conditions.size !== dto.items.length || extra.length > 0 || missing.length > 0) {
          throw new BadRequestException(
            'items must cover exactly the units of the order, once each' +
              (missing.length > 0 ? `; missing: ${missing.join(', ')}` : '') +
              (extra.length > 0 ? `; unexpected: ${extra.join(', ')}` : ''),
          );
        }

        const now = new Date();
        const today = new Date(`${now.toISOString().slice(0, 10)}T00:00:00.000Z`);
        await tx.rentalOrder.update({ where: { id: order.id }, data: { checkedInAt: now } });
        for (const item of order.items) {
          const condition = conditions.get(item.equipmentUnitId)!;
          await tx.rentalOrderItem.update({
            where: { id: item.id },
            data: { returnCondition: condition },
          });
          const maintenanceDays = item.equipmentUnit.model.maintenanceDays;
          if (!requiresMaintenance(maintenanceDays, condition)) continue;

          const expectedEndAt = computeExpectedEndAt(
            condition,
            item.blockedUntil,
            today,
            maintenanceDays,
          );
          await tx.equipmentUnit.update({
            where: { id: item.equipmentUnitId },
            data: { status: 'IN_MAINTENANCE' },
          });
          const log = await tx.maintenanceLog.create({
            data: {
              equipmentUnitId: item.equipmentUnitId,
              rentalOrderId: order.id,
              status: 'OPEN',
              startedAt: today,
              expectedEndAt,
            },
          });
          await this.audit.record(tx, {
            entityType: 'EquipmentUnit',
            entityId: item.equipmentUnitId,
            action: 'STATUS_CHANGED',
            previousState: { status: item.equipmentUnit.status },
            newState: { status: 'IN_MAINTENANCE' },
            performedById: actorId,
            metadata: { rentalOrderId: order.id, returnCondition: condition },
          });
          await this.audit.record(tx, {
            entityType: 'MaintenanceLog',
            entityId: log.id,
            action: 'OPENED',
            newState: {
              status: 'OPEN',
              equipmentUnitId: item.equipmentUnitId,
              rentalOrderId: order.id,
              startedAt: isoDate(today),
              expectedEndAt: isoDate(expectedEndAt),
            },
            performedById: actorId,
          });
        }
      },
    });
  }

  /**
   * Replaces the unit of one item on a DRAFT or CONFIRMED order. The model is unchanged, so the
   * blocked range stays valid. A DRAFT holds nothing yet, so availability is only checked at
   * confirmation; on CONFIRMED the exclusion constraint rejects the swap if the new unit is booked.
   */
  swapUnit(orderId: string, itemId: string, dto: SwapUnitDto, actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM rental_orders WHERE id = ${orderId}::uuid FOR UPDATE`;
      if (locked.length === 0) throw new NotFoundException('Rental order not found');

      const order = await tx.rentalOrder.findUniqueOrThrow({
        where: { id: orderId },
        include: orderWithItems,
      });
      if (order.status !== 'CONFIRMED' && order.status !== 'DRAFT') {
        throw new ConflictException(
          `Only DRAFT or CONFIRMED orders can swap units (order is ${order.status})`,
        );
      }
      const item = order.items.find((i) => i.id === itemId);
      if (!item) throw new NotFoundException('Item not found in this rental order');
      if (item.equipmentUnitId === dto.unitId) {
        throw new BadRequestException('The item already uses this unit');
      }

      const target = await tx.equipmentUnit.findUnique({ where: { id: dto.unitId } });
      if (!target) throw new NotFoundException('Equipment unit not found');
      if (target.modelId !== item.equipmentUnit.modelId) {
        throw new BadRequestException('The replacement unit must have the same equipment model');
      }
      if (order.items.some((i) => i.equipmentUnitId === target.id)) {
        throw new ConflictException('The unit is already in this order');
      }
      if (order.status === 'DRAFT') {
        if (target.status === 'RETIRED') {
          throw new ConflictException('Equipment unit is retired');
        }
      } else if (target.status !== 'OPERATIONAL') {
        throw new ConflictException(`Equipment unit is not operational (${target.status})`);
      }

      await tx.rentalOrderItem.update({
        where: { id: item.id },
        data: { equipmentUnitId: target.id },
      });
      const updated = await tx.rentalOrder.findUniqueOrThrow({
        where: { id: orderId },
        include: orderWithItems,
      });
      await this.audit.record(tx, {
        entityType: ENTITY_TYPE,
        entityId: orderId,
        action: 'ITEM_SWAPPED',
        previousState: this.snapshot(order),
        newState: this.snapshot(updated),
        performedById: actorId,
        metadata: { itemId, fromUnitId: item.equipmentUnitId, toUnitId: target.id },
      });
      return this.present(updated);
    });
  }

  /**
   * Shared by every status change: locks the order, validates the transition, applies the side
   * effects, writes the new status and the audit row, all in one transaction.
   */
  protected transition(options: TransitionOptions) {
    return this.prisma.$transaction(async (tx) => {
      const locked = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM rental_orders WHERE id = ${options.orderId}::uuid FOR UPDATE`;
      if (locked.length === 0) throw new NotFoundException('Rental order not found');

      const order = await tx.rentalOrder.findUniqueOrThrow({
        where: { id: options.orderId },
        include: orderWithItems,
      });
      try {
        assertTransition(order.status, options.to);
      } catch (error) {
        if (error instanceof InvalidTransitionError) {
          throw new ConflictException(
            `Cannot move a rental order from ${error.from} to ${error.to}`,
          );
        }
        throw error;
      }

      const metadata = await options.apply?.({ tx, order });
      await tx.rentalOrder.update({ where: { id: order.id }, data: { status: options.to } });

      const updated = await tx.rentalOrder.findUniqueOrThrow({
        where: { id: order.id },
        include: orderWithItems,
      });
      await this.audit.record(tx, {
        entityType: ENTITY_TYPE,
        entityId: order.id,
        action: options.action,
        previousState: this.snapshot(order),
        newState: this.snapshot(updated),
        performedById: options.actorId,
        ...(metadata && { metadata }),
      });
      return this.present(updated);
    });
  }

  private snapshot(order: OrderWithItems): Prisma.InputJsonObject {
    return {
      status: order.status,
      items: order.items.map((i) => ({
        equipmentUnitId: i.equipmentUnitId,
        isActive: i.isActive,
        blockedFrom: isoDate(i.blockedFrom),
        blockedUntil: isoDate(i.blockedUntil),
      })),
    };
  }

  private presentSummary(order: Prisma.RentalOrderGetPayload<object>) {
    return { ...order, startDate: isoDate(order.startDate), endDate: isoDate(order.endDate) };
  }

  private present(order: OrderWithItems) {
    const { items, ...rest } = order;
    return {
      ...this.presentSummary(rest),
      client: order.client,
      items: items.map((i) => ({
        id: i.id,
        equipmentUnitId: i.equipmentUnitId,
        blockedFrom: isoDate(i.blockedFrom),
        blockedUntil: isoDate(i.blockedUntil),
        isActive: i.isActive,
        equipmentUnit: {
          id: i.equipmentUnit.id,
          serialNumber: i.equipmentUnit.serialNumber,
          status: i.equipmentUnit.status,
        },
      })),
    };
  }
}
