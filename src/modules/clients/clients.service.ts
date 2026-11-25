import { Injectable } from '@nestjs/common';
import { paginate, type PaginatedResult } from '../../common/pagination';
import type { ClientWhereInput } from '../../generated/prisma/models';
import { PrismaService } from '../../prisma/prisma.service';
import { ClientResponseDto } from './dto/client-response.dto';
import { CreateClientDto } from './dto/create-client.dto';
import { ListClientsQueryDto } from './dto/list-clients-query.dto';
import { UpdateClientDto } from './dto/update-client.dto';

@Injectable()
export class ClientsService {
  constructor(private readonly prisma: PrismaService) {}

  list(query: ListClientsQueryDto): Promise<PaginatedResult<ClientResponseDto>> {
    const where: ClientWhereInput =
      query.isActive === undefined ? {} : { isActive: query.isActive };
    return paginate(
      query,
      ({ skip, take }) =>
        this.prisma.client.findMany({
          where,
          skip,
          take,
          orderBy: [{ companyName: 'asc' }, { id: 'asc' }],
        }),
      () => this.prisma.client.count({ where }),
    );
  }

  // A duplicate taxId surfaces as a Prisma P2002, which the global filter maps to 409.
  create(dto: CreateClientDto): Promise<ClientResponseDto> {
    return this.prisma.client.create({ data: dto });
  }

  // An unknown id raises P2025, which the global filter maps to 404.
  update(id: string, dto: UpdateClientDto): Promise<ClientResponseDto> {
    return this.prisma.client.update({ where: { id }, data: dto });
  }
}
