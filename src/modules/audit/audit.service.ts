import { Injectable } from '@nestjs/common';
import { paginate } from '../../common/pagination';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import type { ListAuditLogsQueryDto } from './dto/list-audit-logs-query.dto';

export interface AuditRecordInput {
  entityType: string;
  entityId: string;
  action: string;
  previousState?: Prisma.InputJsonValue | null;
  newState?: Prisma.InputJsonValue | null;
  performedById?: string | null;
  metadata?: Prisma.InputJsonObject;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Writes through the caller's transaction client, never its own connection, so the audit
   * row commits or rolls back together with the change it describes.
   */
  async record(tx: Prisma.TransactionClient, input: AuditRecordInput): Promise<void> {
    await tx.auditLog.create({
      data: {
        entityType: input.entityType,
        entityId: input.entityId,
        action: input.action,
        previousState: input.previousState ?? Prisma.DbNull,
        newState: input.newState ?? Prisma.DbNull,
        performedById: input.performedById ?? null,
        metadata: input.metadata ?? {},
      },
    });
  }

  list(query: ListAuditLogsQueryDto) {
    const where: Prisma.AuditLogWhereInput = {
      ...(query.entityType && { entityType: query.entityType }),
      ...(query.entityId && { entityId: query.entityId }),
    };
    return paginate(
      query,
      ({ skip, take }) =>
        this.prisma.auditLog.findMany({
          where,
          skip,
          take,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        }),
      () => this.prisma.auditLog.count({ where }),
    );
  }
}
