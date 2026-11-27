import { IsNotEmpty, IsOptional, IsString } from 'class-validator';
import { PaginationQueryDto } from '../../../common/pagination';

export class ListModelsQueryDto extends PaginationQueryDto {
  /** Exact category match */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  category?: string;

  /** Case-insensitive substring match on name or sku */
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  search?: string;
}
