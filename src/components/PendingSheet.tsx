import { useEffect, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Pending } from '../db';
import { evaluate } from '../calc';
import { addDays, money, parseISO, plural, shortDate, toKop, todayISO, uah } from '../format';
import { useLookups } from '../hooks';
import { Money } from './Money';

interface Props {
  onClose: () => void;
  onAdd: () => void;
  toast: (m: string) => void;
}

/** Список «Очікую оплати»: хто ще винен і скільки */
export default function PendingSheet({ onClose, onAdd, toast }: Props) {
  const { catById, clientById } = useLookups();
  const items = useLiveQuery(() => db.pending.toArray(), []) ?? [];
  const [open, setOpen] = useState<{ id: number; mode: 'partial' | 'edit' } | null>(null);

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, []);

  const today = todayISO();
  const sorted = [...items].sort((a, b) => {
    const da = a.dueDate ?? '9999', dbb = b.dueDate ?? '9999';
    return da < dbb ? -1 : da > dbb ? 1 : a.date < b.date ? -1 : 1;
  });
  const total = items.reduce((s, p) => s + p.amount, 0);

  /** Записує отримані гроші як дохід (сьогоднішньою датою) і зменшує борг */
  async function receive(p: Pending, kop: number) {
    await db.transaction('rw', db.transactions, db.pending, async () => {
      await db.transactions.add({
        type: 'income',
        amount: kop,
        date: today,
        categoryId: p.categoryId,
        clientId: p.clientId,
        note: [p.note, kop < p.amount ? 'часткова оплата' : ''].filter(Boolean).join(' · '),
        createdAt: Date.now(),
      });
      if (kop >= p.amount) await db.pending.delete(p.id!);
      else await db.pending.update(p.id!, { amount: p.amount - kop });
    });
    toast(kop >= p.amount ? `Отримано ${money(kop)} — записано в доходи` : `Частково: ${money(kop)}, лишилось ${money(p.amount - kop)}`);
    setOpen(null);
  }

  async function remove(p: Pending) {
    if (!confirm('Видалити цю очікувану оплату? (Наприклад, якщо клієнт так і не заплатив.)')) return;
    await db.pending.delete(p.id!);
    toast('Видалено');
  }

  return (
    <>
      <div className="overlay" onClick={onClose} />
      <div className="sheet sheet-full">
        <div className="sheet-grip" />
        <div className="sheet-head">
          <button className="link" onClick={onClose}>Закрити</button>
          <div className="title">Очікую оплати</div>
          <button className="link" onClick={onAdd}>+ Додати</button>
        </div>
        <div className="sheet-scroll" style={{ paddingBottom: 24 }}>
          <div className="card stat-summary">
            <div className="faint" style={{ fontSize: 14 }}>Вам винні</div>
            <div className="stat-big num" style={{ color: '#fbbf24' }}><Money kop={total} /></div>
            <div className="faint" style={{ fontSize: 13 }}>{plural(items.length, 'оплата', 'оплати', 'оплат')}</div>
          </div>

          {sorted.length === 0 ? (
            <div className="empty">
              <div className="big">✅</div>
              Усі розрахувалися!<br />
              Щоб додати: «+» → Дохід → «Ще не оплачено?»
            </div>
          ) : (
            <div className="list" style={{ marginTop: 16 }}>
              {sorted.map((p) => {
                const cat = catById.get(p.categoryId);
                const client = p.clientId ? clientById.get(p.clientId)?.name : undefined;
                const overdueDays = p.dueDate && p.dueDate < today
                  ? Math.round((parseISO(today).getTime() - parseISO(p.dueDate).getTime()) / 86400000)
                  : 0;
                const mode = open && open.id === p.id ? open.mode : null;
                const isOpen = mode !== null;
                return (
                  <div key={p.id} className="pend-item">
                    <div className="pend-top">
                      <strong style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {cat?.icon} {client || p.note || cat?.name}
                      </strong>
                      <span className="num" style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{money(p.amount)}</span>
                    </div>
                    <div className={`pend-sub ${overdueDays ? 'overdue' : ''}`}>
                      Робота {shortDate(p.date)}
                      {p.dueDate && (overdueDays
                        ? ` · ⚠️ прострочено на ${plural(overdueDays, 'день', 'дні', 'днів')}`
                        : ` · заплатять до ${shortDate(p.dueDate)}`)}
                      {p.total > p.amount && ` · сплачено ${money(p.total - p.amount)} з ${money(p.total)}`}
                    </div>
                    {client && p.note && <div className="pend-sub">{p.note}</div>}
                    {p.total > p.amount && (
                      <div className="pend-progress"><i style={{ width: `${((p.total - p.amount) / p.total) * 100}%` }} /></div>
                    )}

                    {mode === 'partial' && (
                      <PartialForm max={p.amount} onCancel={() => setOpen(null)} onSubmit={(kop) => receive(p, kop)} />
                    )}
                    {mode === 'edit' && (
                      <EditForm p={p} onDone={() => { setOpen(null); toast('Збережено'); }} onCancel={() => setOpen(null)} />
                    )}

                    {!isOpen && (
                      <div className="pend-actions">
                        <button className="primary" onClick={() => receive(p, p.amount)}>✓ Отримано</button>
                        <button onClick={() => setOpen({ id: p.id!, mode: 'partial' })}>Частково</button>
                        <button style={{ flex: 'none', width: 44 }} onClick={() => setOpen({ id: p.id!, mode: 'edit' })} aria-label="Змінити">✎</button>
                        <button style={{ flex: 'none', width: 44, color: 'var(--danger)' }} onClick={() => remove(p)} aria-label="Видалити">✕</button>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </>
  );
}

function PartialForm({ max, onSubmit, onCancel }: { max: number; onSubmit: (kop: number) => void; onCancel: () => void }) {
  const [v, setV] = useState('');
  const value = evaluate(v);
  const kop = value !== null ? toKop(value) : 0;
  const ok = kop > 0 && kop <= max;
  return (
    <div style={{ marginTop: 10 }}>
      <label className="field">
        <span className="lbl">Отримано</span>
        <input inputMode="decimal" autoFocus value={v} onChange={(e) => setV(e.target.value)} placeholder={`до ${uah(max)}`} />
      </label>
      {kop > max && <div className="pin-msg err">Більше, ніж винні ({uah(max)})</div>}
      <div className="pend-actions">
        <button onClick={onCancel}>Скасувати</button>
        <button className="primary" style={{ opacity: ok ? 1 : 0.5 }} disabled={!ok} onClick={() => onSubmit(kop)}>Записати</button>
      </div>
    </div>
  );
}

function EditForm({ p, onDone, onCancel }: { p: Pending; onDone: () => void; onCancel: () => void }) {
  const [amount, setAmount] = useState(String(p.amount / 100).replace('.', ','));
  const [due, setDue] = useState(p.dueDate ?? '');
  const [note, setNote] = useState(p.note);
  const value = evaluate(amount);

  async function save() {
    if (value === null || value <= 0) return;
    const kop = toKop(value);
    // Якщо змінили залишок — повну суму коригуємо так, щоб уже сплачене не змінилось
    const paid = p.total - p.amount;
    await db.pending.update(p.id!, { amount: kop, total: kop + paid, dueDate: due || undefined, note: note.trim() });
    onDone();
  }

  return (
    <div style={{ marginTop: 10 }}>
      <label className="field"><span className="lbl">Винні</span>
        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
      </label>
      <label className="field"><span className="lbl">До дати</span>
        <input type="date" value={due} min={addDays(p.date, 0)} onChange={(e) => setDue(e.target.value)} />
      </label>
      <label className="field"><span className="lbl">Коментар</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} />
      </label>
      <div className="pend-actions">
        <button onClick={onCancel}>Скасувати</button>
        <button className="primary" onClick={save}>Зберегти</button>
      </div>
    </div>
  );
}
