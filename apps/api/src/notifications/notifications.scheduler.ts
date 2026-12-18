import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { getIstDateString, PERMISSIONS } from '@dgyard/shared';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from './notifications.service';

const WEEKDAYS_UPPER = [
  'SUNDAY',
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
];

export function parseHHMMToMinutes(raw?: string | null, fallback = '09:00'): number {
  const clean = (raw || fallback).trim();
  const match = clean.match(/^(\d{1,2}):(\d{2})$/);
  const src = match ? clean : fallback;
  const [hStr, mStr] = src.split(':');
  const h = Math.max(0, Math.min(23, Number(hStr) || 0));
  const m = Math.max(0, Math.min(59, Number(mStr) || 0));
  return h * 60 + m;
}

export function formatShiftTime12h(raw?: string | null, fallback = '09:00'): string {
  const mins = parseHHMMToMinutes(raw, fallback);
  const h24 = Math.floor(mins / 60);
  const m = mins % 60;
  const suffix = h24 >= 12 ? 'PM' : 'AM';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${suffix}`;
}

export type CheckInReminderDecision =
  | { kind: 'NONE' }
  | { kind: 'UPCOMING'; minutesUntilStart: number }
  | { kind: 'LATE'; minutesLate: number };

export function evaluateCheckInReminderWindow(params: {
  nowMinutes: number;
  shiftStartHHMM: string;
  upcomingLeadMinutes?: number;
  lateGraceMinutes?: number;
  lateWindowMaxMinutes?: number;
}): CheckInReminderDecision {
  const lead = params.upcomingLeadMinutes ?? 15;
  const grace = params.lateGraceMinutes ?? 15;
  const maxLateWindow = params.lateWindowMaxMinutes ?? 240;
  const startMin = parseHHMMToMinutes(params.shiftStartHHMM, '09:00');
  const diff = params.nowMinutes - startMin;

  if (diff >= -lead && diff < 0) {
    return { kind: 'UPCOMING', minutesUntilStart: Math.abs(diff) };
  }
  if (diff >= grace && diff <= maxLateWindow) {
    return { kind: 'LATE', minutesLate: diff };
  }
  return { kind: 'NONE' };
}

@Injectable()
export class NotificationsScheduler {
  private readonly logger = new Logger(NotificationsScheduler.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notificationsService: NotificationsService,
  ) {}

  private getTodayIstRange() {
    const todayIst = getIstDateString();
    const start = new Date(`${todayIst}T00:00:00+05:30`);
    const end = new Date(`${todayIst}T23:59:59+05:30`);
    return { todayIst, start, end };
  }

  @Cron('0 30 9 * * *', { timeZone: 'Asia/Kolkata' })
  async sendDailyInventoryDigest() {
    const { start } = this.getTodayIstRange();
    const expiryCutoff = new Date();
    expiryCutoff.setDate(expiryCutoff.getDate() + 30);

    try {
      const businesses = await this.prisma.business.findMany({
        where: { isActive: true },
        select: { id: true },
      });

      for (const biz of businesses) {
        const alreadySent = await this.prisma.notification.findFirst({
          where: {
            businessId: biz.id,
            eventType: 'DAILY_STOCK_ALERT',
            createdAt: { gte: start },
          },
          select: { id: true },
        });
        if (alreadySent) continue;

        const [balances, expiringCount] = await Promise.all([
          this.prisma.inventoryBalance.findMany({
            where: { businessId: biz.id, quantity: { gt: 0 } },
            select: {
              productId: true,
              quantity: true,
              product: { select: { minStockLevel: true } },
            },
          }),
          this.prisma.productBatch.count({
            where: {
              businessId: biz.id,
              expiryDate: { lte: expiryCutoff },
              inventoryBalances: { some: { quantity: { gt: 0 } } },
            },
          }),
        ]);

        const qtyByProd = new Map<string, { qty: number; minLevel: number }>();
        for (const row of balances) {
          const prev = qtyByProd.get(row.productId) ?? {
            qty: 0,
            minLevel: row.product.minStockLevel,
          };
          prev.qty += row.quantity;
          qtyByProd.set(row.productId, prev);
        }

        let lowStockCount = 0;
        for (const entry of qtyByProd.values()) {
          if (entry.qty <= entry.minLevel) lowStockCount += 1;
        }

        if (lowStockCount === 0 && expiringCount === 0) continue;

        await this.notificationsService.notifyRoles({
          businessId: biz.id,
          roleCodes: ['OWNER', 'STORE_MANAGER'],
          requiredAnyPermissions: [PERMISSIONS.INVENTORY_VIEW],
          eventType: 'DAILY_STOCK_ALERT',
          title: 'Daily Stock & Expiry Alert',
          body: `${lowStockCount} product(s) at low stock and ${expiringCount} batch(es) near expiry within 30 days.`,
          targetScreen: 'inventory',
        });
      }
    } catch (err) {
      this.logger.warn(`Daily inventory digest failed: ${String(err)}`);
    }
  }

  @Cron('*/5 * * * *', { timeZone: 'Asia/Kolkata' })
  async runAttendanceScheduleChecks() {
    await Promise.allSettled([this.sendCheckInReminders(), this.sendCheckOutReminders()]);
  }

  async sendCheckInReminders() {
    const { todayIst, start, end } = this.getTodayIstRange();
    const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
    const weekdayName = WEEKDAYS_UPPER[istNow.getUTCDay()];
    const nowMinutes = istNow.getUTCHours() * 60 + istNow.getUTCMinutes();

    try {
      const businesses = await this.prisma.business.findMany({
        where: { isActive: true },
        select: { id: true, workingHoursStart: true },
      });

      for (const biz of businesses) {
        const holiday = await this.prisma.companyHoliday.findFirst({
          where: {
            businessId: biz.id,
            holidayDate: {
              gte: new Date(`${todayIst}T00:00:00.000Z`),
              lte: new Date(`${todayIst}T23:59:59.999Z`),
            },
          },
          select: { id: true },
        });
        if (holiday) continue;

        const [staff, todayRecords] = await Promise.all([
          this.prisma.businessMember.findMany({
            where: {
              businessId: biz.id,
              isActive: true,
              role: { code: { not: 'OWNER' } },
              profile: { isActive: true },
            },
            select: {
              id: true,
              shiftStart: true,
              weekOffDays: true,
              profile: { select: { fullName: true } },
            },
          }),
          this.prisma.staffAttendance.findMany({
            where: {
              businessId: biz.id,
              attendanceDate: { gte: start, lte: end },
            },
            select: { memberId: true, checkInAt: true, status: true },
          }),
        ]);

        const checkedInOrLeave = new Set(
          todayRecords
            .filter(
              (r) =>
                r.checkInAt ||
                r.status === 'LEAVE' ||
                r.status === 'HOLIDAY' ||
                r.status === 'WEEK_OFF',
            )
            .map((r) => r.memberId),
        );

        for (const member of staff) {
          const offs =
            Array.isArray(member.weekOffDays) && member.weekOffDays.length > 0
              ? member.weekOffDays
              : ['SUNDAY'];
          if (offs.includes(weekdayName) || checkedInOrLeave.has(member.id)) continue;

          const effectiveStart = member.shiftStart || biz.workingHoursStart || '09:00';
          const decision = evaluateCheckInReminderWindow({
            nowMinutes,
            shiftStartHHMM: effectiveStart,
          });
          if (decision.kind === 'NONE') continue;

          const eventType =
            decision.kind === 'UPCOMING'
              ? 'ATTENDANCE_CHECKIN_UPCOMING'
              : 'ATTENDANCE_CHECKIN_LATE';

          const existing = await this.prisma.notification.findFirst({
            where: {
              businessId: biz.id,
              memberId: member.id,
              eventType,
              createdAt: { gte: start },
            },
            select: { id: true },
          });
          if (existing) continue;

          const staffName = member.profile.fullName;
          const timeLabel = formatShiftTime12h(effectiveStart);

          if (decision.kind === 'UPCOMING') {
            await this.notificationsService.notifySafe({
              businessId: biz.id,
              memberId: member.id,
              eventType,
              title: `Check-In Time Soon • ${staffName}`,
              body: `Hi ${staffName}, your duty check-in time is at ${timeLabel}. Please mark your attendance Check-In on time.`,
              targetScreen: 'attendance',
            });
          } else {
            await this.notificationsService.notifySafe({
              businessId: biz.id,
              memberId: member.id,
              eventType,
              title: `Late Check-In Alert • ${staffName}`,
              body: `Hi ${staffName}, you are already late (${decision.minutesLate} min past your ${timeLabel} shift). Please mark your Check-In right now.`,
              targetScreen: 'attendance',
            });
          }
        }
      }
    } catch (err) {
      this.logger.warn(`Check-in reminder job failed: ${String(err)}`);
    }
  }

  async sendCheckOutReminders() {
    const { start, end } = this.getTodayIstRange();
    const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
    const nowMinutes = istNow.getUTCHours() * 60 + istNow.getUTCMinutes();

    try {
      const pendingOut = await this.prisma.staffAttendance.findMany({
        where: {
          attendanceDate: { gte: start, lte: end },
          checkInAt: { not: null },
          checkOutAt: null,
        },
        select: {
          businessId: true,
          memberId: true,
          business: { select: { workingHoursEnd: true } },
          member: {
            select: {
              shiftEnd: true,
              profile: { select: { fullName: true } },
            },
          },
        },
      });

      for (const rec of pendingOut) {
        const effectiveEnd = rec.member.shiftEnd || rec.business.workingHoursEnd || '20:00';
        const endMinutes = parseHHMMToMinutes(effectiveEnd, '20:00');
        if (nowMinutes < endMinutes || nowMinutes > endMinutes + 180) continue;

        const existing = await this.prisma.notification.findFirst({
          where: {
            businessId: rec.businessId,
            memberId: rec.memberId,
            eventType: 'ATTENDANCE_CHECKOUT_REMINDER',
            createdAt: { gte: start },
          },
          select: { id: true },
        });
        if (existing) continue;

        const staffName = rec.member.profile.fullName;
        const endLabel = formatShiftTime12h(effectiveEnd, '20:00');
        await this.notificationsService.notifySafe({
          businessId: rec.businessId,
          memberId: rec.memberId,
          eventType: 'ATTENDANCE_CHECKOUT_REMINDER',
          title: `Shift Ended • ${staffName}`,
          body: `Hi ${staffName}, your shift (${endLabel}) has ended. Please mark your attendance Check-Out now.`,
          targetScreen: 'attendance',
        });
      }
    } catch (err) {
      this.logger.warn(`Check-out reminder job failed: ${String(err)}`);
    }
  }

  @Cron('0 45 9 * * *', { timeZone: 'Asia/Kolkata' })
  async sendSubscriptionExpiryAlerts() {
    const { start } = this.getTodayIstRange();
    const sevenDaysAhead = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    try {
      const businesses = await this.prisma.business.findMany({
        where: {
          isActive: true,
          billingCycle: { not: 'PERPETUAL' },
          subscriptionExpiresAt: { lte: sevenDaysAhead },
          subscriptionStatus: { in: ['ACTIVE', 'TRIAL', 'GRACE'] },
        },
        select: { id: true, name: true, subscriptionExpiresAt: true },
      });

      for (const biz of businesses) {
        const alreadySent = await this.prisma.notification.findFirst({
          where: {
            businessId: biz.id,
            eventType: 'SUBSCRIPTION_EXPIRY_ALERT',
            createdAt: { gte: start },
          },
          select: { id: true },
        });
        if (alreadySent || !biz.subscriptionExpiresAt) continue;

        const daysLeft = Math.ceil(
          (biz.subscriptionExpiresAt.getTime() - Date.now()) / (24 * 60 * 60 * 1000),
        );
        const body =
          daysLeft <= 0
            ? `Your ${biz.name} license has expired. Renew now in License & Devices Portal to keep working uninterrupted.`
            : `Your ${biz.name} license expires in ${daysLeft} day(s) (${biz.subscriptionExpiresAt.toLocaleDateString('en-IN')}). Renew early from License & Devices Portal.`;

        await this.notificationsService.notifyRoles({
          businessId: biz.id,
          roleCodes: ['OWNER'],
          eventType: 'SUBSCRIPTION_EXPIRY_ALERT',
          title: daysLeft <= 0 ? 'License Expired — Renew Now' : `License Expiring in ${daysLeft}d`,
          body,
          targetScreen: 'settings',
        });
      }
    } catch (err) {
      this.logger.warn(`Subscription expiry reminder job failed: ${String(err)}`);
    }
  }
}
