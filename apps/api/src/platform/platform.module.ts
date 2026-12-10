import { Module } from '@nestjs/common';
import { LicensingModule } from '../licensing/licensing.module';
import { PlatformController } from './platform.controller';
import { PlatformService } from './platform.service';

@Module({
  imports: [LicensingModule],
  controllers: [PlatformController],
  providers: [PlatformService],
})
export class PlatformModule {}
