import { Injectable } from '@nestjs/common';
import { paginate, type PaginatedResult } from '../../common/pagination';
import type { EquipmentModelWhereInput } from '../../generated/prisma/models';
import { PrismaService } from '../../prisma/prisma.service';
import { CreateModelDto } from './dto/create-model.dto';
import { ListModelsQueryDto } from './dto/list-models-query.dto';
import { ModelResponseDto } from './dto/model-response.dto';

@Injectable()
export class ModelsService {
  constructor(private readonly prisma: PrismaService) {}

  list(query: ListModelsQueryDto): Promise<PaginatedResult<ModelResponseDto>> {
    const where: EquipmentModelWhereInput = {
      ...(query.category ? { category: query.category } : {}),
      ...(query.search
        ? {
            OR: [
              { name: { contains: query.search, mode: 'insensitive' } },
              { sku: { contains: query.search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };
    return paginate(
      query,
      ({ skip, take }) =>
        this.prisma.equipmentModel.findMany({
          where,
          skip,
          take,
          // id is the tie-breaker so pages stay stable when names repeat.
          orderBy: [{ name: 'asc' }, { id: 'asc' }],
        }),
      () => this.prisma.equipmentModel.count({ where }),
    );
  }

  // A duplicate sku surfaces as a Prisma P2002, which the global filter maps to 409.
  create(dto: CreateModelDto): Promise<ModelResponseDto> {
    return this.prisma.equipmentModel.create({ data: dto });
  }
}
