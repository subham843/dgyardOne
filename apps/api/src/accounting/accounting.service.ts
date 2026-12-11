import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AccountType, type Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { SequenceService } from '../common/services/sequence.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  buildBalanceSheet,
  buildProfitAndLoss,
  buildTrialBalance,
  isDebitNormalAccount,
  type AccountBalanceInput,
} from './accounting-statements';

@Injectable()
export class AccountingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sequenceService: SequenceService,
    private readonly auditService: AuditService,
  ) {}

  private buildDateRange(from?: string, to?: string): Prisma.DateTimeFilter | undefined {
    if (!from && !to) return undefined;
    return {
      gte: from ? new Date(`${from}T00:00:00.000`) : undefined,
      lte: to ? new Date(`${to}T23:59:59.999`) : undefined,
    };
  }

  private async getAccountAggregates(
    businessId: string,
    from?: string,
    to?: string,
  ): Promise<AccountBalanceInput[]> {
    const entryDateFilter = this.buildDateRange(from, to);
    const [accounts, lines] = await Promise.all([
      this.prisma.chartOfAccount.findMany({
        where: { businessId, isActive: true },
        orderBy: { code: 'asc' },
      }),
      this.prisma.journalLine.groupBy({
        by: ['accountId'],
        where: {
          journalEntry: {
            businessId,
            isPosted: true,
            ...(entryDateFilter ? { entryDate: entryDateFilter } : {}),
          },
        },
        _sum: { debit: true, credit: true },
      }),
    ]);

    const aggMap = new Map(
      lines.map((l) => [
        l.accountId,
        {
          debit: Number(l._sum.debit ?? 0),
          credit: Number(l._sum.credit ?? 0),
        },
      ]),
    );

    return accounts.map((acc) => {
      const sums = aggMap.get(acc.id) ?? { debit: 0, credit: 0 };
      return {
        id: acc.id,
        code: acc.code,
        name: acc.name,
        type: acc.type,
        totalDebit: Number(sums.debit.toFixed(2)),
        totalCredit: Number(sums.credit.toFixed(2)),
      };
    });
  }

  async listAccounts(businessId: string) {
    const aggs = await this.getAccountAggregates(businessId);
    const raw = await this.prisma.chartOfAccount.findMany({
      where: { businessId },
      orderBy: { code: 'asc' },
    });
    const map = new Map(aggs.map((a) => [a.id, a]));
    return raw.map((acc) => {
      const agg = map.get(acc.id) ?? { totalDebit: 0, totalCredit: 0 };
      const debitNormal = isDebitNormalAccount(acc.type);
      const balance = debitNormal
        ? Number((agg.totalDebit - agg.totalCredit).toFixed(2))
        : Number((agg.totalCredit - agg.totalDebit).toFixed(2));
      return {
        ...acc,
        totalDebit: agg.totalDebit,
        totalCredit: agg.totalCredit,
        balance,
        balanceSide: balance >= 0 ? (debitNormal ? 'DR' : 'CR') : debitNormal ? 'CR' : 'DR',
      };
    });
  }

  async createAccount(
    user: AuthenticatedUser,
    input: { code: string; name: string; type: AccountType },
  ) {
    const code = input.code.trim().toUpperCase();
    const existing = await this.prisma.chartOfAccount.findUnique({
      where: { businessId_code: { businessId: user.businessId, code } },
    });
    if (existing) {
      throw new ConflictException(`Account code ${code} already exists`);
    }
    const created = await this.prisma.chartOfAccount.create({
      data: {
        businessId: user.businessId,
        code,
        name: input.name.trim(),
        type: input.type,
        isSystem: false,
      },
    });
    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'ACCOUNT_CREATED',
      entityType: 'ChartOfAccount',
      entityId: created.id,
      newValues: { code: created.code, name: created.name, type: created.type },
    });
    return created;
  }

  async listJournalEntries(
    businessId: string,
    filters?: { from?: string; to?: string; accountId?: string },
  ) {
    const entryDate = this.buildDateRange(filters?.from, filters?.to);
    const entries = await this.prisma.journalEntry.findMany({
      where: {
        businessId,
        entryDate,
        ...(filters?.accountId
          ? { lines: { some: { accountId: filters.accountId } } }
          : {}),
      },
      include: {
        lines: {
          include: {
            account: { select: { id: true, code: true, name: true, type: true } },
          },
        },
      },
      orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }],
      take: 250,
    });

    return entries.map((e) => ({
      ...e,
      totalDebit: Number(e.lines.reduce((s, l) => s + Number(l.debit), 0).toFixed(2)),
      totalCredit: Number(e.lines.reduce((s, l) => s + Number(l.credit), 0).toFixed(2)),
      lines: e.lines.map((l) => ({
        ...l,
        debit: Number(l.debit),
        credit: Number(l.credit),
      })),
    }));
  }

  async createJournalEntry(
    user: AuthenticatedUser,
    input: {
      entryDate: string;
      narration: string;
      lines: Array<{ accountId: string; debit: number; credit: number; memo?: string }>;
    },
  ) {
    const totalDebit = Number(input.lines.reduce((s, l) => s + l.debit, 0).toFixed(2));
    const totalCredit = Number(input.lines.reduce((s, l) => s + l.credit, 0).toFixed(2));
    if (totalDebit <= 0 || Math.abs(totalDebit - totalCredit) >= 0.01) {
      throw new BadRequestException(
        `Journal entry must balance (Debit ₹${totalDebit} != Credit ₹${totalCredit})`,
      );
    }
    for (const l of input.lines) {
      if ((l.debit > 0 && l.credit > 0) || (l.debit === 0 && l.credit === 0)) {
        throw new BadRequestException(
          'Each journal line must have either a positive Debit or a positive Credit',
        );
      }
    }

    const accountIds = [...new Set(input.lines.map((l) => l.accountId))];
    const accounts = await this.prisma.chartOfAccount.findMany({
      where: { id: { in: accountIds }, businessId: user.businessId, isActive: true },
    });
    if (accounts.length !== accountIds.length) {
      throw new NotFoundException('One or more ledger accounts were not found');
    }

    const created = await this.prisma.$transaction(
      async (tx) => {
        const entryNumber = await this.sequenceService.nextNumber(
          tx,
          user.businessId,
          'JOURNAL_ENTRY',
          'JV-',
        );
        return tx.journalEntry.create({
          data: {
            businessId: user.businessId,
            entryNumber,
            entryDate: new Date(input.entryDate),
            referenceType: 'MANUAL_JOURNAL',
            narration: input.narration.trim(),
            lines: {
              create: input.lines.map((l) => ({
                accountId: l.accountId,
                debit: Number(l.debit.toFixed(2)),
                credit: Number(l.credit.toFixed(2)),
                memo: l.memo?.trim() || null,
              })),
            },
          },
          include: {
            lines: { include: { account: { select: { code: true, name: true } } } },
          },
        });
      },
      { timeout: 20000, maxWait: 10000 },
    );

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'JOURNAL_ENTRY_CREATED',
      entityType: 'JournalEntry',
      entityId: created.id,
      newValues: { entryNumber: created.entryNumber, amount: totalDebit },
    });

    return created;
  }

  async getAccountLedger(
    businessId: string,
    accountId: string,
    from?: string,
    to?: string,
  ) {
    const account = await this.prisma.chartOfAccount.findFirst({
      where: { id: accountId, businessId },
    });
    if (!account) throw new NotFoundException('Account not found');

    const debitNormal = isDebitNormalAccount(account.type);
    const fromDate = from ? new Date(`${from}T00:00:00.000`) : undefined;
    const toDate = to ? new Date(`${to}T23:59:59.999`) : undefined;

    let openingBalance = 0;
    if (fromDate) {
      const prior = await this.prisma.journalLine.aggregate({
        where: {
          accountId: account.id,
          journalEntry: {
            businessId,
            isPosted: true,
            entryDate: { lt: fromDate },
          },
        },
        _sum: { debit: true, credit: true },
      });
      const pd = Number(prior._sum.debit ?? 0);
      const pc = Number(prior._sum.credit ?? 0);
      openingBalance = Number((debitNormal ? pd - pc : pc - pd).toFixed(2));
    }

    const lines = await this.prisma.journalLine.findMany({
      where: {
        accountId: account.id,
        journalEntry: {
          businessId,
          isPosted: true,
          ...(fromDate || toDate ? { entryDate: { gte: fromDate, lte: toDate } } : {}),
        },
      },
      include: {
        journalEntry: {
          select: {
            id: true,
            entryNumber: true,
            entryDate: true,
            referenceType: true,
            narration: true,
          },
        },
      },
      orderBy: [
        { journalEntry: { entryDate: 'asc' } },
        { journalEntry: { createdAt: 'asc' } },
      ],
    });

    let running = openingBalance;
    let totalDebit = 0;
    let totalCredit = 0;
    const entries = lines.map((l) => {
      const debit = Number(l.debit);
      const credit = Number(l.credit);
      totalDebit = Number((totalDebit + debit).toFixed(2));
      totalCredit = Number((totalCredit + credit).toFixed(2));
      running = Number((running + (debitNormal ? debit - credit : credit - debit)).toFixed(2));
      return {
        id: l.id,
        entryNumber: l.journalEntry.entryNumber,
        entryDate: l.journalEntry.entryDate,
        referenceType: l.journalEntry.referenceType,
        narration: l.journalEntry.narration,
        memo: l.memo,
        debit,
        credit,
        runningBalance: running,
      };
    });

    return {
      account: {
        id: account.id,
        code: account.code,
        name: account.name,
        type: account.type,
        normalSide: debitNormal ? 'DR' : 'CR',
      },
      openingBalance,
      closingBalance: running,
      totalDebit,
      totalCredit,
      entries,
    };
  }

  async getAccountBookByCode(
    businessId: string,
    code: string,
    from?: string,
    to?: string,
  ) {
    const account = await this.prisma.chartOfAccount.findUnique({
      where: { businessId_code: { businessId, code } },
    });
    if (!account) throw new NotFoundException(`System account ${code} not found`);
    return this.getAccountLedger(businessId, account.id, from, to);
  }

  async getTrialBalance(businessId: string, from?: string, to?: string) {
    const aggs = await this.getAccountAggregates(businessId, from, to);
    return buildTrialBalance(aggs);
  }

  async getProfitAndLoss(businessId: string, from?: string, to?: string) {
    const aggs = await this.getAccountAggregates(businessId, from, to);
    return buildProfitAndLoss(aggs);
  }

  async getBalanceSheet(businessId: string, asOf?: string) {
    const aggs = await this.getAccountAggregates(businessId, undefined, asOf);
    const pnl = buildProfitAndLoss(aggs);
    return buildBalanceSheet(aggs, pnl.netProfit);
  }

  async listBankAccounts(businessId: string) {
    const rows = await this.prisma.bankAccount.findMany({
      where: { businessId, isActive: true },
      orderBy: { bankName: 'asc' },
    });
    return rows.map((b) => ({ ...b, openingBalance: Number(b.openingBalance) }));
  }

  async createBankAccount(
    user: AuthenticatedUser,
    input: {
      bankName: string;
      accountNumber: string;
      ifscCode?: string;
      openingBalance?: number;
    },
  ) {
    return this.prisma.bankAccount.create({
      data: {
        businessId: user.businessId,
        bankName: input.bankName.trim(),
        accountNumber: input.accountNumber.trim(),
        ifscCode: input.ifscCode?.trim().toUpperCase() || null,
        openingBalance: input.openingBalance ?? 0,
      },
    });
  }

  async getBankReconciliation(businessId: string, bankAccountId: string) {
    const account = await this.prisma.bankAccount.findFirst({
      where: { id: bankAccountId, businessId },
    });
    if (!account) throw new NotFoundException('Bank account not found');

    const txns = await this.prisma.bankTransaction.findMany({
      where: { bankAccountId },
      orderBy: [{ txnDate: 'desc' }, { createdAt: 'desc' }],
      take: 250,
    });

    const reconciledCount = txns.filter((t) => t.isReconciled).length;
    const unreconciledCount = txns.length - reconciledCount;
    const statementBalance = txns.reduce(
      (sum, t) =>
        t.txnType === 'CREDIT' || t.txnType === 'CR'
          ? sum + Number(t.amount)
          : sum - Number(t.amount),
      Number(account.openingBalance),
    );

    return {
      account: { ...account, openingBalance: Number(account.openingBalance) },
      summary: {
        totalTransactions: txns.length,
        reconciledCount,
        unreconciledCount,
        statementBalance: Number(statementBalance.toFixed(2)),
      },
      transactions: txns.map((t) => ({ ...t, amount: Number(t.amount) })),
    };
  }

  async importBankTransactions(
    businessId: string,
    bankAccountId: string,
    rows: Array<{ txnDate: string; amount: number; txnType: 'DEBIT' | 'CREDIT'; referenceNo?: string }>,
  ) {
    const account = await this.prisma.bankAccount.findFirst({
      where: { id: bankAccountId, businessId },
    });
    if (!account) throw new NotFoundException('Bank account not found');

    const created = await this.prisma.bankTransaction.createMany({
      data: rows.map((r) => ({
        bankAccountId: account.id,
        txnDate: new Date(r.txnDate),
        amount: Number(r.amount.toFixed(2)),
        txnType: r.txnType,
        referenceNo: r.referenceNo?.trim() || null,
        isReconciled: false,
      })),
    });

    return { importedCount: created.count };
  }

  async toggleBankTxnReconcile(
    businessId: string,
    txnId: string,
    isReconciled: boolean,
  ) {
    const existing = await this.prisma.bankTransaction.findFirst({
      where: { id: txnId, bankAccount: { businessId } },
    });
    if (!existing) throw new NotFoundException('Bank transaction not found');

    const updated = await this.prisma.bankTransaction.update({
      where: { id: txnId },
      data: { isReconciled },
    });
    return { ...updated, amount: Number(updated.amount) };
  }

  async listFiscalYears(businessId: string) {
    return this.prisma.fiscalYear.findMany({
      where: { businessId },
      orderBy: { startDate: 'desc' },
    });
  }

  async closeFiscalYear(
    user: AuthenticatedUser,
    input: {
      label: string;
      startDate: string;
      endDate: string;
      nextLabel?: string;
      nextStartDate?: string;
      nextEndDate?: string;
      resetVoucherNumbers?: boolean;
    },
  ) {
    const cleanLabel = input.label.trim();
    const existingClosed = await this.prisma.fiscalYear.findUnique({
      where: { businessId_label: { businessId: user.businessId, label: cleanLabel } },
    });
    if (existingClosed?.isClosed) {
      throw new ConflictException(`Financial Year ${cleanLabel} is already closed`);
    }

    const pnl = await this.getProfitAndLoss(user.businessId, input.startDate, input.endDate);
    const [capitalAcc, salesAcc, expAcc] = await Promise.all([
      this.prisma.chartOfAccount.findUnique({
        where: { businessId_code: { businessId: user.businessId, code: '3000' } },
      }),
      this.prisma.chartOfAccount.findUnique({
        where: { businessId_code: { businessId: user.businessId, code: '4000' } },
      }),
      this.prisma.chartOfAccount.findUnique({
        where: { businessId_code: { businessId: user.businessId, code: '5100' } },
      }),
    ]);

    return this.prisma.$transaction(async (tx) => {
      let closingEntryNumber: string | null = null;
      const net = Number(pnl.netProfit.toFixed(2));
      if (net !== 0 && capitalAcc && (net > 0 ? salesAcc : expAcc)) {
        closingEntryNumber = await this.sequenceService.nextNumber(
          tx,
          user.businessId,
          'JOURNAL_ENTRY',
          'JV-',
        );
        const absAmt = Math.abs(net);
        const counterAccId = net > 0 ? salesAcc!.id : expAcc!.id;
        await tx.journalEntry.create({
          data: {
            businessId: user.businessId,
            entryNumber: closingEntryNumber,
            entryDate: new Date(`${input.endDate}T23:59:59.000Z`),
            referenceType: 'FY_CLOSING',
            narration: `FY ${cleanLabel} Year-End Closing (${net >= 0 ? 'Net Profit' : 'Net Loss'} transferred to Capital)`,
            lines: {
              create:
                net > 0
                  ? [
                      { accountId: counterAccId, debit: absAmt, credit: 0, memo: `Closing ${cleanLabel}` },
                      { accountId: capitalAcc.id, debit: 0, credit: absAmt, memo: `Profit ${cleanLabel}` },
                    ]
                  : [
                      { accountId: capitalAcc.id, debit: absAmt, credit: 0, memo: `Loss ${cleanLabel}` },
                      { accountId: counterAccId, debit: 0, credit: absAmt, memo: `Closing ${cleanLabel}` },
                    ],
            },
          },
        });
      }

      const closedFy = await tx.fiscalYear.upsert({
        where: { businessId_label: { businessId: user.businessId, label: cleanLabel } },
        update: {
          startDate: new Date(input.startDate),
          endDate: new Date(input.endDate),
          isClosed: true,
        },
        create: {
          businessId: user.businessId,
          label: cleanLabel,
          startDate: new Date(input.startDate),
          endDate: new Date(input.endDate),
          isClosed: true,
        },
      });

      let nextFy = null;
      if (input.nextLabel?.trim() && input.nextStartDate && input.nextEndDate) {
        nextFy = await tx.fiscalYear.upsert({
          where: {
            businessId_label: { businessId: user.businessId, label: input.nextLabel.trim() },
          },
          update: {
            startDate: new Date(input.nextStartDate),
            endDate: new Date(input.nextEndDate),
            isClosed: false,
          },
          create: {
            businessId: user.businessId,
            label: input.nextLabel.trim(),
            startDate: new Date(input.nextStartDate),
            endDate: new Date(input.nextEndDate),
            isClosed: false,
          },
        });
      }

      if (input.resetVoucherNumbers) {
        await tx.documentSequence.updateMany({
          where: { businessId: user.businessId },
          data: { lastNumber: 0 },
        });
      }

      return {
        closedFiscalYear: closedFy,
        nextFiscalYear: nextFy,
        netProfitTransferred: net,
        closingEntryNumber,
        vouchersReset: Boolean(input.resetVoucherNumbers),
      };
    });
  }
}
