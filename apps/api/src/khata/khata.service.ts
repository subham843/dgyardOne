import { BadRequestException, Injectable, Logger, NotFoundException, Optional } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PaymentMode, type Prisma } from '@prisma/client';
import { PERMISSIONS } from '@dgyard/shared';
import * as crypto from 'node:crypto';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { SequenceService } from '../common/services/sequence.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class KhataService {
  private readonly logger = new Logger(KhataService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly sequenceService: SequenceService,
    private readonly auditService: AuditService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  private async dispatchWhatsAppCloudReminder(mobile: string, message: string): Promise<boolean> {
    const token = process.env.WHATSAPP_CLOUD_ACCESS_TOKEN?.trim();
    const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID?.trim();
    if (!token || !phoneNumberId) return false;

    const digits = (mobile || '').replace(/\D/g, '');
    const waPhone = digits.length === 10 ? `91${digits}` : digits;
    if (waPhone.length < 10) return false;

    try {
      const res = await fetch(`https://graph.facebook.com/v20.0/${phoneNumberId}/messages`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          messaging_product: 'whatsapp',
          to: waPhone,
          type: 'text',
          text: { body: message },
        }),
      });
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        this.logger.warn(`WhatsApp Cloud dispatch HTTP ${res.status}: ${errText.slice(0, 200)}`);
        return false;
      }
      return true;
    } catch (err) {
      this.logger.warn(`WhatsApp Cloud dispatch error: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }

  private buildUpiUri(upiId: string | null | undefined, payeeName: string, amount: number, note: string): string | null {
    const id = upiId?.trim();
    if (!id || amount <= 0) return null;
    const params = new URLSearchParams({
      pa: id,
      pn: payeeName || 'Merchant',
      am: amount.toFixed(2),
      cu: 'INR',
      tn: note.slice(0, 60),
    });
    return `upi://pay?${params.toString()}`;
  }

  async listSummary(businessId: string) {
    const [business, dealers, suppliers, khataRows, invoices, returns, payments, bills, purReturns, supPayments, reminderLogs] =
      await Promise.all([
        this.prisma.business.findUnique({
          where: { id: businessId },
          select: {
            id: true,
            name: true,
            upiId: true,
            upiPayeeName: true,
            defaultDueDays: true,
            overdueInterestPercent: true,
            autoRemindEnabled: true,
          },
        }),
        this.prisma.dealer.findMany({
          where: { businessId, isActive: true },
          orderBy: { shopName: 'asc' },
          select: {
            id: true,
            name: true,
            shopName: true,
            mobile: true,
            openingBalance: true,
            creditLimit: true,
            portalToken: true,
            loyaltyPoints: true,
          },
        }),
        this.prisma.supplier.findMany({
          where: { businessId, isActive: true },
          orderBy: { name: 'asc' },
          select: {
            id: true,
            name: true,
            mobile: true,
            openingBalance: true,
          },
        }),
        this.prisma.khataEntry.findMany({
          where: { businessId },
          orderBy: [{ entryDate: 'desc' }, { createdAt: 'desc' }],
          take: 300,
          include: {
            dealer: { select: { id: true, shopName: true, name: true, mobile: true } },
            supplier: { select: { id: true, name: true, mobile: true } },
          },
        }),
        this.prisma.salesInvoice.findMany({
          where: { businessId, status: { not: 'CANCELLED' } },
          select: {
            id: true,
            dealerId: true,
            invoiceNumber: true,
            invoiceDate: true,
            dueDate: true,
            totalAmount: true,
            paidAmount: true,
          },
        }),
        this.prisma.salesReturn.findMany({
          where: { businessId },
          select: { dealerId: true, totalAmount: true },
        }),
        this.prisma.payment.findMany({
          where: { businessId },
          select: { dealerId: true, amount: true },
        }),
        this.prisma.purchaseBill.findMany({
          where: { businessId, status: { not: 'CANCELLED' } },
          select: { supplierId: true, totalAmount: true, paidAmount: true },
        }),
        this.prisma.purchaseReturn.findMany({
          where: { businessId },
          select: { supplierId: true, totalAmount: true },
        }),
        this.prisma.supplierPayment.findMany({
          where: { businessId },
          select: { supplierId: true, amount: true },
        }),
        this.prisma.paymentReminderLog.findMany({
          where: { businessId },
          orderBy: { sentAt: 'desc' },
          take: 50,
          include: { dealer: { select: { shopName: true, mobile: true } } },
        }),
      ]);

    const dueDays = business?.defaultDueDays ?? 30;
    const now = Date.now();

    const dealerBalances = dealers.map((d) => {
      const opening = Number(d.openingBalance);
      const billed = invoices
        .filter((i) => i.dealerId === d.id)
        .reduce((s, i) => s + Number(i.totalAmount), 0);
      const ret = returns
        .filter((r) => r.dealerId === d.id)
        .reduce((s, r) => s + Number(r.totalAmount), 0);
      const paid = payments
        .filter((p) => p.dealerId === d.id)
        .reduce((s, p) => s + Number(p.amount), 0);
      const kGave = khataRows
        .filter((k) => k.dealerId === d.id && k.entryType === 'GAVE')
        .reduce((s, k) => s + Number(k.amount), 0);
      const kGot = khataRows
        .filter((k) => k.dealerId === d.id && k.entryType === 'GOT')
        .reduce((s, k) => s + Number(k.amount), 0);

      const netBalance = Number((opening + billed - ret - paid + kGave - kGot).toFixed(2));

      let overdueAmount = 0;
      let maxOverdueDays = 0;
      for (const inv of invoices.filter((i) => i.dealerId === d.id)) {
        const bal = Math.max(0, Number(inv.totalAmount) - Number(inv.paidAmount));
        if (bal <= 0.01) continue;
        const dueAt = inv.dueDate
          ? new Date(inv.dueDate).getTime()
          : new Date(inv.invoiceDate).getTime() + dueDays * 86400_000;
        const days = Math.floor((now - dueAt) / 86400_000);
        if (days > 0) {
          overdueAmount += bal;
          if (days > maxOverdueDays) maxOverdueDays = days;
        }
      }

      return {
        ...d,
        openingBalance: opening,
        creditLimit: Number(d.creditLimit),
        netBalance,
        overdueAmount: Number(overdueAmount.toFixed(2)),
        maxOverdueDays,
      };
    });

    const supplierBalances = suppliers.map((sup) => {
      const opening = Number(sup.openingBalance);
      const billed = bills
        .filter((b) => b.supplierId === sup.id)
        .reduce((s, b) => s + Number(b.totalAmount), 0);
      const ret = purReturns
        .filter((r) => r.supplierId === sup.id)
        .reduce((s, r) => s + Number(r.totalAmount), 0);
      const paid = supPayments
        .filter((p) => p.supplierId === sup.id)
        .reduce((s, p) => s + Number(p.amount), 0);
      const kGave = khataRows
        .filter((k) => k.supplierId === sup.id && k.entryType === 'GAVE')
        .reduce((s, k) => s + Number(k.amount), 0);
      const kGot = khataRows
        .filter((k) => k.supplierId === sup.id && k.entryType === 'GOT')
        .reduce((s, k) => s + Number(k.amount), 0);

      const netPayable = Number((opening + billed - ret - paid - kGave + kGot).toFixed(2));
      return {
        ...sup,
        openingBalance: opening,
        netPayable,
      };
    });

    const totalReceivable = dealerBalances
      .filter((d) => d.netBalance > 0)
      .reduce((s, d) => s + d.netBalance, 0);
    const totalPayable = supplierBalances
      .filter((s) => s.netPayable > 0)
      .reduce((sum, s) => sum + s.netPayable, 0);

    return {
      business,
      totals: {
        youWillGet: Number(totalReceivable.toFixed(2)),
        youWillGive: Number(totalPayable.toFixed(2)),
      },
      dealers: dealerBalances,
      suppliers: supplierBalances,
      entries: khataRows.map((k) => ({
        ...k,
        amount: Number(k.amount),
      })),
      reminderLogs: reminderLogs.map((r) => ({
        ...r,
        overdueAmount: Number(r.overdueAmount),
      })),
    };
  }

  async createEntry(
    user: AuthenticatedUser,
    input: {
      partyType: 'DEALER' | 'SUPPLIER';
      dealerId?: string;
      supplierId?: string;
      entryType: 'GAVE' | 'GOT';
      amount: number;
      entryDate?: string;
      paymentMode?: PaymentMode;
      note?: string;
    },
  ) {
    if (input.amount <= 0) throw new BadRequestException('Amount must be positive');

    let partyName = '';
    if (input.partyType === 'DEALER') {
      if (!input.dealerId) throw new BadRequestException('Select a customer/dealer');
      const dealer = await this.prisma.dealer.findFirst({
        where: { id: input.dealerId, businessId: user.businessId },
      });
      if (!dealer) throw new NotFoundException('Customer/Dealer not found');
      partyName = dealer.shopName || dealer.name;
    } else {
      if (!input.supplierId) throw new BadRequestException('Select a supplier');
      const sup = await this.prisma.supplier.findFirst({
        where: { id: input.supplierId, businessId: user.businessId },
      });
      if (!sup) throw new NotFoundException('Supplier not found');
      partyName = sup.name;
    }

    const mode: PaymentMode = input.paymentMode || 'CASH';
    const entryDate = input.entryDate ? new Date(input.entryDate) : new Date();
    const cashOrBankCode = mode === 'CASH' ? '1001' : '1002';

    const created = await this.prisma.$transaction(async (tx) => {
      const [cashBankAcc, partyAcc] = await Promise.all([
        tx.chartOfAccount.findUnique({
          where: { businessId_code: { businessId: user.businessId, code: cashOrBankCode } },
        }),
        tx.chartOfAccount.findUnique({
          where: {
            businessId_code: {
              businessId: user.businessId,
              code: input.partyType === 'DEALER' ? '1100' : '2100',
            },
          },
        }),
      ]);

      let journalEntryId: string | null = null;
      if (cashBankAcc && partyAcc) {
        const entryNumber = await this.sequenceService.nextNumber(
          tx,
          user.businessId,
          'JOURNAL_ENTRY',
          'KH-',
        );
        const debitParty =
          (input.partyType === 'DEALER' && input.entryType === 'GAVE') ||
          (input.partyType === 'SUPPLIER' && input.entryType === 'GAVE');

        const jv = await tx.journalEntry.create({
          data: {
            businessId: user.businessId,
            entryNumber,
            entryDate,
            referenceType: 'KHATA',
            narration: `Khata (${input.entryType === 'GAVE' ? 'You Gave' : 'You Got'}) • ${partyName}${input.note ? ` — ${input.note}` : ''}`,
            lines: {
              create: debitParty
                ? [
                    { accountId: partyAcc.id, debit: input.amount, credit: 0 },
                    { accountId: cashBankAcc.id, debit: 0, credit: input.amount },
                  ]
                : [
                    { accountId: cashBankAcc.id, debit: input.amount, credit: 0 },
                    { accountId: partyAcc.id, debit: 0, credit: input.amount },
                  ],
            },
          },
        });
        journalEntryId = jv.id;
      }

      return tx.khataEntry.create({
        data: {
          businessId: user.businessId,
          partyType: input.partyType,
          dealerId: input.partyType === 'DEALER' ? input.dealerId : null,
          supplierId: input.partyType === 'SUPPLIER' ? input.supplierId : null,
          entryType: input.entryType,
          amount: Number(input.amount.toFixed(2)),
          entryDate,
          paymentMode: mode,
          note: input.note?.trim() || null,
          journalEntryId,
        },
        include: {
          dealer: { select: { id: true, shopName: true, name: true, mobile: true } },
          supplier: { select: { id: true, name: true, mobile: true } },
        },
      });
    });

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'KHATA_ENTRY_CREATED',
      entityType: 'KhataEntry',
      entityId: created.id,
      newValues: {
        partyType: input.partyType,
        entryType: input.entryType,
        amount: input.amount,
      },
    });

    return { ...created, amount: Number(created.amount) };
  }

  async ensurePortalToken(businessId: string, dealerId: string): Promise<string> {
    const dealer = await this.prisma.dealer.findFirst({
      where: { id: dealerId, businessId },
      select: { id: true, portalToken: true },
    });
    if (!dealer) throw new NotFoundException('Dealer not found');
    if (dealer.portalToken) return dealer.portalToken;

    const token = crypto.randomBytes(16).toString('hex');
    await this.prisma.dealer.update({
      where: { id: dealer.id },
      data: { portalToken: token },
    });
    return token;
  }

  async sendOverdueReminder(
    user: AuthenticatedUser,
    input: {
      dealerId: string;
      channel?: 'WHATSAPP' | 'PUSH' | 'SMS';
      customMessage?: string;
      portalOrigin?: string;
    },
  ) {
    const summary = await this.listSummary(user.businessId);
    const dealer = summary.dealers.find((d) => d.id === input.dealerId);
    if (!dealer) throw new NotFoundException('Customer/Dealer not found');

    const token = dealer.portalToken || (await this.ensurePortalToken(user.businessId, dealer.id));
    const bizName = summary.business?.name || 'D.G.Yard One';
    const dueAmt = Math.max(0, dealer.netBalance);
    const portalPath = `/statement?token=${token}`;
    const portalUrl = input.portalOrigin ? `${input.portalOrigin.replace(/\/$/, '')}${portalPath}` : portalPath;
    const upiUri = this.buildUpiUri(
      summary.business?.upiId,
      summary.business?.upiPayeeName || bizName,
      dueAmt,
      `Payment to ${bizName}`,
    );

    const message =
      input.customMessage?.trim() ||
      [
        `Hello ${dealer.shopName || dealer.name},`,
        `Payment reminder from *${bizName}*.`,
        `Total Pending Balance: *₹${dueAmt.toFixed(2)}*${dealer.overdueAmount > 0 ? ` (Overdue: ₹${dealer.overdueAmount.toFixed(2)}, ${dealer.maxOverdueDays} days)` : ''}.`,
        summary.business?.upiId ? `Pay via UPI ID: *${summary.business.upiId}*` : null,
        `View Live Statement & Bills: ${portalUrl}`,
        `Thank you!`,
      ]
        .filter(Boolean)
        .join('\n');

    const log = await this.prisma.paymentReminderLog.create({
      data: {
        businessId: user.businessId,
        dealerId: dealer.id,
        channel: input.channel || 'WHATSAPP',
        overdueAmount: dueAmt,
        message,
      },
    });

    if (input.channel === 'PUSH') {
      void this.notificationsService?.notifyRoles({
        businessId: user.businessId,
        roleCodes: ['OWNER', 'ACCOUNTANT', 'SALES_MANAGER'],
        excludeMemberId: user.memberId,
        requiredAnyPermissions: [PERMISSIONS.COLLECTIONS_VIEW, PERMISSIONS.ACCOUNTING_VIEW],
        eventType: 'PAYMENT_REMINDER_LOGGED',
        title: `Payment Reminder Sent • ${dealer.shopName}`,
        body: `Pending ₹${dueAmt.toFixed(2)} reminder logged for ${dealer.shopName}.`,
        targetScreen: 'khata',
      });
    }

    const digits = (dealer.mobile || '').replace(/\D/g, '');
    const waPhone = digits.length === 10 ? `91${digits}` : digits;
    const whatsappUrl = `https://wa.me/${waPhone}?text=${encodeURIComponent(message)}`;
    const cloudApiSent =
      (input.channel || 'WHATSAPP') === 'WHATSAPP'
        ? await this.dispatchWhatsAppCloudReminder(dealer.mobile || '', message)
        : false;

    return {
      log: { ...log, overdueAmount: Number(log.overdueAmount) },
      cloudApiSent,
      whatsappUrl,
      message,
      portalPath,
      portalToken: token,
      upiUri,
      dealer: {
        id: dealer.id,
        shopName: dealer.shopName,
        mobile: dealer.mobile,
        netBalance: dueAmt,
      },
    };
  }

  @Cron('0 9 * * *')
  async runDailyOverdueReminders() {
    const businesses = await this.prisma.business.findMany({
      where: { isActive: true, autoRemindEnabled: true },
      select: { id: true, name: true, upiId: true, upiPayeeName: true },
    });

    const since = new Date(Date.now() - 24 * 3600_000);
    for (const biz of businesses) {
      try {
        const summary = await this.listSummary(biz.id);
        const overdueDealers = summary.dealers.filter((d) => d.overdueAmount > 0 && d.netBalance > 0);
        if (overdueDealers.length === 0) continue;

        const recentLogs = await this.prisma.paymentReminderLog.findMany({
          where: { businessId: biz.id, sentAt: { gte: since } },
          select: { dealerId: true },
        });
        const recentlyReminded = new Set(recentLogs.map((r) => r.dealerId));

        let dispatchedCount = 0;
        for (const d of overdueDealers) {
          if (recentlyReminded.has(d.id)) continue;
          const token = d.portalToken || (await this.ensurePortalToken(biz.id, d.id));
          const msg = [
            `Hello ${d.shopName || d.name},`,
            `Automated Payment Reminder from *${biz.name}*.`,
            `Overdue Balance: *₹${d.overdueAmount.toFixed(2)}* (${d.maxOverdueDays} days overdue). Total Due: ₹${d.netBalance.toFixed(2)}.`,
            biz.upiId ? `Pay via UPI ID: *${biz.upiId}*` : null,
            `Statement Link Token: ${token}`,
          ]
            .filter(Boolean)
            .join('\n');

          await this.prisma.paymentReminderLog.create({
            data: {
              businessId: biz.id,
              dealerId: d.id,
              channel: 'AUTO_CRON',
              overdueAmount: d.netBalance,
              message: msg,
            },
          });
          await this.dispatchWhatsAppCloudReminder(d.mobile || '', msg);
          dispatchedCount++;
        }

        if (dispatchedCount > 0) {
          void this.notificationsService?.notifyRoles({
            businessId: biz.id,
            roleCodes: ['OWNER', 'ACCOUNTANT', 'SALES_MANAGER'],
            requiredAnyPermissions: [PERMISSIONS.COLLECTIONS_VIEW, PERMISSIONS.ACCOUNTING_VIEW],
            eventType: 'AUTO_OVERDUE_REMINDERS',
            title: `Auto Reminders Logged • ${dispatchedCount} Overdue Parties`,
            body: `Daily scheduler logged payment reminders for ${dispatchedCount} overdue customer(s) in ${biz.name}.`,
            targetScreen: 'khata',
          });
        }
      } catch (err) {
        this.logger.warn(`Auto reminder cron failed for business ${biz.id}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  async getPublicStatementByToken(token: string) {
    const cleanToken = token?.trim();
    if (!cleanToken) throw new NotFoundException('Invalid statement token');

    const dealer = await this.prisma.dealer.findUnique({
      where: { portalToken: cleanToken },
      include: {
        business: {
          select: {
            id: true,
            name: true,
            legalName: true,
            tagline: true,
            phone: true,
            email: true,
            gstin: true,
            address: true,
            city: true,
            state: true,
            pinCode: true,
            logoDataUrl: true,
            upiId: true,
            upiPayeeName: true,
            defaultDueDays: true,
          },
        },
        addresses: { where: { isPrimary: true }, take: 1 },
      },
    });
    if (!dealer) throw new NotFoundException('Customer statement link is invalid or expired');

    const [invoices, returns, payments, khataEntries] = await Promise.all([
      this.prisma.salesInvoice.findMany({
        where: { dealerId: dealer.id, status: { not: 'CANCELLED' } },
        orderBy: { invoiceDate: 'desc' },
        take: 100,
        select: {
          id: true,
          invoiceNumber: true,
          invoiceDate: true,
          dueDate: true,
          totalAmount: true,
          paidAmount: true,
          status: true,
          currencyCode: true,
          foreignTotalAmount: true,
        },
      }),
      this.prisma.salesReturn.findMany({
        where: { dealerId: dealer.id },
        orderBy: { returnDate: 'desc' },
        take: 50,
        select: { id: true, returnNumber: true, returnDate: true, totalAmount: true },
      }),
      this.prisma.payment.findMany({
        where: { dealerId: dealer.id },
        orderBy: { paymentDate: 'desc' },
        take: 100,
        select: { id: true, receiptNumber: true, paymentDate: true, amount: true, paymentMode: true },
      }),
      this.prisma.khataEntry.findMany({
        where: { dealerId: dealer.id },
        orderBy: { entryDate: 'desc' },
        take: 100,
      }),
    ]);

    const opening = Number(dealer.openingBalance);
    const totalBilled = invoices.reduce((s, i) => s + Number(i.totalAmount), 0);
    const totalReturns = returns.reduce((s, r) => s + Number(r.totalAmount), 0);
    const totalPaid = payments.reduce((s, p) => s + Number(p.amount), 0);
    const khataGave = khataEntries.filter((k) => k.entryType === 'GAVE').reduce((s, k) => s + Number(k.amount), 0);
    const khataGot = khataEntries.filter((k) => k.entryType === 'GOT').reduce((s, k) => s + Number(k.amount), 0);
    const netBalance = Number((opening + totalBilled - totalReturns - totalPaid + khataGave - khataGot).toFixed(2));

    const upiUri = this.buildUpiUri(
      dealer.business.upiId,
      dealer.business.upiPayeeName || dealer.business.name,
      Math.max(0, netBalance),
      `Statement Balance ${dealer.shopName}`,
    );

    return {
      business: dealer.business,
      dealer: {
        id: dealer.id,
        name: dealer.name,
        shopName: dealer.shopName,
        mobile: dealer.mobile,
        gstin: dealer.gstin,
        loyaltyPoints: dealer.loyaltyPoints,
        address: dealer.addresses[0] ?? null,
      },
      summary: {
        openingBalance: opening,
        totalBilled: Number(totalBilled.toFixed(2)),
        totalReturns: Number(totalReturns.toFixed(2)),
        totalPaid: Number(totalPaid.toFixed(2)),
        khataNet: Number((khataGave - khataGot).toFixed(2)),
        netBalance,
        upiUri,
      },
      invoices: invoices.map((i) => ({
        ...i,
        totalAmount: Number(i.totalAmount),
        paidAmount: Number(i.paidAmount),
        balanceAmount: Number(Math.max(0, Number(i.totalAmount) - Number(i.paidAmount)).toFixed(2)),
      })),
      payments: payments.map((p) => ({ ...p, amount: Number(p.amount) })),
      khataEntries: khataEntries.map((k) => ({ ...k, amount: Number(k.amount) })),
    };
  }
}
