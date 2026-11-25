import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OrderSource, RentalOrderStatus, UnitStatus } from '../../../generated/prisma/enums';

export class RentalClientDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() companyName!: string;
  @ApiProperty() isActive!: boolean;
}

export class RentalUnitDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() serialNumber!: string;
  @ApiProperty({ enum: UnitStatus }) status!: UnitStatus;
}

export class RentalItemDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) equipmentUnitId!: string;
  @ApiProperty({ example: '2026-03-01' }) blockedFrom!: string;
  @ApiProperty({ example: '2026-03-06', description: 'Exclusive upper bound' })
  blockedUntil!: string;
  @ApiProperty({ description: 'True only while the order holds the unit (CONFIRMED onwards)' })
  isActive!: boolean;
  @ApiProperty({ type: RentalUnitDto }) equipmentUnit!: RentalUnitDto;
}

export class RentalOrderDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) clientId!: string;
  @ApiProperty({ example: '2026-03-01' }) startDate!: string;
  @ApiProperty({ example: '2026-03-03' }) endDate!: string;
  @ApiProperty({ enum: RentalOrderStatus }) status!: RentalOrderStatus;
  @ApiProperty({ enum: OrderSource }) source!: OrderSource;
  @ApiProperty({ format: 'uuid' }) createdById!: string;
  @ApiPropertyOptional({ nullable: true }) notes!: string | null;
  @ApiProperty() createdAt!: Date;
  @ApiProperty() updatedAt!: Date;
}

export class RentalOrderDetailDto extends RentalOrderDto {
  @ApiProperty({ type: RentalClientDto }) client!: RentalClientDto;
  @ApiProperty({ type: [RentalItemDto] }) items!: RentalItemDto[];
}

export class PaginatedRentalsDto {
  @ApiProperty({ type: [RentalOrderDto] }) data!: RentalOrderDto[];
  @ApiProperty({
    example: { total: 1, page: 1, limit: 20, totalPages: 1 },
  })
  meta!: { total: number; page: number; limit: number; totalPages: number };
}
