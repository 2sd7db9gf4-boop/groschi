import { db, type Category, type Client, type Pending, type Transaction } from './db';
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
  await db.transaction('rw', [db.categories, db.clients, db.transactions, db.pending], async () => {
    await db.transactions.clear();
    await db.clients.clear();
    await db.categories.clear();
    await db.pending.clear();
    await db.categories.bulkPut(data.categories);
    await db.clients.bulkPut(data.clients);
    await db.transactions.bulkPut(data.transactions);
    await db.pending.bulkPut(data.pending ?? []);
  });
}
