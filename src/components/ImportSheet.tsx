import { useEffect, useMemo, useState } from 'react';
import { db, getOrCreateClient } from '../db';
import { money } from '../format';
import { useLookups } from '../hooks';
import { monthKeyLabel, parseNotes, type ParseResult, type ParsedRow } from '../importNotes';

const EXAMPLE = `Гроші
Вересень:
Кар Двіж 1200 + 1200
Фестиваль 21 000
Заробіток за вересень: 22 200

Витрати
Листопад:
Паніні 95
Тікток реклама 1035 x3
Буковель:
Таксі 342`;

export default function ImportSheet({ onClose, toast }: { onClose: () => void; toast: (m: string) => void }) {
  const { categories } = useLookups();
  const [text, setText] = useState('');
  const [result, setResult] = useState<ParseResult | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, []);

  async function recognize() {
    const history = await db.transactions.toArray();
    setResult(parseNotes(text, categories, history));
  }

  const update = (key: number, patch: Partial<ParsedRow>) =>
    setResult((r) => r && { ...r, rows: r.rows.map((x) => (x.key === key ? { ...x, ...patch } : x)) });

  // Групуємо: тип + місяць
  const sections = useMemo(() => {
    if (!result) return [];
    const map = new Map<string, ParsedRow[]>();
    for (const r of result.rows) {
      const k = `${r.type}|${r.monthKey}`;
      map.set(k, [...(map.get(k) ?? []), r]);
    }
    return [...map.entries()].map(([k, rows]) => {
      const [type, monthKey] = k.split('|');
      const summary = result.summaries.find((s) => s.type === type && s.monthKey === monthKey);
      return { k, type, monthKey, rows, summary };
    });
  }, [result]);

  const chosen = result?.rows.filter((r) => r.include) ?? [];

  async function doImport() {
    if (!chosen.length) return;
    const months = [...new Set(chosen.map((r) => r.monthKey))];
    const existing = (await db.transactions.toArray()).filter((t) => months.includes(t.date.slice(0, 7))).length;
    if (existing > 0 && !confirm(`У цих місяцях уже є ${existing} записів. Якщо ви вже імпортували ці нотатки, вийдуть дублі. Продовжити?`)) return;

    setBusy(true);
    const now = Date.now();
    let i = 0;
    for (const r of chosen) {
      const isIncome = r.type === 'income';
      await db.transactions.add({
        type: r.type,
        amount: r.amount,
        date: r.date,
        categoryId: r.categoryId!,
        clientId: isIncome ? await getOrCreateClient(r.name) : undefined,
        note: isIncome ? r.note : [r.name, r.note && `(${r.note})`].filter(Boolean).join(' '),
        tag: r.tag,
        approxDate: true,
        createdAt: now + i++,
      });
    }
    setBusy(false);
    toast(`Імпортовано ${chosen.length} записів`);
    onClose();
  }

  return (
    <>
      <div className="overlay" onClick={onClose} />
      <div className="sheet sheet-full">
        <div className="sheet-grip" />
        <div className="sheet-head">
          <button className="link" onClick={result ? () => setResult(null) : onClose}>{result ? '‹ Назад' : 'Закрити'}</button>
          <div className="title">Імпорт з нотаток</div>
          <span style={{ width: 60 }} />
        </div>

        <div className="sheet-scroll" style={{ paddingBottom: 16 }}>
          {!result ? (
            <>
              <p className="muted" style={{ fontSize: 14, lineHeight: 1.5, marginTop: 0 }}>
                Відкрийте нотатку на iPhone → натисніть і утримуйте текст → <b>Виділити все</b> → <b>Скопіювати</b>, а потім вставте сюди.
                Перед збереженням ви побачите все розпізнане й зможете виправити категорії.
              </p>
              <textarea
                className="import-text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                placeholder={EXAMPLE}
              />
              <button className="btn primary" style={{ opacity: text.trim() ? 1 : 0.5 }} disabled={!text.trim()} onClick={recognize}>
                Розпізнати
              </button>
            </>
          ) : (
            <>
              <div className="card" style={{ fontSize: 14, lineHeight: 1.5 }}>
                Розпізнано <b>{result.rows.length}</b> записів. Дат у нотатках немає, тому всім стоїть <b>15-те число</b> місяця з позначкою «приблизно».
                Перевірте категорії й зніміть галочку з того, що не треба імпортувати.
              </div>

              {sections.map((s) => {
                const sum = s.rows.filter((r) => r.include).reduce((a, r) => a + r.amount, 0);
                const mismatch = s.summary && s.summary.amount !== sum;
                return (
                  <div key={s.k}>
                    <div className="section-title" style={{ display: 'flex', justifyContent: 'space-between' }}>
                      <span>{monthKeyLabel(s.monthKey)} · {s.type === 'income' ? 'доходи' : 'витрати'}</span>
                      <span className="num">{money(sum)}</span>
                    </div>
                    {s.summary && (
                      <div className={`import-check ${mismatch ? 'warn' : 'ok'}`}>
                        {mismatch
                          ? `⚠️ У нотатках записано ${money(s.summary.amount)}, а сума записів — ${money(sum)} (різниця ${money(sum - s.summary.amount, { sign: true })})`
                          : `✓ Збігається з підсумком у нотатках: ${money(s.summary.amount)}`}
                      </div>
                    )}
                    <div className="list">
                      {s.rows.map((r) => {
                        const cats = categories.filter((c) => c.type === r.type && (!c.archived || c.id === r.categoryId));
                        return (
                          <div key={r.key} className={`import-row ${r.include ? '' : 'off'}`}>
                            <input type="checkbox" checked={r.include} onChange={(e) => update(r.key, { include: e.target.checked })} />
                            <div className="grow">
                              <div className="import-top">
                                <input className="import-name" value={r.name} onChange={(e) => update(r.key, { name: e.target.value })} />
                                <span className={`num ${r.type === 'income' ? 'income' : ''}`} style={{ fontWeight: 700, whiteSpace: 'nowrap' }}>{money(r.amount)}</span>
                              </div>
                              <div className="import-meta">
                                <select value={r.categoryId} onChange={(e) => update(r.key, { categoryId: Number(e.target.value) })}>
                                  {cats.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
                                </select>
                                {r.expr.replace(/\s/g, '') !== String(r.amount / 100) && <span className="faint">= {r.expr}</span>}
                                {r.tag && <span className="faint">📍 {r.tag}</span>}
                                {r.note && <span className="faint">({r.note})</span>}
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}

              {result.unknown.length > 0 && (
                <>
                  <div className="section-title">Не розпізнано ({result.unknown.length})</div>
                  <div className="card faint" style={{ fontSize: 14, lineHeight: 1.6 }}>
                    {result.unknown.map((u, i) => <div key={i}>{u}</div>)}
                    <div style={{ marginTop: 6 }}>Ці рядки не імпортуються — їх можна додати вручну.</div>
                  </div>
                </>
              )}
            </>
          )}
        </div>

        {result && (
          <button className="save-btn" disabled={!chosen.length || busy} onClick={doImport}>
            {busy ? 'Імпортую…' : `Імпортувати ${chosen.length} записів`}
          </button>
        )}
      </div>
    </>
  );
}
