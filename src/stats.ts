import type { Transaction } from './db';
import { addDays, isoDate, monthName, parseISO, toDisplayUnits } from './format';

// ================= Періоди =================

export type PeriodKind = 'week' | 'month' | 'year' | 'custom';

export interface Range {
  from: string; // YYYY-MM-DD включно
  to: string; // YYYY-MM-DD включно
}

const MONTHS_GEN = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
const MONTHS_SHORT = ['січ', 'лют', 'бер', 'кві', 'тра', 'чер', 'лип', 'сер', 'вер', 'жов', 'лис', 'гру'];
const WEEKDAYS_SHORT = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Нд'];

/** Діапазон для тижня/місяця/року зі зсувом (0 — поточний, -1 — попередній…) */
export function periodRange(kind: Exclude<PeriodKind, 'custom'>, offset: number, today = new Date()): Range {
  if (kind === 'week') {
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const dow = (d.getDay() + 6) % 7; // 0 = понеділок
    d.setDate(d.getDate() - dow + offset * 7);
    const from = isoDate(d);
    return { from, to: addDays(from, 6) };
  }
  if (kind === 'month') {
    const y = today.getFullYear(), m = today.getMonth() + offset;
    return { from: isoDate(new Date(y, m, 1)), to: isoDate(new Date(y, m + 1, 0)) };
  }
  const y = today.getFullYear() + offset;
  return { from: `${y}-01-01`, to: `${y}-12-31` };
}

export function daysBetween(r: Range): number {
  return Math.round((parseISO(r.to).getTime() - parseISO(r.from).getTime()) / 86400000) + 1;
}

/** Попередній період такої ж довжини */
export function previousRange(kind: PeriodKind, r: Range): Range {
  if (kind === 'month') {
    const d = parseISO(r.from);
    return { from: isoDate(new Date(d.getFullYear(), d.getMonth() - 1, 1)), to: isoDate(new Date(d.getFullYear(), d.getMonth(), 0)) };
  }
  if (kind === 'year') {
    const y = parseISO(r.from).getFullYear() - 1;
    return { from: `${y}-01-01`, to: `${y}-12-31` };
  }
  const len = daysBetween(r);
  return { from: addDays(r.from, -len), to: addDays(r.from, -1) };
}

export function rangeLabel(kind: PeriodKind, r: Range): string {
  const a = parseISO(r.from), b = parseISO(r.to);
  if (kind === 'month') return `${monthName(a.getMonth())} ${a.getFullYear()}`;
  if (kind === 'year') return String(a.getFullYear());
  const sameYear = a.getFullYear() === b.getFullYear();
  const yearSuffix = (d: Date) => (d.getFullYear() !== new Date().getFullYear() ? ` ${d.getFullYear()}` : '');
  if (sameYear && a.getMonth() === b.getMonth()) return `${a.getDate()}–${b.getDate()} ${MONTHS_GEN[b.getMonth()]}${yearSuffix(b)}`;
  return `${a.getDate()} ${MONTHS_SHORT[a.getMonth()]}${sameYear ? '' : yearSuffix(a)} – ${b.getDate()} ${MONTHS_SHORT[b.getMonth()]}${yearSuffix(b)}`;
}

/** Як назвати попередній період у порівнянні */
export function prevLabel(kind: PeriodKind): string {
  return kind === 'week' ? 'минулим тижнем' : kind === 'month' ? 'минулим місяцем' : kind === 'year' ? 'минулим роком' : 'попереднім періодом';
}

// ================= Підрахунки =================

export interface Totals { income: number; expense: number; balance: number; count: number }

export function inRange(list: Transaction[], r: Range): Transaction[] {
  return list.filter((t) => t.date >= r.from && t.date <= r.to);
}

export function totals(list: Transaction[]): Totals {
  let income = 0, expense = 0;
  for (const t of list) t.type === 'income' ? (income += t.amount) : (expense += t.amount);
  return { income, expense, balance: income - expense, count: list.length };
}

/** Зміна у відсотках; null — якщо порівнювати нема з чим */
export function pctChange(now: number, prev: number): number | null {
  if (prev === 0) return null;
  return ((now - prev) / Math.abs(prev)) * 100;
}

/** Суми за ключем (категорія або клієнт), відсортовані за спаданням */
export function groupSum(list: Transaction[], key: (t: Transaction) => number | undefined) {
  const map = new Map<number | undefined, { amount: number; count: number }>();
  for (const t of list) {
    const k = key(t);
    const g = map.get(k) ?? { amount: 0, count: 0 };
    g.amount += t.amount;
    g.count++;
    map.set(k, g);
  }
  return [...map.entries()].map(([id, g]) => ({ id, ...g })).sort((a, b) => b.amount - a.amount);
}

// ================= Динаміка (стовпчики) =================

export interface Bucket {
  key: string;
  label: string; // підпис під віссю
  title: string; // повна назва для підказки
  income: number;
  expense: number;
}

export function buckets(list: Transaction[], kind: PeriodKind, r: Range): Bucket[] {
  const days = daysBetween(r);
  const byMonth = kind === 'year' || (kind === 'custom' && days > 62);
  const out: Bucket[] = [];
  const index = new Map<string, Bucket>();

  if (byMonth) {
    const a = parseISO(r.from), b = parseISO(r.to);
    const d = new Date(a.getFullYear(), a.getMonth(), 1);
    const multiYear = a.getFullYear() !== b.getFullYear();
    while (d <= b) {
      const key = isoDate(d).slice(0, 7);
      const label = MONTHS_SHORT[d.getMonth()] + (multiYear && d.getMonth() === 0 ? ` ${String(d.getFullYear()).slice(2)}` : '');
      const bk = { key, label, title: `${monthName(d.getMonth())} ${d.getFullYear()}`, income: 0, expense: 0 };
      out.push(bk);
      index.set(key, bk);
      d.setMonth(d.getMonth() + 1);
    }
    for (const t of list) {
      const bk = index.get(t.date.slice(0, 7));
      if (bk) t.type === 'income' ? (bk.income += t.amount) : (bk.expense += t.amount);
    }
  } else {
    for (let i = 0; i < days; i++) {
      const key = addDays(r.from, i);
      const d = parseISO(key);
      const label = kind === 'week' ? WEEKDAYS_SHORT[(d.getDay() + 6) % 7] : String(d.getDate());
      const bk = { key, label, title: `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}`, income: 0, expense: 0 };
      out.push(bk);
      index.set(key, bk);
    }
    for (const t of list) {
      const bk = index.get(t.date);
      if (bk) t.type === 'income' ? (bk.income += t.amount) : (bk.expense += t.amount);
    }
  }
  return out;
}

// ================= Середні значення =================

/** Середній дохід/витрати за останні N повних місяців (без поточного) */
export function monthlyAverage(list: Transaction[], months: number, today = new Date()) {
  const from = isoDate(new Date(today.getFullYear(), today.getMonth() - months, 1));
  const to = isoDate(new Date(today.getFullYear(), today.getMonth(), 0));
  const t = totals(list.filter((x) => x.date >= from && x.date <= to));
  // Якщо записів менше, ніж N місяців, ділимо на фактичну кількість місяців з даними.
  // Доходи й витрати рахуємо окремо: напр., витрати почали записувати пізніше за доходи
  // (вересень–жовтень без витрат) — тоді ці місяці не повинні «розбавляти» середні витрати.
  const monthsSinceFirst = (type: Transaction['type']): number => {
    const first = list.reduce<string | null>((m, x) => (x.type === type && (m === null || x.date < m) ? x.date : m), null);
    if (!first || first <= from) return months;
    const f = parseISO(first);
    return Math.min(months, (today.getFullYear() - f.getFullYear()) * 12 + (today.getMonth() - f.getMonth()));
  };
  const incMonths = monthsSinceFirst('income');
  const expMonths = monthsSinceFirst('expense');
  const effective = Math.max(incMonths, expMonths);
  if (effective <= 0) return null;
  return {
    income: incMonths > 0 ? t.income / incMonths : 0,
    expense: expMonths > 0 ? t.expense / expMonths : 0,
    months: effective,
  };
}

/** Компактна сума для осей: 12 500 → «12,5к» */
export function compact(kop: number): string {
  const v = toDisplayUnits(kop); // у валюті показу
  if (Math.abs(v) >= 1_000_000) return `${+(v / 1_000_000).toFixed(1)}м`.replace('.', ',');
  if (Math.abs(v) >= 1000) return `${+(v / 1000).toFixed(1)}к`.replace('.', ',');
  return String(Math.round(v));
}
