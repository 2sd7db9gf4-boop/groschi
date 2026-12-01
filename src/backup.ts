import { db, type Category, type Client, type Goal, type Pending, type Recurring, type Setting, type Template, type Transaction, type Account } from './db';
import { todayISO } from './format';

/**
 * Резервна копія — один JSON-файл з усіма даними.
 * На iPhone відкривається стандартне меню «Поділитися»: можна зберегти у «Файли» (iCloud),
 * надіслати собі в Telegram тощо.
 */

interface BackupFile {
  app: 'groshi';
  version: 1;
  exportedAt: string;
  categories: Category[];
  clients: Client[];
  transactions: Transaction[];
  pending?: Pending[]; // з'явилось у версії додатка з етапу 4
  recurring?: Recurring[]; // далі — з етапу 5
  goals?: Goal[];
  templates?: Template[];
  settings?: Setting[];
  accounts?: Account[]; // з блоку «Капітал»
}

const LAST_KEY = 'groshi-last-backup';

export const lastBackupAt = (): number | null => {
  const v = localStorage.getItem(LAST_KEY);
  return v ? Number(v) : null;
};

export async function exportBackup(): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const data: BackupFile = {
    app: 'groshi',
    version: 1,
    exportedAt: new Date().toISOString(),
    categories: await db.categories.toArray(),
    clients: await db.clients.toArray(),
    transactions: await db.transactions.toArray(),
    pending: await db.pending.toArray(),
    recurring: await db.recurring.toArray(),
    goals: await db.goals.toArray(),
    templates: await db.templates.toArray(),
    settings: await db.settings.toArray(),
    accounts: await db.accounts.toArray(),
  };
  const name = `groshi-backup-${todayISO()}.json`;
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  const file = new File([blob], name, { type: 'application/json' });

  // iPhone: системне меню «Поділитися»
  if (navigator.canShare?.({ files: [file] })) {
    try {
      await navigator.share({ files: [file], title: 'Резервна копія «Гроші»' });
      localStorage.setItem(LAST_KEY, String(Date.now()));
      return 'shared';
    } catch (e) {
      if ((e as Error).name === 'AbortError') return 'cancelled';
      // інша помилка — пробуємо звичайне завантаження
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  localStorage.setItem(LAST_KEY, String(Date.now()));
  return 'downloaded';
}

/** Перевіряє файл і повертає дані; кидає помилку з поясненням, якщо файл не підходить */
export async function readBackup(file: File): Promise<BackupFile> {
  let data: BackupFile;
  try {
    data = JSON.parse(await file.text());
  } catch {
    throw new Error('Це не файл резервної копії (не вдалося прочитати).');
  }
  if (data?.app !== 'groshi' || !Array.isArray(data.transactions) || !Array.isArray(data.categories) || !Array.isArray(data.clients)) {
    throw new Error('Це не файл резервної копії додатка «Гроші».');
  }
  return data;
}

/** Повністю замінює поточні дані даними з копії */
export async function restoreBackup(data: BackupFile): Promise<void> {
  const tables = [db.categories, db.clients, db.transactions, db.pending, db.recurring, db.goals, db.templates, db.settings];
  await db.transaction('rw', [...tables, db.accounts], async () => {
    for (const t of tables) await t.clear();
    // Старі копії (до «Капіталу») не містять рахунків — тоді наявні рахунки не чіпаємо
    if (data.accounts) {
      await db.accounts.clear();
      await db.accounts.bulkPut(data.accounts);
    }
    await db.categories.bulkPut(data.categories);
    await db.clients.bulkPut(data.clients);
    await db.transactions.bulkPut(data.transactions);
    await db.pending.bulkPut(data.pending ?? []);
    await db.recurring.bulkPut(data.recurring ?? []);
    await db.goals.bulkPut(data.goals ?? []);
    await db.templates.bulkPut(data.templates ?? []);
    await db.settings.bulkPut(data.settings ?? []);
  });
}
