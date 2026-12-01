import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';

export interface RecordAuditParams {
  businessId: string;
  memberId?: string;
  action: string;
  entityType: string;
  entityId: string;
  oldValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  ipAddress?: string;
}

@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async record(params: RecordAuditParams): Promise<void> {
    await this.prisma.auditLog.create({
      data: {
        businessId: params.businessId,
        memberId: params.memberId ?? null,
        action: params.action,
        entityType: params.entityType,
        entityId: params.entityId,
        oldValues: (params.oldValues ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        newValues: (params.newValues ?? Prisma.JsonNull) as Prisma.InputJsonValue,
        ipAddress: params.ipAddress ?? null,
      },
    });
  }

  async listLogs(
    businessId: string,
    filters?: { action?: string; entityType?: string; limit?: number },
  ) {
    const take = Math.min(200, Math.max(10, filters?.limit || 100));
    const rows = await this.prisma.auditLog.findMany({
      where: {
        businessId,
        action: filters?.action ? { contains: filters.action, mode: 'insensitive' } : undefined,
        entityType: filters?.entityType || undefined,
      },
      include: {
        member: {
          include: {
            profile: { select: { fullName: true, mobile: true } },
            role: { select: { code: true, name: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take,
    });

    return rows.map((r) => ({
      id: r.id,
      action: r.action,
      entityType: r.entityType,
      entityId: r.entityId,
      oldValues: r.oldValues,
      newValues: r.newValues,
      ipAddress: r.ipAddress,
      createdAt: r.createdAt,
      actorName: r.member?.profile.fullName ?? 'System',
      actorRole: r.member?.role.name ?? null,
    }));
  }
}
