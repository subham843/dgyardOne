import { Global, Module } from '@nestjs/common';
import {
  NotificationMediaController,
  NotificationsController,
} from './notifications.controller';
import { NotificationsScheduler } from './notifications.scheduler';
import { NotificationsService } from './notifications.service';

@Global()
@Module({
  controllers: [NotificationMediaController, NotificationsController],
  providers: [NotificationsService, NotificationsScheduler],
  exports: [NotificationsService],
})
export class NotificationsModule {}
