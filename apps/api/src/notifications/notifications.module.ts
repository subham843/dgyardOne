import { Global, Module } from '@nestjs/common';
import { PlatformModule } from '../platform/platform.module';
import {
  NotificationMediaController,
  NotificationsController,
} from './notifications.controller';
import { NotificationsScheduler } from './notifications.scheduler';
import { NotificationsService } from './notifications.service';

@Global()
@Module({
  imports: [PlatformModule],
  controllers: [NotificationMediaController, NotificationsController],
  providers: [NotificationsService, NotificationsScheduler],
  exports: [NotificationsService],
})
export class NotificationsModule {}
