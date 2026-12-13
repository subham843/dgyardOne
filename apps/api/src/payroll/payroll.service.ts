import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { hasAnyPermission, PERMISSIONS } from '@dgyard/shared';
import { AuditService } from '../audit/audit.service';
import type { AuthenticatedUser } from '../common/decorators/current-user.decorator';
import { NotificationsService } from '../notifications/notifications.service';
import { PrismaService } from '../prisma/prisma.service';
import {
  computeMonthlyPayrollBreakdown,
  getIstTodayDateString,
} from './payroll-helpers';

@Injectable()
export class PayrollService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly auditService: AuditService,
    @Optional() private readonly notificationsService?: NotificationsService,
  ) {}

  private serializePayslip(p: any) {
    return {
      ...p,
      presentDays: Number(p.presentDays),
      payableDays: Number(p.payableDays),
      baseMonthlySalary: Number(p.baseMonthlySalary),
      earnedBaseSalary: Number(p.earnedBaseSalary),
      overtimePay: Number(p.overtimePay),
      bonusAmount: Number(p.bonusAmount),
      deductionAmount: Number(p.deductionAmount),
      netSalary: Number(p.netSalary),
      staff: p.member
        ? {
            memberId: p.member.id,
            fullName: p.member.profile.fullName,
            mobile: p.member.profile.mobile,
            roleName: p.member.role.name,
            roleCode: p.member.role.code,
            shiftStart: p.member.shiftStart,
            shiftEnd: p.member.shiftEnd,
            weekOffDays: p.member.weekOffDays,
            bankAccountNumber: p.member.bankAccountNumber,
            bankIfsc: p.member.bankIfsc,
            bankName: p.member.bankName,
            upiId: p.member.upiId,
          }
        : undefined,
    };
  }

  async getPayrollRun(user: AuthenticatedUser, year: number, month: number) {
    const canManage = hasAnyPermission(user.permissions, [
      PERMISSIONS.STAFF_VIEW,
      PERMISSIONS.STAFF_MANAGE,
      PERMISSIONS.ACCOUNTING_VIEW,
    ]);
    if (!canManage) {
      throw new ForbiddenException('Insufficient permissions to view team payroll');
    }

    const run = await this.prisma.payrollRun.findUnique({
      where: {
        businessId_month_year: {
          businessId: user.businessId,
          month,
          year,
        },
      },
      include: {
        payslips: {
          include: {
            member: {
              include: {
                profile: { select: { fullName: true, mobile: true } },
                role: { select: { code: true, name: true } },
              },
            },
          },
          orderBy: { member: { profile: { fullName: 'asc' } } },
        },
      },
    });

    if (!run) {
      return null;
    }

    return {
      ...run,
      totalNetPay: Number(run.totalNetPay),
      payslips: run.payslips.map((p) => this.serializePayslip(p)),
    };
  }

  async getMyPayslips(user: AuthenticatedUser) {
    const rows = await this.prisma.staffPayslip.findMany({
      where: {
        businessId: user.businessId,
        memberId: user.memberId,
      },
      include: {
        payrollRun: { select: { month: true, year: true, status: true, generatedAt: true } },
        member: {
          include: {
            profile: { select: { fullName: true, mobile: true } },
            role: { select: { code: true, name: true } },
          },
        },
      },
      orderBy: [{ payrollRun: { year: 'desc' } }, { payrollRun: { month: 'desc' } }],
    });
    return rows.map((p) => this.serializePayslip(p));
  }

  async generatePayroll(
    user: AuthenticatedUser,
    input: { month: number; year: number; notes?: string },
  ) {
    const { month, year } = input;
    if (month < 1 || month > 12 || year < 2020 || year > 2100) {
      throw new BadRequestException('Invalid payroll month or year');
    }

    const monthStart = new Date(Date.UTC(year, month - 1, 1));
    const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const monthEnd = new Date(Date.UTC(year, month - 1, daysInMonth));
    const cutoffDateStr = getIstTodayDateString();

    const [members, holidays, attendances, existingRun] = await Promise.all([
      this.prisma.businessMember.findMany({
        where: {
          businessId: user.businessId,
          isActive: true,
          role: { code: { not: 'OWNER' } },
        },
        include: {
          profile: { select: { fullName: true, mobile: true } },
          role: { select: { code: true, name: true } },
        },
        orderBy: { profile: { fullName: 'asc' } },
      }),
      this.prisma.companyHoliday.findMany({
        where: {
          businessId: user.businessId,
          holidayDate: { gte: monthStart, lte: monthEnd },
        },
      }),
      this.prisma.staffAttendance.findMany({
        where: {
          businessId: user.businessId,
          attendanceDate: { gte: monthStart, lte: monthEnd },
        },
      }),
      this.prisma.payrollRun.findUnique({
        where: {
          businessId_month_year: {
            businessId: user.businessId,
            month,
            year,
          },
        },
        include: { payslips: true },
      }),
    ]);

    const existingPayslipByMember = new Map(
      (existingRun?.payslips ?? []).map((p) => [p.memberId, p]),
    );
    const attendanceByMember = new Map<string, typeof attendances>();
    for (const att of attendances) {
      const list = attendanceByMember.get(att.memberId) ?? [];
      list.push(att);
      attendanceByMember.set(att.memberId, list);
    }

    const run = existingRun
      ? existingRun
      : await this.prisma.payrollRun.create({
          data: {
            businessId: user.businessId,
            month,
            year,
            notes: input.notes?.trim() || null,
          },
        });

    let totalNetPay = 0;

    for (const member of members) {
      const prev = existingPayslipByMember.get(member.id);
      const breakdown = computeMonthlyPayrollBreakdown({
        year,
        month,
        cutoffDateStr,
        weekOffDays: member.weekOffDays,
        monthlySalary: Number(member.monthlySalary ?? 0),
        overtimeHourlyRate: Number(member.overtimeHourlyRate ?? 0),
        attendanceRecords: attendanceByMember.get(member.id) ?? [],
        holidays,
        existingBonus: prev ? Number(prev.bonusAmount) : 0,
        existingOvertimePay:
          prev && prev.overtimeMinutes === 0 && Number(prev.overtimePay) > 0
            ? Number(prev.overtimePay)
            : prev && member.overtimeHourlyRate && Number(member.overtimeHourlyRate) > 0
              ? null
              : prev
                ? Number(prev.overtimePay)
                : null,
        existingDeduction: prev ? Number(prev.deductionAmount) : 0,
      });

      totalNetPay += breakdown.netSalary;

      if (prev) {
        if (prev.paymentStatus === 'PAID' || prev.isManuallyAdjusted) {
          // Preserve finalized paid payout or manually edited salary figures
          totalNetPay += Number(prev.netSalary) - breakdown.netSalary;
          continue;
        }
        await this.prisma.staffPayslip.update({
          where: { id: prev.id },
          data: {
            daysInMonth: breakdown.daysInMonth,
            presentDays: breakdown.presentDays,
            lateDays: breakdown.lateDays,
            halfDays: breakdown.halfDays,
            weekOffDays: breakdown.weekOffDays,
            holidayDays: breakdown.holidayDays,
            absentDays: breakdown.absentDays,
            payableDays: breakdown.payableDays,
            baseMonthlySalary: breakdown.baseMonthlySalary,
            earnedBaseSalary: breakdown.earnedBaseSalary,
            overtimeMinutes: breakdown.overtimeMinutes,
            overtimePay: breakdown.overtimePay,
            bonusAmount: breakdown.bonusAmount,
            deductionAmount: breakdown.deductionAmount,
            netSalary: breakdown.netSalary,
          },
        });
      } else {
        await this.prisma.staffPayslip.create({
          data: {
            payrollRunId: run.id,
            businessId: user.businessId,
            memberId: member.id,
            daysInMonth: breakdown.daysInMonth,
            presentDays: breakdown.presentDays,
            lateDays: breakdown.lateDays,
            halfDays: breakdown.halfDays,
            weekOffDays: breakdown.weekOffDays,
            holidayDays: breakdown.holidayDays,
            absentDays: breakdown.absentDays,
            payableDays: breakdown.payableDays,
            baseMonthlySalary: breakdown.baseMonthlySalary,
            earnedBaseSalary: breakdown.earnedBaseSalary,
            overtimeMinutes: breakdown.overtimeMinutes,
            overtimePay: breakdown.overtimePay,
            bonusAmount: breakdown.bonusAmount,
            deductionAmount: breakdown.deductionAmount,
            netSalary: breakdown.netSalary,
          },
        });
      }
    }

    await this.prisma.payrollRun.update({
      where: { id: run.id },
      data: {
        totalNetPay: Math.round(totalNetPay * 100) / 100,
        notes: input.notes?.trim() ?? run.notes,
        generatedAt: new Date(),
      },
    });

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'PAYROLL_GENERATED',
      entityType: 'PayrollRun',
      entityId: run.id,
      newValues: { month, year, staffCount: members.length, totalNetPay },
    });

    return this.getPayrollRun(user, year, month);
  }

  async updatePayslip(
    user: AuthenticatedUser,
    payslipId: string,
    input: {
      payableDays?: number;
      earnedBaseSalary?: number;
      presentDays?: number;
      lateDays?: number;
      halfDays?: number;
      absentDays?: number;
      bonusAmount?: number;
      overtimePay?: number;
      deductionAmount?: number;
      remarks?: string;
      resetManualAdjustment?: boolean;
    },
  ) {
    const existing = await this.prisma.staffPayslip.findFirst({
      where: { id: payslipId, businessId: user.businessId },
    });
    if (!existing) throw new NotFoundException('Payslip not found');
    if (existing.paymentStatus === 'PAID') {
      throw new BadRequestException('Cannot edit a payslip that is already marked PAID');
    }

    const round2 = (n: number) => Math.round(n * 100) / 100;
    const round1 = (n: number) => Math.round(n * 10) / 10;

    const payableDays =
      input.payableDays !== undefined
        ? Math.min(existing.daysInMonth, Math.max(0, round1(input.payableDays)))
        : Number(existing.payableDays);
    const earnedBase =
      input.earnedBaseSalary !== undefined
        ? Math.max(0, round2(input.earnedBaseSalary))
        : input.payableDays !== undefined && existing.daysInMonth > 0
          ? Math.max(
              0,
              round2(Number(existing.baseMonthlySalary) * (payableDays / existing.daysInMonth)),
            )
          : Number(existing.earnedBaseSalary);
    const bonusAmount =
      input.bonusAmount !== undefined ? round2(input.bonusAmount) : Number(existing.bonusAmount);
    const overtimePay =
      input.overtimePay !== undefined ? round2(input.overtimePay) : Number(existing.overtimePay);
    const deductionAmount =
      input.deductionAmount !== undefined
        ? round2(input.deductionAmount)
        : Number(existing.deductionAmount);
    const netSalary = Math.max(
      0,
      round2(earnedBase + overtimePay + bonusAmount - deductionAmount),
    );

    const updated = await this.prisma.staffPayslip.update({
      where: { id: payslipId },
      data: {
        payableDays,
        earnedBaseSalary: earnedBase,
        presentDays:
          input.presentDays !== undefined ? round1(input.presentDays) : existing.presentDays,
        lateDays: input.lateDays !== undefined ? input.lateDays : existing.lateDays,
        halfDays: input.halfDays !== undefined ? input.halfDays : existing.halfDays,
        absentDays: input.absentDays !== undefined ? input.absentDays : existing.absentDays,
        bonusAmount,
        overtimePay,
        deductionAmount,
        netSalary,
        isManuallyAdjusted: input.resetManualAdjustment ? false : true,
        remarks: input.remarks !== undefined ? input.remarks.trim() || null : existing.remarks,
      },
      include: {
        member: {
          include: {
            profile: { select: { fullName: true, mobile: true } },
            role: { select: { code: true, name: true } },
          },
        },
      },
    });

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'PAYSLIP_UPDATED',
      entityType: 'StaffPayslip',
      entityId: payslipId,
      oldValues: {
        payableDays: Number(existing.payableDays),
        earnedBaseSalary: Number(existing.earnedBaseSalary),
        netSalary: Number(existing.netSalary),
      },
      newValues: {
        payableDays,
        earnedBaseSalary: earnedBase,
        overtimePay,
        bonusAmount,
        deductionAmount,
        netSalary,
      },
    });

    const siblings = await this.prisma.staffPayslip.findMany({
      where: { payrollRunId: existing.payrollRunId },
      select: { netSalary: true },
    });
    const runTotal = siblings.reduce((sum, s) => sum + Number(s.netSalary), 0);
    await this.prisma.payrollRun.update({
      where: { id: existing.payrollRunId },
      data: { totalNetPay: Math.round(runTotal * 100) / 100 },
    });

    return this.serializePayslip(updated);
  }

  async payPayslip(
    user: AuthenticatedUser,
    payslipId: string,
    input: { paymentMode: 'CASH' | 'UPI' | 'NEFT_RTGS' | 'CHEQUE'; paymentRef?: string },
  ) {
    const existing = await this.prisma.staffPayslip.findFirst({
      where: { id: payslipId, businessId: user.businessId },
      include: {
        payrollRun: true,
        member: { include: { profile: { select: { fullName: true } } } },
      },
    });
    if (!existing) throw new NotFoundException('Payslip not found');
    if (existing.paymentStatus === 'PAID') {
      throw new BadRequestException('Payslip is already marked PAID');
    }

    const updated = await this.prisma.staffPayslip.update({
      where: { id: payslipId },
      data: {
        paymentStatus: 'PAID',
        paymentMode: input.paymentMode,
        paymentRef: input.paymentRef?.trim() || null,
        paidAt: new Date(),
      },
      include: {
        member: {
          include: {
            profile: { select: { fullName: true, mobile: true } },
            role: { select: { code: true, name: true } },
          },
        },
      },
    });

    const unpaidCount = await this.prisma.staffPayslip.count({
      where: { payrollRunId: existing.payrollRunId, paymentStatus: { not: 'PAID' } },
    });
    if (unpaidCount === 0) {
      await this.prisma.payrollRun.update({
        where: { id: existing.payrollRunId },
        data: { status: 'FINALIZED', finalizedAt: new Date() },
      });
    }

    await this.auditService.record({
      businessId: user.businessId,
      memberId: user.memberId,
      action: 'PAYSLIP_PAID',
      entityType: 'StaffPayslip',
      entityId: payslipId,
      newValues: {
        staffName: existing.member.profile.fullName,
        netSalary: Number(existing.netSalary),
        paymentMode: input.paymentMode,
      },
    });

    void this.notificationsService?.notifySafe({
      businessId: user.businessId,
      memberId: existing.memberId,
      eventType: 'PAYSLIP_PAID',
      title: `Salary Paid • ₹${Number(existing.netSalary).toFixed(2)}`,
      body: `Payroll for ${existing.payrollRun.month}/${existing.payrollRun.year} marked PAID via ${input.paymentMode}.`,
      targetScreen: 'notifications',
    });

    return this.serializePayslip(updated);
  }
}
