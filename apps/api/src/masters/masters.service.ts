import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import {
  findBestNameMatch,
  matchProductCandidate,
  suggestHsnForItem,
} from '@dgyard/shared';
import { executeBulkDelete } from '../common/utils/bulk-delete';
import { DocumentScannerService } from '../common/services/document-scanner.service';

@Injectable()
export class MastersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    private readonly scanner: DocumentScannerService,
  ) {}

  // --------------------------------------------------------------------------
  // COMPANIES
  // --------------------------------------------------------------------------
  listCompanies(businessId: string) {
    return this.prisma.company.findMany({
      where: { businessId },
      orderBy: { name: 'asc' },
    });
  }

  async createCompany(businessId: string, memberId: string, name: string) {
    const trimmed = name.trim();
    const existing = await this.prisma.company.findUnique({
      where: { businessId_name: { businessId, name: trimmed } },
    });
    if (existing) throw new ConflictException('Company already exists');

    const company = await this.prisma.company.create({
      data: { businessId, name: trimmed },
    });
    await this.auditService.record({
      businessId,
      memberId,
      action: 'COMPANY_CREATED',
      entityType: 'Company',
      entityId: company.id,
      newValues: { name: company.name },
    });
    return company;
  }

  async updateCompany(
    businessId: string,
    memberId: string,
    id: string,
    data: { name?: string; isActive?: boolean },
  ) {
    const existing = await this.prisma.company.findFirst({ where: { id, businessId } });
    if (!existing) throw new NotFoundException('Company not found');
    const trimmed = data.name?.trim();
    if (trimmed && trimmed.toLowerCase() !== existing.name.toLowerCase()) {
      const dup = await this.prisma.company.findFirst({
        where: { businessId, id: { not: id }, name: { equals: trimmed, mode: 'insensitive' } },
      });
      if (dup) throw new ConflictException('Company already exists');
    }
    const updated = await this.prisma.company.update({
      where: { id },
      data: {
        name: trimmed,
        isActive: data.isActive,
      },
    });
    await this.auditService.record({
      businessId,
      memberId,
      action: 'COMPANY_UPDATED',
      entityType: 'Company',
      entityId: id,
      oldValues: { name: existing.name },
      newValues: data,
    });
    return updated;
  }

  async deleteCompany(businessId: string, memberId: string, id: string) {
    const existing = await this.prisma.company.findFirst({ where: { id, businessId } });
    if (!existing) throw new NotFoundException('Company not found');
    const [brandCount, prodCount] = await Promise.all([
      this.prisma.brand.count({ where: { businessId, companyId: id } }),
      this.prisma.product.count({ where: { businessId, companyId: id } }),
    ]);
    if (brandCount > 0 || prodCount > 0) {
      throw new ConflictException(
        `Cannot delete "${existing.name}": linked to ${brandCount} brand(s) and ${prodCount} product(s). Unlink or delete them first.`,
      );
    }
    await this.prisma.company.delete({ where: { id } });
    await this.auditService.record({
      businessId,
      memberId,
      action: 'COMPANY_DELETED',
      entityType: 'Company',
      entityId: id,
      oldValues: { name: existing.name },
    });
    return { deleted: true };
  }

  // --------------------------------------------------------------------------
  // BRANDS
  // --------------------------------------------------------------------------
  listBrands(businessId: string) {
    return this.prisma.brand.findMany({
      where: { businessId },
      include: { company: { select: { id: true, name: true } } },
      orderBy: { name: 'asc' },
    });
  }

  async createBrand(
    businessId: string,
    memberId: string,
    input: { name: string; companyId?: string },
  ) {
    const trimmed = input.name.trim();
    const existing = await this.prisma.brand.findUnique({
      where: { businessId_name: { businessId, name: trimmed } },
    });
    if (existing) throw new ConflictException('Brand already exists');

    if (input.companyId) {
      const company = await this.prisma.company.findFirst({
        where: { id: input.companyId, businessId },
      });
      if (!company) throw new NotFoundException('Company not found');
    }

    const brand = await this.prisma.brand.create({
      data: {
        businessId,
        name: trimmed,
        companyId: input.companyId ?? null,
      },
      include: { company: { select: { id: true, name: true } } },
    });
    await this.auditService.record({
      businessId,
      memberId,
      action: 'BRAND_CREATED',
      entityType: 'Brand',
      entityId: brand.id,
      newValues: { name: brand.name, companyId: brand.companyId },
    });
    return brand;
  }

  async updateBrand(
    businessId: string,
    memberId: string,
    id: string,
    input: { name?: string; companyId?: string | null; isActive?: boolean },
  ) {
    const existing = await this.prisma.brand.findFirst({ where: { id, businessId } });
    if (!existing) throw new NotFoundException('Brand not found');
    const trimmed = input.name?.trim();
    if (trimmed && trimmed.toLowerCase() !== existing.name.toLowerCase()) {
      const dup = await this.prisma.brand.findFirst({
        where: { businessId, id: { not: id }, name: { equals: trimmed, mode: 'insensitive' } },
      });
      if (dup) throw new ConflictException('Brand already exists');
    }
    if (input.companyId) {
      const company = await this.prisma.company.findFirst({
        where: { id: input.companyId, businessId },
      });
      if (!company) throw new NotFoundException('Company not found');
    }
    const updated = await this.prisma.brand.update({
      where: { id },
      data: {
        name: trimmed,
        companyId: input.companyId === undefined ? undefined : input.companyId,
        isActive: input.isActive,
      },
      include: { company: { select: { id: true, name: true } } },
    });
    await this.auditService.record({
      businessId,
      memberId,
      action: 'BRAND_UPDATED',
      entityType: 'Brand',
      entityId: id,
      oldValues: { name: existing.name, companyId: existing.companyId },
      newValues: input,
    });
    return updated;
  }

  async deleteBrand(businessId: string, memberId: string, id: string) {
    const existing = await this.prisma.brand.findFirst({ where: { id, businessId } });
    if (!existing) throw new NotFoundException('Brand not found');
    const prodCount = await this.prisma.product.count({ where: { businessId, brandId: id } });
    if (prodCount > 0) {
      throw new ConflictException(
        `Cannot delete "${existing.name}": linked to ${prodCount} product(s). Update or delete them first.`,
      );
    }
    await this.prisma.brand.delete({ where: { id } });
    await this.auditService.record({
      businessId,
      memberId,
      action: 'BRAND_DELETED',
      entityType: 'Brand',
      entityId: id,
      oldValues: { name: existing.name },
    });
    return { deleted: true };
  }

  // --------------------------------------------------------------------------
  // CATEGORIES & SUBCATEGORIES
  // --------------------------------------------------------------------------
  listCategories(businessId: string) {
    return this.prisma.category.findMany({
      where: { businessId },
      include: { parent: { select: { id: true, name: true } } },
      orderBy: [{ parentId: 'asc' }, { name: 'asc' }],
    });
  }

  async createCategory(
    businessId: string,
    input: { name: string; parentId?: string },
  ) {
    const trimmed = input.name.trim();
    if (input.parentId) {
      const parent = await this.prisma.category.findFirst({
        where: { id: input.parentId, businessId },
      });
      if (!parent) throw new NotFoundException('Parent category not found');
    }

    const existing = await this.prisma.category.findFirst({
      where: { businessId, parentId: input.parentId ?? null, name: trimmed },
    });
    if (existing) throw new ConflictException('Category already exists');

    return this.prisma.category.create({
      data: {
        businessId,
        name: trimmed,
        parentId: input.parentId ?? null,
      },
      include: { parent: { select: { id: true, name: true } } },
    });
  }

  async updateCategory(
    businessId: string,
    id: string,
    input: { name?: string; parentId?: string | null },
  ) {
    const existing = await this.prisma.category.findFirst({ where: { id, businessId } });
    if (!existing) throw new NotFoundException('Category not found');
    if (input.parentId === id) {
      throw new BadRequestException('Category cannot be its own parent');
    }
    if (input.parentId) {
      const parent = await this.prisma.category.findFirst({
        where: { id: input.parentId, businessId },
      });
      if (!parent) throw new NotFoundException('Parent category not found');
    }
    const nextName = input.name?.trim() ?? existing.name;
    const nextParentId = input.parentId === undefined ? existing.parentId : input.parentId;
    const dup = await this.prisma.category.findFirst({
      where: {
        businessId,
        id: { not: id },
        parentId: nextParentId,
        name: { equals: nextName, mode: 'insensitive' },
      },
    });
    if (dup) throw new ConflictException('Category already exists under this parent');

    return this.prisma.category.update({
      where: { id },
      data: {
        name: input.name?.trim(),
        parentId: input.parentId === undefined ? undefined : input.parentId,
      },
      include: { parent: { select: { id: true, name: true } } },
    });
  }

  async deleteCategory(businessId: string, id: string) {
    const existing = await this.prisma.category.findFirst({ where: { id, businessId } });
    if (!existing) throw new NotFoundException('Category not found');
    const [childCount, prodCount] = await Promise.all([
      this.prisma.category.count({ where: { businessId, parentId: id } }),
      this.prisma.product.count({
        where: { businessId, OR: [{ categoryId: id }, { subcategoryId: id }] },
      }),
    ]);
    if (childCount > 0 || prodCount > 0) {
      throw new ConflictException(
        `Cannot delete "${existing.name}": has ${childCount} subcategory(s) and ${prodCount} product(s).`,
      );
    }
    await this.prisma.category.delete({ where: { id } });
    return { deleted: true };
  }

  // --------------------------------------------------------------------------
  // UNITS
  // --------------------------------------------------------------------------
  listUnits(businessId: string) {
    return this.prisma.unit.findMany({
      where: { businessId },
      orderBy: { name: 'asc' },
    });
  }

  async createUnit(businessId: string, input: { name: string; shortCode: string }) {
    const shortCode = input.shortCode.trim().toUpperCase();
    const existing = await this.prisma.unit.findUnique({
      where: { businessId_shortCode: { businessId, shortCode } },
    });
    if (existing) throw new ConflictException('Unit short code already exists');

    return this.prisma.unit.create({
      data: {
        businessId,
        name: input.name.trim(),
        shortCode,
      },
    });
  }

  async updateUnit(
    businessId: string,
    id: string,
    input: { name?: string; shortCode?: string },
  ) {
    const existing = await this.prisma.unit.findFirst({ where: { id, businessId } });
    if (!existing) throw new NotFoundException('Unit not found');
    const nextCode = input.shortCode?.trim().toUpperCase();
    if (nextCode && nextCode !== existing.shortCode) {
      const dup = await this.prisma.unit.findUnique({
        where: { businessId_shortCode: { businessId, shortCode: nextCode } },
      });
      if (dup) throw new ConflictException('Unit short code already exists');
    }
    return this.prisma.unit.update({
      where: { id },
      data: {
        name: input.name?.trim(),
        shortCode: nextCode,
      },
    });
  }

  async deleteUnit(businessId: string, id: string) {
    const existing = await this.prisma.unit.findFirst({ where: { id, businessId } });
    if (!existing) throw new NotFoundException('Unit not found');
    const prodCount = await this.prisma.product.count({ where: { businessId, unitId: id } });
    if (prodCount > 0) {
      throw new ConflictException(
        `Cannot delete unit "${existing.name}": assigned to ${prodCount} product(s).`,
      );
    }
    await this.prisma.unit.delete({ where: { id } });
    return { deleted: true };
  }

  // --------------------------------------------------------------------------
  // PRODUCTS
  // --------------------------------------------------------------------------
  async listProducts(
    businessId: string,
    filters?: { search?: string; activeOnly?: boolean },
  ) {
    const q = filters?.search?.trim();
    const products = await this.prisma.product.findMany({
      where: {
        businessId,
        isActive: filters?.activeOnly ? true : undefined,
        ...(q
          ? {
              OR: [
                { name: { contains: q, mode: 'insensitive' } },
                { sku: { contains: q, mode: 'insensitive' } },
                { barcode: { contains: q, mode: 'insensitive' } },
                { hsnCode: { contains: q, mode: 'insensitive' } },
                { sacCode: { contains: q, mode: 'insensitive' } },
                { brand: { name: { contains: q, mode: 'insensitive' } } },
                { company: { name: { contains: q, mode: 'insensitive' } } },
              ],
            }
          : {}),
      },
      include: {
        company: { select: { id: true, name: true } },
        brand: { select: { id: true, name: true } },
        category: { select: { id: true, name: true } },
        subcategory: { select: { id: true, name: true } },
        unit: { select: { id: true, name: true, shortCode: true } },
        prices: {
          select: { id: true, tierName: true, price: true },
          orderBy: { tierName: 'asc' },
        },
        inventoryBalances: {
          select: { quantity: true },
        },
      },
      orderBy: { name: 'asc' },
    });

    return products.map((p) => {
      const currentStock = p.isService
        ? 0
        : p.inventoryBalances.reduce((sum, b) => sum + b.quantity, 0);
      return {
        ...p,
        purchasePrice: Number(p.purchasePrice),
        sellingPrice: Number(p.sellingPrice),
        dealerPrice: Number(p.dealerPrice),
        mrp: Number(p.mrp),
        taxPercent: Number(p.taxPercent),
        unitConversionRate: Number(p.unitConversionRate ?? 1),
        prices: p.prices.map((pr) => ({ ...pr, price: Number(pr.price) })),
        currentStock,
        inventoryBalances: undefined,
      };
    });
  }

  async createProduct(
    businessId: string,
    memberId: string,
    input: {
      name: string;
      sku?: string;
      barcode?: string;
      hsnCode?: string;
      sacCode?: string;
      isService?: boolean;
      companyId?: string;
      brandId?: string;
      categoryId?: string;
      subcategoryId?: string;
      unitId?: string;
      taxPercent?: number;
      purchasePrice: number;
      sellingPrice: number;
      dealerPrice: number;
      mrp?: number;
      minStockLevel?: number;
      trackBatches?: boolean;
      secondaryUnitName?: string | null;
      unitConversionRate?: number;
      variantSize?: string | null;
      variantColor?: string | null;
      variantStyle?: string | null;
      warrantyMonths?: number;
      saltComposition?: string | null;
    },
  ) {
    const cleanName = input.name.trim();
    const requestedSku = input.sku?.trim().toUpperCase();
    const suggestedSku = cleanName
        .toUpperCase()
        .replace(/[^A-Z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 60);
    const skuBase =
      requestedSku || (suggestedSku.length >= 2 ? suggestedSku : `PRD-${suggestedSku || 'ITEM'}`);
    const existingName = await this.prisma.product.findFirst({
      where: {
        businessId,
        name: { equals: cleanName, mode: 'insensitive' },
      },
      select: { id: true, name: true },
    });
    const existingSku = await this.prisma.product.findUnique({
      where: { businessId_sku: { businessId, sku: skuBase } },
    });
    if (existingName) throw new ConflictException(`Product "${existingName.name}" already exists`);

    let sku = skuBase;
    if (!requestedSku && existingSku) {
      let suffix = 2;
      while (
        await this.prisma.product.findUnique({
          where: { businessId_sku: { businessId, sku: `${skuBase.slice(0, 56)}-${suffix}` } },
        })
      ) {
        suffix += 1;
      }
      sku = `${skuBase.slice(0, 56)}-${suffix}`;
    } else if (existingSku) {
      throw new ConflictException('Product SKU already exists');
    }

    const product = await this.prisma.product.create({
      data: {
        businessId,
        name: input.name.trim(),
        sku,
        barcode: input.barcode?.trim() || null,
        hsnCode: input.hsnCode?.trim() || null,
        sacCode: input.sacCode?.trim() || null,
        isService: input.isService ?? false,
        companyId: input.companyId || null,
        brandId: input.brandId || null,
        categoryId: input.categoryId || null,
        subcategoryId: input.subcategoryId || null,
        unitId: input.unitId || null,
        taxPercent: input.taxPercent ?? 0,
        purchasePrice: input.purchasePrice,
        sellingPrice: input.sellingPrice,
        dealerPrice: input.dealerPrice,
        mrp: input.mrp ?? input.sellingPrice,
        minStockLevel: input.minStockLevel ?? 0,
        trackBatches: input.trackBatches ?? true,
        secondaryUnitName: input.secondaryUnitName?.trim() || null,
        unitConversionRate: input.unitConversionRate ?? 1,
        variantSize: input.variantSize?.trim() || null,
        variantColor: input.variantColor?.trim() || null,
        variantStyle: input.variantStyle?.trim() || null,
        warrantyMonths: input.warrantyMonths ?? 0,
        saltComposition: input.saltComposition?.trim() || null,
      },
      include: {
        company: { select: { id: true, name: true } },
        brand: { select: { id: true, name: true } },
        category: { select: { id: true, name: true } },
        unit: { select: { id: true, name: true, shortCode: true } },
      },
    });

    await this.auditService.record({
      businessId,
      memberId,
      action: 'PRODUCT_CREATED',
      entityType: 'Product',
      entityId: product.id,
      newValues: { sku: product.sku, name: product.name },
    });

    return product;
  }

  async updateProduct(
    businessId: string,
    memberId: string,
    id: string,
    input: {
      name?: string;
      sku?: string;
      barcode?: string | null;
      hsnCode?: string | null;
      sacCode?: string | null;
      isService?: boolean;
      companyId?: string | null;
      brandId?: string | null;
      categoryId?: string | null;
      subcategoryId?: string | null;
      unitId?: string | null;
      taxPercent?: number;
      purchasePrice?: number;
      sellingPrice?: number;
      dealerPrice?: number;
      mrp?: number;
      minStockLevel?: number;
      trackBatches?: boolean;
      secondaryUnitName?: string | null;
      unitConversionRate?: number;
      variantSize?: string | null;
      variantColor?: string | null;
      variantStyle?: string | null;
      warrantyMonths?: number;
      saltComposition?: string | null;
      isActive?: boolean;
    },
  ) {
    const existing = await this.prisma.product.findFirst({ where: { id, businessId } });
    if (!existing) throw new NotFoundException('Product not found');

    const cleanName = input.name?.trim();
    if (cleanName && cleanName.toLowerCase() !== existing.name.toLowerCase()) {
      const dupName = await this.prisma.product.findFirst({
        where: { businessId, id: { not: id }, name: { equals: cleanName, mode: 'insensitive' } },
      });
      if (dupName) throw new ConflictException(`Product "${dupName.name}" already exists`);
    }

    const cleanSku = input.sku?.trim().toUpperCase();
    if (cleanSku && cleanSku !== existing.sku) {
      const dupSku = await this.prisma.product.findUnique({
        where: { businessId_sku: { businessId, sku: cleanSku } },
      });
      if (dupSku) throw new ConflictException('Product SKU already exists');
    }

    const updated = await this.prisma.product.update({
      where: { id },
      data: {
        ...input,
        name: cleanName,
        sku: cleanSku,
      },
      include: {
        company: { select: { id: true, name: true } },
        brand: { select: { id: true, name: true } },
        category: { select: { id: true, name: true } },
        subcategory: { select: { id: true, name: true } },
        unit: { select: { id: true, name: true, shortCode: true } },
      },
    });

    await this.auditService.record({
      businessId,
      memberId,
      action: 'PRODUCT_UPDATED',
      entityType: 'Product',
      entityId: id,
      oldValues: {
        sellingPrice: Number(existing.sellingPrice),
        dealerPrice: Number(existing.dealerPrice),
        isActive: existing.isActive,
      },
      newValues: input,
    });

    return updated;
  }

  async deleteProduct(businessId: string, memberId: string, id: string) {
    const existing = await this.prisma.product.findFirst({ where: { id, businessId } });
    if (!existing) throw new NotFoundException('Product not found');

    const [poCnt, grnCnt, pbCnt, prCnt, soCnt, siCnt, srCnt, movCnt, nonZeroBal] =
      await Promise.all([
        this.prisma.purchaseOrderItem.count({ where: { productId: id } }),
        this.prisma.goodsReceiptItem.count({ where: { productId: id } }),
        this.prisma.purchaseBillItem.count({ where: { productId: id } }),
        this.prisma.purchaseReturnItem.count({ where: { productId: id } }),
        this.prisma.salesOrderItem.count({ where: { productId: id } }),
        this.prisma.salesInvoiceItem.count({ where: { productId: id } }),
        this.prisma.salesReturnItem.count({ where: { productId: id } }),
        this.prisma.stockMovement.count({ where: { productId: id } }),
        this.prisma.inventoryBalance.count({
          where: { productId: id, quantity: { not: 0 } },
        }),
      ]);

    const refTotal = poCnt + grnCnt + pbCnt + prCnt + soCnt + siCnt + srCnt + movCnt + nonZeroBal;
    if (refTotal > 0) {
      throw new ConflictException(
        `Cannot delete "${existing.name}": used in bills, orders, or stock movements. Mark it Inactive instead.`,
      );
    }

    await this.prisma.$transaction(async (tx) => {
      await tx.inventoryBalance.deleteMany({ where: { productId: id } });
      await tx.productPrice.deleteMany({ where: { productId: id } });
      await tx.productBatch.deleteMany({ where: { productId: id } });
      await tx.product.delete({ where: { id } });
    });

    await this.auditService.record({
      businessId,
      memberId,
      action: 'PRODUCT_DELETED',
      entityType: 'Product',
      entityId: id,
      oldValues: { sku: existing.sku, name: existing.name },
    });

    return { deleted: true };
  }

  bulkDeleteProducts(businessId: string, memberId: string, ids: string[]) {
    return executeBulkDelete(ids, (id) => this.deleteProduct(businessId, memberId, id));
  }

  bulkDeleteCompanies(businessId: string, memberId: string, ids: string[]) {
    return executeBulkDelete(ids, (id) => this.deleteCompany(businessId, memberId, id));
  }

  bulkDeleteBrands(businessId: string, memberId: string, ids: string[]) {
    return executeBulkDelete(ids, (id) => this.deleteBrand(businessId, memberId, id));
  }

  async bulkDeleteCategories(businessId: string, ids: string[]) {
    const unique = Array.from(new Set(ids));
    const cats = await this.prisma.category.findMany({
      where: { businessId, id: { in: unique } },
      select: { id: true, parentId: true },
    });
    const orderMap = new Map(cats.map((c) => [c.id, c.parentId ? 0 : 1]));
    const sorted = [...unique].sort((a, b) => (orderMap.get(a) ?? 1) - (orderMap.get(b) ?? 1));
    return executeBulkDelete(sorted, (id) => this.deleteCategory(businessId, id));
  }

  bulkDeleteUnits(businessId: string, ids: string[]) {
    return executeBulkDelete(ids, (id) => this.deleteUnit(businessId, id));
  }

  async scanProductImage(
    businessId: string,
    input: { rawText?: string; barcode?: string; imageBase64?: string; mimeType?: string },
  ) {
    const extracted = this.scanner.scanProductText(input.rawText || '', input.barcode);
    const [companies, brands, categories, products] = await Promise.all([
      this.prisma.company.findMany({ where: { businessId, isActive: true } }),
      this.prisma.brand.findMany({ where: { businessId, isActive: true } }),
      this.prisma.category.findMany({ where: { businessId, parentId: null } }),
      this.prisma.product.findMany({
        where: { businessId },
        select: {
          id: true,
          name: true,
          sku: true,
          barcode: true,
          hsnCode: true,
          mrp: true,
          purchasePrice: true,
          dealerPrice: true,
          sellingPrice: true,
          taxPercent: true,
        },
      }),
    ]);

    const existingProduct = matchProductCandidate(extracted.name, extracted.barcode, products);

    return {
      extracted,
      matchedIds: {
        companyId: findBestNameMatch(extracted.companyName, companies)?.id ?? null,
        brandId: findBestNameMatch(extracted.brandName, brands)?.id ?? null,
        categoryId: findBestNameMatch(extracted.categoryName, categories)?.id ?? null,
      },
      existingProduct: existingProduct
        ? {
            id: existingProduct.id,
            name: existingProduct.name,
            sku: existingProduct.sku,
            barcode: existingProduct.barcode,
            mrp: Number(existingProduct.mrp),
            sellingPrice: Number(existingProduct.sellingPrice),
            taxPercent: Number(existingProduct.taxPercent),
          }
        : null,
    };
  }

  async setProductTierPrices(
    businessId: string,
    productId: string,
    prices: Array<{ tierName: string; price: number }>,
  ) {
    const product = await this.prisma.product.findFirst({ where: { id: productId, businessId } });
    if (!product) throw new NotFoundException('Product not found');

    await this.prisma.$transaction(async (tx) => {
      await tx.productPrice.deleteMany({ where: { productId } });
      const clean = prices
        .map((p) => ({ tierName: p.tierName.trim().toUpperCase(), price: Number(p.price) }))
        .filter((p) => p.tierName && p.price >= 0);
      if (clean.length > 0) {
        await tx.productPrice.createMany({
          data: clean.map((p) => ({ productId, tierName: p.tierName, price: p.price })),
        });
      }
    });

    return this.prisma.productPrice.findMany({
      where: { productId },
      orderBy: { tierName: 'asc' },
    });
  }

  async searchHsnCodes(
    businessId: string,
    input: {
      q?: string;
      hsn?: string;
      categoryName?: string;
      isService?: boolean;
    },
  ) {
    const query = input.q?.trim() ?? '';
    const hsnQuery = input.hsn?.trim() ?? '';
    if (!query && !hsnQuery) {
      return [];
    }

    const existingProducts = await this.prisma.product.findMany({
      where: {
        businessId,
        isActive: true,
        OR: [{ hsnCode: { not: null } }, { sacCode: { not: null } }],
      },
      select: {
        name: true,
        hsnCode: true,
        sacCode: true,
        isService: true,
        taxPercent: true,
      },
      take: 250,
    });

    return suggestHsnForItem(query, {
      categoryName: input.categoryName ?? null,
      isService: Boolean(input.isService),
      hsnQuery,
      existingProducts: existingProducts.map((p) => ({
        name: p.name,
        hsnCode: p.hsnCode,
        sacCode: p.sacCode,
        isService: p.isService,
        taxPercent: Number(p.taxPercent),
      })),
      limit: 8,
    });
  }

  async bulkImportProducts(
    businessId: string,
    memberId: string,
    items: Array<{
      name: string;
      sku: string;
      barcode?: string;
      hsnCode?: string;
      sacCode?: string;
      taxPercent?: number;
      purchasePrice?: number;
      dealerPrice?: number;
      sellingPrice: number;
      mrp?: number;
      minStockLevel?: number;
    }>,
  ) {
    let createdCount = 0;
    let skippedCount = 0;
    const errors: Array<{ sku: string; reason: string }> = [];

    for (const item of items) {
      try {
        await this.createProduct(businessId, memberId, {
          name: item.name,
          sku: item.sku,
          barcode: item.barcode,
          hsnCode: item.hsnCode,
          sacCode: item.sacCode,
          taxPercent: item.taxPercent ?? 18,
          purchasePrice: item.purchasePrice ?? item.sellingPrice,
          dealerPrice: item.dealerPrice ?? item.sellingPrice,
          sellingPrice: item.sellingPrice,
          mrp: item.mrp ?? item.sellingPrice,
          minStockLevel: item.minStockLevel ?? 10,
        });
        createdCount += 1;
      } catch (err) {
        skippedCount += 1;
        errors.push({
          sku: item.sku,
          reason: err instanceof Error ? err.message : 'Skipped',
        });
      }
    }

    return { createdCount, skippedCount, errors: errors.slice(0, 20) };
  }
}
