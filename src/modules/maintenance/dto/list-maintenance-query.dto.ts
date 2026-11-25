import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional } from 'class-validator';
import { PaginationQueryDto } from '../../../common/pagination';
import { MaintenanceStatus } from '../../../generated/prisma/enums';

export class ListMaintenanceQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: MaintenanceStatus, enumName: 'MaintenanceStatus' })
  @IsOptional()
  @IsEnum(MaintenanceStatus)
  status?: MaintenanceStatus;
}
