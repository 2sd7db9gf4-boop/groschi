import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Pending } from '../db';
import { addDays, money, parseISO, plural, shortDate, toKop, todayISO, uah } from '../format';
import { useLookups } from '../hooks';
import { KIND_ICON, lastAccountId, rememberAccount } from '../accounts';
import { dueOf, monthKeyLoc, monthKeyName, nextMonthKey, receivePending, summarize } from '../future';
import { monthlyAverage } from '../stats';
import { Money } from './Money';
import Sheet from './Sheet';

interface Props {
  onClose: () => void;
  onAdd: () => void;
  toast: (m: string) => void;
}

const parseUah = (s: string): number | null => {
  const v = Number(s.replace(/\s| /g, '').replace(',', '.'));
  return s.trim() !== '' && Number.isFinite(v) && v > 0 ? toKop(v) : null;
};

/** «Майбутні надходження»: прострочені, цей місяць, прогноз на наступний, пізніше */
export default function PendingSheet({ onClose, onAdd, toast }: Props) {
  const { catById, clientById } = useLookups();
  const items = useLiveQuery(() => db.pending.toArray(), []) ?? [];
  const all = useLiveQuery(() => db.transactions.toArray(), []) ?? [];
  const [open, setOpen] = useState<{ id: number; mode: 'receive' | 'edit' } | null>(null);

  const today = todayISO();
  const { thisMonth, nextMonth, overdue, cur, next } = summarize(items);
  const avg = monthlyAverage(all, 6);

  const sorted = [...items].sort((a, b) => (dueOf(a) < dueOf(b) ? -1 : dueOf(a) > dueOf(b) ? 1 : a.createdAt - b.createdAt));
  const groups: { key: string; title: string; items: Pending[]; warn?: boolean }[] = [];
  const push = (key: string, title: string, p: Pending, warn?: boolean) => {
    let g = groups.find((x) => x.key === key);
    if (!g) { g = { key, title, items: [], warn }; groups.push(g); }
    g.items.push(p);
  };
  for (const p of sorted) {
    const k = dueOf(p).slice(0, 7);
    if (dueOf(p) < today) push('overdue', '⚠️ Прострочені', p, true);
    else if (k === cur) push(cur, monthKeyName(cur), p);
    else if (k === next) push(next, `${monthKeyName(next)} — прогноз`, p);
    else push('later', 'Пізніше', p);
  }
  const order = ['overdue', cur, next, 'later'];
  groups.sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));

  async function remove(p: Pending) {
    const msg = p.auto
      ? 'Видалити це очікування? (Наприклад, цього місяця виплати не буде.) Постійний клієнт залишиться.'
      : 'Видалити це очікуване надходження?';
    if (!confirm(msg)) return;
    await db.pending.delete(p.id!);
    toast('Видалено');
  }

  return (
    <Sheet title="Майбутні надходження" onClose={onClose} full right={<button className="link" onClick={onAdd}>+ Додати</button>}>
      <div className="future-summary">
        <div className="card">
          <div className="faint">Ще очікую в {monthKeyLoc(cur)}</div>
          <div className="num fs-big"><Money kop={thisMonth} /></div>
          {overdue > 0 && <div className="fs-warn">⚠️ {plural(overdue, 'прострочене', 'прострочені', 'прострочених')}</div>}
        </div>
        <div className="card">
          <div className="faint">Прогноз на {monthKeyName(next).toLowerCase()}</div>
          <div className="num fs-big"><Money kop={nextMonth} /></div>
        </div>
      </div>
      {avg && (
        <div className="faint" style={{ fontSize: 12, margin: '8px 4px 0' }}>
          Для порівняння: середній дохід за {avg.months} міс. — {money(Math.round(avg.income))}
        </div>
      )}

      {groups.length === 0 ? (
        <div className="empty">
          <div className="big">✅</div>
          Очікуваних надходжень немає.<br />
          Додайте постійного клієнта (Налаштування → Клієнти) або натисніть «+ Додати».
        </div>
      ) : (
        groups.map((g) => (
          <div key={g.key}>
            <div className="section-title" style={{ display: 'flex', justifyContent: 'space-between', color: g.warn ? '#fbbf24' : undefined }}>
              <span>{g.title}</span>
              <span className="num">{money(g.items.reduce((s, p) => s + p.amount, 0))}</span>
            </div>
            <div className="list">
              {g.items.map((p) => {
                const cat = catById.get(p.categoryId);
                const client = p.clientId ? clientById.get(p.clientId) : undefined;
                const due = dueOf(p);
                const overdueDays = due < today ? Math.round((parseISO(today).getTime() - parseISO(due).getTime()) / 86400000) : 0;
                const mode = open && open.id === p.id ? open.mode : null;
                return (
                  <div key={p.id} className="pend-item">
                    <div className="pend-top">
                      <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {cat?.icon} {client?.name || p.note || cat?.name}
                        {p.auto && <span className="regular-badge">⭐ постійний</span>}
                      </strong>
                      <span className="num" style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{money(p.amount)}</span>
                    </div>
                    <div className={`pend-sub ${overdueDays ? 'overdue' : ''}`}>
                      {overdueDays
                        ? `⚠️ мали отримати ${shortDate(due)} · прострочено на ${plural(overdueDays, 'день', 'дні', 'днів')}`
                        : `очікую ${shortDate(due)}`}
                      {p.total > p.amount && ` · отримано ${money(p.total - p.amount)} з ${money(p.total)}`}
                    </div>
                    {client && p.note && <div className="pend-sub">{p.note}</div>}
                    {p.total > p.amount && (
                      <div className="pend-progress"><i style={{ width: `${((p.total - p.amount) / p.total) * 100}%` }} /></div>
                    )}

                    {mode === 'receive' && (
                      <ReceiveForm p={p} onCancel={() => setOpen(null)} onDone={(m) => { setOpen(null); toast(m); }} />
                    )}
                    {mode === 'edit' && (
                      <EditForm p={p} onDone={() => { setOpen(null); toast('Збережено'); }} onCancel={() => setOpen(null)} />
                    )}
                    {!mode && (
                      <div className="pend-actions">
                        <button className="primary" onClick={() => setOpen({ id: p.id!, mode: 'receive' })}>✓ Отримано</button>
                        <button style={{ flex: 'none', width: 44 }} onClick={() => setOpen({ id: p.id!, mode: 'edit' })} aria-label="Змінити">✎</button>
                        <button style={{ flex: 'none', width: 44, color: 'var(--danger)' }} onClick={() => remove(p)} aria-label="Видалити">✕</button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        ))
      )}
      <div className="faint" style={{ fontSize: 12, margin: '14px 4px 0', lineHeight: 1.5 }}>
        Постійні клієнти самі додають очікування на поточний місяць і на {monthKeyName(nextMonthKey(cur)).toLowerCase()}.
        Якщо дохід від клієнта внесено вручну, його очікування за цей місяць закривається автоматично.
      </div>
    </Sheet>
  );
}

/** Підтвердження «Отримано»: суму, дату й рахунок можна виправити. Менша сума — часткова оплата. */
function ReceiveForm({ p, onCancel, onDone }: { p: Pending; onCancel: () => void; onDone: (m: string) => void }) {
  const accounts = useLiveQuery(() => db.accounts.orderBy('order').toArray(), []) ?? [];
  const [amount, setAmount] = useState(String(p.amount / 100).replace('.', ','));
  const [date, setDate] = useState(todayISO());
  const [accountId, setAccountId] = useState<number | undefined>(lastAccountId());
  const [error, setError] = useState('');
  const kop = parseUah(amount);
  const account = accounts.find((a) => a.id === accountId);

  async function submit() {
    if (!kop) return setError('Вкажіть суму');
    if (kop > p.amount) return setError(`Більше, ніж очікувалось (${uah(p.amount)}). Змініть очікування (✎), якщо сума інша.`);
    try {
      await receivePending(p, { amount: kop, date, accountId: account?.id });
    } catch (e) {
      return setError((e as Error).message);
    }
    rememberAccount(account?.id);
    onDone(kop >= p.amount ? `Отримано ${money(kop)} — записано в доходи` : `Частково: ${money(kop)}, лишилось ${money(p.amount - kop)}`);
  }

  return (
    <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <label className="field" style={{ margin: 0 }}><span className="lbl">Сума</span>
        <input inputMode="decimal" value={amount} onChange={(e) => { setAmount(e.target.value); setError(''); }} />
        <span className="faint">₴</span>
      </label>
      <label className="field" style={{ margin: 0 }}><span className="lbl">Дата</span>
        <input type="date" value={date} max={addDays(todayISO(), 1)} onChange={(e) => e.target.value && setDate(e.target.value)} />
      </label>
      {accounts.length > 0 && (
        <label className="field" style={{ margin: 0 }}><span className="lbl">Рахунок</span>
          <select value={account?.id ?? ''} onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : undefined)}>
            <option value="">— не враховувати в капіталі</option>
            {accounts.map((a) => <option key={a.id} value={a.id}>{KIND_ICON[a.kind]} {a.name}</option>)}
          </select>
        </label>
      )}
      {error && <div className="pin-msg err" style={{ textAlign: 'left' }}>{error}</div>}
      <div className="pend-actions" style={{ marginTop: 0 }}>
        <button onClick={onCancel}>Скасувати</button>
        <button className="primary" onClick={submit}>Записати дохід</button>
      </div>
    </div>
  );
}

function EditForm({ p, onDone, onCancel }: { p: Pending; onDone: () => void; onCancel: () => void }) {
  const [amount, setAmount] = useState(String(p.amount / 100).replace('.', ','));
  const [due, setDue] = useState(dueOf(p));
  const [note, setNote] = useState(p.note);
  const kop = parseUah(amount);

  async function save() {
    if (!kop) return;
    // Якщо змінили залишок — повну суму коригуємо так, щоб уже отримане не змінилось
    const paid = p.total - p.amount;
    await db.pending.update(p.id!, { amount: kop, total: kop + paid, dueDate: due || undefined, date: due || p.date, note: note.trim() });
    onDone();
  }

  return (
    <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
      <label className="field" style={{ margin: 0 }}><span className="lbl">Сума</span>
        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        <span className="faint">₴</span>
      </label>
      <label className="field" style={{ margin: 0 }}><span className="lbl">Очікую</span>
        <input type="date" value={due} onChange={(e) => setDue(e.target.value)} />
      </label>
      <label className="field" style={{ margin: 0 }}><span className="lbl">Коментар</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="pend-actions" style={{ marginTop: 0 }}>
        <button onClick={onCancel}>Скасувати</button>
        <button className="primary" onClick={save}>Зберегти</button>
      </div>
    </div>
  );
}
