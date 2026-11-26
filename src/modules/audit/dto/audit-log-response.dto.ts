import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';

export class AuditLogDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  entityType!: string;
  entityId!: string;
  action!: string;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true, nullable: true })
  previousState!: unknown;
  @ApiPropertyOptional({ type: 'object', additionalProperties: true, nullable: true })
  newState!: unknown;
  @ApiPropertyOptional({ format: 'uuid', nullable: true }) performedById!: string | null;
  @ApiProperty({ type: 'object', additionalProperties: true }) metadata!: unknown;
  createdAt!: Date;
}

// Not exported, so the plugin metadata cannot reference it: the decorators stay explicit.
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
