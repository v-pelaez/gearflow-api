import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsNotEmpty, IsString, Min } from 'class-validator';

export class CreateModelDto {
  @ApiProperty({ example: 'DRL-001', description: 'Unique stock keeping unit' })
  @IsString()
  @IsNotEmpty()
  sku!: string;

  @ApiProperty({ example: 'Hammer drill 18V' })
  @IsString()
  @IsNotEmpty()
  name!: string;

  @ApiProperty({ example: 'drills' })
  @IsString()
  @IsNotEmpty()
  category!: string;

  @ApiProperty({ minimum: 0, description: 'Days a unit is blocked for maintenance after a return' })
  @IsInt()
  @Min(0)
  maintenanceDays!: number;
}
