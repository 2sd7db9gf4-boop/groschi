import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Transaction } from '../db';
import { money, monthName, monthRange } from '../format';
import TxList, { sortTx } from '../components/TxList';
import { IconLeft, IconRight } from '../components/Icons';

interface Props {
  onOpen: (t: Transaction) => void;
  onShowAll: () => void;
}

export default function Home({ onOpen, onShowAll }: Props) {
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
  const totalBalance = sum(all, 'income') - sum(all, 'expense');
  const recent = sortTx(monthTx ?? []).slice(0, 15);

  return (
    <>
      <h1 className="screen-title">Гроші</h1>

      <div className="hero">
        <div className="month-switch">
          <button onClick={() => shift(-1)} aria-label="Попередній місяць"><IconLeft /></button>
          <span className="label">{monthName(ym.m)} {ym.y}</span>
          <button onClick={() => shift(1)} disabled={isCurrent} aria-label="Наступний місяць"><IconRight /></button>
        </div>
        <div className="hero-caption">Залишок за місяць</div>
        <div className="hero-balance num">{money(inc - exp)}</div>
        <div className="hero-row">
          <div className="hero-pill">
            <div className="k">Доходи</div>
            <div className="v num">{money(inc)}</div>
          </div>
          <div className="hero-pill">
            <div className="k">Витрати</div>
            <div className="v num">{money(exp)}</div>
          </div>
        </div>
      </div>

      <div className="card total-line">
        <span className="muted">Загальний баланс</span>
        <strong className="num">{money(totalBalance)}</strong>
      </div>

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
