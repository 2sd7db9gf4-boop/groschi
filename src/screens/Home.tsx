import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Transaction, type TxType } from '../db';
import { capitalTotal } from '../accounts';
import { money, monthName, monthRange, plural, shortDate, todayISO } from '../format';
import { sortTx } from '../components/TxList';
import { useLookups } from '../hooks';
import { IconLeft, IconRight, IconSettings } from '../components/Icons';
import { CurrencySwitch, Money, useCurrency } from '../components/Money';
import { Budgets, Goals, Reminders } from '../components/HomePlan';
import type { PlanningKind } from '../components/Planning';

interface Props {
  onOpen: (t: Transaction) => void;
  /** Відкрити повну історію доходів або витрат */
  onShowAll: (type: TxType) => void;
  onPending: () => void;
  onPlan: (k: PlanningKind) => void;
  onCapital: () => void;
  onSettings: () => void;
  toast: (m: string) => void;
}

export default function Home({ onOpen, onShowAll, onPending, onPlan, onCapital, onSettings, toast }: Props) {
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const isCurrent = ym.y === now.getFullYear() && ym.m === now.getMonth();

  const shift = (d: number) => {
    const date = new Date(ym.y, ym.m + d, 1);
    setYm({ y: date.getFullYear(), m: date.getMonth() });
  };

  const [from, to] = monthRange(ym.y, ym.m);
  const monthTx = useLiveQuery(() => db.transactions.where('date').between(from, to, true, true).toArray(), [from, to]);

  const sum = (list: Transaction[] | undefined, type: 'income' | 'expense') =>
    (list ?? []).filter((t) => t.type === type).reduce((s, t) => s + t.amount, 0);

  const inc = sum(monthTx, 'income');
  const exp = sum(monthTx, 'expense');
  // «Скільки грошей зараз» — з вкладки «Капітал» (окремі рахунки), а не з історії
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? [];
  const { rates } = useCurrency();
  const capital = capitalTotal(accounts, rates);
  const sorted = sortTx(monthTx ?? []);

  const pendingList = useLiveQuery(() => db.pending.toArray(), []) ?? [];
  const pendingSum = pendingList.reduce((s, p) => s + p.amount, 0);
  const overdue = pendingList.filter((p) => p.dueDate && p.dueDate < todayISO()).length;

  return (
    <>
      <div className="home-head">
        <h1 className="screen-title">Гроші</h1>
        <div className="head-actions">
          <CurrencySwitch compact />
          <button className="gear-btn" onClick={onSettings} aria-label="Налаштування"><IconSettings /></button>
        </div>
      </div>

      <div className="hero">
        <div className="month-switch">
          <button onClick={() => shift(-1)} aria-label="Попередній місяць"><IconLeft /></button>
          <span className="label">{monthName(ym.m)} {ym.y}</span>
          <button onClick={() => shift(1)} disabled={isCurrent} aria-label="Наступний місяць"><IconRight /></button>
        </div>
        <div className="hero-caption">Прибуток за місяць (доходи)</div>
        <div className="hero-balance num"><Money kop={inc} /></div>
        <div className="hero-lines">
          <div><span>Витрати</span><b className="num"><Money kop={exp} /></b></div>
          <div><span>Залишок</span><b className="num"><Money kop={inc - exp} /></b></div>
        </div>
      </div>

      <button className="card total-line" onClick={onCapital}>
        <span className="muted">💼 Капітал — зараз у мене</span>
        <strong className="num">{money(capital.total)} <span className="faint">›</span></strong>
      </button>

      {pendingList.length > 0 && (
        <button className="card pending-card" onClick={onPending}>
          <span style={{ fontSize: 24 }}>⏳</span>
          <span className="grow" style={{ flex: 1 }}>
            <div>Очікую оплати</div>
            <div className="faint" style={{ fontSize: 13 }}>
              {plural(pendingList.length, 'оплата', 'оплати', 'оплат')}
              {overdue > 0 && <span style={{ color: '#fbbf24' }}> · {overdue} прострочено</span>}
            </div>
          </span>
          <strong className="num" style={{ color: '#fbbf24' }}>{money(pendingSum)}</strong>
          <span className="faint">›</span>
        </button>
      )}

      {isCurrent && <Reminders toast={toast} />}
      <Budgets monthTx={monthTx ?? []} isCurrentMonth={isCurrent} onOpen={onPlan} />
      {isCurrent && <Goals onOpen={onPlan} />}

      {monthTx && monthTx.length === 0 ? (
        <div className="empty">
          <div className="big">🪙</div>
          За цей місяць записів ще немає.<br />Натисніть синю кнопку «+» внизу, щоб додати перший.
        </div>
      ) : (
        <div className="type-cols">
          <TypeColumn title="Доходи" type="income" items={sorted.filter((t) => t.type === 'income')} total={inc} onOpen={onOpen} onMore={() => onShowAll('income')} />
          <TypeColumn title="Витрати" type="expense" items={sorted.filter((t) => t.type === 'expense')} total={exp} onOpen={onOpen} onMore={() => onShowAll('expense')} />
        </div>
      )}
    </>
  );
}

/** Колонка «Доходи» або «Витрати»: останні 5 записів місяця + «Детальніше» */
function TypeColumn({ title, type, items, total, onOpen, onMore }: {
  title: string;
  type: TxType;
  items: Transaction[];
  total: number;
  onOpen: (t: Transaction) => void;
  onMore: () => void;
}) {
  const { catById, clientById } = useLookups();
  const cls = type === 'income' ? 'num income' : 'num';
  return (
    <div className="card type-col">
      <div className="type-col-head">
        <span>{title}</span>
        <b className={cls}>{money(total)}</b>
      </div>
      {items.length === 0 ? (
        <div className="faint" style={{ fontSize: 13, padding: '10px 4px' }}>Немає записів</div>
      ) : (
        items.slice(0, 5).map((t) => {
          const cat = catById.get(t.categoryId);
          const name = (t.clientId ? clientById.get(t.clientId)?.name : undefined) || t.note || cat?.name || '—';
          return (
            <button key={t.id} className="type-col-row" onClick={() => onOpen(t)}>
              <span className="tcr-top"><span className="tcr-ic">{cat?.icon}</span><span className="tcr-name">{name}</span></span>
              <span className="tcr-bottom">
                <span className="faint">{shortDate(t.date)}</span>
                <b className={cls}>{type === 'income' ? '+' : '−'}{money(t.amount)}</b>
              </span>
            </button>
          );
        })
      )}
      <button className="type-col-more" onClick={onMore}>Детальніше ›</button>
    </div>
  );
}
