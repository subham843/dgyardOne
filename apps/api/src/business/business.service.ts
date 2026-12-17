import zlib from 'node:zlib';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { INDUSTRY_PRESETS, type IndustryProfileCode } from '@dgyard/shared';
import type { AccountType, Prisma } from '@prisma/client';
import { AuditService } from '../audit/audit.service';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { decryptCosmoBackup, encryptCosmoBackup } from './backup-crypto';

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
        industryType: true,
        allowNegativeStock: true,
        enableBatchNumber: true,
        enableMfgDate: true,
        enableExpiryDate: true,
        enableVariantMatrix: true,
        enableSerialTracking: true,
        enableMultiUom: true,
        enableBomProduction: true,
        upiId: true,
        upiPayeeName: true,
        defaultTdsPercent: true,
        defaultTcsPercent: true,
        gstScheme: true,
        compositionRatePercent: true,
        creditLimitMode: true,
        defaultDueDays: true,
        overdueInterestPercent: true,
        autoRemindEnabled: true,
        einvoiceEnabled: true,
        gstPortalGspProvider: true,
        gstPortalUsername: true,
        baseCurrency: true,
        loyaltyPointsPer100: true,
        loyaltyRedeemValue: true,
        workingHoursStart: true,
        workingHoursEnd: true,
        photoRetentionDays: true,
      },
    });
    if (!business) throw new NotFoundException('Business not found');
    const branding = await this.getPrintBranding(businessId);
    return {
      ...business,
      ...branding,
      defaultTdsPercent: Number(business.defaultTdsPercent),
      defaultTcsPercent: Number(business.defaultTcsPercent),
      compositionRatePercent: Number(business.compositionRatePercent),
      overdueInterestPercent: Number(business.overdueInterestPercent),
      loyaltyRedeemValue: Number(business.loyaltyRedeemValue),
    };
  }

  private async getPrintBranding(businessId: string): Promise<{
    signatureDataUrl: string | null;
    stampDataUrl: string | null;
    paymentQrDataUrl: string | null;
    digitalSignatureEnabled: boolean;
    signatoryName: string | null;
    signatoryDesignation: string | null;
    defaultPrintFormat: 'CLASSIC' | 'MODERN' | 'COMPACT';
  }> {
    const setting = await this.prisma.appSetting.findUnique({
      where: { businessId_key: { businessId, key: 'PRINT_BRANDING' } },
    });
    const val = (setting?.value ?? {}) as Record<string, unknown>;
    const rawFormat = typeof val.defaultPrintFormat === 'string' ? val.defaultPrintFormat : 'CLASSIC';
    const defaultPrintFormat =
      rawFormat === 'MODERN' || rawFormat === 'COMPACT' ? rawFormat : 'CLASSIC';
    return {
      signatureDataUrl: typeof val.signatureDataUrl === 'string' ? val.signatureDataUrl : null,
      stampDataUrl: typeof val.stampDataUrl === 'string' ? val.stampDataUrl : null,
      paymentQrDataUrl: typeof val.paymentQrDataUrl === 'string' ? val.paymentQrDataUrl : null,
      digitalSignatureEnabled: Boolean(val.digitalSignatureEnabled),
      signatoryName: typeof val.signatoryName === 'string' ? val.signatoryName : null,
      signatoryDesignation:
        typeof val.signatoryDesignation === 'string' ? val.signatoryDesignation : null,
      defaultPrintFormat,
    };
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
    const branding = await this.getPrintBranding(businessId);
    return { ...business, ...branding };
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
      industryType?: IndustryProfileCode;
      applyIndustryPreset?: boolean;
      allowNegativeStock?: boolean;
      workingHoursStart?: string;
      workingHoursEnd?: string;
      photoRetentionDays?: number;
      enableBatchNumber?: boolean;
      enableMfgDate?: boolean;
      enableExpiryDate?: boolean;
      enableVariantMatrix?: boolean;
      enableSerialTracking?: boolean;
      enableMultiUom?: boolean;
      enableBomProduction?: boolean;
      upiId?: string | null;
      upiPayeeName?: string | null;
      defaultTdsPercent?: number;
      defaultTcsPercent?: number;
      gstScheme?: string;
      compositionRatePercent?: number;
      creditLimitMode?: string;
      defaultDueDays?: number;
      overdueInterestPercent?: number;
      autoRemindEnabled?: boolean;
      einvoiceEnabled?: boolean;
      gstPortalGspProvider?: string | null;
      gstPortalUsername?: string | null;
      baseCurrency?: string;
      loyaltyPointsPer100?: number;
      loyaltyRedeemValue?: number;
      signatureDataUrl?: string | null;
      stampDataUrl?: string | null;
      paymentQrDataUrl?: string | null;
      digitalSignatureEnabled?: boolean;
      signatoryName?: string | null;
      signatoryDesignation?: string | null;
      defaultPrintFormat?: 'CLASSIC' | 'MODERN' | 'COMPACT';
    },
  ) {
    const existing = await this.prisma.business.findUnique({ where: { id: businessId } });
    if (!existing) throw new NotFoundException('Business not found');

    const {
      applyIndustryPreset,
      signatureDataUrl,
      stampDataUrl,
      paymentQrDataUrl,
      digitalSignatureEnabled,
      signatoryName,
      signatoryDesignation,
      defaultPrintFormat,
      ...rest
    } = data;
    const presetFlags =
      applyIndustryPreset && data.industryType && INDUSTRY_PRESETS[data.industryType]
        ? INDUSTRY_PRESETS[data.industryType].flags
        : {};

    const cleanedData = {
      ...presetFlags,
      ...rest,
      email: rest.email === '' ? null : rest.email,
      upiId: rest.upiId === '' ? null : rest.upiId?.trim(),
      upiPayeeName: rest.upiPayeeName === '' ? null : rest.upiPayeeName?.trim(),
    };

    const updated = await this.prisma.business.update({
      where: { id: businessId },
      data: cleanedData,
    });

    const hasBrandingPatch =
      signatureDataUrl !== undefined ||
      stampDataUrl !== undefined ||
      paymentQrDataUrl !== undefined ||
      digitalSignatureEnabled !== undefined ||
      signatoryName !== undefined ||
      signatoryDesignation !== undefined ||
      defaultPrintFormat !== undefined;

    if (hasBrandingPatch) {
      const prevBranding = await this.getPrintBranding(businessId);
      const nextBranding: Prisma.InputJsonObject = {
        signatureDataUrl:
          signatureDataUrl === undefined ? prevBranding.signatureDataUrl : signatureDataUrl || null,
        stampDataUrl:
          stampDataUrl === undefined ? prevBranding.stampDataUrl : stampDataUrl || null,
        paymentQrDataUrl:
          paymentQrDataUrl === undefined ? prevBranding.paymentQrDataUrl : paymentQrDataUrl || null,
        digitalSignatureEnabled:
          digitalSignatureEnabled === undefined
            ? prevBranding.digitalSignatureEnabled
            : Boolean(digitalSignatureEnabled),
        signatoryName:
          signatoryName === undefined
            ? prevBranding.signatoryName
            : signatoryName?.trim() || null,
        signatoryDesignation:
          signatoryDesignation === undefined
            ? prevBranding.signatoryDesignation
            : signatoryDesignation?.trim() || null,
        defaultPrintFormat: defaultPrintFormat ?? prevBranding.defaultPrintFormat,
      };
      await this.prisma.appSetting.upsert({
        where: { businessId_key: { businessId, key: 'PRINT_BRANDING' } },
        create: { businessId, key: 'PRINT_BRANDING', value: nextBranding },
        update: { value: nextBranding },
      });
    }

    const finalBranding = await this.getPrintBranding(businessId);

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

    return { ...updated, ...finalBranding };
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

  async exportEncryptedBackup(businessId: string, actorMemberId: string, password?: string) {
    const payload = await this.exportBackup(businessId, actorMemberId);
    return {
      format: 'COSMOTRACK_BAK_V1',
      filename: `cosmotrack-backup-${new Date().toISOString().slice(0, 10)}.cosmobak`,
      content: encryptCosmoBackup(payload as unknown as Record<string, unknown>, password),
    };
  }

  async createCloudBackup(
    businessId: string,
    actorMemberId: string,
    input: { label?: string; note?: string },
  ) {
    const business = await this.prisma.business.findUnique({
      where: { id: businessId },
      select: { id: true, name: true, planTier: true, cloudBackupEnabled: true },
    });
    if (!business) throw new NotFoundException('Business not found');
    if (!business.cloudBackupEnabled && business.planTier === 'OFFLINE') {
      throw new ForbiddenException(
        'Cloud Backup is locked on Offline Edition. Upgrade to Cloud or Hybrid plan to store snapshots in cloud.',
      );
    }

    const payload = await this.exportBackup(businessId, actorMemberId);
    const compressedPayload = zlib.gzipSync(Buffer.from(JSON.stringify(payload), 'utf8'));
    const recordSummary: Prisma.InputJsonObject = {
      exportedAt: payload.exportedAt,
      products: payload.products.length,
      dealers: payload.dealers.length,
      suppliers: payload.suppliers.length,
      salesInvoices: payload.salesInvoices.length,
      purchaseBills: payload.purchaseBills.length,
      journalEntries: payload.journalEntries.length,
    };

    const created = await this.prisma.cloudBackupSnapshot.create({
      data: {
        businessId,
        label:
          input.label?.trim() ||
          `Cloud Backup ${new Date().toLocaleDateString('en-IN')} ${new Date().toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`,
        note: input.note?.trim() || null,
        sizeBytes: compressedPayload.length,
        recordSummary,
        compressedPayload,
        createdByMemberId: actorMemberId,
      },
      select: {
        id: true,
        label: true,
        note: true,
        sizeBytes: true,
        recordSummary: true,
        createdAt: true,
      },
    });

    // Retain newest 25 cloud snapshots per business cleanly
    const older = await this.prisma.cloudBackupSnapshot.findMany({
      where: { businessId },
      orderBy: { createdAt: 'desc' },
      skip: 25,
      select: { id: true },
    });
    if (older.length > 0) {
      await this.prisma.cloudBackupSnapshot.deleteMany({
        where: { id: { in: older.map((o) => o.id) } },
      });
    }

    return created;
  }

  listCloudBackups(businessId: string) {
    return this.prisma.cloudBackupSnapshot.findMany({
      where: { businessId },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        label: true,
        note: true,
        sizeBytes: true,
        recordSummary: true,
        createdAt: true,
      },
    });
  }

  async getCloudBackupPayload(businessId: string, snapshotId: string) {
    const snap = await this.prisma.cloudBackupSnapshot.findFirst({
      where: { id: snapshotId, businessId },
    });
    if (!snap) throw new NotFoundException('Cloud backup snapshot not found');
    const jsonText = zlib.gunzipSync(Buffer.from(snap.compressedPayload)).toString('utf8');
    return JSON.parse(jsonText) as Record<string, unknown>;
  }

  async deleteCloudBackup(businessId: string, snapshotId: string) {
    const existing = await this.prisma.cloudBackupSnapshot.findFirst({
      where: { id: snapshotId, businessId },
      select: { id: true },
    });
    if (!existing) throw new NotFoundException('Cloud backup snapshot not found');
    await this.prisma.cloudBackupSnapshot.delete({ where: { id: existing.id } });
    return { success: true };
  }

  async restoreCloudBackup(
    businessId: string,
    actorMemberId: string,
    snapshotId: string,
    mode: 'PREVIEW' | 'MERGE' | 'FULL_RESTORE',
  ) {
    const backup = await this.getCloudBackupPayload(businessId, snapshotId);
    return this.restoreBackup(businessId, actorMemberId, { mode, backup });
  }

  async restoreBackup(
    businessId: string,
    actorMemberId: string,
    input: {
      mode: 'PREVIEW' | 'MERGE' | 'FULL_RESTORE';
      backup?: Record<string, unknown>;
      encryptedText?: string;
      password?: string;
    },
  ) {
    let b = input.backup;
    if (!b && input.encryptedText) {
      try {
        b = decryptCosmoBackup(input.encryptedText, input.password);
      } catch (err) {
        throw new BadRequestException(
          err instanceof Error ? err.message : 'Unable to decrypt backup file',
        );
      }
    }
    if (!b || b.version !== '1.0') {
      throw new BadRequestException('Invalid backup file format (expected D.G.Yard One v1.0 backup)');
    }

    const asArray = <T>(key: string): T[] => (Array.isArray(b[key]) ? (b[key] as T[]) : []);

    const branches = asArray<{ id?: string; code: string; name: string; isDefault?: boolean }>('branches');
    const godowns = asArray<{ id?: string; branchId?: string; code: string; name: string; isDefault?: boolean }>('godowns');
    const companies = asArray<{ id?: string; name: string; isActive?: boolean }>('companies');
    const brands = asArray<{ id?: string; name: string; companyId?: string | null; isActive?: boolean }>('brands');
    const categories = asArray<{ id?: string; name: string; isActive?: boolean }>('categories');
    const units = asArray<{ id?: string; name: string; shortCode: string }>('units');
    const chartOfAccounts = asArray<{
      id?: string;
      code: string;
      name: string;
      type: AccountType;
      isSystem?: boolean;
      isActive?: boolean;
    }>('chartOfAccounts');
    const products = asArray<{
      id?: string;
      sku: string;
      name: string;
      companyId?: string | null;
      brandId?: string | null;
      categoryId?: string | null;
      unitId?: string | null;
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
      id?: string;
      name: string;
      mobile: string;
      email?: string | null;
      gstin?: string | null;
      openingBalance?: number;
      isActive?: boolean;
    }>('suppliers');
    const dealers = asArray<{
      id?: string;
      name: string;
      shopName: string;
      mobile: string;
      gstin?: string | null;
      creditLimit?: number;
      openingBalance?: number;
      isActive?: boolean;
    }>('dealers');
    const batches = asArray<{
      id?: string;
      productId: string;
      batchNumber: string;
      manufacturingDate?: string | null;
      expiryDate?: string | null;
      purchaseCost?: number | null;
    }>('batches');
    const inventoryBalances = asArray<{
      godownId: string;
      productId: string;
      batchId?: string | null;
      quantity: number | string;
    }>('inventoryBalances');
    const purchaseBills = asArray<{
      billNumber: string;
      supplierInvoiceNumber?: string;
      supplierId: string;
      branchId?: string;
      purchaseDate: string;
      status?: string;
      subtotal?: number;
      discountAmount?: number;
      taxAmount?: number;
      totalAmount?: number;
      paidAmount?: number;
      items?: Array<{
        productId: string;
        batchNumber?: string | null;
        expiryDate?: string | null;
        quantity?: number;
        purchaseRate?: number;
        discountAmount?: number;
        taxAmount?: number;
        totalAmount?: number;
      }>;
    }>('purchaseBills');
    const salesInvoices = asArray<{
      invoiceNumber: string;
      dealerId: string;
      branchId?: string;
      godownId?: string | null;
      invoiceDate: string;
      isGstInvoice?: boolean;
      status?: string;
      subtotal?: number;
      discountAmount?: number;
      taxAmount?: number;
      totalAmount?: number;
      paidAmount?: number;
      items?: Array<{
        productId: string;
        quantity?: number;
        freeQuantity?: number;
        unitPrice?: number;
        discountAmount?: number;
        taxAmount?: number;
        totalAmount?: number;
      }>;
    }>('salesInvoices');
    const payments = asArray<{
      receiptNumber: string;
      dealerId: string;
      branchId?: string;
      paymentDate: string;
      paymentMode?: string;
      amount: number;
      status?: string;
      remarks?: string | null;
    }>('payments');

    const summary = {
      exportedAt: typeof b.exportedAt === 'string' ? b.exportedAt : null,
      companies: companies.length,
      units: units.length,
      chartOfAccounts: chartOfAccounts.length,
      products: products.length,
      suppliers: suppliers.length,
      dealers: dealers.length,
      salesInvoices: salesInvoices.length,
      purchaseBills: purchaseBills.length,
      journalEntries: asArray('journalEntries').length,
    };

    if (input.mode === 'PREVIEW') {
      return { mode: 'PREVIEW', summary };
    }

    const restored = {
      companies: 0,
      units: 0,
      chartOfAccounts: 0,
      products: 0,
      suppliers: 0,
      dealers: 0,
      batches: 0,
      purchaseBills: 0,
      salesInvoices: 0,
      payments: 0,
    };

    await this.prisma.$transaction(
      async (tx) => {
        const branchIdMap = new Map<string, string>();
        const defaultBranch = await tx.branch.findFirst({
          where: { businessId },
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
        });
        for (const br of branches) {
          if (!br.code || !br.name) continue;
          const upserted = await tx.branch.upsert({
            where: { businessId_code: { businessId, code: br.code } },
            update: { name: br.name },
            create: { businessId, code: br.code, name: br.name, isDefault: Boolean(br.isDefault) },
          });
          if (br.id) branchIdMap.set(br.id, upserted.id);
        }

        const godownIdMap = new Map<string, string>();
        const defaultGodown = await tx.godown.findFirst({
          where: { businessId },
          orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
        });
        for (const gd of godowns) {
          if (!gd.code || !gd.name) continue;
          const targetBranchId = (gd.branchId && branchIdMap.get(gd.branchId)) || defaultBranch?.id;
          if (!targetBranchId) continue;
          const upserted = await tx.godown.upsert({
            where: { businessId_code: { businessId, code: gd.code } },
            update: { name: gd.name },
            create: {
              businessId,
              branchId: targetBranchId,
              code: gd.code,
              name: gd.name,
              isDefault: Boolean(gd.isDefault),
            },
          });
          if (gd.id) godownIdMap.set(gd.id, upserted.id);
        }

        const companyIdMap = new Map<string, string>();
        for (const c of companies) {
          if (!c.name) continue;
          const row = await tx.company.upsert({
            where: { businessId_name: { businessId, name: c.name } },
            update: { isActive: c.isActive ?? true },
            create: { businessId, name: c.name, isActive: c.isActive ?? true },
          });
          if (c.id) companyIdMap.set(c.id, row.id);
          restored.companies += 1;
        }

        const brandIdMap = new Map<string, string>();
        for (const br of brands) {
          if (!br.name) continue;
          const row = await tx.brand.upsert({
            where: { businessId_name: { businessId, name: br.name } },
            update: { isActive: br.isActive ?? true },
            create: {
              businessId,
              name: br.name,
              companyId: br.companyId ? companyIdMap.get(br.companyId) ?? null : null,
              isActive: br.isActive ?? true,
            },
          });
          if (br.id) brandIdMap.set(br.id, row.id);
        }

        const categoryIdMap = new Map<string, string>();
        for (const cat of categories) {
          if (!cat.name) continue;
          const existingCat = await tx.category.findFirst({
            where: { businessId, parentId: null, name: cat.name },
          });
          const row =
            existingCat ||
            (await tx.category.create({
              data: { businessId, parentId: null, name: cat.name, isActive: cat.isActive ?? true },
            }));
          if (cat.id) categoryIdMap.set(cat.id, row.id);
        }

        const unitIdMap = new Map<string, string>();
        for (const u of units) {
          if (!u.shortCode || !u.name) continue;
          const row = await tx.unit.upsert({
            where: { businessId_shortCode: { businessId, shortCode: u.shortCode } },
            update: { name: u.name },
            create: { businessId, name: u.name, shortCode: u.shortCode },
          });
          if (u.id) unitIdMap.set(u.id, row.id);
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

        const productIdMap = new Map<string, string>();
        for (const p of products) {
          if (!p.sku || !p.name) continue;
          const row = await tx.product.upsert({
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
              companyId: p.companyId ? companyIdMap.get(p.companyId) ?? null : null,
              brandId: p.brandId ? brandIdMap.get(p.brandId) ?? null : null,
              categoryId: p.categoryId ? categoryIdMap.get(p.categoryId) ?? null : null,
              unitId: p.unitId ? unitIdMap.get(p.unitId) ?? null : null,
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
          if (p.id) productIdMap.set(p.id, row.id);
          restored.products += 1;
        }

        const supplierIdMap = new Map<string, string>();
        for (const s of suppliers) {
          if (!s.name || !s.mobile) continue;
          const existing = await tx.supplier.findFirst({
            where: { businessId, mobile: s.mobile },
          });
          if (!existing) {
            const createdSup = await tx.supplier.create({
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
            if (s.id) supplierIdMap.set(s.id, createdSup.id);
            restored.suppliers += 1;
          } else if (s.id) {
            supplierIdMap.set(s.id, existing.id);
          }
        }

        const dealerIdMap = new Map<string, string>();
        for (const d of dealers) {
          if (!d.shopName || !d.mobile) continue;
          const existing = await tx.dealer.findFirst({
            where: { businessId, mobile: d.mobile },
          });
          if (!existing) {
            const createdDlr = await tx.dealer.create({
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
            if (d.id) dealerIdMap.set(d.id, createdDlr.id);
            restored.dealers += 1;
          } else if (d.id) {
            dealerIdMap.set(d.id, existing.id);
          }
        }

        if (input.mode === 'FULL_RESTORE') {
          const batchIdMap = new Map<string, string>();
          for (const bt of batches) {
            const targetProdId = productIdMap.get(bt.productId);
            if (!targetProdId || !bt.batchNumber) continue;
            const row = await tx.productBatch.upsert({
              where: {
                businessId_productId_batchNumber: {
                  businessId,
                  productId: targetProdId,
                  batchNumber: bt.batchNumber,
                },
              },
              update: {
                purchaseCost: bt.purchaseCost != null ? Number(bt.purchaseCost) : undefined,
              },
              create: {
                businessId,
                productId: targetProdId,
                batchNumber: bt.batchNumber,
                manufacturingDate: bt.manufacturingDate ? new Date(bt.manufacturingDate) : null,
                expiryDate: bt.expiryDate ? new Date(bt.expiryDate) : null,
                purchaseCost: Number(bt.purchaseCost ?? 0),
              },
            });
            if (bt.id) batchIdMap.set(bt.id, row.id);
            restored.batches += 1;
          }

          for (const inv of inventoryBalances) {
            const targetProdId = productIdMap.get(inv.productId);
            const targetGodownId = godownIdMap.get(inv.godownId) ?? defaultGodown?.id;
            const targetBatchId = inv.batchId ? batchIdMap.get(inv.batchId) : undefined;
            if (!targetProdId || !targetGodownId || !targetBatchId) continue;

            const existingBal = await tx.inventoryBalance.findUnique({
              where: {
                godownId_productId_batchId: {
                  godownId: targetGodownId,
                  productId: targetProdId,
                  batchId: targetBatchId,
                },
              },
            });
            if (!existingBal) {
              await tx.inventoryBalance.create({
                data: {
                  businessId,
                  godownId: targetGodownId,
                  productId: targetProdId,
                  batchId: targetBatchId,
                  quantity: Number(inv.quantity ?? 0),
                },
              });
            }
          }

          for (const pb of purchaseBills) {
            const targetSupId = supplierIdMap.get(pb.supplierId);
            const targetBranchId = (pb.branchId && branchIdMap.get(pb.branchId)) || defaultBranch?.id;
            if (!targetSupId || !targetBranchId || !pb.billNumber) continue;
            const existingBill = await tx.purchaseBill.findUnique({
              where: { businessId_billNumber: { businessId, billNumber: pb.billNumber } },
            });
            if (existingBill) continue;

            const validItems = (pb.items || [])
              .map((it) => {
                const pid = productIdMap.get(it.productId);
                if (!pid) return null;
                return {
                  productId: pid,
                  batchNumber: it.batchNumber ?? null,
                  expiryDate: it.expiryDate ? new Date(it.expiryDate) : null,
                  quantity: Number(it.quantity ?? 0),
                  purchaseRate: Number(it.purchaseRate ?? 0),
                  discountAmount: Number(it.discountAmount ?? 0),
                  taxAmount: Number(it.taxAmount ?? 0),
                  totalAmount: Number(it.totalAmount ?? 0),
                };
              })
              .filter((x): x is NonNullable<typeof x> => x !== null);

            await tx.purchaseBill.create({
              data: {
                businessId,
                branchId: targetBranchId,
                supplierId: targetSupId,
                billNumber: pb.billNumber,
                supplierInvoiceNumber: pb.supplierInvoiceNumber || pb.billNumber,
                purchaseDate: new Date(pb.purchaseDate),
                status: pb.status || 'POSTED',
                subtotal: Number(pb.subtotal ?? 0),
                discountAmount: Number(pb.discountAmount ?? 0),
                taxAmount: Number(pb.taxAmount ?? 0),
                totalAmount: Number(pb.totalAmount ?? 0),
                paidAmount: Number(pb.paidAmount ?? 0),
                items: { create: validItems },
              },
            });
            restored.purchaseBills += 1;
          }

          for (const inv of salesInvoices) {
            const targetDlrId = dealerIdMap.get(inv.dealerId);
            const targetBranchId = (inv.branchId && branchIdMap.get(inv.branchId)) || defaultBranch?.id;
            const targetGodownId = (inv.godownId && godownIdMap.get(inv.godownId)) || defaultGodown?.id;
            if (!targetDlrId || !targetBranchId || !targetGodownId || !inv.invoiceNumber) continue;
            const existingInv = await tx.salesInvoice.findUnique({
              where: {
                businessId_invoiceNumber: { businessId, invoiceNumber: inv.invoiceNumber },
              },
            });
            if (existingInv) continue;

            const validItems = (inv.items || [])
              .map((it) => {
                const pid = productIdMap.get(it.productId);
                if (!pid) return null;
                return {
                  productId: pid,
                  quantity: Number(it.quantity ?? 0),
                  freeQuantity: Number(it.freeQuantity ?? 0),
                  unitPrice: Number(it.unitPrice ?? 0),
                  discountAmount: Number(it.discountAmount ?? 0),
                  taxAmount: Number(it.taxAmount ?? 0),
                  totalAmount: Number(it.totalAmount ?? 0),
                };
              })
              .filter((x): x is NonNullable<typeof x> => x !== null);

            await tx.salesInvoice.create({
              data: {
                businessId,
                branchId: targetBranchId,
                godownId: targetGodownId,
                dealerId: targetDlrId,
                invoiceNumber: inv.invoiceNumber,
                invoiceDate: new Date(inv.invoiceDate),
                isGstInvoice: inv.isGstInvoice ?? true,
                status: (inv.status as never) || 'POSTED',
                subtotal: Number(inv.subtotal ?? 0),
                discountAmount: Number(inv.discountAmount ?? 0),
                taxAmount: Number(inv.taxAmount ?? 0),
                totalAmount: Number(inv.totalAmount ?? 0),
                paidAmount: Number(inv.paidAmount ?? 0),
                items: { create: validItems },
              },
            });
            restored.salesInvoices += 1;
          }

          for (const pay of payments) {
            const targetDlrId = dealerIdMap.get(pay.dealerId);
            const targetBranchId = (pay.branchId && branchIdMap.get(pay.branchId)) || defaultBranch?.id;
            if (!targetDlrId || !targetBranchId || !pay.receiptNumber) continue;
            const existingPay = await tx.payment.findUnique({
              where: {
                businessId_receiptNumber: { businessId, receiptNumber: pay.receiptNumber },
              },
            });
            if (existingPay) continue;
            await tx.payment.create({
              data: {
                businessId,
                branchId: targetBranchId,
                dealerId: targetDlrId,
                collectedById: actorMemberId,
                receiptNumber: pay.receiptNumber,
                paymentDate: new Date(pay.paymentDate),
                paymentMode: (pay.paymentMode as never) || 'CASH',
                amount: Number(pay.amount ?? 0),
                status: (pay.status as never) || 'POSTED',
                remarks: pay.remarks ?? null,
              },
            });
            restored.payments += 1;
          }
        }
      },
      { timeout: 30000, maxWait: 10000 },
    );

    await this.auditService.record({
      businessId,
      memberId: actorMemberId,
      action:
        input.mode === 'FULL_RESTORE'
          ? 'BUSINESS_FULL_BACKUP_RESTORED'
          : 'BUSINESS_BACKUP_RESTORED',
      entityType: 'Business',
      entityId: businessId,
      newValues: restored,
    });

    return { mode: input.mode, summary, restored };
  }

  async getAppRelease(businessId: string) {
    let setting = await this.prisma.appSetting.findUnique({
      where: { businessId_key: { businessId, key: 'MOBILE_APP_RELEASE' } },
    });
    if (!setting) {
      setting = await this.prisma.appSetting.findFirst({
        where: { key: 'MOBILE_APP_RELEASE' },
        orderBy: { updatedAt: 'desc' },
      });
    }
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
          `A new version (v${payload.latestVersion}) of D.G.Yard One is ready. Open Settings or Update prompt to install.`,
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
