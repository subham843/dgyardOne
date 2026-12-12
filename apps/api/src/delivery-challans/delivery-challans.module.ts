import { Module } from '@nestjs/common';
import { SalesModule } from '../sales/sales.module';
import { DeliveryChallansController } from './delivery-challans.controller';
import { DeliveryChallansService } from './delivery-challans.service';

@Module({
  imports: [SalesModule],
  controllers: [DeliveryChallansController],
  providers: [DeliveryChallansService],
  exports: [DeliveryChallansService],
})
export class DeliveryChallansModule {}
