import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Transaction } from '../db';
import { money, parseISO, plural, shortDate, todayISO } from '../format';
import { useLookups } from '../hooks';
import { payRecurring, remindUntil, skipRecurring } from '../recurring';
import type { PlanningKind } from './Planning';

/** Нагадування про регулярні платежі (прострочені + найближчі 3 дні) */
export function Reminders({ toast }: { toast: (m: string) => void }) {
  const { catById } = useLookups();
  const items = useLiveQuery(() => db.recurring.where('nextDate').belowOrEqual(remindUntil()).toArray(), []) ?? [];
  const list = items.filter((r) => !r.auto);
  if (!list.length) return null;
  const today = todayISO();

  return (
    <>
      <div className="section-title">Нагадування</div>
      <div className="list">
        {list.map((r) => {
          const c = catById.get(r.categoryId);
          const days = Math.round((parseISO(r.nextDate).getTime() - parseISO(today).getTime()) / 86400000);
          const when = days < 0 ? `прострочено на ${plural(-days, 'день', 'дні', 'днів')}` : days === 0 ? 'сьогодні' : days === 1 ? 'завтра' : `через ${days} дні`;
          return (
            <div key={r.id} className="pend-item">
              <div className="pend-top">
                <strong>{c?.icon} {r.note || c?.name}</strong>
                <span className="num" style={{ fontWeight: 700 }}>{money(r.amount)}</span>
              </div>
              <div className={`pend-sub ${days < 0 ? 'overdue' : ''}`}>🔔 {when} · {shortDate(r.nextDate)}</div>
              <div className="pend-actions">
                <button className="primary" onClick={async () => { await payRecurring(r); toast(`Записано: ${r.note || c?.name} ${money(r.amount)}`); }}>
                  ✓ Записати
                </button>
                <button onClick={async () => { await skipRecurring(r); toast('Пропущено до наступного разу'); }}>Пропустити</button>
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

/** Ліміти на категорії: скільки витрачено цього місяця */
export function Budgets({ monthTx, isCurrentMonth, onOpen }: { monthTx: Transaction[]; isCurrentMonth: boolean; onOpen: (k: PlanningKind) => void }) {
  const { categories } = useLookups();
  const withBudget = categories.filter((c) => c.type === 'expense' && c.budget && !c.archived);
  if (!withBudget.length) return null;

  const spent = new Map<number, number>();
  monthTx.filter((t) => t.type === 'expense').forEach((t) => spent.set(t.categoryId, (spent.get(t.categoryId) ?? 0) + t.amount));

  // Для поточного місяця: яка частина місяця минула — щоб порівняти «темп» витрат
  const now = new Date();
  const monthShare = isCurrentMonth ? now.getDate() / new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() : 1;

  const rows = withBudget
    .map((c) => ({ c, s: spent.get(c.id!) ?? 0, pct: ((spent.get(c.id!) ?? 0) / c.budget!) * 100 }))
    .sort((a, b) => b.pct - a.pct);

  return (
    <>
      <div className="section-title" style={{ display: 'flex', justifyContent: 'space-between' }}>
        <span>Бюджети</span>
        <button className="link" style={{ fontSize: 13, padding: 0, textTransform: 'none', letterSpacing: 0 }} onClick={() => onOpen('budgets')}>Змінити</button>
      </div>
      <div className="card" style={{ padding: '6px 16px' }}>
        {rows.map(({ c, s, pct }) => {
          const state = pct > 100 ? 'over' : pct >= 80 ? 'warn' : '';
          const left = c.budget! - s;
          return (
            <div key={c.id} className="budget-row">
              <div className="budget-top">
                <span>{c.icon} {c.name}</span>
                <span className="num">{money(s)} <span className="faint">/ {money(c.budget!)}</span></span>
              </div>
              <div className="budget-bar">
                <i className={state} style={{ width: `${Math.min(100, pct)}%` }} />
                {isCurrentMonth && <b style={{ left: `${monthShare * 100}%` }} title="сьогодні" />}
              </div>
              <div className={`budget-note ${state}`}>
                {pct > 100 ? `⛔ Перевищено на ${money(-left)}` : pct >= 80 ? `⚠️ Лишилось ${money(left)}` : `Лишилось ${money(left)}`}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}

/** Цілі накопичення — коротко */
export function Goals({ onOpen }: { onOpen: (k: PlanningKind) => void }) {
  const goals = useLiveQuery(() => db.goals.orderBy('createdAt').toArray(), []) ?? [];
  if (!goals.length) return null;
  return (
    <>
      <div className="section-title">Цілі</div>
      <div className="goal-scroll">
        {goals.map((g) => {
          const pct = Math.min(100, (g.saved / g.target) * 100);
          return (
            <button key={g.id} className="card goal-card" onClick={() => onOpen('goals')}>
              <div style={{ fontSize: 24 }}>{g.icon}</div>
              <div className="goal-name">{g.name}</div>
              <div className="num" style={{ fontSize: 13 }}><strong>{money(g.saved)}</strong> <span className="faint">/ {money(g.target)}</span></div>
              <div className="pend-progress" style={{ height: 6 }}><i style={{ width: `${pct}%`, background: 'var(--accent)' }} /></div>
            </button>
          );
        })}
      </div>
    </>
  );
}
