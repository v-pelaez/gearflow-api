import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsEnum, IsUUID, ValidateNested } from 'class-validator';
import { ReturnCondition } from '../../../generated/prisma/enums';

export class ReturnItemDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  unitId!: string;

  @ApiProperty({ enum: ReturnCondition })
  @IsEnum(ReturnCondition)
  returnCondition!: ReturnCondition;
}

export class ReturnRentalDto {
  @ApiProperty({
    type: [ReturnItemDto],
    description:
      'Exactly one entry per unit of the order; missing, extra or duplicate units give 400',
  })
  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => ReturnItemDto)
  items!: ReturnItemDto[];
}
