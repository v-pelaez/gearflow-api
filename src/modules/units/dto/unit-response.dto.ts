import { ApiProperty } from '@nestjs/swagger';
import { UnitStatus } from '../../../generated/prisma/enums';

export class ModelSummaryDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() sku!: string;
  @ApiProperty() name!: string;
  @ApiProperty() category!: string;
  @ApiProperty() maintenanceDays!: number;
}

export class UnitDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) modelId!: string;
  @ApiProperty() serialNumber!: string;
  @ApiProperty({ enum: UnitStatus, enumName: 'UnitStatus' }) status!: UnitStatus;
  @ApiProperty() createdAt!: Date;
  @ApiProperty() updatedAt!: Date;
  @ApiProperty({ type: ModelSummaryDto }) model!: ModelSummaryDto;
}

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
  @ApiProperty() serialNumber!: string;
  @ApiProperty({ enum: UnitStatus, enumName: 'UnitStatus' }) status!: UnitStatus;
  @ApiProperty() maintenanceDays!: number;
}
