import { db, type Account, type AccountKind, type Transaction } from './db';
import { cachedRates, type Rates } from './rates';

/**
 * «Капітал»: рахунки і те, як записи змінюють їхній баланс.
 *
 * Усі додавання/зміни/видалення записів ідуть через addTx/updateTx/deleteTx:
 * якщо в записі вибрано рахунок — його баланс змінюється автоматично,
 * а при редагуванні чи видаленні попередня зміна точно відкочується (поле accountDelta).
 * Записи без рахунку на капітал не впливають.
 */

export const KIND_LABEL: Record<AccountKind, string> = {
  cash: 'Готівка',
  card: 'Картка',
  currency: 'Валюта',
  other: 'Загальний',
};
export const KIND_ICON: Record<AccountKind, string> = { cash: '💵', card: '💳', currency: '💱', other: '💼' };
const SYM = { UAH: '₴', USD: '$', EUR: '€' } as const;

const nf = (frac: boolean) => new Intl.NumberFormat('uk-UA', { minimumFractionDigits: frac ? 2 : 0, maximumFractionDigits: 2 });

/** Баланс у валюті рахунку: «19 400 ₴», «$1 250,50» */
export function formatAccount(minor: number, currency: Account['currency']): string {
  const abs = Math.abs(minor);
  const body = nf(abs % 100 !== 0).format(abs / 100);
  const sign = minor < 0 ? '−' : '';
  return currency === 'UAH' ? `${sign}${body} ₴` : `${sign}${SYM[currency]}${body}`;
}

/** Баланс рахунку в гривнях (копійках); null — якщо немає курсу для валютного рахунку */
export function accountUah(acc: Account, rates: Rates | null): number | null {
  if (acc.currency === 'UAH') return acc.balance;
  const r = rates?.[acc.currency]?.mid;
  return r ? Math.round(acc.balance * r) : null;
}

/** Загальний капітал у гривнях + чи вдалося перерахувати всі валютні рахунки */
export function capitalTotal(accounts: Account[], rates: Rates | null): { total: number; missingRate: boolean } {
  let total = 0;
  let missingRate = false;
  for (const a of accounts) {
    const v = accountUah(a, rates);
    if (v === null) missingRate = true;
    else total += v;
  }
  return { total, missingRate };
}

type TxMoney = Pick<Transaction, 'type' | 'amount' | 'origAmount' | 'origCurrency' | 'rate'>;

/** На скільки запис змінює баланс рахунку (у копійках/центах рахунку) */
export function deltaFor(acc: Account, t: TxMoney): number {
  const sign = t.type === 'income' ? 1 : -1;
  if (acc.currency === 'UAH') return sign * t.amount;
  // Запис введено в тій самій валюті, що й рахунок — беремо суму як є
  if (t.origCurrency === acc.currency && t.origAmount) return sign * Math.round(t.origAmount * 100);
  // Інакше перераховуємо гривні у валюту рахунку за курсом
  const r = cachedRates()?.[acc.currency]?.mid;
  if (!r) throw new Error(`Немає курсу ${acc.currency === 'USD' ? 'долара' : 'євро'}, щоб змінити баланс рахунку «${acc.name}». Потрібен інтернет.`);
  return sign * Math.round(t.amount / r);
}

async function applyDelta(accountId: number, delta: number) {
  const acc = await db.accounts.get(accountId);
  if (acc) await db.accounts.update(accountId, { balance: acc.balance + delta });
}

/** Додати запис (і змінити баланс рахунку, якщо він вибраний) */
export async function addTx(data: Omit<Transaction, 'id' | 'accountDelta'>): Promise<number> {
  return db.transaction('rw', db.transactions, db.accounts, async () => {
    let accountDelta: number | undefined;
    if (data.accountId) {
      const acc = await db.accounts.get(data.accountId);
      if (acc) {
        accountDelta = deltaFor(acc, data);
        await applyDelta(acc.id!, accountDelta);
      }
    }
    return db.transactions.add({ ...data, accountId: accountDelta !== undefined ? data.accountId : undefined, accountDelta });
  });
}

/** Змінити запис: спершу відкочуємо старий вплив на рахунок, потім застосовуємо новий */
export async function updateTx(id: number, data: Omit<Transaction, 'id' | 'createdAt' | 'accountDelta'>): Promise<void> {
  await db.transaction('rw', db.transactions, db.accounts, async () => {
    const old = await db.transactions.get(id);
    if (!old) return;
    if (old.accountId && old.accountDelta) await applyDelta(old.accountId, -old.accountDelta);
    let accountDelta: number | undefined;
    if (data.accountId) {
      const acc = await db.accounts.get(data.accountId);
      if (acc) {
        accountDelta = deltaFor(acc, data);
        await applyDelta(acc.id!, accountDelta);
      }
    }
    await db.transactions.update(id, { ...data, accountId: accountDelta !== undefined ? data.accountId : undefined, accountDelta });
  });
}

/** Видалити запис і повернути його вплив на рахунок */
export async function deleteTx(id: number): Promise<void> {
  await db.transaction('rw', db.transactions, db.accounts, async () => {
    const old = await db.transactions.get(id);
    if (!old) return;
    if (old.accountId && old.accountDelta) await applyDelta(old.accountId, -old.accountDelta);
    await db.transactions.delete(id);
  });
}

/** Видалити рахунок: записи лишаються, але відв'язуються від нього */
export async function deleteAccount(id: number): Promise<void> {
  await db.transaction('rw', db.transactions, db.accounts, db.templates, async () => {
    await db.transactions.where('accountId').equals(id).modify((t) => { delete t.accountId; delete t.accountDelta; });
    await db.templates.filter((t) => t.accountId === id).modify((t) => { delete t.accountId; });
    await db.accounts.delete(id);
  });
}

const LAST_ACCOUNT = 'groshi-last-account';
export const lastAccountId = (): number | undefined => Number(localStorage.getItem(LAST_ACCOUNT)) || undefined;
export const rememberAccount = (id?: number) =>
  id ? localStorage.setItem(LAST_ACCOUNT, String(id)) : localStorage.removeItem(LAST_ACCOUNT);

/**
 * Змінити валюту наявного рахунку. Новий баланс уже вказано в новій валюті.
 * Записи, прив'язані до рахунку, зберігають «на скільки змінили баланс» у валюті рахунку —
 * перераховуємо ці значення за курсом, щоб редагування/видалення старих записів і далі працювало точно.
 */
export async function changeAccountCurrency(id: number, currency: Account['currency'], balance: number, rates: Rates | null): Promise<void> {
  await db.transaction('rw', db.accounts, db.transactions, async () => {
    const acc = await db.accounts.get(id);
    if (!acc) return;
    const rateOf = (c: Account['currency']) => (c === 'UAH' ? 1 : rates?.[c]?.mid);
    const from = rateOf(acc.currency);
    const to = rateOf(currency);
    const linked = await db.transactions.where('accountId').equals(id).count();
    if (linked > 0) {
      if (!from || !to) throw new Error('Немає курсу валют, щоб перерахувати записи цього рахунку. Потрібен інтернет.');
      await db.transactions.where('accountId').equals(id).modify((t) => {
        if (t.accountDelta) t.accountDelta = Math.round((t.accountDelta * from) / to);
      });
    }
    await db.accounts.update(id, { currency, balance });
  });
}
