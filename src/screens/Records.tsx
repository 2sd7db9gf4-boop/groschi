import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Transaction, type TxType } from '../db';
import { isoDate, monthRange } from '../format';
import { Money } from '../components/Money';
import { useLookups } from '../hooks';
import TxList, { sortTx } from '../components/TxList';
import { IconSearch } from '../components/Icons';

type Period = 'all' | 'month' | 'prev' | 'year';

const PERIODS: { id: Period; label: string }[] = [
  { id: 'month', label: 'Цей місяць' },
  { id: 'prev', label: 'Минулий місяць' },
  { id: 'year', label: 'Цей рік' },
  { id: 'all', label: 'Весь час' },
];

function periodRange(p: Period): [string, string] | null {
  const now = new Date();
  if (p === 'month') return monthRange(now.getFullYear(), now.getMonth());
  if (p === 'prev') return monthRange(now.getFullYear(), now.getMonth() - 1);
  if (p === 'year') return [isoDate(new Date(now.getFullYear(), 0, 1)), isoDate(new Date(now.getFullYear(), 11, 31))];
  return null;
}

export default function Records({ onOpen, initialPeriod = 'all', initialType = 'all' }: {
  onOpen: (t: Transaction) => void;
  initialPeriod?: Period;
  initialType?: TxType | 'all';
}) {
  const { categories, catById, clientById } = useLookups();
  const [query, setQuery] = useState('');
  const [type, setType] = useState<TxType | 'all'>(initialType);
  const [period, setPeriod] = useState<Period>(initialPeriod);
  const [catId, setCatId] = useState<number | null>(null);
  const [limit, setLimit] = useState(150);

  const all = useLiveQuery(() => db.transactions.toArray(), []) ?? [];

  const filtered = useMemo(() => {
    const range = periodRange(period);
    const q = query.trim().toLowerCase();
    const qDigits = q.replace(/[\s,.]/g, '');
    return sortTx(
      all.filter((t) => {
        if (type !== 'all' && t.type !== type) return false;
        if (catId !== null && t.categoryId !== catId) return false;
        if (range && (t.date < range[0] || t.date > range[1])) return false;
        if (q) {
          const hay = [
            t.note,
            t.tag,
            catById.get(t.categoryId)?.name,
            t.clientId ? clientById.get(t.clientId)?.name : '',
          ].join(' ').toLowerCase();
          const amountMatch = /^\d+$/.test(qDigits) && String(Math.round(t.amount / 100)).includes(qDigits);
          if (!hay.includes(q) && !amountMatch) return false;
        }
        return true;
      }),
    );
  }, [all, type, catId, period, query, catById, clientById]);

  const inc = filtered.filter((t) => t.type === 'income').reduce((s, t) => s + t.amount, 0);
  const exp = filtered.filter((t) => t.type === 'expense').reduce((s, t) => s + t.amount, 0);
  const visibleCats = categories.filter((c) => (type === 'all' || c.type === type) && !c.archived);

  return (
    <>
      <h1 className="screen-title">Записи</h1>

      <div className="search">
        <IconSearch />
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Пошук: клієнт, коментар, сума…"
          enterKeyHint="search"
        />
        {query && <button className="clear" onClick={() => setQuery('')} aria-label="Очистити">✕</button>}
      </div>

      <div className="chips">
        {([['all', 'Усі'], ['expense', 'Витрати'], ['income', 'Доходи']] as const).map(([id, label]) => (
          <button key={id} className={`chip ${type === id ? 'on' : ''}`} onClick={() => { setType(id); setCatId(null); }}>{label}</button>
        ))}
        <span style={{ width: 1, background: 'var(--line)', flex: 'none' }} />
        {PERIODS.map((p) => (
          <button key={p.id} className={`chip ${period === p.id ? 'on' : ''}`} onClick={() => setPeriod(p.id)}>{p.label}</button>
        ))}
      </div>

      <div className="chips">
        <button className={`chip ${catId === null ? 'on' : ''}`} onClick={() => setCatId(null)}>Усі категорії</button>
        {visibleCats.map((c) => (
          <button key={c.id} className={`chip ${catId === c.id ? 'on' : ''}`} onClick={() => setCatId(catId === c.id ? null : c.id!)}>
            {c.icon} {c.name}
          </button>
        ))}
      </div>

      <div className="summary-bar">
        <div className="card"><div className="k">Доходи</div><div className="v num income"><Money kop={inc} /></div></div>
        <div className="card"><div className="k">Витрати</div><div className="v num"><Money kop={exp} /></div></div>
        <div className="card"><div className="k">Різниця</div><div className="v num"><Money kop={inc - exp} /></div></div>
      </div>

      {filtered.length === 0 ? (
        <div className="empty">
          <div className="big">🔍</div>
          {all.length === 0 ? 'Записів поки немає.' : 'Нічого не знайдено. Спробуйте змінити фільтри.'}
        </div>
      ) : (
        <>
          <TxList items={filtered.slice(0, limit)} onOpen={onOpen} />
          {filtered.length > limit && (
            <button className="btn" onClick={() => setLimit(limit + 150)}>Показати ще ({filtered.length - limit})</button>
          )}
        </>
      )}
    </>
  );
}
