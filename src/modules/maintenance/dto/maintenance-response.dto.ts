import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { MaintenanceStatus, UnitStatus } from '../../../generated/prisma/enums';
import { ModelSummaryDto } from '../../units/dto/unit-response.dto';

export class MaintenanceUnitDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  serialNumber!: string;
  @ApiProperty({ enum: UnitStatus, enumName: 'UnitStatus' }) status!: UnitStatus;
  @ApiProperty({ type: ModelSummaryDto }) model!: ModelSummaryDto;
}

export class MaintenanceLogDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) equipmentUnitId!: string;
  @ApiPropertyOptional({ format: 'uuid', nullable: true }) rentalOrderId!: string | null;
  @ApiProperty({ enum: MaintenanceStatus, enumName: 'MaintenanceStatus' })
  status!: MaintenanceStatus;
  @ApiProperty({ example: '2026-03-01' }) startedAt!: string;
  @ApiProperty({ example: '2026-03-04' }) expectedEndAt!: string;
  @ApiPropertyOptional({ nullable: true }) completedAt!: Date | null;
  @ApiPropertyOptional({ format: 'uuid', nullable: true }) performedById!: string | null;
  @ApiPropertyOptional({ nullable: true }) notes!: string | null;
  @ApiProperty({ type: MaintenanceUnitDto }) equipmentUnit!: MaintenanceUnitDto;
}

// Not exported, so the plugin metadata cannot reference it: the decorators stay explicit.
class PageMetaDto {
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() limit!: number;
  @ApiProperty() totalPages!: number;
}

export class MaintenancePageDto {
  @ApiProperty({ type: [MaintenanceLogDto] }) data!: MaintenanceLogDto[];
  @ApiProperty({ type: PageMetaDto }) meta!: PageMetaDto;
}
