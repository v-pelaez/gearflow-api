import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { paginate, type PaginatedResult } from '../../common/pagination';
import { PRISMA_UNIQUE_VIOLATION } from '../../common/filters/postgres-error';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { availableUnitsQuery, type AvailableUnitRow } from './availability.query';
import type { AvailabilityQueryDto } from './dto/availability-query.dto';
import type { CreateUnitDto } from './dto/create-unit.dto';
import type { ListUnitsQueryDto } from './dto/list-units-query.dto';

const withModel = { model: true } satisfies Prisma.EquipmentUnitInclude;
export type UnitWithModel = Prisma.EquipmentUnitGetPayload<{ include: typeof withModel }>;

/** Rejects shapes like 2026-02-31 that match the pattern but are not real calendar days. */
function parseDay(value: string, field: string): number {
  const ms = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(ms) || new Date(ms).toISOString().slice(0, 10) !== value) {
    throw new BadRequestException(`${field} is not a valid calendar date`);
  }
  return ms;
}

@Injectable()
export class UnitsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  list(query: ListUnitsQueryDto): Promise<PaginatedResult<UnitWithModel>> {
    const where: Prisma.EquipmentUnitWhereInput = {
      ...(query.modelId ? { modelId: query.modelId } : {}),
      ...(query.status ? { status: query.status } : {}),
    };
    return paginate(
      query,
      ({ skip, take }) =>
        this.prisma.equipmentUnit.findMany({
          where,
          include: withModel,
          orderBy: [{ serialNumber: 'asc' }, { id: 'asc' }],
          skip,
          take,
        }),
      () => this.prisma.equipmentUnit.count({ where }),
    );
  }

  async create(dto: CreateUnitDto): Promise<UnitWithModel> {
    const model = await this.prisma.equipmentModel.findUnique({ where: { id: dto.modelId } });
    if (!model) throw new NotFoundException('Equipment model not found');
    try {
      return await this.prisma.equipmentUnit.create({
        data: { modelId: dto.modelId, serialNumber: dto.serialNumber },
        include: withModel,
      });
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === PRISMA_UNIQUE_VIOLATION
      ) {
        throw new ConflictException('Serial number already exists');
      }
      throw error;
    }
  }

  retire(id: string, performedById: string): Promise<UnitWithModel> {
    return this.prisma.$transaction(async (tx) => {
      // Conditional update keeps concurrent retires from both succeeding.
      const { count } = await tx.equipmentUnit.updateMany({
        where: { id, status: 'OPERATIONAL' },
        data: { status: 'RETIRED' },
      });
      if (count === 0) {
        const exists = await tx.equipmentUnit.findUnique({ where: { id }, select: { id: true } });
        if (!exists) throw new NotFoundException('Unit not found');
        throw new ConflictException('Only OPERATIONAL units can be retired');
      }
      const unit = await tx.equipmentUnit.findUniqueOrThrow({ where: { id }, include: withModel });
      await this.audit.record(tx, {
        entityType: 'EquipmentUnit',
        entityId: id,
        action: 'RETIRE',
        previousState: { status: 'OPERATIONAL' },
        newState: { status: 'RETIRED' },
        performedById,
      });
      return unit;
    });
  }

  availability(query: AvailabilityQueryDto): Promise<AvailableUnitRow[]> {
    if (parseDay(query.from, 'from') > parseDay(query.to, 'to')) {
      throw new BadRequestException('from must be on or before to');
    }
    return this.prisma.$queryRaw<AvailableUnitRow[]>(
      availableUnitsQuery(query.from, query.to, query.modelId),
    );
  }
}
