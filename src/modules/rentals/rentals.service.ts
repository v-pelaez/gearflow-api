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
  apply?: (ctx: TransitionContext) => Promise<void>;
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

    return this.prisma.$transaction(async (tx) => {
      const client = await tx.client.findUnique({ where: { id: dto.clientId } });
      if (!client) throw new NotFoundException('Client not found');
      if (!client.isActive) throw new ConflictException('Client is not active');

      const units = await tx.equipmentUnit.findMany({
        where: { id: { in: dto.unitIds } },
        include: { model: { select: { maintenanceDays: true } } },
      });
      const found = new Set(units.map((u) => u.id));
      const missing = dto.unitIds.filter((id) => !found.has(id));
      if (missing.length > 0) {
        throw new NotFoundException(`Equipment units not found: ${missing.join(', ')}`);
      }
      const retired = units.filter((u) => u.status === 'RETIRED');
      if (retired.length > 0) {
        throw new ConflictException(
          `Equipment units are retired: ${retired.map((u) => u.id).join(', ')}`,
        );
      }

      const order = await tx.rentalOrder.create({
        data: {
          clientId: client.id,
          startDate,
          endDate,
          createdById: actorId,
          items: {
            create: units.map((unit) => ({
              equipmentUnitId: unit.id,
              isActive: false,
              ...computeBlockedRange(startDate, endDate, unit.model.maintenanceDays),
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
        performedById: actorId,
      });
      return this.present(order);
    });
  }

  async list(query: ListRentalsQueryDto) {
    if (query.from && query.to && query.from > query.to) {
      throw new BadRequestException('from must not be after to');
    }
    const where: Prisma.RentalOrderWhereInput = {
      ...(query.status && { status: query.status }),
      ...(query.clientId && { clientId: query.clientId }),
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
    return this.transition({
      orderId,
      to: 'CONFIRMED',
      actorId,
      action: 'CONFIRMED',
      apply: async ({ tx, order }) => {
        const unitIds = order.items.map((i) => i.equipmentUnitId);
        const blockers = await tx.maintenanceLog.findMany({
          where: {
            equipmentUnitId: { in: unitIds },
            status: 'OPEN',
            expectedEndAt: { gt: order.startDate },
          },
          select: { equipmentUnitId: true },
        });
        const retired = order.items.filter((i) => i.equipmentUnit.status === 'RETIRED');
        if (retired.length > 0 || blockers.length > 0) {
          const ids = new Set([
            ...retired.map((i) => i.equipmentUnitId),
            ...blockers.map((b) => b.equipmentUnitId),
          ]);
          throw new ConflictException(
            `Equipment units unavailable (retired or under maintenance): ${[...ids].join(', ')}`,
          );
        }

        // Items are sorted by unit id so concurrent confirms lock rows in the same order and
        // cannot deadlock; the exclusion constraint then rejects the loser with 23P01 (409).
        for (const item of order.items) {
          await tx.rentalOrderItem.update({
            where: { id: item.id },
            data: {
              isActive: true,
              ...computeBlockedRange(
                order.startDate,
                order.endDate,
                item.equipmentUnit.model.maintenanceDays,
              ),
            },
          });
        }
      },
    });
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
        // Known limitation: a maintenance that overruns its expected end is only
        // detected here, as a 409, instead of being prevented at confirmation.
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
   * Replaces the unit of one item on a CONFIRMED order. The model is unchanged, so the blocked
   * range stays valid; the exclusion constraint rejects the swap if the new unit is booked.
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
      if (order.status !== 'CONFIRMED') {
        throw new ConflictException(
          `Only CONFIRMED orders can swap units (order is ${order.status})`,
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
      if (target.status !== 'OPERATIONAL') {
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

      await options.apply?.({ tx, order });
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
