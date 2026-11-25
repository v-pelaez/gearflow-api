import { ApiProperty } from '@nestjs/swagger';
import { IsIn, IsString, MaxLength, MinLength } from 'class-validator';

export const COMPLETION_UNIT_STATUSES = ['OPERATIONAL', 'RETIRED'] as const;
export type CompletionUnitStatus = (typeof COMPLETION_UNIT_STATUSES)[number];

export class CompleteMaintenanceDto {
  @ApiProperty({ enum: COMPLETION_UNIT_STATUSES, description: 'Status the unit ends up in' })
  @IsIn(COMPLETION_UNIT_STATUSES)
  resultingUnitStatus!: CompletionUnitStatus;

  @ApiProperty({ minLength: 1, maxLength: 2000, description: 'What was done / found' })
  @IsString()
  @MinLength(1)
  @MaxLength(2000)
  notes!: string;
}
