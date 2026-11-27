import { ApiProperty } from '@nestjs/swagger';
import { UnitStatus } from '../../../generated/prisma/enums';

export class ModelSummaryDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  sku!: string;
  name!: string;
  category!: string;
  maintenanceDays!: number;
}

export class UnitDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) modelId!: string;
  serialNumber!: string;
  @ApiProperty({ enum: UnitStatus, enumName: 'UnitStatus' }) status!: UnitStatus;
  createdAt!: Date;
  updatedAt!: Date;
  @ApiProperty({ type: ModelSummaryDto }) model!: ModelSummaryDto;
}

// Not exported, so the plugin metadata cannot reference it: the decorators stay explicit.
class PageMetaDto {
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() limit!: number;
  @ApiProperty() totalPages!: number;
}

export class UnitPageDto {
  @ApiProperty({ type: [UnitDto] }) data!: UnitDto[];
  @ApiProperty({ type: PageMetaDto }) meta!: PageMetaDto;
}

export class AvailableUnitDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) modelId!: string;
  serialNumber!: string;
  @ApiProperty({ enum: UnitStatus, enumName: 'UnitStatus' }) status!: UnitStatus;
  maintenanceDays!: number;
}
