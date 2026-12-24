import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AttendanceStatus, PhotoType } from '@prisma/client';
import {
  computeExpectedShiftMinutes,
  computeWorkedAndOvertimeMinutes,
  getIstWeekday,
  hasAnyPermission,
  PERMISSIONS,
} from '@dgyard/shared';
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

    let resolvedStorageKey: string | null = null;
    const inlineDataUrl = `data:${decoded.mimeType};base64,${decoded.buffer.toString('base64')}`;
    if (this.r2.isConfigured()) {
      try {
        resolvedStorageKey = storageKey;
        await this.r2.uploadObject(resolvedStorageKey, decoded.buffer, decoded.mimeType);
      } catch {
        resolvedStorageKey = `inline://${storageKey}`;
      }
    } else {
      resolvedStorageKey = `inline://${storageKey}`;
    }

    const expiresAt = new Date(
      params.capturedAt.getTime() + params.retentionDays * 24 * 60 * 60 * 1000,
    );

    return this.prisma.attendancePhoto.create({
      data: {
        businessId: params.businessId,
        attendanceId: params.attendanceId,
        photoType: params.photoType,
        storageKey: resolvedStorageKey,
        photoDataUrl: inlineDataUrl,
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

    const [business, member, existing] = await Promise.all([
      this.prisma.business.findUnique({ where: { id: user.businessId } }),
      this.prisma.businessMember.findUnique({
        where: { id: user.memberId },
        select: { shiftStart: true, shiftEnd: true, weekOffDays: true, locationConsent: true },
      }),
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

    const effectiveShiftStart = member?.shiftStart || business?.workingHoursStart || '09:00';
    const late = isCheckInLate(now, effectiveShiftStart);
    const status: AttendanceStatus = late ? 'LATE' : 'PRESENT';

    // Ensure continuous tracking consent is active once staff checks in
    if (member && !member.locationConsent) {
      await this.prisma.businessMember.update({
        where: { id: user.memberId },
        data: { locationConsent: true },
      });
    }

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

    const istTime = now.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' });

    await this.notifications.notifyRoles({
      businessId: user.businessId,
      roleCodes: ['OWNER'],
      excludeMemberId: user.memberId,
      eventType: 'STAFF_CHECK_IN',
      title: `Staff Check-In (${status}) • ${user.fullName}`,
      body: `${user.fullName} checked in at ${istTime}.`,
      targetScreen: 'staff',
    });

    await this.notifications.notifySafe({
      businessId: user.businessId,
      memberId: user.memberId,
      eventType: 'SELF_CHECK_IN_CONFIRMED',
      title: `Duty Checked In (${status})`,
      body: `Check-In recorded at ${istTime}. Have a productive day!`,
      targetScreen: 'attendance',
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

    const [business, member, existing] = await Promise.all([
      this.prisma.business.findUnique({ where: { id: user.businessId } }),
      this.prisma.businessMember.findUnique({
        where: { id: user.memberId },
        select: { shiftStart: true, shiftEnd: true },
      }),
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

    const effectiveShiftStart = member?.shiftStart || business?.workingHoursStart || '09:00';
    const effectiveShiftEnd = member?.shiftEnd || business?.workingHoursEnd || '20:00';
    const { workedMinutes, overtimeMinutes } = computeWorkedAndOvertimeMinutes(
      existing.checkInAt,
      now,
      effectiveShiftEnd,
      330,
      effectiveShiftStart,
    );
    const expectedShiftMinutes = computeExpectedShiftMinutes(
      effectiveShiftStart,
      effectiveShiftEnd,
    );
    const nextStatus: AttendanceStatus =
      workedMinutes < 240
        ? 'HALF_DAY'
        : existing.status === 'LATE' &&
            expectedShiftMinutes > 0 &&
            workedMinutes >= expectedShiftMinutes
          ? 'PRESENT'
          : existing.status;

    const updated = await this.prisma.staffAttendance.update({
      where: { id: existing.id },
      data: {
        checkOutAt: now,
        checkOutLat: input.latitude,
        checkOutLng: input.longitude,
        checkOutAccuracy: input.accuracy ?? null,
        workedMinutes,
        overtimeMinutes,
        status: nextStatus,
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

    const istTime = now.toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' });
    const workedHrs = Math.floor(workedMinutes / 60);
    const workedMins = workedMinutes % 60;
    const workedLabel = `${workedHrs}h ${workedMins}m`;

    await this.notifications.notifyRoles({
      businessId: user.businessId,
      roleCodes: ['OWNER'],
      excludeMemberId: user.memberId,
      eventType: 'STAFF_CHECK_OUT',
      title: `Staff Check-Out • ${user.fullName}`,
      body: `${user.fullName} checked out at ${istTime} (Worked ${workedLabel}).`,
      targetScreen: 'staff',
    });

    await this.notifications.notifySafe({
      businessId: user.businessId,
      memberId: user.memberId,
      eventType: 'SELF_CHECK_OUT_CONFIRMED',
      title: 'Duty Checked Out',
      body: `You checked out at ${istTime} (Worked ${workedLabel}). Notifications stay active for updates & assignments.`,
      targetScreen: 'attendance',
    });

    return { attendance: updated, photo };
  }

  async getDashboard(user: AuthenticatedUser, dateStr?: string) {
    const canViewAll = hasAnyPermission(user.permissions, [PERMISSIONS.ATTENDANCE_VIEW_ALL]);
    const targetDate = dateStr
      ? new Date(`${dateStr}T00:00:00.000Z`)
      : toIstDateOnly(new Date());
    const targetDayStartIstUtc = new Date(targetDate.getTime() - 330 * 60 * 1000);
    const targetDayEndIstUtc = new Date(targetDayStartIstUtc.getTime() + 24 * 60 * 60 * 1000);
    const weekday = getIstWeekday(targetDate);

    const [business, myMember, members, records, holidayToday, locationLogs] = await Promise.all([
      this.prisma.business.findUnique({
        where: { id: user.businessId },
        select: { workingHoursStart: true, workingHoursEnd: true },
      }),
      this.prisma.businessMember.findUnique({
        where: { id: user.memberId },
        select: { shiftStart: true, shiftEnd: true, weekOffDays: true },
      }),
      this.prisma.businessMember.findMany({
        where: {
          businessId: user.businessId,
          isActive: true,
          ...(canViewAll ? { role: { code: { not: 'OWNER' } } } : { id: user.memberId }),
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
          ...(canViewAll ? { member: { role: { code: { not: 'OWNER' } } } } : { memberId: user.memberId }),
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
      this.prisma.companyHoliday.findUnique({
        where: {
          businessId_holidayDate: {
            businessId: user.businessId,
            holidayDate: targetDate,
          },
        },
      }),
      this.prisma.staffLocationLog.findMany({
        where: {
          businessId: user.businessId,
          ...(canViewAll ? { member: { role: { code: { not: 'OWNER' } } } } : { memberId: user.memberId }),
          recordedAt: {
            gte: targetDayStartIstUtc,
            lt: targetDayEndIstUtc,
          },
        },
        orderBy: { recordedAt: 'desc' },
      }),
    ]);

    const logsByMember = new Map<
      string,
      { count: number; latest: { latitude: number; longitude: number; recordedAt: Date; accuracy: number | null } }
    >();
    for (const log of locationLogs) {
      const entry = logsByMember.get(log.memberId);
      if (!entry) {
        logsByMember.set(log.memberId, {
          count: 1,
          latest: {
            latitude: Number(log.latitude),
            longitude: Number(log.longitude),
            recordedAt: log.recordedAt,
            accuracy: log.accuracy ?? null,
          },
        });
      } else {
        entry.count += 1;
      }
    }

    const presentCount = records.filter((r) => r.status === 'PRESENT').length;
    const lateCount = records.filter((r) => r.status === 'LATE').length;
    const halfDayCount = records.filter((r) => r.status === 'HALF_DAY').length;
    const onDutyCount = records.filter((r) => r.checkInAt && !r.checkOutAt).length;
    const missingCheckouts = records.filter((r) => r.checkInAt && !r.checkOutAt).length;
    const recordedIds = new Set(records.map((r) => r.memberId));
    const unrecordedMembers = members.filter((m) => !recordedIds.has(m.id));

    const absentStaff = unrecordedMembers.map((m) => {
      const isWeekOff = (m.weekOffDays ?? ['SUNDAY']).includes(weekday);
      const autoStatus: AttendanceStatus = holidayToday
        ? 'HOLIDAY'
        : isWeekOff
          ? 'WEEK_OFF'
          : 'ABSENT';
      return {
        memberId: m.id,
        fullName: m.profile.fullName,
        mobile: m.profile.mobile,
        roleName: m.role.name,
        shiftStart: m.shiftStart || business?.workingHoursStart || '09:00',
        shiftEnd: m.shiftEnd || business?.workingHoursEnd || '20:00',
        weekOffDays: m.weekOffDays,
        autoStatus,
      };
    });

    const weekOffCount =
      records.filter((r) => r.status === 'WEEK_OFF').length +
      absentStaff.filter((a) => a.autoStatus === 'WEEK_OFF').length;
    const holidayCount =
      records.filter((r) => r.status === 'HOLIDAY').length +
      absentStaff.filter((a) => a.autoStatus === 'HOLIDAY').length;
    const absentCount =
      records.filter((r) => r.status === 'ABSENT').length +
      absentStaff.filter((a) => a.autoStatus === 'ABSENT').length;

    return {
      date: targetDate.toISOString().slice(0, 10),
      weekday,
      holiday: holidayToday
        ? {
            id: holidayToday.id,
            name: holidayToday.name,
            holidayType: holidayToday.holidayType,
            isPaid: holidayToday.isPaid,
          }
        : null,
      myShift: {
        shiftStart: myMember?.shiftStart || business?.workingHoursStart || '09:00',
        shiftEnd: myMember?.shiftEnd || business?.workingHoursEnd || '20:00',
        weekOffDays: myMember?.weekOffDays ?? ['SUNDAY'],
      },
      summary: {
        totalStaff: members.length,
        present: presentCount,
        late: lateCount,
        halfDay: halfDayCount,
        weekOff: weekOffCount,
        holiday: holidayCount,
        absent: absentCount,
        onDuty: onDutyCount,
        missingCheckouts,
      },
      records: records.map((r) => {
        const track = logsByMember.get(r.memberId);
        return {
          ...r,
          checkInLat: r.checkInLat ? Number(r.checkInLat) : null,
          checkInLng: r.checkInLng ? Number(r.checkInLng) : null,
          checkOutLat: r.checkOutLat ? Number(r.checkOutLat) : null,
          checkOutLng: r.checkOutLng ? Number(r.checkOutLng) : null,
          pingCount: track?.count ?? 0,
          latestLocation: track?.latest ?? null,
        };
      }),
      absentStaff,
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

  async reopenCheckOut(
    user: AuthenticatedUser,
    attendanceId: string,
    reason: string,
  ) {
    const cleanReason = reason.trim();
    if (cleanReason.length < 3) {
      throw new BadRequestException('Please provide a reason to reopen check-out.');
    }

    const existing = await this.prisma.staffAttendance.findFirst({
      where: { id: attendanceId, businessId: user.businessId },
      include: {
        business: { select: { workingHoursStart: true } },
        member: {
          select: {
            id: true,
            shiftStart: true,
            profile: { select: { fullName: true } },
          },
        },
      },
    });
    if (!existing) {
      throw new NotFoundException('Attendance record not found.');
    }
    if (!existing.checkInAt) {
      throw new BadRequestException('Cannot reopen check-out without a check-in record.');
    }
    if (!existing.checkOutAt) {
      throw new BadRequestException('Staff member has not checked out yet.');
    }

    const effectiveShiftStart =
      existing.member?.shiftStart || existing.business?.workingHoursStart || '09:00';
    const restoredStatus: AttendanceStatus = isCheckInLate(
      existing.checkInAt,
      effectiveShiftStart,
    )
      ? 'LATE'
      : 'PRESENT';

    const updated = await this.prisma.$transaction(async (tx) => {
      await tx.attendancePhoto.deleteMany({
        where: {
          attendanceId,
          businessId: user.businessId,
          photoType: 'CHECK_OUT',
        },
      });

      return tx.staffAttendance.update({
        where: { id: attendanceId },
        data: {
          checkOutAt: null,
          checkOutLat: null,
          checkOutLng: null,
          checkOutAccuracy: null,
          workedMinutes: 0,
          overtimeMinutes: 0,
          status: restoredStatus,
          correctionReason: `Check-Out reopened: ${cleanReason}`,
        },
      });
    });

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'ATTENDANCE_CHECKOUT_REOPENED',
      entityType: 'StaffAttendance',
      entityId: attendanceId,
      oldValues: {
        status: existing.status,
        checkOutAt: existing.checkOutAt.toISOString(),
        workedMinutes: existing.workedMinutes,
      },
      newValues: {
        status: restoredStatus,
        reason: cleanReason,
      },
    });

    await this.notifications.notifySafe({
      businessId: user.businessId,
      memberId: existing.memberId,
      eventType: 'ATTENDANCE_REOPENED',
      title: 'Duty Check-Out Reopened',
      body: `Your accidental check-out was reset by ${user.fullName}. You are back on duty; please check out at the end of your shift.`,
      targetScreen: 'attendance',
    });

    return { attendance: updated, reopened: true };
  }

  async requestCheckOutReopen(user: AuthenticatedUser, reason?: string) {
    const attendanceDate = toIstDateOnly(new Date());
    const existing = await this.prisma.staffAttendance.findUnique({
      where: {
        memberId_attendanceDate: {
          memberId: user.memberId,
          attendanceDate,
        },
      },
    });

    if (!existing || !existing.checkInAt || !existing.checkOutAt) {
      throw new BadRequestException('No completed check-out found for today.');
    }

    const checkedOutIst = existing.checkOutAt.toLocaleTimeString('en-IN', {
      timeZone: 'Asia/Kolkata',
    });
    const cleanReason =
      reason?.trim() || 'Checked out accidentally before finishing duty';

    await this.notifications.notifyRoles({
      businessId: user.businessId,
      roleCodes: ['OWNER'],
      requiredAnyPermissions: [PERMISSIONS.ATTENDANCE_CORRECT],
      excludeMemberId: user.memberId,
      eventType: 'ATTENDANCE_REOPEN_REQUEST',
      title: `Reopen Duty Request • ${user.fullName}`,
      body: `${user.fullName} requested to reset accidental check-out (${checkedOutIst}). Reason: ${cleanReason}`,
      targetScreen: 'attendance',
    });

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'ATTENDANCE_REOPEN_REQUESTED',
      entityType: 'StaffAttendance',
      entityId: existing.id,
      newValues: { reason: cleanReason, checkedOutAt: existing.checkOutAt.toISOString() },
    });

    return {
      requested: true,
      message: 'Reopen request sent to your Administrator.',
    };
  }

  async markMemberAttendance(
    user: AuthenticatedUser,
    input: { memberId: string; date: string; status: AttendanceStatus; reason?: string },
  ) {
    const member = await this.prisma.businessMember.findFirst({
      where: { id: input.memberId, businessId: user.businessId },
    });
    if (!member) throw new NotFoundException('Staff member not found');

    const attendanceDate = new Date(`${input.date}T00:00:00.000Z`);
    const reasonText = input.reason?.trim() || `Marked ${input.status} by Admin`;

    const saved = await this.prisma.staffAttendance.upsert({
      where: {
        memberId_attendanceDate: {
          memberId: input.memberId,
          attendanceDate,
        },
      },
      create: {
        businessId: user.businessId,
        memberId: input.memberId,
        attendanceDate,
        status: input.status,
        correctionReason: reasonText,
      },
      update: {
        status: input.status,
        correctionReason: reasonText,
      },
    });

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'ATTENDANCE_MARKED',
      entityType: 'StaffAttendance',
      entityId: saved.id,
      newValues: { memberId: input.memberId, date: input.date, status: input.status },
    });

    return saved;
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
    if (photo.isPurged) {
      throw new NotFoundException('Photo expired under retention policy');
    }

    if (photo.photoDataUrl) {
      const base64Part = photo.photoDataUrl.includes(',')
        ? photo.photoDataUrl.split(',')[1]
        : photo.photoDataUrl;
      return {
        bytes: Buffer.from(base64Part, 'base64'),
        mimeType: photo.mimeType,
      };
    }

    if (!photo.storageKey || photo.storageKey.startsWith('pending-r2://') || photo.storageKey.startsWith('inline://')) {
      throw new NotFoundException('Photo object not found in storage');
    }

    const bytes = await this.r2.getObjectBytes(photo.storageKey);
    if (!bytes) throw new NotFoundException('Photo object not found in storage');

    return { bytes, mimeType: photo.mimeType };
  }

  runRetentionPurgeNow() {
    return this.retention.purgeExpiredAttendancePhotos();
  }

  async listHolidays(businessId: string, year?: number) {
    const where: Record<string, unknown> = { businessId };
    if (year && Number.isFinite(year)) {
      where.holidayDate = {
        gte: new Date(`${year}-01-01T00:00:00.000Z`),
        lte: new Date(`${year}-12-31T00:00:00.000Z`),
      };
    }
    const rows = await this.prisma.companyHoliday.findMany({
      where,
      orderBy: { holidayDate: 'asc' },
    });
    return rows.map((h) => ({
      ...h,
      holidayDate: h.holidayDate.toISOString().slice(0, 10),
    }));
  }

  async createHoliday(
    user: AuthenticatedUser,
    input: {
      holidayDate: string;
      name: string;
      holidayType?: 'FESTIVAL' | 'NATIONAL' | 'COMPANY';
      isPaid?: boolean;
    },
  ) {
    const holidayDate = new Date(`${input.holidayDate}T00:00:00.000Z`);
    const created = await this.prisma.companyHoliday.upsert({
      where: {
        businessId_holidayDate: {
          businessId: user.businessId,
          holidayDate,
        },
      },
      create: {
        businessId: user.businessId,
        holidayDate,
        name: input.name.trim(),
        holidayType: input.holidayType ?? 'FESTIVAL',
        isPaid: input.isPaid ?? true,
      },
      update: {
        name: input.name.trim(),
        holidayType: input.holidayType ?? 'FESTIVAL',
        isPaid: input.isPaid ?? true,
      },
    });
    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'COMPANY_HOLIDAY_UPSERTED',
      entityType: 'CompanyHoliday',
      entityId: created.id,
      newValues: { date: input.holidayDate, name: created.name, isPaid: created.isPaid },
    });
    return {
      ...created,
      holidayDate: created.holidayDate.toISOString().slice(0, 10),
    };
  }

  async deleteHoliday(user: AuthenticatedUser, holidayId: string) {
    const existing = await this.prisma.companyHoliday.findFirst({
      where: { id: holidayId, businessId: user.businessId },
    });
    if (!existing) throw new NotFoundException('Holiday not found');
    await this.prisma.companyHoliday.delete({ where: { id: holidayId } });
    return { deleted: true, id: holidayId };
  }
}
