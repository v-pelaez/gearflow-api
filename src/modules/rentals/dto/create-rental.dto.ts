import { ApiProperty } from '@nestjs/swagger';
import { ArrayMinSize, ArrayUnique, IsArray, IsISO8601, IsUUID, Matches } from 'class-validator';

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const DATE_ONLY_MESSAGE = 'must be a valid date in YYYY-MM-DD format';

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
    type: [String],
    format: 'uuid',
    description: 'Unique equipment unit ids; none may be RETIRED',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  unitIds!: string[];
}
