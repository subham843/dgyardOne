import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { PrismaService } from '../prisma/prisma.service';
import { R2StorageService } from './r2-storage.service';

@Injectable()
export class PhotoRetentionService {
  private readonly logger = new Logger(PhotoRetentionService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly r2: R2StorageService,
  ) {}

  /**
   * Runs daily at 02:00 AM IST (20:30 UTC) to purge attendance photos older than
   * their 45-day retention expiry while preserving attendance timestamps and GPS records.
   */
  @Cron('30 20 * * *')
  async purgeExpiredAttendancePhotos(): Promise<{ purgedCount: number }> {
    const now = new Date();
    const expiredPhotos = await this.prisma.attendancePhoto.findMany({
      where: {
        isPurged: false,
        holdForAudit: false,
        expiresAt: { lte: now },
      },
      take: 500,
    });

    if (expiredPhotos.length === 0) {
      return { purgedCount: 0 };
    }

    let purgedCount = 0;
    for (const photo of expiredPhotos) {
      try {
        if (photo.storageKey && this.r2.isConfigured()) {
          await this.r2.deleteObject(photo.storageKey);
        }
        await this.prisma.attendancePhoto.update({
          where: { id: photo.id },
          data: {
            storageKey: null,
            isPurged: true,
            purgedAt: new Date(),
          },
        });
        purgedCount += 1;
      } catch (err) {
        this.logger.error(
          `Failed to purge attendance photo ${photo.id}`,
          err instanceof Error ? err.stack : String(err),
        );
      }
    }

    this.logger.log(`Purged ${purgedCount} expired attendance photo(s) (>45-day retention).`);
    return { purgedCount };
  }
}
