import { ApiProperty } from '@nestjs/swagger';

export class ModelResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  sku!: string;

  name!: string;

  category!: string;

  maintenanceDays!: number;

  createdAt!: Date;

  updatedAt!: Date;
}

export class PaginationMetaDto {
  total!: number;

  page!: number;

  limit!: number;

  totalPages!: number;
}

export class PaginatedModelsDto {
  @ApiProperty({ type: [ModelResponseDto] })
  data!: ModelResponseDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;
}
