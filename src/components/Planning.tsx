import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Goal, type Recurring, type TxType } from '../db';
import { evaluate } from '../calc';
import { addDays, money, monthName, monthRange, parseISO, plural, shortDate, toKop, todayISO } from '../format';
import { useLookups } from '../hooks';
import { firstDate } from '../recurring';
import { monthlyAverage } from '../stats';
import Sheet from './Sheet';

export type PlanningKind = 'budgets' | 'recurring' | 'goals' | 'templates' | 'start';

interface Props { kind: PlanningKind; onClose: () => void; toast: (m: string) => void }

export default function PlanningSheets({ kind, onClose, toast }: Props) {
  if (kind === 'budgets') return <BudgetsSheet onClose={onClose} toast={toast} />;
  if (kind === 'recurring') return <RecurringSheet onClose={onClose} toast={toast} />;
  if (kind === 'goals') return <GoalsSheet onClose={onClose} toast={toast} />;
  if (kind === 'templates') return <TemplatesSheet onClose={onClose} toast={toast} />;
  return <StartBalanceSheet onClose={onClose} toast={toast} />;
}

type SubProps = Omit<Props, 'kind'>;

const parseKop = (s: string) => {
  const v = evaluate(s);
  return v !== null && v > 0 ? toKop(v) : null;
};
const kopToInput = (k?: number) => (k ? String(k / 100).replace('.', ',') : '');

// ======================= Бюджети =======================

function BudgetsSheet({ onClose, toast }: SubProps) {
  const { categories } = useLookups();
  const now = new Date();
  const [from, to] = monthRange(now.getFullYear(), now.getMonth());
  const monthTx = useLiveQuery(() => db.transactions.where('date').between(from, to, true, true).toArray(), [from, to]) ?? [];
  const spent = new Map<number, number>();
  monthTx.filter((t) => t.type === 'expense').forEach((t) => spent.set(t.categoryId, (spent.get(t.categoryId) ?? 0) + t.amount));
  const cats = categories.filter((c) => c.type === 'expense' && !c.archived);
  const totalBudget = cats.reduce((s, c) => s + (c.budget ?? 0), 0);

  async function setBudget(id: number, value: string) {
    const kop = parseKop(value) ?? undefined;
    await db.categories.update(id, { budget: kop });
    toast(kop ? `Ліміт: ${money(kop)} на місяць` : 'Ліміт прибрано');
  }

  return (
    <Sheet title="Бюджети" onClose={onClose} full>
      <p className="muted" style={{ fontSize: 14, lineHeight: 1.5, marginTop: 0 }}>
        Вкажіть ліміт на місяць для потрібних категорій. Порожнє поле — без ліміту.
        Коли витрати наблизяться до ліміту (80%), додаток попередить.
      </p>
      {totalBudget > 0 && (
        <div className="card" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
          <span className="muted">Усі ліміти разом</span>
          <strong className="num">{money(totalBudget)}</strong>
        </div>
      )}
      <div className="list">
        {cats.map((c) => (
          <div key={c.id} className="row">
            <span className="row-ic" style={{ background: c.color + '2e' }}>{c.icon}</span>
            <span className="grow">
              <div>{c.name}</div>
              <div className="faint" style={{ fontSize: 12 }}>цього місяця {money(spent.get(c.id!) ?? 0)}</div>
            </span>
            <input
              className="budget-input num"
              inputMode="decimal"
              defaultValue={kopToInput(c.budget)}
              placeholder="—"
              onBlur={(e) => {
                if ((parseKop(e.target.value) ?? undefined) !== c.budget) setBudget(c.id!, e.target.value);
              }}
            />
            <span className="faint">₴</span>
          </div>
        ))}
      </div>
    </Sheet>
  );
}

// ======================= Регулярні платежі =======================

function describeRecurring(r: Recurring): string {
  const when = r.period === 'month'
    ? `щомісяця ${r.day}-го`
    : `щороку ${parseISO(r.nextDate).getDate()} ${monthName(parseISO(r.nextDate).getMonth()).toLowerCase()}`;
  return `${when} · наступний ${shortDate(r.nextDate)}`;
}

function RecurringSheet({ onClose, toast }: SubProps) {
  const { catById } = useLookups();
  const items = useLiveQuery(() => db.recurring.orderBy('nextDate').toArray(), []) ?? [];
  const [edit, setEdit] = useState<Partial<Recurring> | null>(null);
  const monthly = items
    .filter((r) => r.type === 'expense')
    .reduce((s, r) => s + (r.period === 'month' ? r.amount : r.amount / 12), 0);

  if (edit) return <RecurringEditor initial={edit} onClose={() => setEdit(null)} toast={toast} />;

  return (
    <Sheet title="Регулярні платежі" onClose={onClose} full right={<button className="link" onClick={() => setEdit({ type: 'expense', period: 'month', auto: false })}>+ Додати</button>}>
      {items.length === 0 ? (
        <div className="empty">
          <div className="big">🔁</div>
          Підписки (Adobe, iCloud, музика), зв'язок, оренда —<br />додайте їх, і додаток нагадає або запише сам.
        </div>
      ) : (
        <>
          {monthly > 0 && (
            <div className="card" style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 12 }}>
              <span className="muted">Регулярні витрати</span>
              <strong className="num">≈ {money(Math.round(monthly))} / міс</strong>
            </div>
          )}
          <div className="list">
            {items.map((r) => {
              const c = catById.get(r.categoryId);
              return (
                <button key={r.id} className="row" onClick={() => setEdit(r)}>
                  <span className="row-ic" style={{ background: (c?.color ?? '#64748b') + '2e' }}>{c?.icon}</span>
                  <span className="grow">
                    <div>{r.note || c?.name}</div>
                    <div className="faint" style={{ fontSize: 12 }}>
                      {describeRecurring(r)} · {r.auto ? 'записується сам' : 'нагадування'}
                    </div>
                  </span>
                  <span className={`num ${r.type === 'income' ? 'income' : ''}`} style={{ fontWeight: 700 }}>
                    {r.type === 'income' ? '+' : '−'}{money(r.amount)}
                  </span>
                </button>
              );
            })}
          </div>
        </>
      )}
    </Sheet>
  );
}

function RecurringEditor({ initial, onClose, toast }: { initial: Partial<Recurring>; onClose: () => void; toast: (m: string) => void }) {
  const { categories } = useLookups();
  const [type, setType] = useState<TxType>(initial.type ?? 'expense');
  const [amount, setAmount] = useState(kopToInput(initial.amount));
  const [categoryId, setCategoryId] = useState<number | undefined>(initial.categoryId);
  const [note, setNote] = useState(initial.note ?? '');
  const [period, setPeriod] = useState<Recurring['period']>(initial.period ?? 'month');
  const [day, setDay] = useState(String(initial.day ?? new Date().getDate()));
  const [month, setMonth] = useState(initial.nextDate ? parseISO(initial.nextDate).getMonth() : new Date().getMonth());
  const [auto, setAuto] = useState(initial.auto ?? false);
  const cats = categories.filter((c) => c.type === type && !c.archived);
  const catId = categoryId ?? cats[0]?.id;
  const kop = parseKop(amount);
  const dayNum = Math.min(31, Math.max(1, parseInt(day) || 1));

  async function save() {
    if (!kop || !catId) return;
    const scheduleChanged = initial.day !== dayNum || initial.period !== period ||
      (period === 'year' && initial.nextDate && parseISO(initial.nextDate).getMonth() !== month);
    const nextDate = initial.id && !scheduleChanged ? initial.nextDate! : firstDate(dayNum, period, month);
    const data = { type, amount: kop, categoryId: catId, note: note.trim(), period, day: dayNum, nextDate, auto };
    if (initial.id) await db.recurring.update(initial.id, data);
    else await db.recurring.add(data);
    toast(`Збережено · наступний платіж ${shortDate(nextDate)}`);
    onClose();
  }

  async function remove() {
    if (!confirm('Видалити регулярний платіж? Уже записані витрати залишаться.')) return;
    await db.recurring.delete(initial.id!);
    toast('Видалено');
    onClose();
  }

  return (
    <Sheet title={initial.id ? 'Регулярний платіж' : 'Новий регулярний платіж'} onClose={onClose} full>
      <div className="seg" style={{ marginBottom: 12 }}>
        <button className={type === 'expense' ? 'on' : ''} onClick={() => { setType('expense'); setCategoryId(undefined); }}>Витрата</button>
        <button className={type === 'income' ? 'on' : ''} onClick={() => { setType('income'); setCategoryId(undefined); }}>Дохід</button>
      </div>
      <label className="field"><span className="lbl">Назва</span>
        <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Напр. Adobe, iCloud, оренда" />
      </label>
      <label className="field"><span className="lbl">Сума</span>
        <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0" />
        <span className="faint">₴</span>
      </label>
      <label className="field"><span className="lbl">Категорія</span>
        <select value={catId} onChange={(e) => setCategoryId(Number(e.target.value))}>
          {cats.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
        </select>
      </label>
      <div className="seg" style={{ margin: '12px 0 8px' }}>
        <button className={period === 'month' ? 'on' : ''} onClick={() => setPeriod('month')}>Щомісяця</button>
        <button className={period === 'year' ? 'on' : ''} onClick={() => setPeriod('year')}>Щороку</button>
      </div>
      <div className="field">
        <span className="lbl">День</span>
        <input type="number" inputMode="numeric" min={1} max={31} value={day} onChange={(e) => setDay(e.target.value)} style={{ maxWidth: 60 }} />
        {period === 'year' && (
          <select value={month} onChange={(e) => setMonth(Number(e.target.value))}>
            {Array.from({ length: 12 }, (_, i) => <option key={i} value={i}>{monthName(i)}</option>)}
          </select>
        )}
      </div>
      <button className={`toggle-chip ${auto ? 'on' : ''}`} style={{ marginTop: 12 }} onClick={() => setAuto(!auto)}>
        {auto ? '⚡ Записувати автоматично' : '🔔 Лише нагадувати'}
      </button>
      <div className="faint" style={{ fontSize: 12, margin: '6px 4px 0', lineHeight: 1.4 }}>
        {auto
          ? 'У день платежу запис з’явиться сам (навіть якщо додаток був закритий — при наступному відкритті).'
          : 'За 3 дні до платежу на головній з’явиться нагадування з кнопкою «Записати».'}
      </div>
      <button className="btn primary" style={{ marginTop: 18, opacity: kop && catId ? 1 : 0.5 }} onClick={save}>Зберегти</button>
      {initial.id && <button className="btn danger" onClick={remove}>Видалити</button>}
      <button className="btn" onClick={onClose}>Назад</button>
    </Sheet>
  );
}

// ======================= Цілі =======================

const GOAL_ICONS = ['🎯', '📷', '🎥', '💻', '🚗', '✈️', '🏠', '💍', '🛡️', '🎓', '📱', '🏖️'];

/** Прогноз досягнення цілі */
export function goalForecast(g: Goal, avgMonthlyBalance: number | null): string {
  const left = g.target - g.saved;
  if (left <= 0) return '🎉 Ціль досягнуто!';
  if (g.deadline) {
    const months = Math.max(1,
      (parseISO(g.deadline).getFullYear() - new Date().getFullYear()) * 12 + parseISO(g.deadline).getMonth() - new Date().getMonth());
    return `Щоб встигнути до ${shortDate(g.deadline)}: відкладайте ≈ ${money(Math.ceil(left / months / 100) * 100)} / міс`;
  }
  if (avgMonthlyBalance && avgMonthlyBalance > 0) {
    const months = Math.ceil(left / avgMonthlyBalance);
    return `Якщо відкладати весь середній залишок (${money(Math.round(avgMonthlyBalance))}/міс) — ≈ ${plural(months, 'місяць', 'місяці', 'місяців')}`;
  }
  return `Залишилось ${money(left)}`;
}

function GoalsSheet({ onClose, toast }: SubProps) {
  const goals = useLiveQuery(() => db.goals.orderBy('createdAt').toArray(), []) ?? [];
  const all = useLiveQuery(() => db.transactions.toArray(), []) ?? [];
  const avg = monthlyAverage(all, 6);
  const avgBalance = avg ? avg.income - avg.expense : null;
  const [edit, setEdit] = useState<Partial<Goal> | null>(null);
  const [adding, setAdding] = useState<number | null>(null);
  const [value, setValue] = useState('');

  if (edit) return <GoalEditor initial={edit} onClose={() => setEdit(null)} toast={toast} />;

  async function addMoney(g: Goal, sign: 1 | -1) {
    const kop = parseKop(value);
    if (!kop) return;
    const saved = Math.max(0, g.saved + sign * kop);
    await db.goals.update(g.id!, { saved });
    toast(sign > 0 ? `Відкладено ${money(kop)} на «${g.name}»` : `Взято ${money(kop)} з «${g.name}»`);
    setAdding(null);
    setValue('');
    if (saved >= g.target && g.saved < g.target) setTimeout(() => toast(`🎉 Ціль «${g.name}» досягнуто!`), 2300);
  }

  return (
    <Sheet title="Цілі накопичення" onClose={onClose} full right={<button className="link" onClick={() => setEdit({ icon: '🎯' })}>+ Додати</button>}>
      {goals.length === 0 ? (
        <div className="empty">
          <div className="big">🎯</div>
          Наприклад: «Новий об’єктив — 60 000 ₴».<br />Додаток покаже прогрес і коли ви накопичите.
        </div>
      ) : (
        <div className="list">
          {goals.map((g) => {
            const pct = Math.min(100, (g.saved / g.target) * 100);
            return (
              <div key={g.id} className="pend-item">
                <div className="pend-top">
                  <strong>{g.icon} {g.name}</strong>
                  <button className="link" style={{ fontSize: 14 }} onClick={() => setEdit(g)}>Змінити</button>
                </div>
                <div className="num" style={{ marginTop: 4 }}>
                  <strong>{money(g.saved)}</strong> <span className="faint">з {money(g.target)} · {Math.floor(pct)}%</span>
                </div>
                <div className="pend-progress" style={{ height: 8, borderRadius: 4 }}><i style={{ width: `${pct}%`, background: 'var(--accent)' }} /></div>
                <div className="pend-sub" style={{ marginTop: 6 }}>{goalForecast(g, avgBalance)}</div>
                {adding === g.id ? (
                  <div style={{ marginTop: 10 }}>
                    <label className="field"><span className="lbl">Сума</span>
                      <input inputMode="decimal" autoFocus value={value} onChange={(e) => setValue(e.target.value)} placeholder="0" />
                    </label>
                    <div className="pend-actions">
                      <button onClick={() => { setAdding(null); setValue(''); }}>Скасувати</button>
                      <button onClick={() => addMoney(g, -1)}>− Взяти</button>
                      <button className="primary" onClick={() => addMoney(g, 1)}>+ Відкласти</button>
                    </div>
                  </div>
                ) : (
                  <div className="pend-actions">
                    <button className="primary" onClick={() => { setAdding(g.id!); setValue(''); }}>+ Відкласти гроші</button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
      <div className="faint" style={{ fontSize: 12, margin: '12px 4px 0', lineHeight: 1.5 }}>
        «Відкласти» лише позначає, скільки з ваших грошей призначено на ціль. Це не витрата, тому баланс і статистика не змінюються.
      </div>
    </Sheet>
  );
}

function GoalEditor({ initial, onClose, toast }: { initial: Partial<Goal>; onClose: () => void; toast: (m: string) => void }) {
  const [name, setName] = useState(initial.name ?? '');
  const [icon, setIcon] = useState(initial.icon ?? '🎯');
  const [target, setTarget] = useState(kopToInput(initial.target));
  const [saved, setSaved] = useState(kopToInput(initial.saved));
  const [deadline, setDeadline] = useState(initial.deadline ?? '');
  const t = parseKop(target);

  async function save() {
    if (!name.trim() || !t) return;
    const data = { name: name.trim(), icon, target: t, saved: parseKop(saved) ?? 0, deadline: deadline || undefined };
    if (initial.id) await db.goals.update(initial.id, data);
    else await db.goals.add({ ...data, createdAt: Date.now() });
    toast('Ціль збережено');
    onClose();
  }

  async function remove() {
    if (!confirm('Видалити ціль?')) return;
    await db.goals.delete(initial.id!);
    onClose();
  }

  return (
    <Sheet title={initial.id ? 'Ціль' : 'Нова ціль'} onClose={onClose} full>
      <div className="emoji-grid" style={{ gridTemplateColumns: 'repeat(6, 1fr)', marginBottom: 12 }}>
        {GOAL_ICONS.map((e) => <button key={e} className={icon === e ? 'on' : ''} onClick={() => setIcon(e)}>{e}</button>)}
      </div>
      <label className="field"><span className="lbl">Назва</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Напр. Новий об’єктив" />
      </label>
      <label className="field"><span className="lbl">Потрібно</span>
        <input inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} placeholder="Напр. 60к" />
        <span className="faint">₴</span>
      </label>
      <label className="field"><span className="lbl">Вже є</span>
        <input inputMode="decimal" value={saved} onChange={(e) => setSaved(e.target.value)} placeholder="0" />
        <span className="faint">₴</span>
      </label>
      <label className="field"><span className="lbl">До дати</span>
        <input type="date" value={deadline} min={addDays(todayISO(), 1)} onChange={(e) => setDeadline(e.target.value)} />
      </label>
      <button className="btn primary" style={{ marginTop: 18, opacity: name.trim() && t ? 1 : 0.5 }} onClick={save}>Зберегти</button>
      {initial.id && <button className="btn danger" onClick={remove}>Видалити</button>}
      <button className="btn" onClick={onClose}>Назад</button>
    </Sheet>
  );
}

// ======================= Шаблони =======================

function TemplatesSheet({ onClose, toast }: SubProps) {
  const { catById } = useLookups();
  const items = useLiveQuery(() => db.templates.orderBy('createdAt').toArray(), []) ?? [];
  return (
    <Sheet title="Шаблони" onClose={onClose} full>
      <p className="muted" style={{ fontSize: 14, lineHeight: 1.5, marginTop: 0 }}>
        Шаблон — це запис, який додається одним натисканням (наприклад, «Паніні 95 ₴»).
        Щоб створити: «+» → заповніть суму й категорію → натисніть «☆ Шаблон» → «Зберегти».
        Шаблони з’являються вгорі вікна додавання.
      </p>
      {items.length === 0 ? (
        <div className="empty"><div className="big">⭐</div>Шаблонів ще немає.</div>
      ) : (
        <div className="list">
          {items.map((t) => {
            const c = catById.get(t.categoryId);
            return (
              <div key={t.id} className="row">
                <span className="row-ic" style={{ background: (c?.color ?? '#64748b') + '2e' }}>{c?.icon}</span>
                <span className="grow">
                  <div>{t.note || t.clientName || c?.name}</div>
                  <div className="faint" style={{ fontSize: 12 }}>{c?.name}</div>
                </span>
                <span className="num" style={{ fontWeight: 700 }}>{money(t.amount)}</span>
                <button className="link danger" onClick={async () => { await db.templates.delete(t.id!); toast('Шаблон видалено'); }}>✕</button>
              </div>
            );
          })}
        </div>
      )}
    </Sheet>
  );
}

// ======================= Початковий залишок =======================

function StartBalanceSheet({ onClose, toast }: SubProps) {
  const current = useLiveQuery(() => db.settings.get('startBalance'), []);
  const [value, setValue] = useState<string | null>(null);
  const shown = value ?? (typeof current?.value === 'number' ? kopToInput(current.value) : '');

  async function save() {
    const v = evaluate(shown);
    await db.settings.put({ key: 'startBalance', value: v ? toKop(v) : 0 });
    toast('Початковий залишок збережено');
    onClose();
  }

  return (
    <Sheet title="Початковий залишок" onClose={onClose}>
      <p className="muted" style={{ fontSize: 14, lineHeight: 1.5, marginTop: 0 }}>
        Скільки грошей у вас було до початку обліку (готівка + картки). Без цього «Загальний баланс»
        показує лише різницю між записаними доходами й витратами, і «подушка безпеки» буде неточною.
      </p>
      <label className="field"><span className="lbl">Сума</span>
        <input inputMode="decimal" value={shown} onChange={(e) => setValue(e.target.value)} placeholder="0" autoFocus />
        <span className="faint">₴</span>
      </label>
      <button className="btn primary" style={{ marginTop: 16 }} onClick={save}>Зберегти</button>
    </Sheet>
  );
}
