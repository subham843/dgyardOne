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

  @Cron('0 15 10 * * *', { timeZone: 'Asia/Kolkata' })
  async sendCheckInReminders() {
    const { todayIst, start, end } = this.getTodayIstRange();
    const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
    const weekdayName = WEEKDAYS_UPPER[istNow.getUTCDay()];

    try {
      const businesses = await this.prisma.business.findMany({
        where: { isActive: true },
        select: { id: true },
      });

      for (const biz of businesses) {

        const holiday = await this.prisma.companyHoliday.findFirst({
          where: {
            businessId: biz.id,
            holidayDate: { gte: new Date(`${todayIst}T00:00:00.000Z`), lte: new Date(`${todayIst}T23:59:59.999Z`) },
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
          const offs = Array.isArray(member.weekOffDays) && member.weekOffDays.length > 0
            ? member.weekOffDays
            : ['SUNDAY'];
          if (offs.includes(weekdayName) || checkedInOrLeave.has(member.id)) continue;

          const existing = await this.prisma.notification.findFirst({
            where: {
              businessId: biz.id,
              memberId: member.id,
              eventType: 'ATTENDANCE_CHECKIN_REMINDER',
              createdAt: { gte: start },
            },
            select: { id: true },
          });
          if (existing) continue;

          await this.notificationsService.notifySafe({
            businessId: biz.id,
            memberId: member.id,
            eventType: 'ATTENDANCE_CHECKIN_REMINDER',
            title: 'Duty Check-In Reminder',
            body: `Hi ${member.profile.fullName}, please mark your attendance Check-In (Shift ${member.shiftStart}).`,
            targetScreen: 'attendance',
          });
        }
      }
    } catch (err) {
      this.logger.warn(`Check-in reminder job failed: ${String(err)}`);
    }
  }

  @Cron('0 15 20 * * *', { timeZone: 'Asia/Kolkata' })
  async sendCheckOutReminders() {
    const { start, end } = this.getTodayIstRange();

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
          member: {
            select: {
              shiftEnd: true,
              profile: { select: { fullName: true } },
            },
          },
        },
      });

      for (const rec of pendingOut) {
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

        await this.notificationsService.notifySafe({
          businessId: rec.businessId,
          memberId: rec.memberId,
          eventType: 'ATTENDANCE_CHECKOUT_REMINDER',
          title: 'Shift Ended — Check Out Due',
          body: `Hi ${rec.member.profile.fullName}, your shift (${rec.member.shiftEnd} IST) has ended. Mark your Check-Out now.`,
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
