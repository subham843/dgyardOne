import assert from 'node:assert/strict';
import test from 'node:test';
import { computeMonthlyPayrollBreakdown } from './payroll-helpers';

test('payroll: computes salary with paid week-offs, festival holidays, half-day, absent, overtime & bonus', () => {
  // November 2026 has 30 days. 5 Sundays (1, 8, 15, 22, 29 Nov 2026)
  // Say 10 Nov is a Paid Diwali Holiday, 12 Nov is Half-Day, 14 Nov is Absent, 13 Nov has 120 mins OT.
  // All other non-Sunday weekdays marked PRESENT.
  const attendanceRecords: Array<{
    attendanceDate: Date;
    status: string;
    overtimeMinutes?: number;
  }> = [];

  const sundays = new Set([1, 8, 15, 22, 29]);
  for (let day = 1; day <= 30; day += 1) {
    if (sundays.has(day) || day === 10 || day === 14) continue; // holiday & absent unrecorded -> auto resolved
    attendanceRecords.push({
      attendanceDate: new Date(Date.UTC(2026, 10, day)),
      status: day === 12 ? 'HALF_DAY' : 'PRESENT',
      overtimeMinutes: day === 13 ? 120 : 0,
    });
  }

  const res = computeMonthlyPayrollBreakdown({
    year: 2026,
    month: 11,
    cutoffDateStr: '2026-11-30',
    weekOffDays: ['SUNDAY'],
    monthlySalary: 30000,
    overtimeHourlyRate: 200,
    attendanceRecords,
    holidays: [
      {
        holidayDate: new Date(Date.UTC(2026, 10, 10)),
        name: 'Diwali Holiday',
        isPaid: true,
      },
    ],
    existingBonus: 1500,
    existingDeduction: 500,
  });

  assert.equal(res.daysInMonth, 30);
  assert.equal(res.presentDays, 22);
  assert.equal(res.halfDays, 1);
  assert.equal(res.weekOffDays, 5);
  assert.equal(res.holidayDays, 1);
  assert.equal(res.absentDays, 1);
  // Payable = 22 + 0.5 + 5 + 1 = 28.5 days
  assert.equal(res.payableDays, 28.5);
  assert.equal(res.earnedBaseSalary, 28500);
  assert.equal(res.overtimeMinutes, 120);
  assert.equal(res.overtimePay, 400);
  // Net = 28500 + 400 + 1500 - 500 = 29900
  assert.equal(res.netSalary, 29900);
});

test('payroll: supports custom Friday week-off per staff member', () => {
  // Dec 2026 (31 days): Fridays are 4, 11, 18, 25 Dec 2026 (4 Fridays)
  const attendanceRecords: Array<{ attendanceDate: Date; status: string }> = [];
  const fridays = new Set([4, 11, 18, 25]);
  for (let day = 1; day <= 31; day += 1) {
    if (fridays.has(day)) continue;
    attendanceRecords.push({
      attendanceDate: new Date(Date.UTC(2026, 11, day)),
      status: 'PRESENT',
    });
  }

  const res = computeMonthlyPayrollBreakdown({
    year: 2026,
    month: 12,
    cutoffDateStr: '2026-12-31',
    weekOffDays: ['FRIDAY'],
    monthlySalary: 31000,
    overtimeHourlyRate: 0,
    attendanceRecords,
    holidays: [],
  });

  assert.equal(res.daysInMonth, 31);
  assert.equal(res.presentDays, 27);
  assert.equal(res.weekOffDays, 4);
  assert.equal(res.absentDays, 0);
  assert.equal(res.payableDays, 31);
  assert.equal(res.netSalary, 31000);
});
