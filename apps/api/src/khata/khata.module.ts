import { Module } from '@nestjs/common';
import { KhataController, PublicStatementController } from './khata.controller';
import { KhataService } from './khata.service';

@Module({
  controllers: [KhataController, PublicStatementController],
  providers: [KhataService],
  exports: [KhataService],
})
export class KhataModule {}
