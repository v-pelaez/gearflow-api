import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MinLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/pagination';

export class ListAuditLogsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ example: 'RentalOrder' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  entityType?: string;

  @ApiPropertyOptional({ description: 'Id of the audited entity' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  entityId?: string;
}
