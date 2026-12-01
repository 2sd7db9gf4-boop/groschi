import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getStartBalance, type Transaction } from '../db';
import { money, monthName, monthRange, plural, todayISO } from '../format';
import TxList, { sortTx } from '../components/TxList';
import { IconLeft, IconRight } from '../components/Icons';
import { CurrencySwitch, Money } from '../components/Money';
import { Budgets, Goals, Reminders } from '../components/HomePlan';
import type { PlanningKind } from '../components/Planning';

interface Props {
  onOpen: (t: Transaction) => void;
  onShowAll: () => void;
  onPending: () => void;
  onPlan: (k: PlanningKind) => void;
  toast: (m: string) => void;
}

export default function Home({ onOpen, onShowAll, onPending, onPlan, toast }: Props) {
  const now = new Date();
  const [ym, setYm] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const isCurrent = ym.y === now.getFullYear() && ym.m === now.getMonth();

  const shift = (d: number) => {
    const date = new Date(ym.y, ym.m + d, 1);
    setYm({ y: date.getFullYear(), m: date.getMonth() });
  };

  const [from, to] = monthRange(ym.y, ym.m);
  const monthTx = useLiveQuery(() => db.transactions.where('date').between(from, to, true, true).toArray(), [from, to]);
  const all = useLiveQuery(() => db.transactions.toArray(), []);

  const sum = (list: Transaction[] | undefined, type: 'income' | 'expense') =>
    (list ?? []).filter((t) => t.type === type).reduce((s, t) => s + t.amount, 0);

  const inc = sum(monthTx, 'income');
  const exp = sum(monthTx, 'expense');
  const start = useLiveQuery(() => getStartBalance(), []) ?? 0;
  const totalBalance = start + sum(all, 'income') - sum(all, 'expense');
  const recent = sortTx(monthTx ?? []).slice(0, 15);

  const pendingList = useLiveQuery(() => db.pending.toArray(), []) ?? [];
  const pendingSum = pendingList.reduce((s, p) => s + p.amount, 0);
  const overdue = pendingList.filter((p) => p.dueDate && p.dueDate < todayISO()).length;

  return (
    <>
      <div className="home-head">
        <h1 className="screen-title">Гроші</h1>
        <CurrencySwitch compact />
      </div>

      <div className="hero">
        <div className="month-switch">
          <button onClick={() => shift(-1)} aria-label="Попередній місяць"><IconLeft /></button>
          <span className="label">{monthName(ym.m)} {ym.y}</span>
          <button onClick={() => shift(1)} disabled={isCurrent} aria-label="Наступний місяць"><IconRight /></button>
        </div>
        <div className="hero-caption">Залишок за місяць</div>
        <div className="hero-balance num"><Money kop={inc - exp} /></div>
        <div className="hero-row">
          <div className="hero-pill">
            <div className="k">Доходи</div>
            <div className="v num"><Money kop={inc} /></div>
          </div>
          <div className="hero-pill">
            <div className="k">Витрати</div>
            <div className="v num"><Money kop={exp} /></div>
          </div>
        </div>
      </div>

      <div className="card total-line">
        <span className="muted">Загальний баланс</span>
        <strong className="num"><Money kop={totalBalance} /></strong>
      </div>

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

      {monthTx && monthTx.length > 0 && <div className="section-title">Записи</div>}
      {monthTx && monthTx.length === 0 ? (
        <div className="empty">
          <div className="big">🪙</div>
          За цей місяць записів ще немає.<br />Натисніть синю кнопку «+» внизу, щоб додати перший.
        </div>
      ) : (
        <>
          <TxList items={recent} onOpen={onOpen} />
          {(monthTx?.length ?? 0) > recent.length && (
            <button className="btn" onClick={onShowAll}>Усі записи за місяць</button>
          )}
        </>
      )}
    </>
  );
}
