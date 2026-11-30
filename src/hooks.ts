import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Category, type Client } from './db';

/** Усі категорії й клієнти у вигляді «словників» за id. Оновлюються автоматично. */
export function useLookups() {
  const categories = useLiveQuery(() => db.categories.orderBy('order').toArray(), []) ?? [];
  const clients = useLiveQuery(() => db.clients.toArray(), []) ?? [];
  const catById = new Map<number, Category>(categories.map((c) => [c.id!, c]));
  const clientById = new Map<number, Client>(clients.map((c) => [c.id!, c]));
  return { categories, clients, catById, clientById };
}
