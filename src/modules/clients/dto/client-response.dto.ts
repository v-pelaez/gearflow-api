import { ApiProperty } from '@nestjs/swagger';
import { PaginationMetaDto } from '../../models/dto/model-response.dto';

export class ClientResponseDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  companyName!: string;

  @ApiProperty()
  taxId!: string;

  @ApiProperty()
  contactEmail!: string;

  @ApiProperty()
  isActive!: boolean;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}

export class PaginatedClientsDto {
  @ApiProperty({ type: [ClientResponseDto] })
  data!: ClientResponseDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;
}
