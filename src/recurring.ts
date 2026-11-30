import { db, type Recurring } from './db';
import { addDays, isoDate, parseISO, todayISO } from './format';

/** Дата з потрібним днем місяця; якщо такого дня немає (31 лютого) — останній день місяця */
function dateWithDay(year: number, month: number, day: number): string {
  const last = new Date(year, month + 1, 0).getDate();
  return isoDate(new Date(year, month, Math.min(day, last)));
}

/** Наступна дата після поточної */
export function advance(r: Pick<Recurring, 'nextDate' | 'period' | 'day'>): string {
  const d = parseISO(r.nextDate);
  return r.period === 'month'
    ? dateWithDay(d.getFullYear(), d.getMonth() + 1, r.day)
    : dateWithDay(d.getFullYear() + 1, d.getMonth(), r.day);
}

/** Перша дата платежу, починаючи з сьогодні */
export function firstDate(day: number, period: Recurring['period'], monthForYear?: number): string {
  const now = new Date();
  const today = todayISO();
  if (period === 'month') {
    const thisMonth = dateWithDay(now.getFullYear(), now.getMonth(), day);
    return thisMonth >= today ? thisMonth : dateWithDay(now.getFullYear(), now.getMonth() + 1, day);
  }
  const m = monthForYear ?? now.getMonth();
  const thisYear = dateWithDay(now.getFullYear(), m, day);
  return thisYear >= today ? thisYear : dateWithDay(now.getFullYear() + 1, m, day);
}

/**
 * Записує автоматичні платежі, дата яких настала (включно з пропущеними, поки додаток був закритий).
 * Повертає кількість створених записів.
 */
let running: Promise<number> | null = null;

export function processRecurring(): Promise<number> {
  // Захист від подвійного запуску (інакше платіж міг би записатися двічі)
  if (!running) {
    running = db
      .transaction('rw', db.recurring, db.transactions, processDue)
      .finally(() => { running = null; });
  }
  return running;
}

async function processDue(): Promise<number> {
  const today = todayISO();
  const due = await db.recurring.where('nextDate').belowOrEqual(today).toArray();
  let created = 0;
  for (const r of due) {
    if (!r.auto) continue;
    let next = r.nextDate;
    let guard = 0;
    while (next <= today && guard++ < 60) {
      await db.transactions.add({
        type: r.type,
        amount: r.amount,
        date: next,
        categoryId: r.categoryId,
        note: r.note,
        createdAt: Date.now() + created,
      });
      created++;
      next = advance({ ...r, nextDate: next });
    }
    await db.recurring.update(r.id!, { nextDate: next });
  }
  return created;
}

/** Записати платіж-нагадування вручну (дата — день платежу, але не пізніше сьогодні) */
export async function payRecurring(r: Recurring, amount = r.amount) {
  const today = todayISO();
  await db.transactions.add({
    type: r.type,
    amount,
    date: r.nextDate <= today ? r.nextDate : today,
    categoryId: r.categoryId,
    note: r.note,
    createdAt: Date.now(),
  });
  await db.recurring.update(r.id!, { nextDate: advance(r) });
}

export async function skipRecurring(r: Recurring) {
  await db.recurring.update(r.id!, { nextDate: advance(r) });
}

/** Нагадування, які варто показати: прострочені та найближчі 3 дні */
export const REMIND_DAYS = 3;
export const remindUntil = () => addDays(todayISO(), REMIND_DAYS);
