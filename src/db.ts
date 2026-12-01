import Dexie, { type Table } from 'dexie';

// ---------- Типи даних ----------

export type TxType = 'income' | 'expense';

export interface Category {
  id?: number;
  name: string;
  type: TxType;
  icon: string; // емодзі
  color: string;
  order: number;
  archived?: boolean;
  /** Ліміт витрат на місяць (копійки), лише для категорій витрат */
  budget?: number;
}

/** Регулярний платіж: підписка, оренда, зв'язок тощо */
export interface Recurring {
  id?: number;
  type: TxType;
  amount: number; // копійки
  categoryId: number;
  note: string;
  period: 'month' | 'year';
  /** День місяця, у який платіж (1–31) — щоб 31-ше не «з'їжджало» після лютого */
  day: number;
  /** Дата наступного платежу */
  nextDate: string;
  /** true — записувати автоматично; false — лише нагадувати */
  auto: boolean;
}

/** Ціль накопичення */
export interface Goal {
  id?: number;
  name: string;
  icon: string;
  target: number; // копійки
  saved: number; // копійки
  deadline?: string;
  createdAt: number;
}

/** Шаблон запису — додати в одне натискання */
export interface Template {
  id?: number;
  type: TxType;
  amount: number;
  categoryId: number;
  note: string;
  clientName?: string;
  accountId?: number;
  createdAt: number;
}

/** Рахунок (джерело грошей) для вкладки «Капітал» */
export type AccountKind = 'cash' | 'card' | 'currency' | 'other';
export interface Account {
  id?: number;
  name: string;
  kind: AccountKind;
  currency: 'UAH' | 'USD' | 'EUR';
  /** Баланс у копійках/центах валюти рахунку */
  balance: number;
  order: number;
  createdAt: number;
}

export interface Setting {
  key: string;
  value: number | string;
}

export interface Client {
  id?: number;
  name: string;
  createdAt: number;
  /** Якщо заповнено — це постійний клієнт (фіксована сума щомісяця) */
  regular?: RegularPlan;
}

/** Умови постійного клієнта */
export interface RegularPlan {
  /** Фіксована сума в копійках/центах валюти */
  amount: number;
  currency: 'UAH' | 'USD' | 'EUR';
  /** День виплати (1–31), необов'язково. Без нього очікувана дата — останній день місяця */
  day?: number;
  /** Категорія доходу для записів від цього клієнта */
  categoryId?: number;
  /** До якого місяця (YYYY-MM) вже створено очікувані надходження */
  generatedThrough?: string;
}

export interface Transaction {
  id?: number;
  type: TxType;
  /** Сума в копійках (ціле число), щоб не було помилок округлення */
  amount: number;
  /** Дата у форматі YYYY-MM-DD */
  date: string;
  categoryId: number;
  clientId?: number;
  note: string;
  /** Подія / поїздка, напр. «Буковель» */
  tag?: string;
  /** Дата приблизна (для імпорту старих записів) */
  approxDate?: boolean;
  /** Якщо суму вводили у валюті: скільки, в якій і за яким курсом перераховано */
  origAmount?: number; // у валюті, напр. 100.5
  origCurrency?: 'USD' | 'EUR';
  rate?: number;
  /** Рахунок, з якого/на який пішли гроші (необов'язково) */
  accountId?: number;
  /** На скільки цей запис змінив баланс рахунку (у копійках/центах рахунку) — щоб точно відкотити при редагуванні */
  accountDelta?: number;
  createdAt: number;
}

/** Очікувана оплата: робота виконана, гроші ще не прийшли */
export interface Pending {
  id?: number;
  clientId?: number;
  /** Скільки ще мають заплатити (копійки) */
  amount: number;
  /** Повна сума за роботу (копійки) — для смужки прогресу при частковій оплаті */
  total: number;
  categoryId: number;
  /** Дата роботи (зйомки) */
  date: string;
  /** До якої дати обіцяли заплатити */
  dueDate?: string;
  note: string;
  /** Для очікувань від постійного клієнта: за який місяць (YYYY-MM) */
  periodKey?: string;
  /** true — створено автоматично з постійного клієнта */
  auto?: boolean;
  createdAt: number;
}

// ---------- Стартові категорії ----------

const DEFAULT_CATEGORIES: Omit<Category, 'id'>[] = [
  // Витрати
  { type: 'expense', name: 'Їжа та кафе', icon: '🍔', color: '#f59e0b' },
  { type: 'expense', name: 'Продукти', icon: '🛒', color: '#84cc16' },
  { type: 'expense', name: 'Транспорт', icon: '🚕', color: '#eab308' },
  { type: 'expense', name: 'Техніка', icon: '📷', color: '#3b82f6' },
  { type: 'expense', name: "Зв'язок і підписки", icon: '📱', color: '#06b6d4' },
  { type: 'expense', name: 'Реклама', icon: '📣', color: '#ec4899' },
  { type: 'expense', name: 'Подарунки', icon: '🎁', color: '#f43f5e' },
  { type: 'expense', name: 'Одяг', icon: '👕', color: '#a855f7' },
  { type: 'expense', name: 'Розваги', icon: '🎮', color: '#8b5cf6' },
  { type: 'expense', name: 'Подорожі', icon: '✈️', color: '#14b8a6' },
  { type: 'expense', name: 'Житло', icon: '🏠', color: '#64748b' },
  { type: 'expense', name: "Здоров'я", icon: '💊', color: '#10b981' },
  { type: 'expense', name: 'Інше', icon: '📦', color: '#94a3b8' },
  // Доходи
  { type: 'income', name: 'Фотозйомка', icon: '📸', color: '#3b82f6' },
  { type: 'income', name: 'Відеозйомка', icon: '🎬', color: '#6366f1' },
  { type: 'income', name: 'Монтаж', icon: '✂️', color: '#06b6d4' },
  { type: 'income', name: 'Продаж фото', icon: '🖼️', color: '#14b8a6' },
  { type: 'income', name: 'Оренда', icon: '🔑', color: '#f59e0b' },
  { type: 'income', name: 'Інше', icon: '💼', color: '#94a3b8' },
].map((c, i) => ({ ...c, order: i }) as Omit<Category, 'id'>);

// ---------- База даних ----------

class FinanceDB extends Dexie {
  categories!: Table<Category, number>;
  clients!: Table<Client, number>;
  transactions!: Table<Transaction, number>;
  pending!: Table<Pending, number>;
  recurring!: Table<Recurring, number>;
  goals!: Table<Goal, number>;
  templates!: Table<Template, number>;
  settings!: Table<Setting, string>;
  accounts!: Table<Account, number>;

  constructor() {
    super('groshi');
    this.version(1).stores({
      categories: '++id, type, order',
      clients: '++id, name',
      transactions: '++id, type, date, categoryId, clientId, tag, createdAt',
    });
    // Версія 2: додано очікувані оплати (існуючі дані не змінюються)
    this.version(2).stores({
      pending: '++id, clientId, dueDate, createdAt',
    });
    // Версія 3: регулярні платежі, цілі, шаблони, налаштування
    this.version(3).stores({
      recurring: '++id, nextDate',
      goals: '++id, createdAt',
      templates: '++id, createdAt',
      settings: 'key',
    });
    // Версія 4: «Капітал» — рахунки; записи можуть бути прив'язані до рахунку
    this.version(4)
      .stores({
        accounts: '++id, order',
        transactions: '++id, type, date, categoryId, clientId, tag, createdAt, accountId',
      })
      .upgrade(async (tx) => {
        // Початковий стан: один рахунок «Основний» з балансом 19 400 ₴. Старі записи не змінюються.
        if ((await tx.table('accounts').count()) === 0) {
          await tx.table('accounts').add({ name: 'Основний', kind: 'other', currency: 'UAH', balance: 1940000, order: 0, createdAt: Date.now() });
        }
      });
    // Версія 5: постійні клієнти. Додаємо «Віп рент» — 15 000 ₴ щомісяця (категорія «Зарплата»)
    this.version(5)
      .stores({ pending: '++id, clientId, dueDate, createdAt' })
      .upgrade(async (tx) => {
        const cats = tx.table('categories');
        const salary = await cats.filter((c) => c.type === 'income' && String(c.name).toLowerCase() === 'зарплата').first();
        const lastOrder = (await cats.orderBy('order').last())?.order ?? 0;
        const salaryId = salary?.id ?? (await cats.add({ type: 'income', name: 'Зарплата', icon: '💰', color: '#10b981', order: lastOrder + 1 }));
        const clients = tx.table('clients');
        const regular = { amount: 1500000, currency: 'UAH', categoryId: salaryId };
        const existing = await clients.filter((c) => String(c.name).trim().toLowerCase() === 'віп рент').first();
        if (existing) await clients.update(existing.id, { regular });
        else await clients.add({ name: 'Віп рент', createdAt: Date.now(), regular });
      });
    this.on('populate', (tx) => {
      tx.table('categories').bulkAdd(DEFAULT_CATEGORIES);
      tx.table('accounts').add({ name: 'Основний', kind: 'other', currency: 'UAH', balance: 0, order: 0, createdAt: Date.now() });
    });
  }
}

export const db = new FinanceDB();

// Просимо браузер не видаляти дані автоматично
if (navigator.storage?.persist) {
  navigator.storage.persist().catch(() => {});
}

// ---------- Допоміжні функції ----------

/** Знаходить клієнта за іменем (без урахування регістру) або створює нового */
export async function getOrCreateClient(name: string): Promise<number | undefined> {
  const n = name.trim();
  if (!n) return undefined;
  const all = await db.clients.toArray();
  const found = all.find((c) => c.name.toLowerCase() === n.toLowerCase());
  if (found) return found.id;
  return db.clients.add({ name: n, createdAt: Date.now() });
}

/** Початковий залишок — скільки грошей було до початку обліку (копійки) */
export async function getStartBalance(): Promise<number> {
  const s = await db.settings.get('startBalance');
  return typeof s?.value === 'number' ? s.value : 0;
}

/** Наступний порядковий номер для нової категорії */
export async function nextCategoryOrder(): Promise<number> {
  const last = await db.categories.orderBy('order').last();
  return (last?.order ?? 0) + 1;
}
