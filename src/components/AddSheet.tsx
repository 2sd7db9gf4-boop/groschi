import { useEffect, useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getOrCreateClient, type Template, type Transaction, type TxType } from '../db';
import { evaluate, hasOperation } from '../calc';
import { addDays, fromKop, money, monthRange, parseISO, toKop, todayISO, uah as fmtUah } from '../format';
import { useLookups } from '../hooks';
import { formatForeign, rateStr, SYMBOL, useRates, type Currency } from '../rates';

interface Props {
  /** Запис для редагування; якщо немає — створюємо новий */
  editing?: Transaction;
  defaultType: TxType;
  /** Відкрити одразу як «дохід, ще не оплачено» */
  presetUnpaid?: boolean;
  onClose: () => void;
  onSaved: (message: string, type: TxType) => void;
}

const KEYS = ['7', '8', '9', '⌫', '4', '5', '6', '+', '1', '2', '3', '×', ',', '0', 'к', '−'];
const OPS = ['+', '×', '−'];

/** Якщо витрати категорії за місяць досягли 80% ліміту або перевищили його — текст попередження */
async function budgetWarning(categoryId: number, date: string): Promise<string> {
  const cat = await db.categories.get(categoryId);
  if (!cat?.budget || cat.type !== 'expense') return '';
  const d = parseISO(date);
  const [from, to] = monthRange(d.getFullYear(), d.getMonth());
  const spent = (await db.transactions.where('date').between(from, to, true, true).toArray())
    .filter((t) => t.type === 'expense' && t.categoryId === categoryId)
    .reduce((s, t) => s + t.amount, 0);
  const pct = Math.round((spent / cat.budget) * 100);
  if (pct > 100) return ` · ⛔ ${cat.name}: ліміт перевищено`;
  if (pct >= 80) return ` · ⚠️ ${cat.name}: ${pct}% ліміту`;
  return '';
}

/** Перетворює збережену суму назад у текст для редагування: 1500.5 → «1500,5» */
const exprFromAmount = (kop: number) => String(fromKop(kop)).replace('.', ',');

export default function AddSheet({ editing, defaultType, presetUnpaid, onClose, onSaved }: Props) {
  const { categories, clients, clientById } = useLookups();

  const [type, setType] = useState<TxType>(editing?.type ?? (presetUnpaid ? 'income' : defaultType));
  const [currency, setCurrency] = useState<Currency>(editing?.origCurrency ?? 'UAH');
  const [expr, setExpr] = useState(
    editing ? (editing.origAmount ? String(editing.origAmount).replace('.', ',') : exprFromAmount(editing.amount)) : '',
  );
  const [unpaid, setUnpaid] = useState(Boolean(presetUnpaid)); // «Ще не оплачено» → в очікувані оплати
  const [dueDate, setDueDate] = useState('');
  const [asTemplate, setAsTemplate] = useState(false);
  const rates = useRates();
  const templates = useLiveQuery(() => db.templates.orderBy('createdAt').toArray(), []) ?? [];
  const [categoryId, setCategoryId] = useState<number | undefined>(editing?.categoryId);
  const [clientName, setClientName] = useState(editing?.clientId ? clientById.get(editing.clientId)?.name ?? '' : '');
  const [note, setNote] = useState(editing?.note ?? '');
  const [date, setDate] = useState(editing?.date ?? todayISO());
  const [tag, setTag] = useState(editing?.tag ?? '');
  const [showMore, setShowMore] = useState(Boolean(editing?.tag));
  const [typing, setTyping] = useState(false); // відкрита системна клавіатура
  const [hint, setHint] = useState('');

  // Ім'я клієнта підвантажується асинхронно — підставимо, коли воно з'явиться
  useEffect(() => {
    if (editing?.clientId && !clientName) {
      const c = clientById.get(editing.clientId);
      if (c) setClientName(c.name);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientById.size]);

  // Блокуємо прокрутку сторінки під шторкою
  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, []);

  // Останні записи — щоб показати частіші категорії, клієнтів і події першими
  const recent = useLiveQuery(() => db.transactions.orderBy('createdAt').reverse().limit(400).toArray(), []) ?? [];

  const sortedCats = useMemo(() => {
    const usage = new Map<number, number>();
    recent.forEach((t) => usage.set(t.categoryId, (usage.get(t.categoryId) ?? 0) + 1));
    return categories
      .filter((c) => c.type === type && (!c.archived || c.id === categoryId))
      .sort((a, b) => (usage.get(b.id!) ?? 0) - (usage.get(a.id!) ?? 0) || a.order - b.order);
  }, [categories, recent, type, categoryId]);

  const clientSuggestions = useMemo(() => {
    const lastUsed = new Map<number, number>();
    recent.forEach((t) => t.clientId && !lastUsed.has(t.clientId) && lastUsed.set(t.clientId, t.createdAt));
    const q = clientName.trim().toLowerCase();
    return clients
      .filter((c) => (q ? c.name.toLowerCase().includes(q) && c.name.toLowerCase() !== q : true))
      .sort((a, b) => (lastUsed.get(b.id!) ?? b.createdAt / 1e6) - (lastUsed.get(a.id!) ?? a.createdAt / 1e6))
      .slice(0, 8);
  }, [clients, recent, clientName]);

  const tagSuggestions = useMemo(() => {
    const set = new Set<string>();
    recent.forEach((t) => t.tag && set.add(t.tag));
    const q = tag.trim().toLowerCase();
    return [...set].filter((t) => (q ? t.toLowerCase().includes(q) && t.toLowerCase() !== q : true)).slice(0, 6);
  }, [recent, tag]);

  const value = evaluate(expr);

  // Валюта: дохід перераховуємо за курсом купівлі банку (ви продаєте валюту),
  // витрату — за курсом продажу. Для старого запису лишаємо курс, за яким його збережено.
  const rate: number | null =
    currency === 'UAH'
      ? 1
      : editing?.origCurrency === currency && editing.rate
        ? editing.rate
        : rates
          ? type === 'income' ? rates[currency].buy : rates[currency].sell
          : null;
  const uah = value !== null && rate !== null ? Math.round(value * rate * 100) / 100 : null;
  const canSave = uah !== null && uah > 0 && categoryId !== undefined;

  function press(key: string) {
    setHint('');
    setExpr((prev) => {
      if (key === '⌫') return prev.slice(0, -1);
      if (prev.length >= 32) return prev;
      const last = prev.slice(-1);
      if (OPS.includes(key)) {
        if (!prev) return prev; // не починаємо з дії
        if (OPS.includes(last)) return prev.slice(0, -1) + key; // замінюємо дію
        return prev + key;
      }
      if (key === 'к') {
        if (!/[0-9]/.test(last)) return prev; // «к» тільки після цифри
        return prev + key;
      }
      if (key === ',') {
        const lastNumber = prev.split(/[+×−]/).pop() ?? '';
        if (lastNumber.includes(',') || lastNumber.includes('к')) return prev;
        return prev + (/[0-9]/.test(last) ? ',' : '0,');
      }
      if (last === 'к') return prev; // після «к» — тільки дія
      return prev + key;
    });
  }

  async function save() {
    if (value === null || value <= 0) return setHint('Введіть суму');
    if (uah === null) return setHint('Немає курсу валют — потрібен інтернет');
    if (categoryId === undefined) return setHint('Оберіть категорію');
    const clientId = type === 'income' ? await getOrCreateClient(clientName) : undefined;
    const foreign = currency !== 'UAH';

    if (unpaid && type === 'income' && !editing) {
      await db.pending.add({
        clientId,
        amount: toKop(uah),
        total: toKop(uah),
        categoryId,
        date,
        dueDate: dueDate || undefined,
        note: [note.trim(), foreign ? `${formatForeign(value, currency)} за курсом ${rateStr(rate!)}` : ''].filter(Boolean).join(' · '),
        createdAt: Date.now(),
      });
      onSaved(`Додано в очікувані оплати: ${money(toKop(uah))}`, type);
      onClose();
      return;
    }

    const data: Omit<Transaction, 'id' | 'createdAt'> = {
      type,
      amount: toKop(uah),
      date,
      categoryId,
      clientId,
      note: note.trim(),
      tag: tag.trim() || undefined,
      approxDate: editing?.date === date ? editing?.approxDate : false,
      origAmount: foreign ? value : undefined,
      origCurrency: foreign ? currency : undefined,
      rate: foreign ? rate! : undefined,
    };
    if (editing?.id) {
      await db.transactions.update(editing.id, data);
      onSaved('Зміни збережено' + (await budgetWarning(categoryId, date)), type);
    } else {
      await db.transactions.add({ ...data, createdAt: Date.now() });
      if (asTemplate) {
        await db.templates.add({
          type, amount: toKop(uah), categoryId, note: note.trim(),
          clientName: type === 'income' ? clientName.trim() || undefined : undefined, createdAt: Date.now(),
        });
      }
      onSaved(`${type === 'income' ? 'Дохід' : 'Витрату'} ${money(toKop(uah))} додано` + (await budgetWarning(categoryId, date)), type);
    }
    onClose();
  }

  /** Додати запис із шаблону одним натисканням */
  async function fromTemplate(t: Template) {
    await db.transactions.add({
      type: t.type,
      amount: t.amount,
      date: todayISO(),
      categoryId: t.categoryId,
      clientId: t.clientName ? await getOrCreateClient(t.clientName) : undefined,
      note: t.note,
      createdAt: Date.now(),
    });
    onSaved(`${t.note || 'Запис'} ${money(t.amount)} додано` + (await budgetWarning(t.categoryId, todayISO())), t.type);
    onClose();
  }

  async function remove() {
    if (!editing?.id) return;
    if (!confirm('Видалити цей запис?')) return;
    await db.transactions.delete(editing.id);
    onSaved('Запис видалено', type);
    onClose();
  }

  function switchType(t: TxType) {
    if (t === type) return;
    setType(t);
    setCategoryId(undefined);
  }

  const textProps = {
    onFocus: () => setTyping(true),
    onBlur: () => setTyping(false),
  };
  // Щоб натискання на підказку не закривало клавіатуру раніше часу
  const keepFocus = (e: React.PointerEvent) => e.preventDefault();

  return (
    <>
      <div className="overlay" onClick={onClose} />
      <div className="sheet" role="dialog" aria-label={editing ? 'Редагування запису' : 'Новий запис'}>
        <div className="sheet-grip" />
        <div className="sheet-head">
          <button className="link" onClick={onClose}>Скасувати</button>
          <div className="title">{editing ? 'Редагування' : 'Новий запис'}</div>
          {editing ? (
            <button className="link danger" onClick={remove}>Видалити</button>
          ) : (
            <span style={{ width: 76 }} />
          )}
        </div>

        <div className="sheet-scroll">
          {!editing && !presetUnpaid && templates.length > 0 && (
            <div className="tpl-row">
              {templates.map((t) => {
                const c = categories.find((x) => x.id === t.categoryId);
                return (
                  <button key={t.id} onClick={() => fromTemplate(t)}>
                    {c?.icon} {t.note || t.clientName || c?.name} <b className="num">{money(t.amount)}</b>
                  </button>
                );
              })}
            </div>
          )}
          <div className="seg">
            <button className={type === 'expense' ? 'on' : ''} onClick={() => switchType('expense')}>Витрата</button>
            <button className={type === 'income' ? 'on' : ''} onClick={() => switchType('income')}>Дохід</button>
          </div>

          <div className="amount-box">
            <div className={`amount-expr num ${expr ? '' : 'placeholder'} ${type === 'income' && expr ? 'income' : ''}`}>
              {expr || '0'}<span className="cur">{SYMBOL[currency]}</span>
            </div>
            <div className="amount-result num">
              {currency === 'UAH'
                ? expr && hasOperation(expr) && value !== null ? `= ${fmtUah(toKop(value))}` : ''
                : rate === null
                  ? 'Немає курсу — потрібен інтернет'
                  : value !== null && uah !== null
                    ? `${hasOperation(expr) ? `= ${formatForeign(value, currency)} ` : ''}= ${fmtUah(toKop(uah))} · курс ${rateStr(rate)}`
                    : `курс ${rateStr(rate)}`}
            </div>
            <div className="cur-chips">
              {(['UAH', 'USD', 'EUR'] as Currency[]).map((c) => (
                <button key={c} className={currency === c ? 'on' : ''} onClick={() => setCurrency(c)}>{SYMBOL[c]}</button>
              ))}
            </div>
          </div>

          <div className="cat-grid">
            {sortedCats.map((c) => (
              <button
                key={c.id}
                className={`cat ${categoryId === c.id ? 'on' : ''}`}
                onClick={() => { setCategoryId(c.id); setHint(''); }}
              >
                <span className="ic" style={{ background: c.color + '2e' }}>{c.icon}</span>
                {c.name}
              </button>
            ))}
          </div>

          <div style={{ marginTop: 14 }}>
            {type === 'income' && (
              <>
                <label className="field">
                  <span className="lbl">Клієнт</span>
                  <input
                    value={clientName}
                    onChange={(e) => setClientName(e.target.value)}
                    placeholder="Напр. Кар Двіж"
                    autoCapitalize="words"
                    {...textProps}
                  />
                </label>
                {clientSuggestions.length > 0 && (
                  <div className="suggest" style={{ marginBottom: 8 }}>
                    {clientSuggestions.map((c) => (
                      <button key={c.id} onPointerDown={keepFocus} onClick={() => setClientName(c.name)}>{c.name}</button>
                    ))}
                  </div>
                )}
              </>
            )}

            <label className="field">
              <span className="lbl">Коментар</span>
              <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Необов'язково" {...textProps} />
            </label>

            {type === 'income' && !editing && (
              <>
                <button className={`toggle-chip ${unpaid ? 'on' : ''}`} style={{ marginBottom: 8 }} onClick={() => setUnpaid(!unpaid)}>
                  ⏳ {unpaid ? 'Ще не оплачено — піде в «Очікую оплати»' : 'Ще не оплачено?'}
                </button>
                {unpaid && (
                  <label className="field" style={{ marginBottom: 8 }}>
                    <span className="lbl">Заплатять до</span>
                    <input type="date" value={dueDate} min={date} onChange={(e) => setDueDate(e.target.value)} />
                  </label>
                )}
              </>
            )}

            <div className="field">
              <span className="lbl">{unpaid ? 'Робота' : 'Дата'}</span>
              <div className="date-chips">
                <button className={`chip ${date === todayISO() ? 'on' : ''}`} onClick={() => setDate(todayISO())}>Сьогодні</button>
                <button className={`chip ${date === addDays(todayISO(), -1) ? 'on' : ''}`} onClick={() => setDate(addDays(todayISO(), -1))}>Вчора</button>
              </div>
              <input
                type="date"
                value={date}
                max={addDays(todayISO(), 366)}
                onChange={(e) => e.target.value && setDate(e.target.value)}
                style={{ textAlign: 'right' }}
              />
            </div>

            {!editing && !unpaid && (
              <button className={`toggle-chip ${asTemplate ? 'on' : ''}`} style={{ marginTop: 8, marginRight: 8 }} onClick={() => setAsTemplate(!asTemplate)}>
                {asTemplate ? '★ Збережу як шаблон' : '☆ Шаблон'}
              </button>
            )}

            {showMore ? (
              <>
                <label className="field">
                  <span className="lbl">Подія</span>
                  <input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="Напр. Буковель" {...textProps} />
                </label>
                {tagSuggestions.length > 0 && (
                  <div className="suggest">
                    {tagSuggestions.map((t) => (
                      <button key={t} onPointerDown={keepFocus} onClick={() => setTag(t)}>{t}</button>
                    ))}
                  </div>
                )}
              </>
            ) : (
              <button className="link" style={{ marginTop: 8, fontSize: 14 }} onClick={() => setShowMore(true)}>
                + Додати подію / поїздку
              </button>
            )}
          </div>
        </div>

        {!typing && (
          <div className="keypad">
            {KEYS.map((k) => (
              <button
                key={k}
                className={`key ${OPS.includes(k) || k === '⌫' ? 'op' : ''}`}
                onClick={() => press(k)}
              >
                {k}
              </button>
            ))}
          </div>
        )}
        <div className="hint">{hint}</div>
        <button className="save-btn" style={{ opacity: canSave ? 1 : 0.5 }} onClick={save}>
          {editing ? 'Зберегти зміни' : unpaid && type === 'income' ? 'Додати в очікувані' : 'Зберегти'}
        </button>
      </div>
    </>
  );
}
