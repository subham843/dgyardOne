import { getIstWeekday } from '@dgyard/shared';

export interface PayrollAttendanceRow {
  attendanceDate: Date;
  status: string;
  workedMinutes?: number;
  overtimeMinutes?: number;
}

export interface PayrollHolidayRow {
  holidayDate: Date;
  name: string;
  isPaid: boolean;
}

export interface ComputePayrollInput {
  year: number;
  month: number; // 1..12
  cutoffDateStr?: string; // YYYY-MM-DD (IST today for in-progress month)
  weekOffDays?: string[] | null;
  monthlySalary: number;
  overtimeHourlyRate: number;
  attendanceRecords: PayrollAttendanceRow[];
  holidays: PayrollHolidayRow[];
  existingBonus?: number;
  existingOvertimePay?: number | null;
  existingDeduction?: number;
}

export interface ComputedPayrollBreakdown {
  daysInMonth: number;
  presentDays: number;
  lateDays: number;
  halfDays: number;
  weekOffDays: number;
  holidayDays: number;
  absentDays: number;
  payableDays: number;
  baseMonthlySalary: number;
  earnedBaseSalary: number;
  overtimeMinutes: number;
  overtimePay: number;
  bonusAmount: number;
  deductionAmount: number;
  netSalary: number;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function getIstTodayDateString(now = new Date()): string {
  const ist = new Date(now.getTime() + 330 * 60 * 1000);
  return ist.toISOString().slice(0, 10);
}

export function computeMonthlyPayrollBreakdown(
  input: ComputePayrollInput,
): ComputedPayrollBreakdown {
  const daysInMonth = new Date(Date.UTC(input.year, input.month, 0)).getUTCDate();
  const weekOffSet = new Set(
    (input.weekOffDays && input.weekOffDays.length > 0 ? input.weekOffDays : ['SUNDAY']).map((d) =>
      d.toUpperCase(),
    ),
  );

  const attendanceByDate = new Map<string, PayrollAttendanceRow>();
  for (const row of input.attendanceRecords) {
    attendanceByDate.set(row.attendanceDate.toISOString().slice(0, 10), row);
  }

  const holidayByDate = new Map<string, PayrollHolidayRow>();
  for (const h of input.holidays) {
    holidayByDate.set(h.holidayDate.toISOString().slice(0, 10), h);
  }

  const cutoff = input.cutoffDateStr || getIstTodayDateString();

  let presentDays = 0;
  let lateDays = 0;
  let halfDays = 0;
  let weekOffDays = 0;
  let holidayDays = 0;
  let absentDays = 0;
  let payableDays = 0;
  let overtimeMinutes = 0;

  for (let day = 1; day <= daysInMonth; day += 1) {
    const dt = new Date(Date.UTC(input.year, input.month - 1, day));
    const dateStr = dt.toISOString().slice(0, 10);
    const att = attendanceByDate.get(dateStr);
    const holiday = holidayByDate.get(dateStr);
    const weekday = getIstWeekday(dt);

    if (att) {
      overtimeMinutes += Math.max(0, att.overtimeMinutes ?? 0);
      if (att.status === 'ABSENT') {
        absentDays += 1;
      } else if (att.status === 'HALF_DAY') {
        halfDays += 1;
        payableDays += 0.5;
      } else if (att.status === 'WEEK_OFF') {
        weekOffDays += 1;
        payableDays += 1;
      } else if (att.status === 'HOLIDAY') {
        holidayDays += 1;
        payableDays += 1;
      } else if (att.status === 'LATE') {
        lateDays += 1;
        presentDays += 1;
        payableDays += 1;
      } else {
        presentDays += 1;
        payableDays += 1;
      }
      continue;
    }

    // Future calendar days in current/future months are not accrued yet
    if (dateStr > cutoff) {
      continue;
    }

    if (holiday) {
      holidayDays += 1;
      if (holiday.isPaid) {
        payableDays += 1;
      } else {
        absentDays += 1;
      }
    } else if (weekOffSet.has(weekday)) {
      weekOffDays += 1;
      payableDays += 1;
    } else {
      absentDays += 1;
    }
  }

  const baseMonthlySalary = round2(Math.max(0, input.monthlySalary));
  const earnedBaseSalary = round2(baseMonthlySalary * (payableDays / daysInMonth));
  const computedOvertimePay =
    input.overtimeHourlyRate > 0
      ? round2((overtimeMinutes / 60) * input.overtimeHourlyRate)
      : 0;
  const overtimePay =
    input.existingOvertimePay !== undefined && input.existingOvertimePay !== null
      ? round2(Math.max(0, input.existingOvertimePay))
      : computedOvertimePay;
  const bonusAmount = round2(Math.max(0, input.existingBonus ?? 0));
  const deductionAmount = round2(Math.max(0, input.existingDeduction ?? 0));
  const netSalary = round2(
    Math.max(0, earnedBaseSalary + overtimePay + bonusAmount - deductionAmount),
  );

  return {
    daysInMonth,
    presentDays,
    lateDays,
    halfDays,
    weekOffDays,
    holidayDays,
    absentDays,
    payableDays: Math.round(payableDays * 10) / 10,
    baseMonthlySalary,
    earnedBaseSalary,
    overtimeMinutes,
    overtimePay,
    bonusAmount,
    deductionAmount,
    netSalary,
  };
}
