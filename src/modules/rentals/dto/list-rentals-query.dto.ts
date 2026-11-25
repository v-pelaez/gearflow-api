import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsISO8601, IsOptional, IsUUID, Matches } from 'class-validator';
import { PaginationQueryDto } from '../../../common/pagination';
import { OrderSource, RentalOrderStatus } from '../../../generated/prisma/enums';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export class ListRentalsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: RentalOrderStatus })
  @IsOptional()
  @IsEnum(RentalOrderStatus)
  status?: RentalOrderStatus;

  @ApiPropertyOptional({ enum: OrderSource })
  @IsOptional()
  @IsEnum(OrderSource)
  source?: OrderSource;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  clientId?: string;

  @ApiPropertyOptional({
    example: '2026-03-01',
    description: 'Only orders that overlap the window starting on this day (inclusive)',
  })
  @IsOptional()
  @Matches(DATE_ONLY)
  @IsISO8601({ strict: true })
  from?: string;

  @ApiPropertyOptional({
    example: '2026-03-31',
    description: 'Only orders that overlap the window ending on this day (inclusive)',
  })
  @IsOptional()
  @Matches(DATE_ONLY)
  @IsISO8601({ strict: true })
  to?: string;
}
