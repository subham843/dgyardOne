import { Module } from '@nestjs/common';
import { AuthModule } from '../auth/auth.module';
import { LicensingModule } from '../licensing/licensing.module';
import { MailerService } from './mailer.service';
import { PlatformController } from './platform.controller';
import { StorefrontController } from './storefront.controller';
import { PlatformService } from './platform.service';

@Module({
  imports: [LicensingModule, AuthModule],
  controllers: [PlatformController, StorefrontController],
  providers: [PlatformService, MailerService],
  exports: [MailerService],
})
export class PlatformModule {}
