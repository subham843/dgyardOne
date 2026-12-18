import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PaymentMode, type Prisma } from '@prisma/client';
import { hasAnyPermission, PERMISSIONS } from '@dgyard/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { SequenceService } from '../common/services/sequence.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class ExpensesService {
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

  private async postExpenseJournal(
    tx: Prisma.TransactionClient,
    params: {
      businessId: string;
      entryDate: Date;
      referenceType: string;
      referenceId: string;
      narration: string;
      amount: number;
      isCash: boolean;
      costCentreId?: string;
    },
  ) {
    const cashOrBankCode = params.isCash ? '1001' : '1002';
    const [expAcc, cashOrBankAcc] = await Promise.all([
      tx.chartOfAccount.findUnique({
        where: { businessId_code: { businessId: params.businessId, code: '5100' } },
      }),
      tx.chartOfAccount.findUnique({
        where: { businessId_code: { businessId: params.businessId, code: cashOrBankCode } },
      }),
    ]);
    if (!expAcc || !cashOrBankAcc || params.amount <= 0) return;

    const entryNumber = await this.sequenceService.nextNumber(
      tx,
      params.businessId,
      'JOURNAL_ENTRY',
      'JV-',
    );

    await tx.journalEntry.create({
      data: {
        businessId: params.businessId,
        entryNumber,
        entryDate: params.entryDate,
        referenceType: params.referenceType,
        referenceId: params.referenceId,
        narration: params.narration,
        costCentreId: params.costCentreId || undefined,
        lines: {
          create: [
            { accountId: expAcc.id, debit: params.amount, credit: 0 },
            { accountId: cashOrBankAcc.id, debit: 0, credit: params.amount },
          ],
        },
      },
    });
  }

  async listExpenses(
    businessId: string,
    filters?: { from?: string; to?: string; category?: string },
  ) {
    const expenseDate: Prisma.DateTimeFilter | undefined =
      filters?.from || filters?.to
        ? {
            gte: filters.from ? new Date(`${filters.from}T00:00:00.000`) : undefined,
            lte: filters.to ? new Date(`${filters.to}T23:59:59.999`) : undefined,
          }
        : undefined;

    const rows = await this.prisma.expense.findMany({
      where: {
        businessId,
        expenseDate,
        category: filters?.category ? { equals: filters.category, mode: 'insensitive' } : undefined,
      },
      include: {
        branch: { select: { id: true, name: true, code: true } },
        costCentre: { select: { id: true, code: true, name: true } },
      },
      orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }],
      take: 250,
    });

    const mapped = rows.map((r) => ({
      ...r,
      amount: Number(r.amount),
      taxPercent: Number(r.taxPercent),
      taxAmount: Number(r.taxAmount),
    }));
    const totalAmount = Number(mapped.reduce((s, r) => s + r.amount, 0).toFixed(2));
    const totalTaxAmount = Number(mapped.reduce((s, r) => s + r.taxAmount, 0).toFixed(2));
    return { totalAmount, totalTaxAmount, expenses: mapped };
  }

  async createExpense(
    user: AuthenticatedUser,
    input: {
      branchId?: string;
      expenseDate: string;
      category: string;
      vendorName?: string;
      billNumber?: string;
      taxPercent?: number;
      taxAmount?: number;
      amount: number;
      paymentMode: PaymentMode;
      remarks?: string;
      receiptUrl?: string;
      costCentreId?: string;
    },
  ) {
    const branchId = await this.resolveBranchId(user.businessId, input.branchId ?? user.branchId);
    let costCentreId: string | null = null;
    if (input.costCentreId) {
      const cc = await this.prisma.costCentre.findFirst({
        where: { id: input.costCentreId, businessId: user.businessId, isActive: true },
        select: { id: true },
      });
      if (!cc) throw new NotFoundException('Active cost centre not found');
      costCentreId = cc.id;
    }
    const expenseDate = new Date(input.expenseDate);
    const taxPct = Number(input.taxPercent ?? 0);
    const computedTax =
      typeof input.taxAmount === 'number'
        ? Number(input.taxAmount.toFixed(2))
        : taxPct > 0
          ? Number(((input.amount * taxPct) / (100 + taxPct)).toFixed(2))
          : 0;

    const created = await this.prisma.$transaction(
      async (tx) => {
        const exp = await tx.expense.create({
          data: {
            businessId: user.businessId,
            branchId,
            expenseDate,
            category: input.category.trim(),
            vendorName: input.vendorName?.trim() || null,
            billNumber: input.billNumber?.trim() || null,
            taxPercent: taxPct,
            taxAmount: computedTax,
            amount: Number(input.amount.toFixed(2)),
            paymentMode: input.paymentMode,
            remarks: input.remarks?.trim() || null,
            receiptUrl: input.receiptUrl?.trim() || null,
            costCentreId,
          },
          include: {
            branch: { select: { id: true, name: true } },
            costCentre: { select: { id: true, code: true, name: true } },
          },
        });

        await this.postExpenseJournal(tx, {
          businessId: user.businessId,
          entryDate: expenseDate,
          referenceType: 'EXPENSE',
          referenceId: exp.id,
          narration: `Expense: ${exp.category}${exp.remarks ? ` (${exp.remarks})` : ''}`,
          amount: Number(exp.amount),
          isCash: input.paymentMode === 'CASH',
          costCentreId: costCentreId || undefined,
        });

        return exp;
      },
      { timeout: 20000, maxWait: 10000 },
    );

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'EXPENSE_CREATED',
      entityType: 'Expense',
      entityId: created.id,
      newValues: { category: created.category, amount: Number(created.amount) },
    });

    void this.notificationsService?.notifyRoles({
      businessId: user.businessId,
      roleCodes: ['OWNER', 'ACCOUNTANT'],
      excludeMemberId: user.memberId,
      requiredAnyPermissions: [
        PERMISSIONS.EXPENSES_VIEW,
        PERMISSIONS.EXPENSES_MANAGE,
        PERMISSIONS.ACCOUNTING_VIEW,
      ],
      eventType: 'EXPENSE_CREATED',
      title: `New Expense • ₹${Number(created.amount).toFixed(2)}`,
      body: `${user.fullName || 'Staff'} recorded ${created.category} (₹${Number(created.amount).toFixed(2)} via ${created.paymentMode}).`,
      targetScreen: 'notifications',
    });

    return {
      ...created,
      amount: Number(created.amount),
      taxPercent: Number(created.taxPercent),
      taxAmount: Number(created.taxAmount),
    };
  }

  async listStaffExpenses(user: AuthenticatedUser) {
    const canViewAll = hasAnyPermission(user.permissions, [
      PERMISSIONS.EXPENSES_MANAGE,
      PERMISSIONS.EXPENSES_VIEW,
    ]);
    const rows = await this.prisma.staffExpense.findMany({
      where: {
        businessId: user.businessId,
        ...(canViewAll ? {} : { memberId: user.memberId }),
      },
      include: {
        member: { include: { profile: { select: { fullName: true, mobile: true } } } },
      },
      orderBy: [{ expenseDate: 'desc' }, { createdAt: 'desc' }],
      take: 200,
    });
    return rows.map((r) => ({
      ...r,
      amount: Number(r.amount),
      staffName: r.member.profile.fullName,
      staffMobile: r.member.profile.mobile,
    }));
  }

  async createStaffExpense(
    user: AuthenticatedUser,
    input: { expenseDate: string; category: string; amount: number; description?: string },
  ) {
    const created = await this.prisma.staffExpense.create({
      data: {
        businessId: user.businessId,
        memberId: user.memberId,
        expenseDate: new Date(input.expenseDate),
        category: input.category.trim(),
        amount: Number(input.amount.toFixed(2)),
        description: input.description?.trim() || null,
        status: 'PENDING',
      },
    });

    void this.notificationsService?.notifyRoles({
      businessId: user.businessId,
      roleCodes: ['OWNER', 'ACCOUNTANT'],
      excludeMemberId: user.memberId,
      requiredAnyPermissions: [PERMISSIONS.EXPENSES_MANAGE, PERMISSIONS.EXPENSES_VIEW],
      eventType: 'STAFF_EXPENSE_CLAIM',
      title: `Staff Expense Claim • ₹${Number(created.amount).toFixed(2)}`,
      body: `${user.fullName || 'Staff'} claimed ${created.category} (₹${Number(created.amount).toFixed(2)}).`,
      targetScreen: 'notifications',
    });

    return {
      ...created,
      amount: Number(created.amount),
    };
  }

  async updateStaffExpenseStatus(
    user: AuthenticatedUser,
    id: string,
    status: 'APPROVED' | 'REJECTED' | 'PAID',
  ) {
    if (!user.permissions.includes(PERMISSIONS.EXPENSES_MANAGE)) {
      throw new ForbiddenException('Missing permission to approve/pay staff expenses');
    }

    const existing = await this.prisma.staffExpense.findFirst({
      where: { id, businessId: user.businessId },
      include: { member: { include: { profile: { select: { fullName: true } } } } },
    });
    if (!existing) throw new NotFoundException('Staff expense claim not found');
    if (existing.status === 'PAID') {
      throw new BadRequestException('Paid expense claim cannot be modified');
    }

    const updated = await this.prisma.$transaction(
      async (tx) => {
        const row = await tx.staffExpense.update({
          where: { id },
          data: { status },
        });
        if (status === 'PAID') {
          await this.postExpenseJournal(tx, {
            businessId: user.businessId,
            entryDate: existing.expenseDate,
            referenceType: 'STAFF_EXPENSE',
            referenceId: existing.id,
            narration: `Staff Expense (${existing.member.profile.fullName} - ${existing.category})`,
            amount: Number(existing.amount),
            isCash: true,
          });
        }
        return row;
      },
      { timeout: 20000, maxWait: 10000 },
    );

    void this.notificationsService?.notifySafe({
      businessId: user.businessId,
      memberId: existing.memberId,
      eventType: 'STAFF_EXPENSE_STATUS',
      title: `Expense Claim ${status}`,
      body: `Your ${existing.category} claim (₹${Number(existing.amount).toFixed(2)}) is marked ${status}.`,
      targetScreen: 'notifications',
    });

    return { ...updated, amount: Number(updated.amount) };
  }
}
