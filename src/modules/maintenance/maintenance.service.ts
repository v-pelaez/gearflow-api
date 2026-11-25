import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { paginate } from '../../common/pagination';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import type { CompleteMaintenanceDto } from './dto/complete-maintenance.dto';
import type { ListMaintenanceQueryDto } from './dto/list-maintenance-query.dto';

const withUnit = {
  equipmentUnit: {
    select: {
      id: true,
      serialNumber: true,
      status: true,
      model: {
        select: { id: true, sku: true, name: true, category: true, maintenanceDays: true },
      },
    },
  },
} satisfies Prisma.MaintenanceLogInclude;

type LogWithUnit = Prisma.MaintenanceLogGetPayload<{ include: typeof withUnit }>;

const isoDate = (value: Date): string => value.toISOString().slice(0, 10);

@Injectable()
export class MaintenanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(query: ListMaintenanceQueryDto) {
    const where: Prisma.MaintenanceLogWhereInput = query.status ? { status: query.status } : {};
    const result = await paginate(
      query,
      ({ skip, take }) =>
        this.prisma.maintenanceLog.findMany({
          where,
          skip,
          take,
          include: withUnit,
          orderBy: [{ startedAt: 'desc' }, { id: 'desc' }],
        }),
      () => this.prisma.maintenanceLog.count({ where }),
    );
    return { ...result, data: result.data.map((l) => this.present(l)) };
  }

  async findOne(id: string) {
    const log = await this.prisma.maintenanceLog.findUnique({ where: { id }, include: withUnit });
    if (!log) throw new NotFoundException('Maintenance log not found');
    return this.present(log);
  }

  complete(id: string, dto: CompleteMaintenanceDto, actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      const before = await tx.maintenanceLog.findUnique({ where: { id } });
      if (!before) throw new NotFoundException('Maintenance log not found');

      // Conditional update: of two concurrent completions only one matches status = OPEN.
      const claimed = await tx.maintenanceLog.updateMany({
        where: { id, status: 'OPEN' },
        data: {
          status: 'COMPLETED',
          completedAt: new Date(),
          performedById: actorId,
          notes: dto.notes,
        },
      });
      if (claimed.count === 0) throw new ConflictException('Maintenance log is not OPEN');

      const unit = await tx.equipmentUnit.findUniqueOrThrow({
        where: { id: before.equipmentUnitId },
      });
      await tx.equipmentUnit.update({
        where: { id: unit.id },
        data: { status: dto.resultingUnitStatus },
      });

      await this.audit.record(tx, {
        entityType: 'MaintenanceLog',
        entityId: id,
        action: 'COMPLETED',
        previousState: { status: 'OPEN' },
        newState: { status: 'COMPLETED', resultingUnitStatus: dto.resultingUnitStatus },
        performedById: actorId,
        metadata: { notes: dto.notes },
      });
      await this.audit.record(tx, {
        entityType: 'EquipmentUnit',
        entityId: unit.id,
        action: 'STATUS_CHANGED',
        previousState: { status: unit.status },
        newState: { status: dto.resultingUnitStatus },
        performedById: actorId,
        metadata: { maintenanceLogId: id },
      });

      if (dto.resultingUnitStatus === 'OPERATIONAL' && before.rentalOrderId) {
        await this.shrinkBlock(tx, before.rentalOrderId, unit.id, id, actorId);
      }

      const updated = await tx.maintenanceLog.findUniqueOrThrow({
        where: { id },
        include: withUnit,
      });
      return this.present(updated);
    });
  }

  /**
   * LEAST can only lower blockedUntil, so a late completion never extends a block; GREATEST keeps
   * it from dropping below today or the order's last rental day.
   */
  private async shrinkBlock(
    tx: Prisma.TransactionClient,
    rentalOrderId: string,
    unitId: string,
    maintenanceLogId: string,
    actorId: string,
  ): Promise<void> {
    const rows = await tx.$queryRaw<{ id: string; previous: Date; current: Date }[]>`
      UPDATE rental_order_items AS i
      SET blocked_until = LEAST(i.blocked_until, GREATEST(CURRENT_DATE, o.end_date + 1))
      FROM rental_orders AS o, rental_order_items AS old
      WHERE i.rental_order_id = ${rentalOrderId}::uuid
        AND i.equipment_unit_id = ${unitId}::uuid
        AND o.id = i.rental_order_id
        AND old.id = i.id
      RETURNING i.id, old.blocked_until AS previous, i.blocked_until AS current`;
    const row = rows[0];
    if (!row || row.previous.getTime() === row.current.getTime()) return;
    await this.audit.record(tx, {
      entityType: 'RentalOrderItem',
      entityId: row.id,
      action: 'BLOCK_SHRUNK',
      previousState: { blockedUntil: isoDate(row.previous) },
      newState: { blockedUntil: isoDate(row.current) },
      performedById: actorId,
      metadata: { rentalOrderId, equipmentUnitId: unitId, maintenanceLogId },
    });
  }

  private present(log: LogWithUnit) {
    return {
      ...log,
      startedAt: isoDate(log.startedAt),
      expectedEndAt: isoDate(log.expectedEndAt),
    };
  }
}
