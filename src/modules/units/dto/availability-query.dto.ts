import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID, Matches } from 'class-validator';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

export class AvailabilityQueryDto {
  @ApiProperty({ example: '2026-12-01', description: 'First day of the range (inclusive)' })
  @Matches(DATE_ONLY, { message: 'from must be a date in YYYY-MM-DD format' })
  from!: string;

  @ApiProperty({ example: '2026-12-05', description: 'Last day of the range (inclusive)' })
  @Matches(DATE_ONLY, { message: 'to must be a date in YYYY-MM-DD format' })
  to!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  modelId?: string;
}
