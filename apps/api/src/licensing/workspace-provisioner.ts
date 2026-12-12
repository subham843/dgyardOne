import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  ROLE_METADATA,
  USER_ROLES,
  type LicenseBillingCycle,
  type LicensePlanTier,
  type SubscriptionStatus,
} from '@dgyard/shared';
import type { AccountType, Prisma, UserRoleCode } from '@prisma/client';

export const DEFAULT_WORKSPACE_SEQUENCES = [
  { docType: 'SALES_ORDER', prefix: 'ORD-' },
  { docType: 'SALES_INVOICE', prefix: 'INV-' },
  { docType: 'PAYMENT_RECEIPT', prefix: 'RCP-' },
  { docType: 'PURCHASE_ORDER', prefix: 'PO-' },
  { docType: 'GOODS_RECEIPT', prefix: 'GRN-' },
  { docType: 'PURCHASE_BILL', prefix: 'PB-' },
  { docType: 'PURCHASE_RETURN', prefix: 'PR-' },
  { docType: 'SUPPLIER_PAYMENT', prefix: 'SP-' },
  { docType: 'STOCK_ADJUSTMENT', prefix: 'ADJ-' },
  { docType: 'STOCK_TRANSFER', prefix: 'TRF-' },
  { docType: 'JOURNAL_ENTRY', prefix: 'JV-' },
];

export const DEFAULT_WORKSPACE_UNITS = [
  { name: 'Pieces', shortCode: 'PCS' },
  { name: 'Box', shortCode: 'BOX' },
  { name: 'Dozen', shortCode: 'DOZ' },
  { name: 'Bottle', shortCode: 'BTL' },
  { name: 'Pack', shortCode: 'PKT' },
];

export const DEFAULT_WORKSPACE_COA: Array<{ code: string; name: string; type: AccountType }> = [
  { code: '1001', name: 'Cash in Hand', type: 'ASSET' },
  { code: '1002', name: 'Bank Account', type: 'ASSET' },
  { code: '1100', name: 'Accounts Receivable (Parties)', type: 'ASSET' },
  { code: '1200', name: 'Inventory Asset', type: 'ASSET' },
  { code: '2100', name: 'Accounts Payable (Suppliers)', type: 'LIABILITY' },
  { code: '2200', name: 'GST Payable / Output Tax', type: 'LIABILITY' },
  { code: '3000', name: 'Owner Capital', type: 'EQUITY' },
  { code: '4000', name: 'Sales Revenue', type: 'INCOME' },
  { code: '5000', name: 'Cost of Goods Sold', type: 'EXPENSE' },
  { code: '5100', name: 'Operating Expenses', type: 'EXPENSE' },
];

export async function provisionWorkspaceInTransaction(
  tx: Prisma.TransactionClient,
  input: {
    businessName: string;
    legalName?: string;
    gstin?: string;
    city?: string;
    state?: string;
    phone?: string;
    industryType?: string;
    ownerName: string;
    ownerMobile: string;
    ownerEmail?: string | null;
    passwordHash?: string;
    existingProfileId?: string;
    planTier: LicensePlanTier;
    billingCycle: LicenseBillingCycle;
    subscriptionStatus: SubscriptionStatus;
    subscriptionStartsAt: Date;
    subscriptionExpiresAt: Date | null;
    maxUsers: number;
    maxDevices: number;
    enabledModules?: string[];
  },
) {
  for (const code of ALL_PERMISSIONS) {
    const [moduleName] = code.split(':');
    await tx.permission.upsert({
      where: { code },
      update: { module: moduleName },
      create: { code, module: moduleName, description: code },
    });
  }
  const allDbPerms = await tx.permission.findMany();
  const permIdByCode = new Map(allDbPerms.map((p) => [p.code, p.id]));

  const business = await tx.business.create({
    data: {
      name: input.businessName.trim(),
      legalName: input.legalName?.trim() || input.businessName.trim(),
      tagline: 'D.G.Yard One Business Workspace',
      gstin: input.gstin?.trim().toUpperCase() || null,
      phone: input.phone?.trim() || input.ownerMobile.trim(),
      email: input.ownerEmail?.trim().toLowerCase() || null,
      city: input.city?.trim() || null,
      state: input.state?.trim() || null,
      industryType: input.industryType?.trim() || 'GENERAL_TRADING',
      planTier: input.planTier,
      billingCycle: input.billingCycle,
      subscriptionStatus: input.subscriptionStatus,
      subscriptionStartsAt: input.subscriptionStartsAt,
      subscriptionExpiresAt: input.subscriptionExpiresAt,
      maxUsers: input.maxUsers,
      maxDevices: input.maxDevices,
      enabledModules: input.enabledModules ?? [],
      cloudBackupEnabled: input.planTier !== 'OFFLINE',
      isActive: true,
    },
  });

  const branch = await tx.branch.create({
    data: {
      businessId: business.id,
      code: 'MAIN',
      name: 'Main Branch',
      isDefault: true,
    },
  });

  const godown = await tx.godown.create({
    data: {
      businessId: business.id,
      branchId: branch.id,
      code: 'GDN-01',
      name: 'Main Godown',
      isDefault: true,
    },
  });

  let ownerRoleId = '';
  for (const roleCode of USER_ROLES) {
    const meta = ROLE_METADATA[roleCode];
    const role = await tx.role.create({
      data: {
        businessId: business.id,
        code: roleCode as UserRoleCode,
        name: meta.label,
        description: meta.description,
        isSystem: true,
      },
    });
    if (roleCode === 'OWNER') ownerRoleId = role.id;

    const permIds = DEFAULT_ROLE_PERMISSIONS[roleCode]
      .map((code) => permIdByCode.get(code))
      .filter((id): id is string => Boolean(id));
    if (permIds.length > 0) {
      await tx.rolePermission.createMany({
        data: permIds.map((permissionId) => ({ roleId: role.id, permissionId })),
        skipDuplicates: true,
      });
    }
  }

  await tx.documentSequence.createMany({
    data: DEFAULT_WORKSPACE_SEQUENCES.map((seq) => ({
      businessId: business.id,
      docType: seq.docType,
      prefix: seq.prefix,
      lastNumber: 0,
    })),
  });

  await tx.unit.createMany({
    data: DEFAULT_WORKSPACE_UNITS.map((unit) => ({
      businessId: business.id,
      name: unit.name,
      shortCode: unit.shortCode,
    })),
  });

  await tx.chartOfAccount.createMany({
    data: DEFAULT_WORKSPACE_COA.map((acc) => ({
      businessId: business.id,
      code: acc.code,
      name: acc.name,
      type: acc.type,
      isSystem: true,
    })),
  });

  const profile = input.existingProfileId
    ? await tx.profile.findUniqueOrThrow({ where: { id: input.existingProfileId } })
    : await tx.profile.create({
        data: {
          fullName: input.ownerName.trim(),
          mobile: input.ownerMobile.trim(),
          email: input.ownerEmail?.trim().toLowerCase() || null,
          passwordHash: input.passwordHash || '',
          isPlatformAdmin: false,
          isActive: true,
        },
      });

  await tx.businessMember.create({
    data: {
      businessId: business.id,
      profileId: profile.id,
      roleId: ownerRoleId,
      branchId: branch.id,
      godownId: godown.id,
      employeeCode: 'EMP-001',
      designation: 'Owner',
      isActive: true,
    },
  });

  return { business, profile, branch, godown };
}
