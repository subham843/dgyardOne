import { existsSync } from 'fs';
import { resolve } from 'path';
import { PrismaClient, UserRoleCode, AccountType } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import {
  ALL_PERMISSIONS,
  DEFAULT_ROLE_PERMISSIONS,
  ROLE_METADATA,
  USER_ROLES,
} from '@dgyard/shared';

for (const envPath of [resolve(process.cwd(), '.env'), resolve(process.cwd(), '../../.env')]) {
  if (existsSync(envPath) && typeof process.loadEnvFile === 'function') {
    process.loadEnvFile(envPath);
    break;
  }
}

const prisma = new PrismaClient();

async function main() {
  const businessName = process.env.SEED_BUSINESS_NAME || 'D.G.YARD Cosmetic Distribution';
  const ownerName = process.env.SEED_OWNER_NAME || 'Owner Admin';
  const ownerMobile = process.env.SEED_OWNER_MOBILE || '8298955009';
  const ownerEmail = process.env.SEED_OWNER_EMAIL || 'support@dgyard.com';
  const ownerPassword = process.env.SEED_OWNER_PASSWORD;

  if (!ownerPassword || ownerPassword.includes('CHANGE_ME')) {
    throw new Error('Set a strong SEED_OWNER_PASSWORD in .env before running seed.');
  }

  // 1. Upsert all canonical permissions
  for (const code of ALL_PERMISSIONS) {
    const [moduleName] = code.split(':');
    await prisma.permission.upsert({
      where: { code },
      update: { module: moduleName },
      create: { code, module: moduleName, description: code },
    });
  }
  const allDbPermissions = await prisma.permission.findMany();
  const permIdByCode = new Map(allDbPermissions.map((p) => [p.code, p.id]));

  // 2. Ensure initial Business, Branch, and Godown exist (idempotent)
  let business = await prisma.business.findFirst({ where: { name: businessName } });
  if (!business) {
    business = await prisma.business.create({
      data: {
        name: businessName,
        tagline: 'D.G.Yard One Business Workspace',
        phone: ownerMobile,
        email: ownerEmail,
        photoRetentionDays: 45,
      },
    });
  }

  let branch = await prisma.branch.findFirst({
    where: { businessId: business.id, code: 'MAIN' },
  });
  if (!branch) {
    branch = await prisma.branch.create({
      data: {
        businessId: business.id,
        code: 'MAIN',
        name: 'Main Branch',
        isDefault: true,
      },
    });
  }

  let godown = await prisma.godown.findFirst({
    where: { businessId: business.id, code: 'GDN-01' },
  });
  if (!godown) {
    godown = await prisma.godown.create({
      data: {
        businessId: business.id,
        branchId: branch.id,
        code: 'GDN-01',
        name: 'Main Godown',
        isDefault: true,
      },
    });
  }

  // 3. Seed Roles & RolePermissions for this business
  let ownerRoleId = '';
  for (const roleCode of USER_ROLES) {
    const meta = ROLE_METADATA[roleCode];
    const role = await prisma.role.upsert({
      where: {
        businessId_code: {
          businessId: business.id,
          code: roleCode as UserRoleCode,
        },
      },
      update: { name: meta.label, description: meta.description },
      create: {
        businessId: business.id,
        code: roleCode as UserRoleCode,
        name: meta.label,
        description: meta.description,
        isSystem: true,
      },
    });
    if (roleCode === 'OWNER') ownerRoleId = role.id;

    const perms = DEFAULT_ROLE_PERMISSIONS[roleCode];
    for (const permCode of perms) {
      const permissionId = permIdByCode.get(permCode);
      if (!permissionId) continue;
      await prisma.rolePermission.upsert({
        where: { roleId_permissionId: { roleId: role.id, permissionId } },
        update: {},
        create: { roleId: role.id, permissionId },
      });
    }
  }

  // 4. Seed Document Sequences
  const sequences = [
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
  for (const seq of sequences) {
    await prisma.documentSequence.upsert({
      where: { businessId_docType: { businessId: business.id, docType: seq.docType } },
      update: {},
      create: {
        businessId: business.id,
        docType: seq.docType,
        prefix: seq.prefix,
        lastNumber: 0,
      },
    });
  }

  // 4b. Seed Default Cosmetic Units
  const defaultUnits = [
    { name: 'Pieces', shortCode: 'PCS' },
    { name: 'Box', shortCode: 'BOX' },
    { name: 'Dozen', shortCode: 'DOZ' },
    { name: 'Bottle', shortCode: 'BTL' },
    { name: 'Pack', shortCode: 'PKT' },
  ];
  for (const unit of defaultUnits) {
    await prisma.unit.upsert({
      where: { businessId_shortCode: { businessId: business.id, shortCode: unit.shortCode } },
      update: {},
      create: { businessId: business.id, name: unit.name, shortCode: unit.shortCode },
    });
  }

  // 5. Seed Default Chart of Accounts
  const accounts: Array<{ code: string; name: string; type: AccountType }> = [
    { code: '1001', name: 'Cash in Hand', type: 'ASSET' },
    { code: '1002', name: 'Bank Account', type: 'ASSET' },
    { code: '1100', name: 'Accounts Receivable (Dealers)', type: 'ASSET' },
    { code: '1200', name: 'Inventory Asset', type: 'ASSET' },
    { code: '2100', name: 'Accounts Payable (Suppliers)', type: 'LIABILITY' },
    { code: '2200', name: 'GST Payable / Output Tax', type: 'LIABILITY' },
    { code: '3000', name: 'Owner Capital', type: 'EQUITY' },
    { code: '4000', name: 'Sales Revenue', type: 'INCOME' },
    { code: '5000', name: 'Cost of Goods Sold', type: 'EXPENSE' },
    { code: '5100', name: 'Operating Expenses', type: 'EXPENSE' },
  ];
  for (const acc of accounts) {
    await prisma.chartOfAccount.upsert({
      where: { businessId_code: { businessId: business.id, code: acc.code } },
      update: {},
      create: {
        businessId: business.id,
        code: acc.code,
        name: acc.name,
        type: acc.type,
        isSystem: true,
      },
    });
  }

  // 6. Seed Owner Profile & Membership
  const passwordHash = await bcrypt.hash(ownerPassword, 12);
  const ownerProfile = await prisma.profile.upsert({
    where: { mobile: ownerMobile },
    update: { isPlatformAdmin: true },
    create: {
      fullName: ownerName,
      mobile: ownerMobile,
      email: ownerEmail,
      passwordHash,
      isPlatformAdmin: true,
      isActive: true,
    },
  });

  await prisma.businessMember.upsert({
    where: {
      businessId_profileId: {
        businessId: business.id,
        profileId: ownerProfile.id,
      },
    },
    update: {},
    create: {
      businessId: business.id,
      profileId: ownerProfile.id,
      roleId: ownerRoleId,
      branchId: branch.id,
      godownId: godown.id,
      employeeCode: 'EMP-001',
      designation: 'Owner',
      isActive: true,
    },
  });

  console.log(`Seeded business "${business.name}" (branch: ${branch.code}, godown: ${godown.code}).`);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
