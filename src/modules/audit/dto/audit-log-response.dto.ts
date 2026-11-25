import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class AuditLogDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() entityType!: string;
  @ApiProperty() entityId!: string;
  @ApiProperty() action!: string;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true, nullable: true })
  previousState!: unknown;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true, nullable: true })
  newState!: unknown;
  @ApiPropertyOptional({ format: 'uuid', nullable: true }) performedById!: string | null;
  @ApiProperty({ type: 'object', additionalProperties: true }) metadata!: unknown;
  @ApiProperty() createdAt!: Date;
}

class PageMetaDto {
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() limit!: number;
  @ApiProperty() totalPages!: number;
}

export class AuditLogPageDto {
  @ApiProperty({ type: [AuditLogDto] }) data!: AuditLogDto[];
  @ApiProperty({ type: PageMetaDto }) meta!: PageMetaDto;
}
