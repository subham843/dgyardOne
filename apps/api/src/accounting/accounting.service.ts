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

  async getDayBook(
    businessId: string,
    filters?: { from?: string; to?: string; voucherType?: string; search?: string },
  ) {
    const dateRange = this.buildDateRange(filters?.from, filters?.to);
    const typeFilter = filters?.voucherType?.trim().toUpperCase() || 'ALL';
    const q = filters?.search?.trim().toLowerCase() || '';

    const [sales, purchases, receipts, supPayments, expenses, khata, journals] = await Promise.all([
      typeFilter === 'ALL' || typeFilter === 'SALES'
        ? this.prisma.salesInvoice.findMany({
            where: { businessId, status: { not: 'CANCELLED' }, invoiceDate: dateRange },
            include: {
              dealer: { select: { shopName: true, name: true } },
              costCentre: { select: { name: true } },
            },
            orderBy: { invoiceDate: 'desc' },
            take: 300,
          })
        : Promise.resolve([]),
      typeFilter === 'ALL' || typeFilter === 'PURCHASE'
        ? this.prisma.purchaseBill.findMany({
            where: { businessId, status: { not: 'CANCELLED' }, purchaseDate: dateRange },
            include: {
              supplier: { select: { name: true } },
              costCentre: { select: { name: true } },
            },
            orderBy: { purchaseDate: 'desc' },
            take: 300,
          })
        : Promise.resolve([]),
      typeFilter === 'ALL' || typeFilter === 'RECEIPT'
        ? this.prisma.payment.findMany({
            where: { businessId, paymentDate: dateRange },
            include: { dealer: { select: { shopName: true, name: true } } },
            orderBy: { paymentDate: 'desc' },
            take: 300,
          })
        : Promise.resolve([]),
      typeFilter === 'ALL' || typeFilter === 'PAYMENT'
        ? this.prisma.supplierPayment.findMany({
            where: { businessId, paymentDate: dateRange },
            include: { supplier: { select: { name: true } } },
            orderBy: { paymentDate: 'desc' },
            take: 300,
          })
        : Promise.resolve([]),
      typeFilter === 'ALL' || typeFilter === 'EXPENSE'
        ? this.prisma.expense.findMany({
            where: { businessId, expenseDate: dateRange },
            include: { costCentre: { select: { name: true } } },
            orderBy: { expenseDate: 'desc' },
            take: 300,
          })
        : Promise.resolve([]),
      typeFilter === 'ALL' || typeFilter === 'KHATA'
        ? this.prisma.khataEntry.findMany({
            where: { businessId, entryDate: dateRange },
            include: {
              dealer: { select: { shopName: true, name: true } },
              supplier: { select: { name: true } },
            },
            orderBy: { entryDate: 'desc' },
            take: 300,
          })
        : Promise.resolve([]),
      typeFilter === 'ALL' ||
      ['JOURNAL', 'CONTRA', 'DEBIT_NOTE', 'CREDIT_NOTE'].includes(typeFilter)
        ? this.prisma.journalEntry.findMany({
            where: {
              businessId,
              entryDate: dateRange,
              referenceType:
                typeFilter === 'ALL'
                  ? { in: ['MANUAL_JOURNAL', 'CONTRA', 'DEBIT_NOTE', 'CREDIT_NOTE', 'FY_CLOSING'] }
                  : typeFilter === 'JOURNAL'
                    ? 'MANUAL_JOURNAL'
                    : typeFilter,
            },
            include: {
              lines: { include: { account: { select: { name: true, code: true } } } },
              costCentre: { select: { name: true } },
            },
            orderBy: { entryDate: 'desc' },
            take: 300,
          })
        : Promise.resolve([]),
    ]);

    const rows: Array<{
      id: string;
      date: string;
      voucherNo: string;
      voucherType: string;
      partyOrLedger: string;
      narration: string;
      debitAmount: number;
      creditAmount: number;
      amount: number;
      mode?: string;
      costCentre?: string | null;
    }> = [];

    for (const s of sales) {
      const amt = Number(s.totalAmount);
      rows.push({
        id: `sale-${s.id}`,
        date: s.invoiceDate.toISOString(),
        voucherNo: s.invoiceNumber,
        voucherType: 'SALES',
        partyOrLedger: s.dealer.shopName || s.dealer.name,
        narration: s.isGstInvoice ? 'GST Tax Invoice' : 'Bill of Supply',
        debitAmount: amt,
        creditAmount: 0,
        amount: amt,
        costCentre: s.costCentre?.name ?? null,
      });
    }
    for (const p of purchases) {
      const amt = Number(p.totalAmount);
      rows.push({
        id: `pur-${p.id}`,
        date: p.purchaseDate.toISOString(),
        voucherNo: p.billNumber,
        voucherType: 'PURCHASE',
        partyOrLedger: p.supplier.name,
        narration: `Supplier Inv: ${p.supplierInvoiceNumber}`,
        debitAmount: 0,
        creditAmount: amt,
        amount: amt,
        costCentre: p.costCentre?.name ?? null,
      });
    }
    for (const r of receipts) {
      const amt = Number(r.amount);
      rows.push({
        id: `rcpt-${r.id}`,
        date: r.paymentDate.toISOString(),
        voucherNo: r.receiptNumber,
        voucherType: 'RECEIPT',
        partyOrLedger: r.dealer.shopName || r.dealer.name,
        narration: r.remarks || `Receipt (${r.paymentMode})`,
        debitAmount: amt,
        creditAmount: 0,
        amount: amt,
        mode: r.paymentMode,
      });
    }
    for (const sp of supPayments) {
      const amt = Number(sp.amount);
      rows.push({
        id: `spay-${sp.id}`,
        date: sp.paymentDate.toISOString(),
        voucherNo: sp.paymentNumber,
        voucherType: 'PAYMENT',
        partyOrLedger: sp.supplier.name,
        narration: sp.remarks || `Supplier Payment (${sp.paymentMode})`,
        debitAmount: 0,
        creditAmount: amt,
        amount: amt,
        mode: sp.paymentMode,
      });
    }
    for (const ex of expenses) {
      const amt = Number(ex.amount);
      rows.push({
        id: `exp-${ex.id}`,
        date: ex.expenseDate.toISOString(),
        voucherNo: ex.billNumber || ex.category,
        voucherType: 'EXPENSE',
        partyOrLedger: ex.vendorName || ex.category,
        narration: ex.remarks || ex.category,
        debitAmount: 0,
        creditAmount: amt,
        amount: amt,
        mode: ex.paymentMode,
        costCentre: ex.costCentre?.name ?? null,
      });
    }
    for (const k of khata) {
      const amt = Number(k.amount);
      const pName = k.dealer ? k.dealer.shopName || k.dealer.name : k.supplier?.name || 'Party';
      rows.push({
        id: `kh-${k.id}`,
        date: k.entryDate.toISOString(),
        voucherNo: k.entryType === 'GAVE' ? 'KH-OUT' : 'KH-IN',
        voucherType: 'KHATA',
        partyOrLedger: pName,
        narration: k.note || (k.entryType === 'GAVE' ? 'You Gave (Udhaar)' : 'You Got (Jama)'),
        debitAmount: k.entryType === 'GOT' ? amt : 0,
        creditAmount: k.entryType === 'GAVE' ? amt : 0,
        amount: amt,
        mode: k.paymentMode,
      });
    }
    for (const j of journals) {
      const amt = Number(j.lines.reduce((sum, l) => sum + Number(l.debit), 0).toFixed(2));
      const partyDesc = j.lines.map((l) => `${l.account.code} ${l.account.name}`).slice(0, 2).join(' ↔ ');
      rows.push({
        id: `jv-${j.id}`,
        date: j.entryDate.toISOString(),
        voucherNo: j.entryNumber,
        voucherType: j.referenceType || 'JOURNAL',
        partyOrLedger: partyDesc,
        narration: j.narration || '-',
        debitAmount: amt,
        creditAmount: amt,
        amount: amt,
        costCentre: j.costCentre?.name ?? null,
      });
    }

    const filtered = q
      ? rows.filter(
          (r) =>
            r.voucherNo.toLowerCase().includes(q) ||
            r.partyOrLedger.toLowerCase().includes(q) ||
            r.narration.toLowerCase().includes(q) ||
            r.voucherType.toLowerCase().includes(q),
        )
      : rows;

    filtered.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());

    const sumType = (t: string) =>
      Number(filtered.filter((r) => r.voucherType === t).reduce((s, r) => s + r.amount, 0).toFixed(2));

    return {
      rows: filtered,
      summary: {
        count: filtered.length,
        totalSales: sumType('SALES'),
        totalPurchases: sumType('PURCHASE'),
        totalReceipts: sumType('RECEIPT'),
        totalPayments: sumType('PAYMENT'),
        totalExpenses: sumType('EXPENSE'),
        totalKhata: sumType('KHATA'),
      },
    };
  }

  async getAgeingReport(
    businessId: string,
    filters?: { type?: 'RECEIVABLE' | 'PAYABLE' | 'ALL'; asOf?: string },
  ) {
    const mode = filters?.type || 'ALL';
    const asOfDate = filters?.asOf ? new Date(`${filters.asOf}T23:59:59.999`) : new Date();
    const asOfMs = asOfDate.getTime();

    const biz = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { defaultDueDays: true, overdueInterestPercent: true },
    });
    const dueDays = biz?.defaultDueDays ?? 30;
    const annualInterestPct = Number(biz?.overdueInterestPercent ?? 0);

    const [invoices, purchaseBills] = await Promise.all([
      mode === 'ALL' || mode === 'RECEIVABLE'
        ? this.prisma.salesInvoice.findMany({
            where: { businessId, status: { not: 'CANCELLED' } },
            include: { dealer: { select: { id: true, shopName: true, name: true, mobile: true } } },
            orderBy: { invoiceDate: 'asc' },
          })
        : Promise.resolve([]),
      mode === 'ALL' || mode === 'PAYABLE'
        ? this.prisma.purchaseBill.findMany({
            where: { businessId, status: { not: 'CANCELLED' } },
            include: { supplier: { select: { id: true, name: true, mobile: true } } },
            orderBy: { purchaseDate: 'asc' },
          })
        : Promise.resolve([]),
    ]);

    const bucketRow = (
      id: string,
      billNo: string,
      billDate: Date,
      explicitDueDate: Date | null,
      partyId: string,
      partyName: string,
      mobile: string,
      total: number,
      paid: number,
      kind: 'RECEIVABLE' | 'PAYABLE',
    ) => {
      const pending = Number(Math.max(0, total - paid).toFixed(2));
      if (pending <= 0.01) return null;
      const effectiveDue = explicitDueDate
        ? explicitDueDate
        : new Date(billDate.getTime() + dueDays * 86400_000);
      const overdueDays = Math.floor((asOfMs - effectiveDue.getTime()) / 86400_000);
      const bucket =
        overdueDays <= 0
          ? 'NOT_DUE'
          : overdueDays <= 30
            ? '0_30'
            : overdueDays <= 60
              ? '31_60'
              : overdueDays <= 90
                ? '61_90'
                : '90_PLUS';
      const interestAccrued =
        kind === 'RECEIVABLE' && overdueDays > 0 && annualInterestPct > 0
          ? Number(((pending * annualInterestPct * overdueDays) / (365 * 100)).toFixed(2))
          : 0;
      return {
        id,
        kind,
        billNo,
        billDate: billDate.toISOString(),
        dueDate: effectiveDue.toISOString(),
        partyId,
        partyName,
        mobile,
        totalAmount: total,
        pendingAmount: pending,
        overdueDays: Math.max(0, overdueDays),
        bucket,
        interestAccrued,
      };
    };

    const receivableBills = invoices
      .map((inv) =>
        bucketRow(
          inv.id,
          inv.invoiceNumber,
          inv.invoiceDate,
          inv.dueDate,
          inv.dealer.id,
          inv.dealer.shopName || inv.dealer.name,
          inv.dealer.mobile,
          Number(inv.totalAmount),
          Number(inv.paidAmount),
          'RECEIVABLE',
        ),
      )
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const payableBills = purchaseBills
      .map((pb) =>
        bucketRow(
          pb.id,
          pb.billNumber,
          pb.purchaseDate,
          pb.dueDate,
          pb.supplier.id,
          pb.supplier.name,
          pb.supplier.mobile,
          Number(pb.totalAmount),
          Number(pb.paidAmount),
          'PAYABLE',
        ),
      )
      .filter((x): x is NonNullable<typeof x> => x !== null);

    const summarize = (list: typeof receivableBills) => {
      const buckets = {
        notDue: 0,
        bucket0_30: 0,
        bucket31_60: 0,
        bucket61_90: 0,
        bucket90Plus: 0,
        totalPending: 0,
        totalInterest: 0,
      };
      for (const r of list) {
        buckets.totalPending += r.pendingAmount;
        buckets.totalInterest += r.interestAccrued;
        if (r.bucket === 'NOT_DUE') buckets.notDue += r.pendingAmount;
        else if (r.bucket === '0_30') buckets.bucket0_30 += r.pendingAmount;
        else if (r.bucket === '31_60') buckets.bucket31_60 += r.pendingAmount;
        else if (r.bucket === '61_90') buckets.bucket61_90 += r.pendingAmount;
        else buckets.bucket90Plus += r.pendingAmount;
      }
      return {
        notDue: Number(buckets.notDue.toFixed(2)),
        bucket0_30: Number(buckets.bucket0_30.toFixed(2)),
        bucket31_60: Number(buckets.bucket31_60.toFixed(2)),
        bucket61_90: Number(buckets.bucket61_90.toFixed(2)),
        bucket90Plus: Number(buckets.bucket90Plus.toFixed(2)),
        totalPending: Number(buckets.totalPending.toFixed(2)),
        totalInterest: Number(buckets.totalInterest.toFixed(2)),
      };
    };

    return {
      asOf: asOfDate.toISOString(),
      defaultDueDays: dueDays,
      annualInterestPercent: annualInterestPct,
      receivableSummary: summarize(receivableBills),
      payableSummary: summarize(payableBills),
      receivables: receivableBills,
      payables: payableBills,
    };
  }

  async createContraVoucher(
    user: AuthenticatedUser,
    input: {
      entryDate: string;
      fromAccount: 'CASH' | 'BANK';
      toAccount: 'CASH' | 'BANK';
      amount: number;
      narration?: string;
      costCentreId?: string;
    },
  ) {
    if (input.amount <= 0) throw new BadRequestException('Contra amount must be positive');
    if (input.fromAccount === input.toAccount) {
      throw new BadRequestException('Source and destination accounts should differ for Cash/Bank Contra');
    }

    const fromCode = input.fromAccount === 'CASH' ? '1001' : '1002';
    const toCode = input.toAccount === 'CASH' ? '1001' : '1002';

    return this.prisma.$transaction(async (tx) => {
      const [fromAcc, toAcc] = await Promise.all([
        tx.chartOfAccount.findUnique({ where: { businessId_code: { businessId: user.businessId, code: fromCode } } }),
        tx.chartOfAccount.findUnique({ where: { businessId_code: { businessId: user.businessId, code: toCode } } }),
      ]);
      if (!fromAcc || !toAcc) throw new NotFoundException('Cash or Bank system account not found');

      const entryNumber = await this.sequenceService.nextNumber(tx, user.businessId, 'CONTRA_VOUCHER', 'CV-');
      return tx.journalEntry.create({
        data: {
          businessId: user.businessId,
          entryNumber,
          entryDate: new Date(input.entryDate),
          referenceType: 'CONTRA',
          costCentreId: input.costCentreId || null,
          narration:
            input.narration?.trim() ||
            `Contra Transfer: ${input.fromAccount} → ${input.toAccount}`,
          lines: {
            create: [
              { accountId: toAcc.id, debit: Number(input.amount.toFixed(2)), credit: 0, memo: 'Received Into' },
              { accountId: fromAcc.id, debit: 0, credit: Number(input.amount.toFixed(2)), memo: 'Transferred Out' },
            ],
          },
        },
        include: { lines: { include: { account: { select: { code: true, name: true } } } } },
      });
    });
  }

  async createPartyNoteVoucher(
    user: AuthenticatedUser,
    input: {
      noteType: 'DEBIT_NOTE' | 'CREDIT_NOTE';
      partyType: 'DEALER' | 'SUPPLIER';
      partyId: string;
      entryDate: string;
      taxableAmount: number;
      taxAmount?: number;
      narration: string;
      costCentreId?: string;
    },
  ) {
    const taxable = Number(input.taxableAmount.toFixed(2));
    const tax = Number((input.taxAmount ?? 0).toFixed(2));
    const total = Number((taxable + tax).toFixed(2));
    if (total <= 0) throw new BadRequestException('Voucher amount must be positive');

    let partyName = '';
    if (input.partyType === 'DEALER') {
      const d = await this.prisma.dealer.findFirst({ where: { id: input.partyId, businessId: user.businessId } });
      if (!d) throw new NotFoundException('Customer/Dealer not found');
      partyName = d.shopName || d.name;
    } else {
      const s = await this.prisma.supplier.findFirst({ where: { id: input.partyId, businessId: user.businessId } });
      if (!s) throw new NotFoundException('Supplier not found');
      partyName = s.name;
    }

    return this.prisma.$transaction(async (tx) => {
      const [arAcc, apAcc, salesAcc, purAcc, gstAcc] = await Promise.all([
        tx.chartOfAccount.findUnique({ where: { businessId_code: { businessId: user.businessId, code: '1100' } } }),
        tx.chartOfAccount.findUnique({ where: { businessId_code: { businessId: user.businessId, code: '2100' } } }),
        tx.chartOfAccount.findUnique({ where: { businessId_code: { businessId: user.businessId, code: '4000' } } }),
        tx.chartOfAccount.findUnique({ where: { businessId_code: { businessId: user.businessId, code: '1200' } } }),
        tx.chartOfAccount.findUnique({ where: { businessId_code: { businessId: user.businessId, code: '2200' } } }),
      ]);
      const partyAcc = input.partyType === 'DEALER' ? arAcc : apAcc;
      const offsetAcc = input.partyType === 'DEALER' ? salesAcc : purAcc;
      if (!partyAcc || !offsetAcc) throw new NotFoundException('Required accounting ledgers not configured');

      const docType = input.noteType === 'DEBIT_NOTE' ? 'DEBIT_NOTE' : 'CREDIT_NOTE_VOUCHER';
      const prefix = input.noteType === 'DEBIT_NOTE' ? 'DN-' : 'CNV-';
      const entryNumber = await this.sequenceService.nextNumber(tx, user.businessId, docType, prefix);

      // Debit Note increases Dealer AR / reduces Supplier AP; Credit Note reduces Dealer AR / increases Supplier AP
      const debitParty = input.noteType === 'DEBIT_NOTE';
      const lines: Array<{ accountId: string; debit: number; credit: number; memo: string }> = [
        {
          accountId: partyAcc.id,
          debit: debitParty ? total : 0,
          credit: debitParty ? 0 : total,
          memo: partyName,
        },
        {
          accountId: offsetAcc.id,
          debit: debitParty ? 0 : gstAcc ? taxable : total,
          credit: debitParty ? (gstAcc ? taxable : total) : 0,
          memo: input.narration.trim(),
        },
      ];
      if (gstAcc && tax > 0) {
        lines.push({
          accountId: gstAcc.id,
          debit: debitParty ? 0 : tax,
          credit: debitParty ? tax : 0,
          memo: 'GST Adjustment',
        });
      }

      return tx.journalEntry.create({
        data: {
          businessId: user.businessId,
          entryNumber,
          entryDate: new Date(input.entryDate),
          referenceType: input.noteType,
          referenceId: input.partyId,
          costCentreId: input.costCentreId || null,
          narration: `${input.noteType.replace('_', ' ')} (${partyName}): ${input.narration.trim()}`,
          lines: { create: lines },
        },
        include: { lines: { include: { account: { select: { code: true, name: true } } } } },
      });
    });
  }

  async listCostCentres(businessId: string) {
    return this.prisma.costCentre.findMany({
      where: { businessId },
      orderBy: { name: 'asc' },
    });
  }

  async createCostCentre(
    user: AuthenticatedUser,
    input: { code: string; name: string; description?: string },
  ) {
    const code = input.code.trim().toUpperCase();
    const existing = await this.prisma.costCentre.findUnique({
      where: { businessId_code: { businessId: user.businessId, code } },
    });
    if (existing) throw new ConflictException(`Cost Centre code ${code} already exists`);
    return this.prisma.costCentre.create({
      data: {
        businessId: user.businessId,
        code,
        name: input.name.trim(),
        description: input.description?.trim() || null,
      },
    });
  }

  async getCostCentrePnl(businessId: string, from?: string, to?: string) {
    const dateRange = this.buildDateRange(from, to);
    const [centres, invoices, purchases, expenses] = await Promise.all([
      this.prisma.costCentre.findMany({ where: { businessId, isActive: true }, orderBy: { name: 'asc' } }),
      this.prisma.salesInvoice.findMany({
        where: { businessId, status: { not: 'CANCELLED' }, costCentreId: { not: null }, invoiceDate: dateRange },
        select: { costCentreId: true, subtotal: true, discountAmount: true, totalAmount: true },
      }),
      this.prisma.purchaseBill.findMany({
        where: { businessId, status: { not: 'CANCELLED' }, costCentreId: { not: null }, purchaseDate: dateRange },
        select: { costCentreId: true, subtotal: true, totalAmount: true },
      }),
      this.prisma.expense.findMany({
        where: { businessId, costCentreId: { not: null }, expenseDate: dateRange },
        select: { costCentreId: true, amount: true },
      }),
    ]);

    return centres.map((cc) => {
      const revenue = invoices
        .filter((i) => i.costCentreId === cc.id)
        .reduce((s, i) => s + Number(i.subtotal) - Number(i.discountAmount), 0);
      const directCost = purchases
        .filter((p) => p.costCentreId === cc.id)
        .reduce((s, p) => s + Number(p.subtotal), 0);
      const expenseTotal = expenses
        .filter((e) => e.costCentreId === cc.id)
        .reduce((s, e) => s + Number(e.amount), 0);
      const netProfit = revenue - directCost - expenseTotal;
      return {
        ...cc,
        revenue: Number(revenue.toFixed(2)),
        directPurchases: Number(directCost.toFixed(2)),
        expenses: Number(expenseTotal.toFixed(2)),
        netProfit: Number(netProfit.toFixed(2)),
      };
    });
  }
}
