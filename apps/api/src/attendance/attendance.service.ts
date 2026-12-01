import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AttendanceStatus, PhotoType } from '@prisma/client';
import { hasAnyPermission, PERMISSIONS } from '@dgyard/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import { PhotoRetentionService } from '../storage/photo-retention.service';
import { R2StorageService } from '../storage/r2-storage.service';
import { isCheckInLate } from '../tracking/working-hours';

function toIstDateOnly(d: Date): Date {
  const ist = new Date(d.getTime() + 330 * 60 * 1000);
  return new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate()));
}

@Injectable()
export class AttendanceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly r2: R2StorageService,
    private readonly retention: PhotoRetentionService,
    private readonly auditService: AuditService,
    private readonly notifications: NotificationsService,
  ) {}

  private decodePhotoBase64(photoBase64?: string): { buffer: Buffer; mimeType: string } | null {
    if (!photoBase64) return null;
    const match = photoBase64.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    const mimeType = match ? match[1] : 'image/webp';
    const raw = match ? match[2] : photoBase64;
    const buffer = Buffer.from(raw, 'base64');
    if (buffer.byteLength === 0) throw new BadRequestException('Empty photo payload');
    if (buffer.byteLength > 512 * 1024) {
      throw new BadRequestException('Attendance photo must be compressed below 512 KB');
    }
    return { buffer, mimeType };
  }

  private async saveAttendancePhoto(params: {
    businessId: string;
    attendanceId: string;
    memberId: string;
    photoType: PhotoType;
    retentionDays: number;
    capturedAt: Date;
    photoBase64?: string;
  }) {
    const decoded = this.decodePhotoBase64(params.photoBase64);
    if (!decoded) return null;

    const dateStr = params.capturedAt.toISOString().slice(0, 10);
    const ext = decoded.mimeType.includes('jpeg') ? 'jpg' : 'webp';
    const storageKey = `attendance-photos/${params.businessId}/${dateStr}/${params.memberId}-${params.photoType.toLowerCase()}-${Date.now()}.${ext}`;

    if (this.r2.isConfigured()) {
      await this.r2.uploadObject(storageKey, decoded.buffer, decoded.mimeType);
    }

    const expiresAt = new Date(
      params.capturedAt.getTime() + params.retentionDays * 24 * 60 * 60 * 1000,
    );

    return this.prisma.attendancePhoto.create({
      data: {
        businessId: params.businessId,
        attendanceId: params.attendanceId,
        photoType: params.photoType,
        storageKey: this.r2.isConfigured() ? storageKey : `pending-r2://${storageKey}`,
        mimeType: decoded.mimeType,
        fileSizeBytes: decoded.buffer.byteLength,
        capturedAt: params.capturedAt,
        expiresAt,
      },
    });
  }

  async checkIn(
    user: AuthenticatedUser,
    input: {
      latitude: number;
      longitude: number;
      accuracy?: number;
      deviceInfo?: string;
      photoBase64?: string;
    },
  ) {
    const now = new Date();
    const attendanceDate = toIstDateOnly(now);

    const [business, existing] = await Promise.all([
      this.prisma.business.findUnique({ where: { id: user.businessId } }),
      this.prisma.staffAttendance.findUnique({
        where: {
          memberId_attendanceDate: {
            memberId: user.memberId,
            attendanceDate,
          },
        },
      }),
    ]);

    if (existing?.checkInAt) {
      throw new BadRequestException('Already checked in for today');
    }

    const late = business
      ? isCheckInLate(now, business.workingHoursStart)
      : false;
    const status: AttendanceStatus = late ? 'LATE' : 'PRESENT';

    const attendance = existing
      ? await this.prisma.staffAttendance.update({
          where: { id: existing.id },
          data: {
            checkInAt: now,
            checkInLat: input.latitude,
            checkInLng: input.longitude,
            checkInAccuracy: input.accuracy ?? null,
            status,
            deviceInfo: input.deviceInfo ?? null,
          },
        })
      : await this.prisma.staffAttendance.create({
          data: {
            businessId: user.businessId,
            memberId: user.memberId,
            attendanceDate,
            checkInAt: now,
            checkInLat: input.latitude,
            checkInLng: input.longitude,
            checkInAccuracy: input.accuracy ?? null,
            status,
            deviceInfo: input.deviceInfo ?? null,
          },
        });

    const photo = await this.saveAttendancePhoto({
      businessId: user.businessId,
      attendanceId: attendance.id,
      memberId: user.memberId,
      photoType: 'CHECK_IN',
      retentionDays: business?.photoRetentionDays ?? 45,
      capturedAt: now,
      photoBase64: input.photoBase64,
    });

    await this.notifications.createNotification({
      businessId: user.businessId,
      eventType: 'STAFF_CHECK_IN',
      title: `Staff Check-In (${status})`,
      body: `${user.fullName} checked in at ${now.toLocaleTimeString('en-IN')}.`,
    });

    return { attendance, photo };
  }

  async checkOut(
    user: AuthenticatedUser,
    input: {
      latitude: number;
      longitude: number;
      accuracy?: number;
      photoBase64?: string;
    },
  ) {
    const now = new Date();
    const attendanceDate = toIstDateOnly(now);

    const [business, existing] = await Promise.all([
      this.prisma.business.findUnique({ where: { id: user.businessId } }),
      this.prisma.staffAttendance.findUnique({
        where: {
          memberId_attendanceDate: {
            memberId: user.memberId,
            attendanceDate,
          },
        },
      }),
    ]);

    if (!existing || !existing.checkInAt) {
      throw new BadRequestException('Cannot check out without checking in first');
    }
    if (existing.checkOutAt) {
      throw new BadRequestException('Already checked out for today');
    }

    const updated = await this.prisma.staffAttendance.update({
      where: { id: existing.id },
      data: {
        checkOutAt: now,
        checkOutLat: input.latitude,
        checkOutLng: input.longitude,
        checkOutAccuracy: input.accuracy ?? null,
      },
    });

    const photo = await this.saveAttendancePhoto({
      businessId: user.businessId,
      attendanceId: updated.id,
      memberId: user.memberId,
      photoType: 'CHECK_OUT',
      retentionDays: business?.photoRetentionDays ?? 45,
      capturedAt: now,
      photoBase64: input.photoBase64,
    });

    return { attendance: updated, photo };
  }

  async getDashboard(user: AuthenticatedUser, dateStr?: string) {
    const canViewAll = hasAnyPermission(user.permissions, [PERMISSIONS.ATTENDANCE_VIEW_ALL]);
    const targetDate = dateStr
      ? new Date(`${dateStr}T00:00:00.000Z`)
      : toIstDateOnly(new Date());

    const [members, records] = await Promise.all([
      this.prisma.businessMember.findMany({
        where: {
          businessId: user.businessId,
          isActive: true,
          ...(canViewAll ? {} : { id: user.memberId }),
        },
        include: {
          profile: { select: { fullName: true, mobile: true } },
          role: { select: { code: true, name: true } },
        },
        orderBy: { profile: { fullName: 'asc' } },
      }),
      this.prisma.staffAttendance.findMany({
        where: {
          businessId: user.businessId,
          attendanceDate: targetDate,
          ...(canViewAll ? {} : { memberId: user.memberId }),
        },
        include: {
          member: {
            include: {
              profile: { select: { fullName: true, mobile: true } },
              role: { select: { code: true, name: true } },
            },
          },
          photos: { orderBy: { capturedAt: 'asc' } },
        },
        orderBy: { checkInAt: 'asc' },
      }),
    ]);

    const presentCount = records.filter((r) => r.status === 'PRESENT').length;
    const lateCount = records.filter((r) => r.status === 'LATE').length;
    const halfDayCount = records.filter((r) => r.status === 'HALF_DAY').length;
    const onDutyCount = records.filter((r) => r.checkInAt && !r.checkOutAt).length;
    const missingCheckouts = records.filter((r) => r.checkInAt && !r.checkOutAt).length;
    const recordedIds = new Set(records.map((r) => r.memberId));
    const absentMembers = members.filter((m) => !recordedIds.has(m.id));

    return {
      date: targetDate.toISOString().slice(0, 10),
      summary: {
        totalStaff: members.length,
        present: presentCount,
        late: lateCount,
        halfDay: halfDayCount,
        absent: absentMembers.length,
        onDuty: onDutyCount,
        missingCheckouts,
      },
      records: records.map((r) => ({
        ...r,
        checkInLat: r.checkInLat ? Number(r.checkInLat) : null,
        checkInLng: r.checkInLng ? Number(r.checkInLng) : null,
        checkOutLat: r.checkOutLat ? Number(r.checkOutLat) : null,
        checkOutLng: r.checkOutLng ? Number(r.checkOutLng) : null,
      })),
      absentStaff: absentMembers.map((m) => ({
        memberId: m.id,
        fullName: m.profile.fullName,
        mobile: m.profile.mobile,
        roleName: m.role.name,
      })),
    };
  }

  async correctAttendance(
    user: AuthenticatedUser,
    attendanceId: string,
    input: { status: AttendanceStatus; correctionReason: string },
  ) {
    const existing = await this.prisma.staffAttendance.findFirst({
      where: { id: attendanceId, businessId: user.businessId },
    });
    if (!existing) throw new NotFoundException('Attendance record not found');

    const updated = await this.prisma.staffAttendance.update({
      where: { id: attendanceId },
      data: {
        status: input.status,
        correctionReason: input.correctionReason.trim(),
      },
    });

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'ATTENDANCE_CORRECTED',
      entityType: 'StaffAttendance',
      entityId: attendanceId,
      oldValues: { status: existing.status },
      newValues: { status: input.status, reason: input.correctionReason },
    });

    return updated;
  }

  async setPhotoAuditHold(
    user: AuthenticatedUser,
    photoId: string,
    holdForAudit: boolean,
  ) {
    const photo = await this.prisma.attendancePhoto.findFirst({
      where: { id: photoId, businessId: user.businessId },
    });
    if (!photo) throw new NotFoundException('Attendance photo not found');

    const updated = await this.prisma.attendancePhoto.update({
      where: { id: photoId },
      data: { holdForAudit },
    });

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'ATTENDANCE_PHOTO_HOLD_UPDATED',
      entityType: 'AttendancePhoto',
      entityId: photoId,
      oldValues: { holdForAudit: photo.holdForAudit },
      newValues: { holdForAudit },
    });

    return updated;
  }

  async getPhotoFile(user: AuthenticatedUser, photoId: string) {
    const photo = await this.prisma.attendancePhoto.findFirst({
      where: { id: photoId, businessId: user.businessId },
      include: { attendance: true },
    });
    if (!photo) throw new NotFoundException('Photo not found');

    const canViewAll = hasAnyPermission(user.permissions, [PERMISSIONS.ATTENDANCE_VIEW_ALL]);
    if (!canViewAll && photo.attendance.memberId !== user.memberId) {
      throw new ForbiddenException('Cannot access another employee attendance photo');
    }
    if (photo.isPurged || !photo.storageKey || photo.storageKey.startsWith('pending-r2://')) {
      throw new NotFoundException('Photo expired under 45-day retention policy or not stored in R2');
    }

    const bytes = await this.r2.getObjectBytes(photo.storageKey);
    if (!bytes) throw new NotFoundException('Photo object not found in storage');

    return { bytes, mimeType: photo.mimeType };
  }

  runRetentionPurgeNow() {
    return this.retention.purgeExpiredAttendancePhotos();
  }
}
