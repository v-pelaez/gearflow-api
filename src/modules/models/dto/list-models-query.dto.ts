import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../../../common/pagination';

export class ListModelsQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Exact category match' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  category?: string;

  @ApiPropertyOptional({ description: 'Case-insensitive substring match on name or sku' })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  search?: string;
}
