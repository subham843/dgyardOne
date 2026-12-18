import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ChequeStatus, InvoiceStatus, PaymentMode, type Prisma } from '@prisma/client';
import { hasAnyPermission, PERMISSIONS } from '@dgyard/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { SequenceService } from '../common/services/sequence.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class CollectionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequenceService: SequenceService,
    private readonly auditService: AuditService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  private async resolveBranchId(businessId: string, preferred?: string | null): Promise<string> {
    if (preferred) {
      const b = await this.prisma.branch.findFirst({ where: { id: preferred, businessId } });
      if (b) return b.id;
    }
    const def = await this.prisma.branch.findFirst({ where: { businessId, isDefault: true } });
    if (!def) throw new BadRequestException('No default branch configured');
    return def.id;
  }

  private async postPaymentJournal(
    tx: Prisma.TransactionClient,
    params: {
      businessId: string;
      paymentId: string;
      receiptNumber: string;
      date: Date;
      dealerShop: string;
      amount: number;
      isCash: boolean;
      isReversal?: boolean;
    },
  ) {
    if (params.amount <= 0) return;
    const cashOrBankCode = params.isCash ? '1001' : '1002';
    const [cashOrBankAcc, arAcc] = await Promise.all([
      tx.chartOfAccount.findUnique({
        where: { businessId_code: { businessId: params.businessId, code: cashOrBankCode } },
      }),
      tx.chartOfAccount.findUnique({
        where: { businessId_code: { businessId: params.businessId, code: '1100' } },
      }),
    ]);
    if (!cashOrBankAcc || !arAcc) return;

    const entryNumber = await this.sequenceService.nextNumber(
      tx,
      params.businessId,
      'JOURNAL_ENTRY',
      'JV-',
    );

    const lines = params.isReversal
      ? [
          { accountId: arAcc.id, debit: params.amount, credit: 0 },
          { accountId: cashOrBankAcc.id, debit: 0, credit: params.amount },
        ]
      : [
          { accountId: cashOrBankAcc.id, debit: params.amount, credit: 0 },
          { accountId: arAcc.id, debit: 0, credit: params.amount },
        ];

    await tx.journalEntry.create({
      data: {
        businessId: params.businessId,
        entryNumber,
        entryDate: params.date,
        referenceType: params.isReversal ? 'PAYMENT_REVERSAL' : 'PAYMENT',
        referenceId: params.paymentId,
        narration: `${params.isReversal ? 'Reversal of ' : ''}Receipt ${params.receiptNumber} (${params.dealerShop})`,
        lines: { create: lines },
      },
    });
  }

  private async applyAllocationsToInvoices(
    tx: Prisma.TransactionClient,
    allocations: Array<{ salesInvoiceId: string; allocatedAmount: number }>,
    direction: 1 | -1,
  ) {
    for (const alloc of allocations) {
      const inv = await tx.salesInvoice.findUnique({ where: { id: alloc.salesInvoiceId } });
      if (!inv) continue;
      const nextPaid = Math.max(
        0,
        Number((Number(inv.paidAmount) + direction * alloc.allocatedAmount).toFixed(2)),
      );
      const total = Number(inv.totalAmount);
      const nextStatus: InvoiceStatus =
        nextPaid >= total - 0.01 ? 'PAID' : nextPaid > 0 ? 'PARTIALLY_PAID' : 'POSTED';

      await tx.salesInvoice.update({
        where: { id: inv.id },
        data: { paidAmount: nextPaid, status: nextStatus },
      });
    }
  }

  async listCollections(
    user: AuthenticatedUser,
    filters?: { dealerId?: string; paymentMode?: PaymentMode; chequeStatus?: ChequeStatus },
  ) {
    const canViewAll = hasAnyPermission(user.permissions, [PERMISSIONS.COLLECTIONS_VIEW]);
    const rows = await this.prisma.payment.findMany({
      where: {
        businessId: user.businessId,
        collectedById: canViewAll ? undefined : user.memberId,
        dealerId: filters?.dealerId || undefined,
        paymentMode: filters?.paymentMode || undefined,
        ...(filters?.chequeStatus
          ? { instrument: { chequeStatus: filters.chequeStatus } }
          : {}),
      },
      include: {
        dealer: { select: { id: true, name: true, shopName: true, mobile: true } },
        collectedBy: { include: { profile: { select: { fullName: true } } } },
        instrument: true,
        allocations: {
          include: { salesInvoice: { select: { id: true, invoiceNumber: true } } },
        },
      },
      orderBy: { paymentDate: 'desc' },
      take: 200,
    });

    return rows.map((p) => ({
      ...p,
      amount: Number(p.amount),
      collectedByName: p.collectedBy.profile.fullName,
      allocations: p.allocations.map((a) => ({
        ...a,
        allocatedAmount: Number(a.allocatedAmount),
      })),
    }));
  }

  async createCollection(
    user: AuthenticatedUser,
    input: {
      dealerId: string;
      branchId?: string;
      amount: number;
      paymentMode: PaymentMode;
      paymentDate?: string;
      utrOrTxnId?: string;
      chequeNumber?: string;
      bankName?: string;
      chequeDate?: string;
      remarks?: string;
      clientRequestId?: string;
      allocations?: Array<{ salesInvoiceId: string; allocatedAmount: number }>;
    },
  ) {
    // 1. Offline duplicate prevention
    if (input.clientRequestId) {
      const existing = await this.prisma.payment.findUnique({
        where: {
          businessId_clientRequestId: {
            businessId: user.businessId,
            clientRequestId: input.clientRequestId,
          },
        },
        include: {
          dealer: { select: { id: true, name: true, shopName: true } },
          instrument: true,
          allocations: true,
        },
      });
      if (existing) {
        return { ...existing, amount: Number(existing.amount), deduplicated: true };
      }
    }

    const dealer = await this.prisma.dealer.findFirst({
      where: { id: input.dealerId, businessId: user.businessId },
    });
    if (!dealer) throw new NotFoundException('Dealer not found');

    if (input.paymentMode === 'CHEQUE' && (!input.chequeNumber?.trim() || !input.bankName?.trim())) {
      throw new BadRequestException('Cheque number and bank name are required for Cheque payments');
    }

    const allocations = input.allocations ?? [];
    const totalAllocated = allocations.reduce((s, a) => s + a.allocatedAmount, 0);
    if (totalAllocated > input.amount + 0.01) {
      throw new BadRequestException('Allocated invoice amounts cannot exceed payment amount');
    }

    const branchId = await this.resolveBranchId(user.businessId, input.branchId ?? user.branchId);
    const isCheque = input.paymentMode === 'CHEQUE';

    const payment = await this.prisma.$transaction(async (tx) => {
      for (const alloc of allocations) {
        const inv = await tx.salesInvoice.findFirst({
          where: {
            id: alloc.salesInvoiceId,
            businessId: user.businessId,
            dealerId: dealer.id,
            status: { not: 'CANCELLED' },
          },
        });
        if (!inv) {
          throw new NotFoundException(`Invoice ${alloc.salesInvoiceId} not found for this dealer`);
        }
        const balance = Number(inv.totalAmount) - Number(inv.paidAmount);
        if (alloc.allocatedAmount > balance + 0.01) {
          throw new BadRequestException(
            `Allocation exceeds unpaid balance of ${inv.invoiceNumber} (balance: ₹${balance.toFixed(2)})`,
          );
        }
      }

      const receiptNumber = await this.sequenceService.nextNumber(
        tx,
        user.businessId,
        'PAYMENT_RECEIPT',
        'RCP-',
      );
      const paymentDate = input.paymentDate ? new Date(input.paymentDate) : new Date();

      const created = await tx.payment.create({
        data: {
          businessId: user.businessId,
          branchId,
          dealerId: dealer.id,
          collectedById: user.memberId,
          receiptNumber,
          paymentDate,
          paymentMode: input.paymentMode,
          amount: input.amount,
          remarks: input.remarks?.trim() || null,
          clientRequestId: input.clientRequestId || null,
          allocations: allocations.length > 0 ? { create: allocations } : undefined,
          instrument:
            isCheque || input.utrOrTxnId
              ? {
                  create: {
                    utrOrTxnId: input.utrOrTxnId?.trim() || null,
                    chequeNumber: input.chequeNumber?.trim() || null,
                    bankName: input.bankName?.trim() || null,
                    chequeDate: input.chequeDate ? new Date(input.chequeDate) : null,
                    chequeStatus: isCheque ? 'PENDING' : 'CLEARED',
                  },
                }
              : undefined,
        },
        include: {
          dealer: { select: { id: true, name: true, shopName: true } },
          instrument: true,
          allocations: true,
        },
      });

      // Non-cheque payments settle immediately; cheques remain uncleared until clearance is confirmed
      if (!isCheque) {
        await this.applyAllocationsToInvoices(tx, allocations, 1);
        await this.postPaymentJournal(tx, {
          businessId: user.businessId,
          paymentId: created.id,
          receiptNumber: created.receiptNumber,
          date: paymentDate,
          dealerShop: dealer.shopName,
          amount: input.amount,
          isCash: input.paymentMode === 'CASH',
        });
      }

      return created;
    });

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'PAYMENT_COLLECTED',
      entityType: 'Payment',
      entityId: payment.id,
      newValues: {
        receiptNumber: payment.receiptNumber,
        mode: payment.paymentMode,
        amount: input.amount,
      },
    });

    void this.notificationsService?.notifyRoles({
      businessId: user.businessId,
      roleCodes: ['OWNER', 'ACCOUNTANT', 'SALES_MANAGER'],
      excludeMemberId: user.memberId,
      requiredAnyPermissions: [PERMISSIONS.COLLECTIONS_VIEW, PERMISSIONS.ACCOUNTING_VIEW],
      eventType: 'PAYMENT_COLLECTED',
      title: `Payment Received • ${payment.receiptNumber}`,
      body: `${dealer.shopName} paid ₹${Number(input.amount).toFixed(2)} via ${payment.paymentMode} (Collected by ${user.fullName || 'Staff'}).`,
      targetScreen: 'collections',
    });

    return { ...payment, amount: Number(payment.amount), deduplicated: false };
  }

  async updateChequeStatus(
    user: AuthenticatedUser,
    paymentId: string,
    nextStatus: 'DEPOSITED' | 'CLEARED' | 'BOUNCED',
    bounceReason?: string,
  ) {
    const payment = await this.prisma.payment.findFirst({
      where: { id: paymentId, businessId: user.businessId, paymentMode: 'CHEQUE' },
      include: { dealer: true, instrument: true, allocations: true },
    });
    if (!payment || !payment.instrument) {
      throw new NotFoundException('Cheque payment not found');
    }
    if (payment.status === 'REVERSED') {
      throw new BadRequestException('Cannot update cheque status for a reversed payment');
    }
    const prevStatus = payment.instrument.chequeStatus;
    if (prevStatus === 'CLEARED' || prevStatus === 'BOUNCED') {
      throw new BadRequestException(`Cheque is already finalized as ${prevStatus}`);
    }

    const updated = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      const inst = await tx.paymentInstrument.update({
        where: { id: payment.instrument!.id },
        data: {
          chequeStatus: nextStatus,
          clearedAt: nextStatus === 'CLEARED' ? now : undefined,
          bouncedAt: nextStatus === 'BOUNCED' ? now : undefined,
          bounceReason: nextStatus === 'BOUNCED' ? bounceReason?.trim() || 'Cheque bounced' : undefined,
        },
      });

      if (nextStatus === 'CLEARED') {
        await this.applyAllocationsToInvoices(
          tx,
          payment.allocations.map((a) => ({
            salesInvoiceId: a.salesInvoiceId,
            allocatedAmount: Number(a.allocatedAmount),
          })),
          1,
        );
        await this.postPaymentJournal(tx, {
          businessId: user.businessId,
          paymentId: payment.id,
          receiptNumber: payment.receiptNumber,
          date: now,
          dealerShop: payment.dealer.shopName,
          amount: Number(payment.amount),
          isCash: false,
        });
      }

      return inst;
    });

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: `CHEQUE_${nextStatus}`,
      entityType: 'PaymentInstrument',
      entityId: updated.id,
      oldValues: { chequeStatus: prevStatus },
      newValues: { chequeStatus: nextStatus, bounceReason },
    });

    return updated;
  }

  async reversePayment(user: AuthenticatedUser, paymentId: string, reason: string) {
    if (!user.permissions.includes(PERMISSIONS.COLLECTIONS_REVERSE)) {
      throw new ForbiddenException('Missing permission to reverse payments');
    }

    const payment = await this.prisma.payment.findFirst({
      where: { id: paymentId, businessId: user.businessId },
      include: { dealer: true, instrument: true, allocations: true },
    });
    if (!payment) throw new NotFoundException('Payment not found');
    if (payment.status === 'REVERSED') {
      throw new BadRequestException('Payment is already reversed');
    }

    const wasSettled =
      payment.paymentMode !== 'CHEQUE' || payment.instrument?.chequeStatus === 'CLEARED';

    const reversed = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: 'REVERSED',
          remarks: `${payment.remarks ? `${payment.remarks} | ` : ''}REVERSED: ${reason.trim()}`,
        },
      });

      if (wasSettled) {
        await this.applyAllocationsToInvoices(
          tx,
          payment.allocations.map((a) => ({
            salesInvoiceId: a.salesInvoiceId,
            allocatedAmount: Number(a.allocatedAmount),
          })),
          -1,
        );
        await this.postPaymentJournal(tx, {
          businessId: user.businessId,
          paymentId: payment.id,
          receiptNumber: payment.receiptNumber,
          date: new Date(),
          dealerShop: payment.dealer.shopName,
          amount: Number(payment.amount),
          isCash: payment.paymentMode === 'CASH',
          isReversal: true,
        });
      }

      return updated;
    });

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'PAYMENT_REVERSED',
      entityType: 'Payment',
      entityId: payment.id,
      oldValues: { status: 'POSTED', amount: Number(payment.amount) },
      newValues: { status: 'REVERSED', reason },
    });

    return reversed;
  }
}
