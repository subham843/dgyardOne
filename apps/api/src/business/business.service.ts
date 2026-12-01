import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import type { AccountType, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class BusinessService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  async getPreferences(businessId: string) {
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: {
        id: true,
        name: true,
        legalName: true,
        tagline: true,
        gstin: true,
        phone: true,
        email: true,
        address: true,
        city: true,
        state: true,
        pinCode: true,
        logoDataUrl: true,
        invoicePageSize: true,
        invoiceFooterNote: true,
        allowNegativeStock: true,
        enableBatchNumber: true,
        enableMfgDate: true,
        enableExpiryDate: true,
        workingHoursStart: true,
        workingHoursEnd: true,
        photoRetentionDays: true,
      },
    });
    if (!business) throw new NotFoundException('Business not found');
    return business;
  }

  async getSettings(businessId: string) {
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      include: {
        branches: { orderBy: [{ isDefault: 'desc' }, { name: 'asc' }] },
        godowns: {
          include: { branch: { select: { id: true, name: true, code: true } } },
          orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
        },
      },
    });
    if (!business) throw new NotFoundException('Business not found');
    return business;
  }

  async updateSettings(
    businessId: string,
    actorMemberId: string,
    data: {
      name?: string;
      legalName?: string | null;
      tagline?: string | null;
      gstin?: string | null;
      phone?: string | null;
      email?: string | null;
      address?: string | null;
      city?: string | null;
      state?: string | null;
      pinCode?: string | null;
      logoDataUrl?: string | null;
      invoicePageSize?: string;
      invoiceFooterNote?: string | null;
      allowNegativeStock?: boolean;
      workingHoursStart?: string;
      workingHoursEnd?: string;
      photoRetentionDays?: number;
      enableBatchNumber?: boolean;
      enableMfgDate?: boolean;
      enableExpiryDate?: boolean;
    },
  ) {
    const existing = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!existing) throw new NotFoundException('Business not found');

    const cleanedData = {
      ...data,
      email: data.email === '' ? null : data.email,
    };

    const updated = await this.prisma.business.update({
      where: { id: businessId },
      data: cleanedData,
    });

    await this.auditService.record({
      businessId,
      memberId: actorMemberId,
      action: 'BUSINESS_SETTINGS_UPDATED',
      entityType: 'Business',
      entityId: businessId,
      oldValues: {
        allowNegativeStock: existing.allowNegativeStock,
        workingHoursStart: existing.workingHoursStart,
        workingHoursEnd: existing.workingHoursEnd,
        photoRetentionDays: existing.photoRetentionDays,
        enableBatchNumber: existing.enableBatchNumber,
        enableMfgDate: existing.enableMfgDate,
        enableExpiryDate: existing.enableExpiryDate,
      },
      newValues: data,
    });

    return updated;
  }

  async createBranch(
    businessId: string,
    actorMemberId: string,
    data: {
      code: string;
      name: string;
      phone?: string;
      address?: string;
      city?: string;
      state?: string;
      pinCode?: string;
    },
  ) {
    const exists = await this.prisma.branch.findUnique({
      where: { businessId_code: { businessId, code: data.code.toUpperCase() } },
    });
    if (exists) throw new ConflictException('Branch code already exists');

    const branch = await this.prisma.branch.create({
      data: {
        businessId,
        code: data.code.toUpperCase(),
        name: data.name,
        phone: data.phone,
        address: data.address,
        city: data.city,
        state: data.state,
        pinCode: data.pinCode,
      },
    });

    await this.auditService.record({
      businessId,
      memberId: actorMemberId,
      action: 'BRANCH_CREATED',
      entityType: 'Branch',
      entityId: branch.id,
      newValues: { code: branch.code, name: branch.name },
    });

    return branch;
  }

  async createGodown(
    businessId: string,
    actorMemberId: string,
    data: { branchId: string; code: string; name: string; address?: string },
  ) {
    const branch = await this.prisma.branch.findFirst({
      where: { id: data.branchId, businessId },
    });
    if (!branch) throw new NotFoundException('Branch not found');

    const exists = await this.prisma.godown.findUnique({
      where: { businessId_code: { businessId, code: data.code.toUpperCase() } },
    });
    if (exists) throw new ConflictException('Godown code already exists');

    const godown = await this.prisma.godown.create({
      data: {
        businessId,
        branchId: data.branchId,
        code: data.code.toUpperCase(),
        name: data.name,
        address: data.address,
      },
    });

    await this.auditService.record({
      businessId,
      memberId: actorMemberId,
      action: 'GODOWN_CREATED',
      entityType: 'Godown',
      entityId: godown.id,
      newValues: { code: godown.code, name: godown.name, branchId: godown.branchId },
    });

    return godown;
  }

  async exportBackup(businessId: string, actorMemberId: string) {
    const [
      business,
      branches,
      godowns,
      companies,
      brands,
      categories,
      units,
      products,
      batches,
      inventoryBalances,
      suppliers,
      purchaseBills,
      purchaseReturns,
      supplierPayments,
      dealers,
      salesOrders,
      salesInvoices,
      salesReturns,
      creditNotes,
      payments,
      chartOfAccounts,
      journalEntries,
      expenses,
      bankAccounts,
    ] = await Promise.all([
      this.prisma.business.findUnique({ where: { id: businessId } }),
      this.prisma.branch.findMany({ where: { businessId } }),
      this.prisma.godown.findMany({ where: { businessId } }),
      this.prisma.company.findMany({ where: { businessId } }),
      this.prisma.brand.findMany({ where: { businessId } }),
      this.prisma.category.findMany({ where: { businessId } }),
      this.prisma.unit.findMany({ where: { businessId } }),
      this.prisma.product.findMany({ where: { businessId } }),
      this.prisma.productBatch.findMany({ where: { businessId } }),
      this.prisma.inventoryBalance.findMany({ where: { businessId } }),
      this.prisma.supplier.findMany({ where: { businessId } }),
      this.prisma.purchaseBill.findMany({ where: { businessId }, include: { items: true } }),
      this.prisma.purchaseReturn.findMany({ where: { businessId }, include: { items: true } }),
      this.prisma.supplierPayment.findMany({ where: { businessId } }),
      this.prisma.dealer.findMany({ where: { businessId }, include: { addresses: true } }),
      this.prisma.salesOrder.findMany({ where: { businessId }, include: { items: true } }),
      this.prisma.salesInvoice.findMany({ where: { businessId }, include: { items: true } }),
      this.prisma.salesReturn.findMany({ where: { businessId }, include: { items: true } }),
      this.prisma.creditNote.findMany({ where: { businessId } }),
      this.prisma.payment.findMany({
        where: { businessId },
        include: { allocations: true, instrument: true },
      }),
      this.prisma.chartOfAccount.findMany({ where: { businessId } }),
      this.prisma.journalEntry.findMany({ where: { businessId }, include: { lines: true } }),
      this.prisma.expense.findMany({ where: { businessId } }),
      this.prisma.bankAccount.findMany({ where: { businessId } }),
    ]);

    await this.auditService.record({
      businessId,
      memberId: actorMemberId,
      action: 'BUSINESS_BACKUP_EXPORTED',
      entityType: 'Business',
      entityId: businessId,
      newValues: {
        products: products.length,
        dealers: dealers.length,
        salesInvoices: salesInvoices.length,
        purchaseBills: purchaseBills.length,
      },
    });

    return {
      version: '1.0',
      exportedAt: new Date().toISOString(),
      business,
      branches,
      godowns,
      companies,
      brands,
      categories,
      units,
      products,
      batches,
      inventoryBalances,
      suppliers,
      purchaseBills,
      purchaseReturns,
      supplierPayments,
      dealers,
      salesOrders,
      salesInvoices,
      salesReturns,
      creditNotes,
      payments,
      chartOfAccounts,
      journalEntries,
      expenses,
      bankAccounts,
    };
  }

  async restoreBackup(
    businessId: string,
    actorMemberId: string,
    input: { mode: 'PREVIEW' | 'MERGE'; backup: Record<string, unknown> },
  ) {
    const b = input.backup;
    if (!b || b.version !== '1.0') {
      throw new BadRequestException('Invalid backup file format (expected version 1.0 JSON)');
    }

    const asArray = <T>(key: string): T[] => (Array.isArray(b[key]) ? (b[key] as T[]) : []);

    const companies = asArray<{ name: string; isActive?: boolean }>('companies');
    const units = asArray<{ name: string; shortCode: string }>('units');
    const chartOfAccounts = asArray<{
      code: string;
      name: string;
      type: AccountType;
      isSystem?: boolean;
      isActive?: boolean;
    }>('chartOfAccounts');
    const products = asArray<{
      sku: string;
      name: string;
      barcode?: string | null;
      hsnCode?: string | null;
      taxPercent?: number;
      purchasePrice?: number;
      sellingPrice?: number;
      dealerPrice?: number;
      mrp?: number;
      minStockLevel?: number;
      isActive?: boolean;
    }>('products');
    const suppliers = asArray<{
      name: string;
      mobile: string;
      email?: string | null;
      gstin?: string | null;
      openingBalance?: number;
      isActive?: boolean;
    }>('suppliers');
    const dealers = asArray<{
      name: string;
      shopName: string;
      mobile: string;
      gstin?: string | null;
      creditLimit?: number;
      openingBalance?: number;
      isActive?: boolean;
    }>('dealers');

    const summary = {
      exportedAt: typeof b.exportedAt === 'string' ? b.exportedAt : null,
      companies: companies.length,
      units: units.length,
      chartOfAccounts: chartOfAccounts.length,
      products: products.length,
      suppliers: suppliers.length,
      dealers: dealers.length,
      salesInvoices: asArray('salesInvoices').length,
      purchaseBills: asArray('purchaseBills').length,
      journalEntries: asArray('journalEntries').length,
    };

    if (input.mode === 'PREVIEW') {
      return { mode: 'PREVIEW', summary };
    }

    const restored = { companies: 0, units: 0, chartOfAccounts: 0, products: 0, suppliers: 0, dealers: 0 };

    await this.prisma.$transaction(
      async (tx) => {
        for (const c of companies) {
          if (!c.name) continue;
          await tx.company.upsert({
            where: { businessId_name: { businessId, name: c.name } },
            update: { isActive: c.isActive ?? true },
            create: { businessId, name: c.name, isActive: c.isActive ?? true },
          });
          restored.companies += 1;
        }

        for (const u of units) {
          if (!u.shortCode || !u.name) continue;
          await tx.unit.upsert({
            where: { businessId_shortCode: { businessId, shortCode: u.shortCode } },
            update: { name: u.name },
            create: { businessId, name: u.name, shortCode: u.shortCode },
          });
          restored.units += 1;
        }

        for (const acc of chartOfAccounts) {
          if (!acc.code || !acc.name || !acc.type) continue;
          await tx.chartOfAccount.upsert({
            where: { businessId_code: { businessId, code: acc.code } },
            update: { name: acc.name, isActive: acc.isActive ?? true },
            create: {
              businessId,
              code: acc.code,
              name: acc.name,
              type: acc.type,
              isSystem: acc.isSystem ?? false,
              isActive: acc.isActive ?? true,
            },
          });
          restored.chartOfAccounts += 1;
        }

        for (const p of products) {
          if (!p.sku || !p.name) continue;
          await tx.product.upsert({
            where: { businessId_sku: { businessId, sku: p.sku } },
            update: {
              name: p.name,
              hsnCode: p.hsnCode ?? null,
              taxPercent: Number(p.taxPercent ?? 0),
              purchasePrice: Number(p.purchasePrice ?? 0),
              sellingPrice: Number(p.sellingPrice ?? 0),
              dealerPrice: Number(p.dealerPrice ?? 0),
              mrp: Number(p.mrp ?? 0),
              minStockLevel: Number(p.minStockLevel ?? 0),
              isActive: p.isActive ?? true,
            },
            create: {
              businessId,
              sku: p.sku,
              name: p.name,
              barcode: p.barcode ?? null,
              hsnCode: p.hsnCode ?? null,
              taxPercent: Number(p.taxPercent ?? 0),
              purchasePrice: Number(p.purchasePrice ?? 0),
              sellingPrice: Number(p.sellingPrice ?? 0),
              dealerPrice: Number(p.dealerPrice ?? 0),
              mrp: Number(p.mrp ?? 0),
              minStockLevel: Number(p.minStockLevel ?? 0),
              isActive: p.isActive ?? true,
            },
          });
          restored.products += 1;
        }

        for (const s of suppliers) {
          if (!s.name || !s.mobile) continue;
          const existing = await tx.supplier.findFirst({
            where: { businessId, mobile: s.mobile },
          });
          if (!existing) {
            await tx.supplier.create({
              data: {
                businessId,
                name: s.name,
                mobile: s.mobile,
                email: s.email ?? null,
                gstin: s.gstin ?? null,
                openingBalance: Number(s.openingBalance ?? 0),
                isActive: s.isActive ?? true,
              },
            });
            restored.suppliers += 1;
          }
        }

        for (const d of dealers) {
          if (!d.shopName || !d.mobile) continue;
          const existing = await tx.dealer.findFirst({
            where: { businessId, mobile: d.mobile },
          });
          if (!existing) {
            await tx.dealer.create({
              data: {
                businessId,
                name: d.name || d.shopName,
                shopName: d.shopName,
                mobile: d.mobile,
                gstin: d.gstin ?? null,
                creditLimit: Number(d.creditLimit ?? 0),
                openingBalance: Number(d.openingBalance ?? 0),
                isActive: d.isActive ?? true,
              },
            });
            restored.dealers += 1;
          }
        }
      },
      { timeout: 25000, maxWait: 10000 },
    );

    await this.auditService.record({
      businessId,
      memberId: actorMemberId,
      action: 'BUSINESS_BACKUP_RESTORED',
      entityType: 'Business',
      entityId: businessId,
      newValues: restored,
    });

    return { mode: 'MERGE', summary, restored };
  }

  async getAppRelease(businessId: string) {
    const setting = await this.prisma.appSetting.findUnique({
      where: { businessId_key: { businessId, key: 'MOBILE_APP_RELEASE' } },
    });
    if (!setting) {
      return {
        latestVersion: '0.1.0',
        minVersion: null,
        apkUrl: null,
        releaseNotes: null,
        forceUpdate: false,
        updatedAt: null,
      };
    }
    const val = (setting.value ?? {}) as Record<string, unknown>;
    return {
      latestVersion: typeof val.latestVersion === 'string' ? val.latestVersion : '0.1.0',
      minVersion: typeof val.minVersion === 'string' ? val.minVersion : null,
      apkUrl: typeof val.apkUrl === 'string' ? val.apkUrl : null,
      releaseNotes: typeof val.releaseNotes === 'string' ? val.releaseNotes : null,
      forceUpdate: Boolean(val.forceUpdate),
      updatedAt: setting.updatedAt,
    };
  }

  async updateAppRelease(
    businessId: string,
    actorMemberId: string,
    input: {
      latestVersion: string;
      minVersion?: string | null;
      apkUrl?: string | null;
      releaseNotes?: string | null;
      forceUpdate?: boolean;
      notifyAllUsers?: boolean;
    },
  ) {
    const payload: Prisma.InputJsonObject = {
      latestVersion: input.latestVersion.trim(),
      minVersion: input.minVersion?.trim() || null,
      apkUrl: input.apkUrl?.trim() || null,
      releaseNotes: input.releaseNotes?.trim() || null,
      forceUpdate: Boolean(input.forceUpdate),
    };

    const saved = await this.prisma.appSetting.upsert({
      where: { businessId_key: { businessId, key: 'MOBILE_APP_RELEASE' } },
      create: { businessId, key: 'MOBILE_APP_RELEASE', value: payload },
      update: { value: payload },
    });

    await this.auditService.record({
      businessId,
      memberId: actorMemberId,
      action: 'MOBILE_APP_RELEASE_UPDATED',
      entityType: 'AppSetting',
      entityId: saved.id,
      newValues: { ...payload },
    });

    if (input.notifyAllUsers) {
      void this.notificationsService?.sendCustomNotification({
        businessId,
        audience: 'ALL',
        title: `App Update Available • v${payload.latestVersion}`,
        body:
          (payload.releaseNotes as string | null) ||
          `A new version (v${payload.latestVersion}) of CosmoTrack ERP is ready. Open Settings or Update prompt to install.`,
        targetScreen: 'settings',
      });
    }

    return {
      latestVersion: payload.latestVersion as string,
      minVersion: payload.minVersion as string | null,
      apkUrl: payload.apkUrl as string | null,
      releaseNotes: payload.releaseNotes as string | null,
      forceUpdate: Boolean(payload.forceUpdate),
      updatedAt: saved.updatedAt,
    };
  }
}
