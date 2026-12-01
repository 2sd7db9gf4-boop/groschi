import { db, type Client, type Pending, type RegularPlan } from './db';
import { addTx } from './accounts';
import { isoDate, monthName, todayISO } from './format';
import { cachedRates } from './rates';

/**
 * «Майбутні надходження» (таблиця pending):
 *  - очікування, додані вручну («Ще не отримано» у формі);
 *  - очікування від постійних клієнтів — створюються автоматично на поточний і наступний місяць.
 * «Отримано» перетворює очікування на звичайний дохід.
 */

export const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
export const nextMonthKey = (key: string) => {
  const [y, m] = key.split('-').map(Number);
  return monthKey(new Date(y, m, 1));
};
export function monthKeyName(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return `${monthName(m - 1)}${y !== new Date().getFullYear() ? ' ' + y : ''}`;
}
const MONTHS_LOC = ['січні', 'лютому', 'березні', 'квітні', 'травні', 'червні', 'липні', 'серпні', 'вересні', 'жовтні', 'листопаді', 'грудні'];
/** «в грудні» */
export function monthKeyLoc(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return MONTHS_LOC[m - 1] + (y !== new Date().getFullYear() ? ' ' + y : '');
}
/** Очікувана дата: день виплати (або останній день місяця, якщо дня немає/такого дня немає в місяці) */
export function expectedDate(key: string, day?: number): string {
  const [y, m] = key.split('-').map(Number);
  const last = new Date(y, m, 0).getDate();
  return isoDate(new Date(y, m - 1, Math.min(day ?? last, last)));
}

/** Дата, за якою групуємо й позначаємо прострочення */
export const dueOf = (p: Pending) => p.dueDate ?? p.date;

/** Сума постійного клієнта в гривнях (копійках); null — якщо немає курсу для валюти */
export function regularUah(plan: RegularPlan): number | null {
  if (plan.currency === 'UAH') return plan.amount;
  const r = cachedRates()?.[plan.currency]?.buy;
  return r ? Math.round(plan.amount * r) : null;
}

let running: Promise<number> | null = null;

/**
 * Створює очікування від постійних клієнтів до наступного місяця включно.
 * Кожен місяць створюється лише раз (поле generatedThrough), тож після «Отримано» чи видалення
 * очікування не з'явиться знову. Повертає кількість створених.
 */
export function ensureRegularExpectations(): Promise<number> {
  if (!running) {
    running = db
      .transaction('rw', db.clients, db.pending, db.categories, generate)
      .finally(() => { running = null; });
  }
  return running;
}

async function generate(): Promise<number> {
  const today = new Date();
  const cur = monthKey(today);
  const next = nextMonthKey(cur);
  const fallbackCat = (await db.categories.filter((c) => c.type === 'income' && !c.archived).first())?.id;
  let created = 0;

  for (const c of await db.clients.toArray()) {
    const plan = c.regular;
    if (!plan) continue;
    // Перший запуск: якщо день виплати цього місяця вже минув — вважаємо, що гроші вже прийшли
    let k = plan.generatedThrough
      ? nextMonthKey(plan.generatedThrough)
      : plan.day && plan.day < today.getDate() ? next : cur;
    let through = plan.generatedThrough;
    while (k <= next) {
      const amount = regularUah(plan);
      if (amount === null) break; // немає курсу для валютного клієнта — спробуємо пізніше
      const exists = await db.pending.where('clientId').equals(c.id!).filter((p) => p.periodKey === k).count();
      if (!exists) {
        const date = expectedDate(k, plan.day);
        await db.pending.add({
          clientId: c.id,
          amount,
          total: amount,
          categoryId: plan.categoryId ?? fallbackCat!,
          date,
          dueDate: date,
          note: plan.currency !== 'UAH' ? `${plan.currency === 'USD' ? '$' : '€'}${plan.amount / 100} за курсом` : '',
          periodKey: k,
          auto: true,
          createdAt: Date.now() + created,
        });
        created++;
      }
      through = k;
      k = nextMonthKey(k);
    }
    if (through !== plan.generatedThrough) await db.clients.update(c.id!, { regular: { ...plan, generatedThrough: through } });
  }
  return created;
}

/** Після зміни умов постійного клієнта — оновити ще не оплачені майбутні очікування */
export async function syncRegularPending(client: Client) {
  const cur = monthKey(new Date());
  const open = await db.pending
    .where('clientId').equals(client.id!)
    .filter((p) => !!p.auto && !!p.periodKey && p.periodKey >= cur && p.amount === p.total)
    .toArray();
  for (const p of open) {
    if (!client.regular) { await db.pending.delete(p.id!); continue; }
    const amount = regularUah(client.regular);
    const date = expectedDate(p.periodKey!, client.regular.day);
    await db.pending.update(p.id!, {
      ...(amount !== null ? { amount, total: amount } : {}),
      date, dueDate: date,
      categoryId: client.regular.categoryId ?? p.categoryId,
    });
  }
}

/** «Отримано»: записати дохід (сума/дата/рахунок можна змінити) і зменшити або закрити очікування */
export async function receivePending(p: Pending, opts: { amount: number; date: string; accountId?: number }) {
  await addTx({
    type: 'income',
    amount: opts.amount,
    date: opts.date,
    categoryId: p.categoryId,
    clientId: p.clientId,
    note: [p.note, opts.amount < p.amount ? 'часткова оплата' : ''].filter(Boolean).join(' · '),
    accountId: opts.accountId,
    createdAt: Date.now(),
  });
  if (opts.amount >= p.amount) await db.pending.delete(p.id!);
  else await db.pending.update(p.id!, { amount: p.amount - opts.amount });
}

/**
 * Дохід від клієнта внесли вручну (не через «Отримано») — закриваємо автоматичне очікування
 * цього клієнта за той самий місяць, щоб у прогнозі не було дубля. Повертає текст для повідомлення.
 */
export async function settleByIncome(clientId: number, date: string, amount: number): Promise<string> {
  const key = date.slice(0, 7);
  const p = await db.pending.where('clientId').equals(clientId).filter((x) => !!x.auto && x.periodKey === key).first();
  if (!p) return '';
  if (amount >= p.amount) await db.pending.delete(p.id!);
  else await db.pending.update(p.id!, { amount: p.amount - amount });
  return ` · очікування за ${monthKeyName(key).toLowerCase()} закрито`;
}

/** Підсумки для головної: скільки ще очікую цього місяця (з простроченими) і прогноз на наступний */
export function summarize(items: Pending[]) {
  const today = todayISO();
  const cur = today.slice(0, 7);
  const next = nextMonthKey(cur);
  let thisMonth = 0, nextMonth = 0, overdue = 0;
  for (const p of items) {
    const k = dueOf(p).slice(0, 7);
    if (dueOf(p) < today) overdue++;
    if (k <= cur) thisMonth += p.amount;
    else if (k === next) nextMonth += p.amount;
  }
  return { thisMonth, nextMonth, overdue, cur, next };
}
