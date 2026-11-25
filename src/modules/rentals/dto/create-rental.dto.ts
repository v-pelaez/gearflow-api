import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsInt,
  IsISO8601,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_ONLY_MESSAGE = 'must be a valid date in YYYY-MM-DD format';

export class RentalItemRequestDto {
  @ApiProperty({ format: 'uuid', description: 'Equipment model to rent' })
  @IsUUID()
  modelId!: string;

  @ApiProperty({ minimum: 1, maximum: 20, example: 2 })
  @IsInt()
  @Min(1)
  @Max(20)
  quantity!: number;
}

export class CreateRentalDto {
  @ApiProperty({ format: 'uuid', description: 'Must reference an active client' })
  @IsUUID()
  clientId!: string;

  @ApiProperty({ example: '2026-03-01', description: 'First rental day (inclusive)' })
  @Matches(DATE_ONLY, { message: DATE_ONLY_MESSAGE })
  @IsISO8601({ strict: true }, { message: DATE_ONLY_MESSAGE })
  startDate!: string;

  @ApiProperty({
    example: '2026-03-03',
    description: 'Last rental day (inclusive); must not precede startDate',
  })
  @Matches(DATE_ONLY, { message: DATE_ONLY_MESSAGE })
  @IsISO8601({ strict: true }, { message: DATE_ONLY_MESSAGE })
  endDate!: string;

  @ApiProperty({
    type: () => [RentalItemRequestDto],
    description:
      'Equipment models and quantities; one line per model. Units are allocated by the API (best fit)',
    example: [{ modelId: '3f2b8c1e-5d4a-4e6b-9a7c-1b2d3e4f5a6b', quantity: 2 }],
  })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => RentalItemRequestDto)
  items!: RentalItemRequestDto[];
}
