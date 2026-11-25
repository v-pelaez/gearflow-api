import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMinSize,
  IsArray,
  IsISO8601,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';
import { RentalItemRequestDto } from '../../rentals/dto/create-rental.dto';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_ONLY_MESSAGE = 'must be a valid date in YYYY-MM-DD format';

export class CreateWebOrderDto {
  @ApiProperty({
    example: 'B12345678',
    description: 'Tax ID of an active client (surrounding spaces are ignored)',
  })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @IsNotEmpty()
  taxId!: string;

  @ApiProperty({ example: '2026-03-01', description: 'First rental day (inclusive)' })
  @Matches(DATE_ONLY, { message: DATE_ONLY_MESSAGE })
  @IsISO8601({ strict: true }, { message: DATE_ONLY_MESSAGE })
  startDate!: string;

  @ApiProperty({ example: '2026-03-03', description: 'Last rental day (inclusive)' })
  @Matches(DATE_ONLY, { message: DATE_ONLY_MESSAGE })
  @IsISO8601({ strict: true }, { message: DATE_ONLY_MESSAGE })
  endDate!: string;

  @ApiProperty({
    type: () => [RentalItemRequestDto],
    example: [{ modelId: '3f2b8c1e-5d4a-4e6b-9a7c-1b2d3e4f5a6b', quantity: 2 }],
  })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => RentalItemRequestDto)
  items!: RentalItemRequestDto[];

  @ApiPropertyOptional({ maxLength: 1000, example: 'Deliver to the loading dock' })
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}
