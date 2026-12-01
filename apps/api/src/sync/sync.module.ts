import { Module } from '@nestjs/common';
import { AttendanceModule } from '../attendance/attendance.module';
import { CollectionsModule } from '../collections/collections.module';
import { DealersModule } from '../dealers/dealers.module';
import { MastersModule } from '../masters/masters.module';
import { OrdersModule } from '../orders/orders.module';
import { PurchasesModule } from '../purchases/purchases.module';
import { SalesModule } from '../sales/sales.module';
import { SuppliersModule } from '../suppliers/suppliers.module';
import { VisitsModule } from '../visits/visits.module';
import { SyncController } from './sync.controller';
import { SyncService } from './sync.service';

@Module({
  imports: [
    DealersModule,
    SuppliersModule,
    MastersModule,
    OrdersModule,
    SalesModule,
    PurchasesModule,
    CollectionsModule,
    VisitsModule,
    AttendanceModule,
  ],
  controllers: [SyncController],
  providers: [SyncService],
  exports: [SyncService],
})
export class SyncModule {}
