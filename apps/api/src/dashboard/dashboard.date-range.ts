import { BadRequestException } from '@nestjs/common';

export type DashboardRangePreset =
  | 'today'
  | 'yesterday'
  | 'this_week'
  | 'this_month'
  | 'custom';

export interface DateRangeResult {
  from: Date;
  to: Date;
}

export function resolveDashboardDateRange(
  preset: DashboardRangePreset,
  customFrom?: string,
  customTo?: string,
  now: Date = new Date(),
): DateRangeResult {
  const startOfDay = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0);
  const endOfDay = (d: Date) =>
    new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999);

  switch (preset) {
    case 'today':
      return { from: startOfDay(now), to: endOfDay(now) };

    case 'yesterday': {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      return { from: startOfDay(y), to: endOfDay(y) };
    }

    case 'this_week': {
      const day = now.getDay(); // 0=Sun..6=Sat
      const diffToMonday = day === 0 ? 6 : day - 1;
      const monday = new Date(now);
      monday.setDate(now.getDate() - diffToMonday);
      return { from: startOfDay(monday), to: endOfDay(now) };
    }

    case 'this_month': {
      const first = new Date(now.getFullYear(), now.getMonth(), 1);
      return { from: startOfDay(first), to: endOfDay(now) };
    }

    case 'custom': {
      if (!customFrom || !customTo) {
        throw new BadRequestException('custom range requires from and to dates');
      }
      const from = startOfDay(new Date(customFrom));
      const to = endOfDay(new Date(customTo));
      if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime()) || from > to) {
        throw new BadRequestException('Invalid custom date range');
      }
      return { from, to };
    }
  }
}
