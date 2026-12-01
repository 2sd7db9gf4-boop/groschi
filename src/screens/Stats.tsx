import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Transaction, type TxType } from '../db';
import { capitalTotal } from '../accounts';
import { addDays, money, plural, todayISO } from '../format';
import { useLookups } from '../hooks';
import {
  buckets, groupSum, inRange, monthlyAverage, pctChange, periodRange, prevLabel, previousRange, rangeLabel, totals,
  type PeriodKind, type Range,
} from '../stats';
import Donut, { type Slice } from '../components/Donut';
import BarChart from '../components/BarChart';
import { IconLeft, IconRight } from '../components/Icons';
import { Money, useCurrency } from '../components/Money';

const KINDS: { id: PeriodKind; label: string }[] = [
  { id: 'week', label: 'Тиждень' },
  { id: 'month', label: 'Місяць' },
  { id: 'year', label: 'Рік' },
  { id: 'custom', label: 'Свій період' },
];

const OTHER_COLOR = '#64748b';
const MAX_SLICES = 6; // решта категорій згортається в «Інше»

export default function Stats() {
  const { catById, clientById } = useLookups();
  const all = useLiveQuery(() => db.transactions.toArray(), []);

  const [kind, setKind] = useState<PeriodKind>('month');
  const [offset, setOffset] = useState(0);
  const [custom, setCustom] = useState<Range>({ from: addDays(todayISO(), -29), to: todayISO() });
  const [split, setSplit] = useState<TxType>('expense');
  const [slice, setSlice] = useState<string | null>(null);

  const range = kind === 'custom' ? custom : periodRange(kind, offset);
  const prev = previousRange(kind, range);

  const data = useMemo(() => {
    const list = all ?? [];
    const cur = inRange(list, range);
    const before = inRange(list, prev);
    return {
      cur,
      t: totals(cur),
      p: totals(before),
      bars: buckets(cur, kind, range),
      byCat: {
        expense: groupSum(cur.filter((x) => x.type === 'expense'), (x) => x.categoryId),
        income: groupSum(cur.filter((x) => x.type === 'income'), (x) => x.categoryId),
      },
      byClient: groupSum(cur.filter((x) => x.type === 'income'), (x) => x.clientId),
      avg: [3, 6, 12].map((n) => ({ n, v: monthlyAverage(list, n) })),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, range.from, range.to, kind]);

  if (!all) return null;

  const changeKind = (k: PeriodKind) => { setKind(k); setOffset(0); setSlice(null); };
  const catRows = data.byCat[split];
  const catTotal = catRows.reduce((s, r) => s + r.amount, 0);

  const slices: Slice[] = catRows.slice(0, MAX_SLICES).map((r) => {
    const c = catById.get(r.id!);
    return { key: String(r.id), label: c?.name ?? '—', icon: c?.icon, color: c?.color ?? OTHER_COLOR, value: r.amount };
  });
  const rest = catRows.slice(MAX_SLICES).reduce((s, r) => s + r.amount, 0);
  if (rest > 0) slices.push({ key: 'other', label: 'Інше', icon: '⋯', color: OTHER_COLOR, value: rest });

  const topClients = data.byClient.filter((r) => r.id !== undefined).slice(0, 5);
  const noClient = data.byClient.find((r) => r.id === undefined);

  return (
    <>
      <h1 className="screen-title">Статистика</h1>

      {/* ---------- Вибір періоду ---------- */}
      <div className="seg seg-4">
        {KINDS.map((k) => (
          <button key={k.id} className={kind === k.id ? 'on' : ''} onClick={() => changeKind(k.id)}>{k.label}</button>
        ))}
      </div>

      {kind === 'custom' ? (
        <div className="range-inputs">
          <label className="field"><span className="lbl">З</span>
            <input type="date" value={custom.from} max={custom.to} onChange={(e) => e.target.value && setCustom({ ...custom, from: e.target.value })} />
          </label>
          <label className="field"><span className="lbl">По</span>
            <input type="date" value={custom.to} min={custom.from} onChange={(e) => e.target.value && setCustom({ ...custom, to: e.target.value })} />
          </label>
        </div>
      ) : (
        <div className="period-nav">
          <button onClick={() => { setOffset(offset - 1); setSlice(null); }} aria-label="Попередній період"><IconLeft /></button>
          <span>{rangeLabel(kind, range)}</span>
          <button onClick={() => { setOffset(offset + 1); setSlice(null); }} disabled={offset >= 0} aria-label="Наступний період"><IconRight /></button>
        </div>
      )}

      {/* ---------- Підсумок і порівняння ---------- */}
      <div className="card stat-summary">
        <div className="faint" style={{ fontSize: 14 }}>Залишок за період</div>
        <div className="stat-big num"><Money kop={data.t.balance} /></div>
        <div className="faint" style={{ fontSize: 13 }}>{plural(data.t.count, 'запис', 'записи', 'записів')}</div>
      </div>

      <div className="section-title">Порівняння з {prevLabel(kind)}</div>
      <div className="list">
        <CompareRow label="Доходи" now={data.t.income} prev={data.p.income} goodWhenUp />
        <CompareRow label="Витрати" now={data.t.expense} prev={data.p.expense} goodWhenUp={false} />
        <CompareRow label="Залишок" now={data.t.balance} prev={data.p.balance} goodWhenUp />
      </div>

      {data.t.count === 0 ? (
        <div className="empty">
          <div className="big">📭</div>
          За цей період записів немає.
        </div>
      ) : (
        <>
          {/* ---------- Динаміка ---------- */}
          <div className="section-title">Динаміка</div>
          <div className="card">
            <BarChart key={`${range.from}_${range.to}`} data={data.bars} />
          </div>

          {/* ---------- Розподіл за категоріями ---------- */}
          <div className="section-title">За категоріями</div>
          <div className="card">
            <div className="seg" style={{ marginBottom: 14 }}>
              <button className={split === 'expense' ? 'on' : ''} onClick={() => { setSplit('expense'); setSlice(null); }}>Витрати</button>
              <button className={split === 'income' ? 'on' : ''} onClick={() => { setSplit('income'); setSlice(null); }}>Доходи</button>
            </div>
            {catRows.length === 0 ? (
              <div className="faint" style={{ textAlign: 'center', padding: 20 }}>
                {split === 'expense' ? 'Витрат' : 'Доходів'} за цей період немає
              </div>
            ) : (
              <>
                <Donut slices={slices} selected={slice} onSelect={setSlice} centerCaption={split === 'expense' ? 'Усього витрат' : 'Усього доходів'} />
                <div className="rank">
                  {catRows.map((r, i) => {
                    const c = catById.get(r.id!);
                    const share = catTotal ? (r.amount / catTotal) * 100 : 0;
                    const key = i < MAX_SLICES ? String(r.id) : 'other';
                    return (
                      <button key={r.id} className={`rank-row ${slice && slice !== key ? 'dim' : ''}`} onClick={() => setSlice(slice === key ? null : key)}>
                        <span className="row-ic" style={{ background: (c?.color ?? OTHER_COLOR) + '2e' }}>{c?.icon}</span>
                        <span className="grow">
                          <span className="rank-top">
                            <span>{c?.name}</span>
                            <span className="num">{money(r.amount)}</span>
                          </span>
                          <span className="rank-bar"><i style={{ width: `${share}%`, background: c?.color ?? OTHER_COLOR }} /></span>
                          <span className="rank-sub faint">{Math.round(share)}% · {plural(r.count, 'запис', 'записи', 'записів')}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            )}
          </div>

          {/* ---------- Найприбутковіші клієнти ---------- */}
          <div className="section-title">Найприбутковіші клієнти</div>
          {topClients.length === 0 ? (
            <div className="card faint" style={{ fontSize: 14 }}>
              У доходах за цей період не вказано клієнтів.
            </div>
          ) : (
            <div className="list">
              {topClients.map((r, i) => (
                <div key={r.id} className="row">
                  <span className="medal">{['🥇', '🥈', '🥉'][i] ?? `${i + 1}`}</span>
                  <span className="grow">
                    <div>{clientById.get(r.id!)?.name}</div>
                    <div className="faint" style={{ fontSize: 13 }}>
                      {plural(r.count, 'оплата', 'оплати', 'оплат')} · {data.t.income ? Math.round((r.amount / data.t.income) * 100) : 0}% доходу
                    </div>
                  </span>
                  <span className="num" style={{ fontWeight: 700 }}>{money(r.amount)}</span>
                </div>
              ))}
              {noClient && (
                <div className="row faint" style={{ fontSize: 14 }}>
                  <span className="grow">Без клієнта</span>
                  <span className="num">{money(noClient.amount)}</span>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* ---------- Подушка безпеки ---------- */}
      <Cushion all={all} />

      {/* ---------- Середні значення (не залежать від обраного періоду) ---------- */}
      <div className="section-title">Середнє на місяць</div>
      <div className="avg-grid">
        {data.avg.map(({ n, v }) => (
          <div key={n} className="card">
            <div className="faint" style={{ fontSize: 12 }}>За {n} міс.</div>
            {v ? (
              <>
                <div className="num" style={{ fontWeight: 700, marginTop: 4 }}><Money kop={Math.round(v.income)} sign /></div>
                <div className="num muted" style={{ fontSize: 14 }}>−{money(Math.round(v.expense))}</div>
                {v.months < n && <div className="faint" style={{ fontSize: 11, marginTop: 4 }}>є дані лише за {v.months} міс.</div>}
              </>
            ) : (
              <div className="faint" style={{ fontSize: 13, marginTop: 4 }}>ще немає даних</div>
            )}
          </div>
        ))}
      </div>
      <div className="faint" style={{ fontSize: 12, margin: '8px 4px 0', lineHeight: 1.4 }}>
        Рахується за повні минулі місяці, без поточного. При нерегулярних доходах це чесніша цифра, ніж один місяць.
      </div>
    </>
  );
}

/** На скільки місяців вистачить грошей, якщо доходи раптом зупиняться */
function Cushion({ all }: { all: Transaction[] }) {
  // Скільки грошей є зараз — беремо з вкладки «Капітал», а не з історії записів
  const accounts = useLiveQuery(() => db.accounts.toArray(), []) ?? [];
  const { rates } = useCurrency();
  const { total: balance, missingRate } = capitalTotal(accounts, rates);
  const avg = monthlyAverage(all, 6);
  const avgExp = avg?.expense ?? 0;
  const months = avgExp > 0 ? balance / avgExp : null;
  const pct = months !== null ? Math.max(0, Math.min(100, (months / 6) * 100)) : 0;
  const verdict = months === null ? '' : months < 1 ? '😟 Менше місяця — варто відкладати' : months < 3 ? '🙂 Непогано, але рекомендують 3–6 місяців' : months < 6 ? '💪 Добра подушка' : '🛡️ Чудово — понад пів року';

  return (
    <>
      <div className="section-title">Подушка безпеки</div>
      <div className="card">
        {months === null ? (
          <div className="faint" style={{ fontSize: 14, lineHeight: 1.5 }}>
            Потрібні витрати хоча б за один повний місяць, щоб порахувати, на скільки вистачить грошей.
          </div>
        ) : (
          <>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
              <span className="stat-big num" style={{ fontSize: 28 }}>{months < 0 ? '0' : months.toFixed(1).replace('.', ',')} <span style={{ fontSize: 16, fontWeight: 600 }}>міс.</span></span>
              <span className="faint" style={{ fontSize: 13 }}>без нових доходів</span>
            </div>
            <div className="cushion-bar"><i style={{ width: `${pct}%` }} /></div>
            <div className="cushion-scale"><span>0</span><span>3 міс.</span><span>6 міс.</span></div>
            <div style={{ fontSize: 14, marginTop: 10 }}>{verdict}</div>
            <div className="faint" style={{ fontSize: 12, marginTop: 6, lineHeight: 1.5 }}>
              Капітал <Money kop={balance} /> ÷ середні витрати {money(Math.round(avgExp))}/міс.
              {missingRate && ' Валютні рахунки не враховано — немає курсу.'}
            </div>
          </>
        )}
      </div>
    </>
  );
}

function CompareRow({ label, now, prev, goodWhenUp }: { label: string; now: number; prev: number; goodWhenUp: boolean }) {
  // Відсоток має сенс лише коли обидва значення додатні; інакше показуємо різницю в гривнях
  const pct = prev > 0 && now >= 0 ? pctChange(now, prev) : null;
  const diff = now - prev;
  const up = diff > 0;
  const good = diff === 0 ? null : up === goodWhenUp;
  return (
    <div className="row compare-row">
      <span className="grow">
        <div>{label}</div>
        <div className="faint num" style={{ fontSize: 13 }}>було {money(prev)}</div>
      </span>
      <span style={{ textAlign: 'right' }}>
        <div className="num" style={{ fontWeight: 700 }}><Money kop={now} /></div>
        <div className={`delta num ${good === null ? '' : good ? 'good' : 'bad'}`}>
          {diff === 0 ? 'без змін' : `${up ? '▲' : '▼'} ${pct === null ? money(Math.abs(diff)) : `${Math.abs(pct) >= 10 ? Math.round(Math.abs(pct)) : Math.abs(pct).toFixed(1).replace('.', ',')}%`}`}
        </div>
      </span>
    </div>
  );
}
