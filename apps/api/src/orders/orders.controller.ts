import {
  Body,
  Controller,
  ForbiddenException,
  Get,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { z } from 'zod';
import {
  hasAnyPermission,
  ORDER_SOURCES,
  ORDER_STATUSES,
  PERMISSIONS,
} from '@dgyard/shared';
import { CurrentUser, type AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { RequirePermissions } from '../common/decorators/require-permissions.decorator';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { PermissionsGuard } from '../common/guards/permissions.guard';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { OrdersService } from './orders.service';

const createOrderSchema = z.object({
  dealerId: z.string().uuid(),
  branchId: z.string().uuid().optional(),
  orderSource: z.enum(ORDER_SOURCES),
  status: z.enum(['DRAFT', 'SUBMITTED', 'APPROVED']).optional(),
  orderDate: z.string().optional(),
  remarks: z.string().max(400).optional(),
  clientRequestId: z.string().max(100).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.number().int().positive(),
        freeQuantity: z.number().int().min(0).optional(),
        unitPrice: z.number().nonnegative().optional(),
        discountPercent: z.number().min(0).max(100).optional(),
      }),
    )
    .min(1),
});

const updateStatusSchema = z.object({
  status: z.enum(ORDER_STATUSES),
  remarks: z.string().max(300).optional(),
});

const updateOrderSchema = z.object({
  dealerId: z.string().uuid().optional(),
  branchId: z.string().uuid().optional(),
  orderSource: z.enum(ORDER_SOURCES).optional(),
  orderDate: z.string().optional(),
  remarks: z.string().max(400).nullable().optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid(),
        quantity: z.number().int().positive(),
        freeQuantity: z.number().int().min(0).optional(),
        unitPrice: z.number().nonnegative().optional(),
        discountPercent: z.number().min(0).max(100).optional(),
      }),
    )
    .min(1)
    .optional(),
});

@Controller('orders')
@UseGuards(JwtAuthGuard, PermissionsGuard)
export class OrdersController {
  constructor(private readonly ordersService: OrdersService) {}

  @Post()
  @RequirePermissions(PERMISSIONS.ORDERS_BOOK)
  createOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createOrderSchema))
    body: z.infer<typeof createOrderSchema>,
  ) {
    return this.ordersService.createOrder(user, body);
  }

  @Get()
  listOrders(
    @CurrentUser() user: AuthenticatedUser,
    @Query('date') date?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('dealerId') dealerId?: string,
    @Query('bookedById') bookedById?: string,
    @Query('orderSource') orderSource?: (typeof ORDER_SOURCES)[number],
    @Query('status') status?: (typeof ORDER_STATUSES)[number],
    @Query('productId') productId?: string,
    @Query('minAmount') minAmount?: string,
    @Query('maxAmount') maxAmount?: string,
  ) {
    if (
      !hasAnyPermission(user.permissions, [
        PERMISSIONS.ORDERS_VIEW_ALL,
        PERMISSIONS.ORDERS_VIEW_OWN,
      ])
    ) {
      throw new ForbiddenException('Insufficient permissions to view orders');
    }

    return this.ordersService.listOrders(user, {
      date,
      from,
      to,
      dealerId,
      bookedById,
      orderSource,
      status,
      productId,
      minAmount: minAmount ? Number(minAmount) : undefined,
      maxAmount: maxAmount ? Number(maxAmount) : undefined,
    });
  }

  @Get(':id')
  getOrder(@CurrentUser() user: AuthenticatedUser, @Param('id') id: string) {
    if (
      !hasAnyPermission(user.permissions, [
        PERMISSIONS.ORDERS_VIEW_ALL,
        PERMISSIONS.ORDERS_VIEW_OWN,
      ])
    ) {
      throw new ForbiddenException('Insufficient permissions to view order');
    }
    return this.ordersService.getOrderById(user, id);
  }

  @Patch(':id')
  updateOrder(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateOrderSchema))
    body: z.infer<typeof updateOrderSchema>,
  ) {
    if (
      !hasAnyPermission(user.permissions, [
        PERMISSIONS.ORDERS_BOOK,
        PERMISSIONS.ORDERS_APPROVE,
      ])
    ) {
      throw new ForbiddenException('Insufficient permissions to edit orders');
    }
    return this.ordersService.updateOrder(user, id, body);
  }

  @Patch(':id/status')
  updateStatus(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id') id: string,
    @Body(new ZodValidationPipe(updateStatusSchema))
    body: z.infer<typeof updateStatusSchema>,
  ) {
    return this.ordersService.updateOrderStatus(user, id, body.status, body.remarks);
  }
}
