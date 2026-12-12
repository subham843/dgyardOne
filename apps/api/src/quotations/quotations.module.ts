import { Module } from '@nestjs/common';
import { DeliveryChallansModule } from '../delivery-challans/delivery-challans.module';
import { SalesModule } from '../sales/sales.module';
import { QuotationsController } from './quotations.controller';
import { QuotationsService } from './quotations.service';

@Module({
  imports: [SalesModule, DeliveryChallansModule],
  controllers: [QuotationsController],
  providers: [QuotationsService],
})
export class QuotationsModule {}
