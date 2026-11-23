import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class CreateUnitDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  modelId!: string;

  @ApiProperty({ example: 'DRL-0001', description: 'Unique across all units' })
  @IsString()
  @MinLength(1)
  @MaxLength(100)
  serialNumber!: string;
}
