import { Body, Controller, Get, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { AccountType } from '@prisma/client';
import { z } from 'zod';
import { PERMISSIONS } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { AccountingService } from './accounting.service';

const createAccountSchema = z.object({
  code: z.string().min(2).max(20),
  name: z.string().min(2).max(120),
  type: z.enum(['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE']),
});

const createJournalSchema = z.object({
  entryDate: z.string().min(8),
  narration: z.string().min(2).max(300),
  lines: z
    .array(
      z.object({
        accountId: z.string().uuid(),
        debit: z.number().min(0),
        credit: z.number().min(0),
        memo: z.string().max(200).optional(),
      }),
    )
    .min(2),
});

const createBankAccountSchema = z.object({
  bankName: z.string().min(2).max(120),
  accountNumber: z.string().min(4).max(40),
  ifscCode: z.string().max(20).optional(),
  openingBalance: z.number().min(0).optional(),
});

const importBankTxnsSchema = z.object({
  bankAccountId: z.string().uuid(),
  transactions: z
    .array(
      z.object({
        txnDate: z.string().min(8),
        amount: z.number().positive(),
        txnType: z.enum(['DEBIT', 'CREDIT']),
        referenceNo: z.string().max(120).optional(),
      }),
    )
    .min(1)
    .max(500),
});

const reconcileTxnSchema = z.object({
  isReconciled: z.boolean(),
});

const closeFiscalYearSchema = z.object({
  label: z.string().min(4).max(40),
  startDate: z.string().min(8),
  endDate: z.string().min(8),
  nextLabel: z.string().min(4).max(40).optional(),
  nextStartDate: z.string().optional(),
  nextEndDate: z.string().optional(),
  resetVoucherNumbers: z.boolean().optional(),
});

@Controller('accounting')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class AccountingController {
  constructor(private readonly accountingService: AccountingService) {}

  @Get('accounts')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_VIEW)
  listAccounts(@CurrentUser() user: AuthenticatedUser) {
    return this.accountingService.listAccounts(user.businessId);
  }

  @Post('accounts')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_MANAGE)
  createAccount(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createAccountSchema))
    body: z.infer<typeof createAccountSchema>,
  ) {
    return this.accountingService.createAccount(user, {
      code: body.code,
      name: body.name,
      type: body.type as AccountType,
    });
  }

  @Get('journals')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_VIEW)
  listJournals(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('accountId') accountId?: string,
  ) {
    return this.accountingService.listJournalEntries(user.businessId, {
      from,
      to,
      accountId,
    });
  }

  @Post('journals')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_MANAGE)
  createJournal(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createJournalSchema))
    body: z.infer<typeof createJournalSchema>,
  ) {
    return this.accountingService.createJournalEntry(user, body);
  }

  @Get('cash-book')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_VIEW)
  getCashBook(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.accountingService.getAccountBookByCode(user.businessId, '1001', from, to);
  }

  @Get('bank-book')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_VIEW)
  getBankBook(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.accountingService.getAccountBookByCode(user.businessId, '1002', from, to);
  }

  @Get('ledger/:accountId')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_VIEW)
  getLedger(
    @CurrentUser() user: AuthenticatedUser,
    @Param('accountId') accountId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.accountingService.getAccountLedger(user.businessId, accountId, from, to);
  }

  @Get('trial-balance')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_VIEW)
  getTrialBalance(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.accountingService.getTrialBalance(user.businessId, from, to);
  }

  @Get('profit-loss')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_VIEW)
  getProfitAndLoss(
    @CurrentUser() user: AuthenticatedUser,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.accountingService.getProfitAndLoss(user.businessId, from, to);
  }

  @Get('balance-sheet')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_VIEW)
  getBalanceSheet(
    @CurrentUser() user: AuthenticatedUser,
    @Query('asOf') asOf?: string,
  ) {
    return this.accountingService.getBalanceSheet(user.businessId, asOf);
  }

  @Get('bank-accounts')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_VIEW)
  listBankAccounts(@CurrentUser() user: AuthenticatedUser) {
    return this.accountingService.listBankAccounts(user.businessId);
  }

  @Post('bank-accounts')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_MANAGE)
  createBankAccount(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createBankAccountSchema))
    body: z.infer<typeof createBankAccountSchema>,
  ) {
    return this.accountingService.createBankAccount(user, body);
  }

  @Get('bank-reconciliation/:bankAccountId')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_VIEW)
  getBankReconciliation(
    @CurrentUser() user: AuthenticatedUser,
    @Param('bankAccountId') bankAccountId: string,
  ) {
    return this.accountingService.getBankReconciliation(user.businessId, bankAccountId);
  }

  @Post('bank-reconciliation/import')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_MANAGE)
  importBankTransactions(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(importBankTxnsSchema))
    body: z.infer<typeof importBankTxnsSchema>,
  ) {
    return this.accountingService.importBankTransactions(
      user.businessId,
      body.bankAccountId,
      body.transactions,
    );
  }

  @Patch('bank-transactions/:id/reconcile')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_MANAGE)
  toggleReconcile(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(reconcileTxnSchema))
    body: z.infer<typeof reconcileTxnSchema>,
  ) {
    return this.accountingService.toggleBankTxnReconcile(user.businessId, id, body.isReconciled);
  }

  @Get('fiscal-years')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_VIEW)
  listFiscalYears(@CurrentUser() user: AuthenticatedUser) {
    return this.accountingService.listFiscalYears(user.businessId);
  }

  @Post('fiscal-years/close')
  @RequirePermissions(PERMISSIONS.ACCOUNTING_MANAGE)
  closeFiscalYear(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(closeFiscalYearSchema))
    body: z.infer<typeof closeFiscalYearSchema>,
  ) {
    return this.accountingService.closeFiscalYear(user, body);
  }
}
