import { ApiProperty } from '@nestjs/swagger';
import { IsUUID } from 'class-validator';

export class SwapUnitDto {
  @ApiProperty({
    format: 'uuid',
    description: 'Replacement unit; must be OPERATIONAL and of the same equipment model',
  })
  @IsUUID()
  unitId!: string;
}
