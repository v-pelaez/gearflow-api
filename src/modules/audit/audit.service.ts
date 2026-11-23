import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';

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
}
