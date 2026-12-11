import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { ScheduleModule } from '@nestjs/schedule';
import { AccountingModule } from './accounting/accounting.module';
import { AttendanceModule } from './attendance/attendance.module';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { BusinessModule } from './business/business.module';
import { CollectionsModule } from './collections/collections.module';
import { CommonModule } from './common/common.module';
import { DashboardModule } from './dashboard/dashboard.module';
import { DealersModule } from './dealers/dealers.module';
import { DeliveriesModule } from './deliveries/deliveries.module';
import { DeliveryChallansModule } from './delivery-challans/delivery-challans.module';
import { ExpensesModule } from './expenses/expenses.module';
import { HealthController } from './health.controller';
import { InventoryModule } from './inventory/inventory.module';
import { KhataModule } from './khata/khata.module';
import { LicensingModule } from './licensing/licensing.module';
import { ManufacturingModule } from './manufacturing/manufacturing.module';
import { MastersModule } from './masters/masters.module';
import { NotificationsModule } from './notifications/notifications.module';
import { OrdersModule } from './orders/orders.module';
import { PayrollModule } from './payroll/payroll.module';
import { PlatformModule } from './platform/platform.module';
import { PrismaModule } from './prisma/prisma.module';
import { PurchasesModule } from './purchases/purchases.module';
import { QuotationsModule } from './quotations/quotations.module';
import { ReportsModule } from './reports/reports.module';
import { SalesModule } from './sales/sales.module';
import { StaffModule } from './staff/staff.module';
import { StorageModule } from './storage/storage.module';
import { SuppliersModule } from './suppliers/suppliers.module';
import { SyncModule } from './sync/sync.module';
import { TrackingModule } from './tracking/tracking.module';
import { VisitsModule } from './visits/visits.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: ['.env', '../../.env'],
    }),
    ScheduleModule.forRoot(),
    PrismaModule,
    CommonModule,
    AuditModule,
    StorageModule,
    LicensingModule,
    PlatformModule,
    NotificationsModule,
    AuthModule,
    BusinessModule,
    StaffModule,
    DashboardModule,
    MastersModule,
    SuppliersModule,
    PurchasesModule,
    InventoryModule,
    DealersModule,
    OrdersModule,
    QuotationsModule,
    SalesModule,
    DeliveryChallansModule,
    CollectionsModule,
    AttendanceModule,
    PayrollModule,
    TrackingModule,
    VisitsModule,
    DeliveriesModule,
    ManufacturingModule,
    AccountingModule,
    ExpensesModule,
    KhataModule,
    ReportsModule,
    SyncModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
