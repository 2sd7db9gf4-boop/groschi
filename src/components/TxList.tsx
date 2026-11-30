import type { Transaction } from '../db';
import { dayTitle, money } from '../format';
import { useLookups } from '../hooks';
import { formatForeign } from '../rates';

interface Props {
  items: Transaction[];
  onOpen: (t: Transaction) => void;
}

/** Список записів, згрупований за днями (новіші зверху) */
export default function TxList({ items, onOpen }: Props) {
  const { catById, clientById } = useLookups();

  const groups: { date: string; items: Transaction[]; total: number }[] = [];
  for (const t of items) {
    let g = groups[groups.length - 1];
    if (!g || g.date !== t.date) {
      g = { date: t.date, items: [], total: 0 };
      groups.push(g);
    }
    g.items.push(t);
    g.total += t.type === 'income' ? t.amount : -t.amount;
  }

  return (
    <>
      {groups.map((g) => (
        <div key={g.date}>
          <div className="day-head">
            <span>{dayTitle(g.date)}{g.items.some((t) => t.approxDate) ? ' · приблизно' : ''}</span>
            <span className="num">{money(g.total, { sign: true })}</span>
          </div>
          <div className="tx-group">
            {g.items.map((t) => {
              const cat = catById.get(t.categoryId);
              const client = t.clientId ? clientById.get(t.clientId)?.name : undefined;
              const title = client || t.note || cat?.name || 'Без категорії';
              const sub = [
                t.origCurrency && t.origAmount ? formatForeign(t.origAmount, t.origCurrency) : undefined,
                client || t.note ? cat?.name : undefined,
                client ? t.note : undefined,
                t.tag ? `📍 ${t.tag}` : undefined,
              ]
                .filter(Boolean)
                .join(' · ');
              return (
                <button key={t.id} className="tx" onClick={() => onOpen(t)}>
                  <span className="tx-icon" style={{ background: (cat?.color ?? '#94a3b8') + '2e' }}>{cat?.icon ?? '❔'}</span>
                  <span className="tx-main">
                    <div className="tx-title">{title}</div>
                    {sub && <div className="tx-sub">{sub}</div>}
                  </span>
                  <span className={`tx-amount num ${t.type === 'income' ? 'income' : ''}`}>
                    {t.type === 'income' ? '+' : '−'}{money(t.amount)}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </>
  );
}

/** Сортування: новіші дати зверху, в межах дня — останні додані зверху */
export function sortTx(list: Transaction[]): Transaction[] {
  return [...list].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.createdAt - a.createdAt));
}
