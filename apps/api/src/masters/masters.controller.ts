import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import { PERMISSIONS } from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { MastersService } from './masters.service';

const nameSchema = z.object({ name: z.string().min(1).max(120) });

const updateCompanySchema = z.object({
  name: z.string().min(1).max(120).optional(),
  isActive: z.boolean().optional(),
});

const createBrandSchema = z.object({
  name: z.string().min(1).max(120),
  companyId: z.string().uuid().optional(),
});

const updateBrandSchema = z.object({
  name: z.string().min(1).max(120).optional(),
  companyId: z.string().uuid().nullable().optional(),
  isActive: z.boolean().optional(),
});

const createCategorySchema = z.object({
  name: z.string().min(1).max(120),
  parentId: z.string().uuid().optional(),
});

const updateCategorySchema = z.object({
  name: z.string().min(1).max(120).optional(),
  parentId: z.string().uuid().nullable().optional(),
});

const createUnitSchema = z.object({
  name: z.string().min(1).max(60),
  shortCode: z.string().min(1).max(16),
});

const updateUnitSchema = z.object({
  name: z.string().min(1).max(60).optional(),
  shortCode: z.string().min(1).max(16).optional(),
});

const createProductSchema = z.object({
  name: z.string().min(2).max(180),
  sku: z.string().max(60).optional(),
  barcode: z.string().max(80).optional(),
  hsnCode: z.string().max(20).optional(),
  sacCode: z.string().max(20).optional(),
  isService: z.boolean().optional(),
  companyId: z.string().uuid().optional(),
  brandId: z.string().uuid().optional(),
  categoryId: z.string().uuid().optional(),
  subcategoryId: z.string().uuid().optional(),
  unitId: z.string().uuid().optional(),
  taxPercent: z.number().min(0).max(100).optional(),
  purchasePrice: z.number().min(0),
  sellingPrice: z.number().min(0),
  dealerPrice: z.number().min(0),
  mrp: z.number().min(0).optional(),
  minStockLevel: z.number().int().min(0).optional(),
  trackBatches: z.boolean().optional(),
  secondaryUnitName: z.string().max(40).optional().nullable(),
  unitConversionRate: z.number().positive().max(100000).optional(),
  variantSize: z.string().max(40).optional().nullable(),
  variantColor: z.string().max(40).optional().nullable(),
  variantStyle: z.string().max(60).optional().nullable(),
  warrantyMonths: z.number().int().min(0).max(120).optional(),
  saltComposition: z.string().max(180).optional().nullable(),
});

const updateProductSchema = z.object({
  name: z.string().min(2).max(180).optional(),
  sku: z.string().min(2).max(60).optional(),
  barcode: z.string().max(80).nullable().optional(),
  hsnCode: z.string().max(20).nullable().optional(),
  sacCode: z.string().max(20).nullable().optional(),
  isService: z.boolean().optional(),
  companyId: z.string().uuid().nullable().optional(),
  brandId: z.string().uuid().nullable().optional(),
  categoryId: z.string().uuid().nullable().optional(),
  subcategoryId: z.string().uuid().nullable().optional(),
  unitId: z.string().uuid().nullable().optional(),
  taxPercent: z.number().min(0).max(100).optional(),
  purchasePrice: z.number().min(0).optional(),
  sellingPrice: z.number().min(0).optional(),
  dealerPrice: z.number().min(0).optional(),
  mrp: z.number().min(0).optional(),
  minStockLevel: z.number().int().min(0).optional(),
  trackBatches: z.boolean().optional(),
  secondaryUnitName: z.string().max(40).nullable().optional(),
  unitConversionRate: z.number().positive().max(100000).optional(),
  variantSize: z.string().max(40).nullable().optional(),
  variantColor: z.string().max(40).nullable().optional(),
  variantStyle: z.string().max(60).nullable().optional(),
  warrantyMonths: z.number().int().min(0).max(120).optional(),
  saltComposition: z.string().max(180).nullable().optional(),
  isActive: z.boolean().optional(),
});

const bulkDeleteSchema = z.object({
  ids: z.array(z.string().uuid()).min(1).max(200),
});

const tierPricesSchema = z.object({
  prices: z.array(
    z.object({
      tierName: z.string().min(1).max(60),
      price: z.number().min(0),
    }),
  ),
});

const bulkImportProductsSchema = z.object({
  items: z
    .array(
      z.object({
        name: z.string().min(2).max(180),
        sku: z.string().min(1).max(60),
        barcode: z.string().max(80).optional(),
        hsnCode: z.string().max(20).optional(),
        sacCode: z.string().max(20).optional(),
        taxPercent: z.number().min(0).max(100).optional(),
        purchasePrice: z.number().min(0).optional(),
        dealerPrice: z.number().min(0).optional(),
        sellingPrice: z.number().min(0),
        mrp: z.number().min(0).optional(),
        minStockLevel: z.number().int().min(0).optional(),
      }),
    )
    .min(1)
    .max(500),
});

const scanProductImageSchema = z
  .object({
    rawText: z.string().max(150000).optional(),
    barcode: z.string().max(80).optional(),
    imageBase64: z.string().optional(),
    mimeType: z.string().max(60).optional(),
  })
  .refine((d) => Boolean(d.rawText?.trim() || d.barcode?.trim()), {
    message: 'On-device OCR text or barcode is required (no external AI API used).',
  });

@Controller('masters')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class MastersController {
  constructor(private readonly mastersService: MastersService) {}

  @Get('companies')
  @RequirePermissions(PERMISSIONS.PRODUCTS_VIEW)
  listCompanies(@CurrentUser() user: AuthenticatedUser) {
    return this.mastersService.listCompanies(user.businessId);
  }

  @Post('companies')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  createCompany(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(nameSchema)) body: z.infer<typeof nameSchema>,
  ) {
    return this.mastersService.createCompany(user.businessId, user.memberId, body.name);
  }

  @Patch('companies/:id')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  updateCompany(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateCompanySchema))
    body: z.infer<typeof updateCompanySchema>,
  ) {
    return this.mastersService.updateCompany(user.businessId, user.memberId, id, body);
  }

  @Delete('companies/:id')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  deleteCompany(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.mastersService.deleteCompany(user.businessId, user.memberId, id);
  }

  @Post('companies/bulk-delete')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  bulkDeleteCompanies(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(bulkDeleteSchema)) body: z.infer<typeof bulkDeleteSchema>,
  ) {
    return this.mastersService.bulkDeleteCompanies(user.businessId, user.memberId, body.ids);
  }

  @Get('brands')
  @RequirePermissions(PERMISSIONS.PRODUCTS_VIEW)
  listBrands(@CurrentUser() user: AuthenticatedUser) {
    return this.mastersService.listBrands(user.businessId);
  }

  @Post('brands')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  createBrand(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createBrandSchema)) body: z.infer<typeof createBrandSchema>,
  ) {
    return this.mastersService.createBrand(user.businessId, user.memberId, body);
  }

  @Patch('brands/:id')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  updateBrand(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateBrandSchema)) body: z.infer<typeof updateBrandSchema>,
  ) {
    return this.mastersService.updateBrand(user.businessId, user.memberId, id, body);
  }

  @Delete('brands/:id')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  deleteBrand(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.mastersService.deleteBrand(user.businessId, user.memberId, id);
  }

  @Post('brands/bulk-delete')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  bulkDeleteBrands(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(bulkDeleteSchema)) body: z.infer<typeof bulkDeleteSchema>,
  ) {
    return this.mastersService.bulkDeleteBrands(user.businessId, user.memberId, body.ids);
  }

  @Get('categories')
  @RequirePermissions(PERMISSIONS.PRODUCTS_VIEW)
  listCategories(@CurrentUser() user: AuthenticatedUser) {
    return this.mastersService.listCategories(user.businessId);
  }

  @Post('categories')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  createCategory(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createCategorySchema))
    body: z.infer<typeof createCategorySchema>,
  ) {
    return this.mastersService.createCategory(user.businessId, body);
  }

  @Patch('categories/:id')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  updateCategory(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateCategorySchema))
    body: z.infer<typeof updateCategorySchema>,
  ) {
    return this.mastersService.updateCategory(user.businessId, id, body);
  }

  @Delete('categories/:id')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  deleteCategory(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.mastersService.deleteCategory(user.businessId, id);
  }

  @Post('categories/bulk-delete')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  bulkDeleteCategories(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(bulkDeleteSchema)) body: z.infer<typeof bulkDeleteSchema>,
  ) {
    return this.mastersService.bulkDeleteCategories(user.businessId, body.ids);
  }

  @Get('units')
  @RequirePermissions(PERMISSIONS.PRODUCTS_VIEW)
  listUnits(@CurrentUser() user: AuthenticatedUser) {
    return this.mastersService.listUnits(user.businessId);
  }

  @Post('units')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  createUnit(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createUnitSchema)) body: z.infer<typeof createUnitSchema>,
  ) {
    return this.mastersService.createUnit(user.businessId, body);
  }

  @Patch('units/:id')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  updateUnit(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateUnitSchema)) body: z.infer<typeof updateUnitSchema>,
  ) {
    return this.mastersService.updateUnit(user.businessId, id, body);
  }

  @Delete('units/:id')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  deleteUnit(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.mastersService.deleteUnit(user.businessId, id);
  }

  @Post('units/bulk-delete')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  bulkDeleteUnits(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(bulkDeleteSchema)) body: z.infer<typeof bulkDeleteSchema>,
  ) {
    return this.mastersService.bulkDeleteUnits(user.businessId, body.ids);
  }

  @Get('products')
  @RequirePermissions(PERMISSIONS.PRODUCTS_VIEW)
  listProducts(
    @CurrentUser() user: AuthenticatedUser,
    @Query('search') search?: string,
    @Query('activeOnly') activeOnly?: string,
  ) {
    return this.mastersService.listProducts(user.businessId, {
      search,
      activeOnly: activeOnly === 'true',
    });
  }

  @Post('products/scan-image')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  scanProductImage(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(scanProductImageSchema))
    body: z.infer<typeof scanProductImageSchema>,
  ) {
    return this.mastersService.scanProductImage(user.businessId, body);
  }

  @Post('products')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  createProduct(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createProductSchema))
    body: z.infer<typeof createProductSchema>,
  ) {
    return this.mastersService.createProduct(user.businessId, user.memberId, body);
  }

  @Patch('products/:id')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  updateProduct(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateProductSchema))
    body: z.infer<typeof updateProductSchema>,
  ) {
    return this.mastersService.updateProduct(user.businessId, user.memberId, id, body);
  }

  @Delete('products/:id')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  deleteProduct(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    return this.mastersService.deleteProduct(user.businessId, user.memberId, id);
  }

  @Post('products/bulk-delete')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  bulkDeleteProducts(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(bulkDeleteSchema)) body: z.infer<typeof bulkDeleteSchema>,
  ) {
    return this.mastersService.bulkDeleteProducts(user.businessId, user.memberId, body.ids);
  }

  @Post('products/bulk-import')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  bulkImportProducts(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(bulkImportProductsSchema))
    body: z.infer<typeof bulkImportProductsSchema>,
  ) {
    return this.mastersService.bulkImportProducts(user.businessId, user.memberId, body.items);
  }

  @Get('hsn/search')
  @RequirePermissions(PERMISSIONS.PRODUCTS_VIEW)
  searchHsnCodes(
    @CurrentUser() user: AuthenticatedUser,
    @Query('q') q?: string,
    @Query('hsn') hsn?: string,
    @Query('category') category?: string,
    @Query('isService') isService?: string,
  ) {
    return this.mastersService.searchHsnCodes(user.businessId, {
      q,
      hsn,
      categoryName: category,
      isService: isService === 'true',
    });
  }

  @Put('products/:id/tier-prices')
  @RequirePermissions(PERMISSIONS.PRODUCTS_MANAGE)
  setProductTierPrices(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(tierPricesSchema)) body: z.infer<typeof tierPricesSchema>,
  ) {
    return this.mastersService.setProductTierPrices(user.businessId, id, body.prices);
  }
}
