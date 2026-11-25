import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsUUID } from 'class-validator';
import { PaginationQueryDto } from '../../../common/pagination';
import { UnitStatus } from '../../../generated/prisma/enums';

export class ListUnitsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  modelId?: string;

  @ApiPropertyOptional({ enum: UnitStatus, enumName: 'UnitStatus' })
  @IsOptional()
  @IsEnum(UnitStatus)
  status?: UnitStatus;
}
