import { ApiProperty } from '@nestjs/swagger';
import { PaginationMetaDto } from '../../models/dto/model-response.dto';

export class ClientResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  companyName!: string;

  taxId!: string;

  contactEmail!: string;

  isActive!: boolean;

  createdAt!: Date;

  updatedAt!: Date;
}

export class PaginatedClientsDto {
  @ApiProperty({ type: [ClientResponseDto] })
  data!: ClientResponseDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;
}
