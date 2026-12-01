import { useEffect, useMemo, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, getOrCreateClient, type Template, type Transaction, type TxType } from '../db';
import { addDays, money, monthRange, parseISO, toKop, todayISO, uah as fmtUah } from '../format';
import { useLookups } from '../hooks';
import { formatForeign, rateStr, SYMBOL, useRates, type Currency } from '../rates';
import { addTx, deleteTx, KIND_ICON, lastAccountId, rememberAccount, updateTx } from '../accounts';
import { settleByIncome } from '../future';

interface Props {
  /** Запис для редагування; якщо немає — створюємо новий */
  editing?: Transaction;
  defaultType: TxType;
  /** Відкрити одразу як «дохід, ще не отримано» */
  presetUnpaid?: boolean;
  onClose: () => void;
  onSaved: (message: string, type: TxType) => void;
}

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

/** Залишаємо лише цифри й одну кому, максимум 2 знаки після коми */
function sanitizeAmount(raw: string): string {
  let s = raw.replace(/\./g, ',').replace(/[^\d,]/g, '');
  const i = s.indexOf(',');
  if (i !== -1) s = s.slice(0, i + 1) + s.slice(i + 1).replace(/,/g, '').slice(0, 2);
  if (s.startsWith(',')) s = '0' + s;
  return s.replace(/^0+(?=\d)/, '').slice(0, 12);
}

const parseAmount = (s: string): number | null => {
  const v = Number(s.replace(',', '.'));
  return s && Number.isFinite(v) ? v : null;
};

/** 1500.5 → «1500,5» */
const amountToInput = (v: number) => String(Math.round(v * 100) / 100).replace('.', ',');

/** Пробіли між тисячами для показу в полі: «15000,5» → «15 000,5» */
const groupThousands = (s: string) => {
  const [int, frac] = s.split(',');
  const g = int.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return frac !== undefined ? `${g},${frac}` : g;
};

export default function AddSheet({ editing, defaultType, presetUnpaid, onClose, onSaved }: Props) {
  const { categories, clients, clientById } = useLookups();
  const amountRef = useRef<HTMLInputElement>(null);

  const [type, setType] = useState<TxType>(editing?.type ?? (presetUnpaid ? 'income' : defaultType));
  const [currency, setCurrency] = useState<Currency>(editing?.origCurrency ?? 'UAH');
  const [amount, setAmount] = useState(
    editing ? amountToInput(editing.origAmount ?? editing.amount / 100) : '',
  );
  const [unpaid, setUnpaid] = useState(Boolean(presetUnpaid)); // «Ще не отримано» → у майбутні надходження
  const [asTemplate, setAsTemplate] = useState(false);
  const rates = useRates();
  const templates = useLiveQuery(() => db.templates.orderBy('createdAt').toArray(), []) ?? [];
  const [categoryId, setCategoryId] = useState<number | undefined>(editing?.categoryId);
  const [clientName, setClientName] = useState(editing?.clientId ? clientById.get(editing.clientId)?.name ?? '' : '');
  const [note, setNote] = useState(editing?.note ?? '');
  const [date, setDate] = useState(editing?.date ?? todayISO());
  const [tag, setTag] = useState(editing?.tag ?? '');
  const [showTag, setShowTag] = useState(Boolean(editing?.tag));
  const [hint, setHint] = useState('');
  const accounts = useLiveQuery(() => db.accounts.orderBy('order').toArray(), []) ?? [];
  const [accountId, setAccountId] = useState<number | undefined>(editing ? editing.accountId : lastAccountId());
  // Якщо рахунок видалили — вважаємо, що його не вибрано
  const account = accounts.find((a) => a.id === accountId);

  // Ім'я клієнта підвантажується асинхронно — підставимо, коли воно з'явиться
  useEffect(() => {
    if (editing?.clientId && !clientName) {
      const c = clientById.get(editing.clientId);
      if (c) setClientName(c.name);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clientById.size]);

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
      .filter((c) => !c.regular) // постійні показуємо окремо, першими
      .filter((c) => (q ? c.name.toLowerCase().includes(q) && c.name.toLowerCase() !== q : true))
      .sort((a, b) => (lastUsed.get(b.id!) ?? b.createdAt / 1e6) - (lastUsed.get(a.id!) ?? a.createdAt / 1e6))
      .slice(0, 6);
  }, [clients, recent, clientName]);

  const tagSuggestions = useMemo(() => {
    const set = new Set<string>();
    recent.forEach((t) => t.tag && set.add(t.tag));
    const q = tag.trim().toLowerCase();
    return [...set].filter((t) => (q ? t.toLowerCase().includes(q) && t.toLowerCase() !== q : true)).slice(0, 5);
  }, [recent, tag]);

  // Постійний клієнт: вибір підставляє фіксовану суму, валюту й категорію (суму можна змінити)
  const [autoFilled, setAutoFilled] = useState('');
  function pickClient(name: string) {
    setClientName(name);
    const c = clients.find((x) => x.name.toLowerCase() === name.trim().toLowerCase());
    if (c?.regular && (amount === '' || amount === autoFilled)) {
      const v = amountToInput(c.regular.amount / 100);
      setAmount(v);
      setAutoFilled(v);
      setCurrency(c.regular.currency);
      if (c.regular.categoryId) setCategoryId(c.regular.categoryId);
    }
  }
  const regularClients = clients.filter((c) => c.regular);

  const value = parseAmount(amount);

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

  /** Сховати цифрову клавіатуру */
  const hideKeyboard = () => amountRef.current?.blur();

  async function save() {
    if (value === null || value <= 0) { setHint('Вкажіть суму'); amountRef.current?.focus(); return; }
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
        dueDate: date,
        note: [note.trim(), foreign ? `${formatForeign(value, currency)} за курсом ${rateStr(rate!)}` : ''].filter(Boolean).join(' · '),
        createdAt: Date.now(),
      });
      onSaved(`Додано в майбутні надходження: ${money(toKop(uah))}`, type);
      onClose();
      return;
    }

    const data: Omit<Transaction, 'id' | 'createdAt' | 'accountDelta'> = {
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
      accountId: account?.id,
    };
    try {
      if (editing?.id) await updateTx(editing.id, data);
      else await addTx({ ...data, createdAt: Date.now() });
    } catch (e) {
      return setHint((e as Error).message); // наприклад, немає курсу для валютного рахунку
    }
    rememberAccount(account?.id);
    if (editing?.id) {
      onSaved('Зміни збережено' + (await budgetWarning(categoryId, date)), type);
    } else {
      if (asTemplate) {
        await db.templates.add({
          type, amount: toKop(uah), categoryId, note: note.trim(), accountId: account?.id,
          clientName: type === 'income' ? clientName.trim() || undefined : undefined, createdAt: Date.now(),
        });
      }
      // Дохід від клієнта внесено вручну — закриваємо його очікування за цей місяць (щоб не було дубля в прогнозі)
      const settled = type === 'income' && clientId ? await settleByIncome(clientId, date, toKop(uah)) : '';
      onSaved(`${type === 'income' ? 'Дохід' : 'Витрату'} ${money(toKop(uah))} додано` + settled + (await budgetWarning(categoryId, date)), type);
    }
    onClose();
  }

  /** Додати запис із шаблону одним натисканням */
  async function fromTemplate(t: Template) {
    try {
      await addTx({
        type: t.type,
        amount: t.amount,
        date: todayISO(),
        categoryId: t.categoryId,
        clientId: t.clientName ? await getOrCreateClient(t.clientName) : undefined,
        note: t.note,
        accountId: t.accountId,
        createdAt: Date.now(),
      });
    } catch (e) {
      return setHint((e as Error).message);
    }
    onSaved(`${t.note || 'Запис'} ${money(t.amount)} додано` + (await budgetWarning(t.categoryId, todayISO())), t.type);
    onClose();
  }

  async function remove() {
    if (!editing?.id) return;
    if (!confirm('Видалити цей запис?')) return;
    await deleteTx(editing.id);
    onSaved('Запис видалено', type);
    onClose();
  }

  function switchType(t: TxType) {
    if (t === type) return;
    setType(t);
    setCategoryId(undefined);
  }

  // Щоб натискання на підказку не закривало клавіатуру раніше часу
  const keepFocus = (e: React.PointerEvent) => e.preventDefault();
  const today = todayISO();
  const yesterday = addDays(today, -1);

  return (
    <>
      <div className="overlay" onClick={onClose} />
      <div className="sheet add-form" role="dialog" aria-label={editing ? 'Редагування запису' : 'Новий запис'}>
        <div className="sheet-grip" />
        <div className="sheet-head">
          <button className="link" onClick={onClose}>Скасувати</button>
          <div className="title">{editing ? 'Редагування' : unpaid ? 'Очікуване надходження' : 'Новий запис'}</div>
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

          {/* ---- Сума: цифрова клавіатура з'являється лише після натискання на поле ---- */}
          <div className="amount-row">
            <label className={`amount-field ${type === 'income' && amount ? 'income' : ''}`}>
              {!amount && <span className="amount-ph">✎ Вказати суму</span>}
              <input
                ref={amountRef}
                className="num"
                type="text"
                inputMode="decimal"
                enterKeyHint="done"
                autoComplete="off"
                aria-label="Сума"
                value={groupThousands(amount)}
                onChange={(e) => { setAmount(sanitizeAmount(e.target.value)); setHint(''); }}
                onKeyDown={(e) => e.key === 'Enter' && hideKeyboard()}
              />
              {amount && <span className="amount-cur">{SYMBOL[currency]}</span>}
            </label>
            <div className="cur-chips">
              {(['UAH', 'USD', 'EUR'] as Currency[]).map((c) => (
                <button key={c} className={currency === c ? 'on' : ''} onClick={() => setCurrency(c)}>{SYMBOL[c]}</button>
              ))}
            </div>
          </div>
          {currency !== 'UAH' && (
            <div className="amount-conv num">
              {rate === null
                ? '⚠️ Немає курсу — потрібен інтернет'
                : value !== null && uah !== null
                  ? `${formatForeign(value, currency)} = ${fmtUah(toKop(uah))} · курс ${rateStr(rate)}`
                  : `курс ${rateStr(rate)}`}
            </div>
          )}

          {/* ---- Категорії компактними «чипсами» ---- */}
          <div className="cat-chips">
            {sortedCats.map((c) => (
              <button
                key={c.id}
                className={`cat-chip ${categoryId === c.id ? 'on' : ''}`}
                style={categoryId === c.id ? { borderColor: c.color, background: c.color + '2e' } : undefined}
                onClick={() => { setCategoryId(c.id); setHint(''); hideKeyboard(); }}
              >
                <span>{c.icon}</span>{c.name}
              </button>
            ))}
          </div>

          {type === 'income' && (
            <>
              <label className="field">
                <span className="lbl">Клієнт</span>
                <input
                  value={clientName}
                  onChange={(e) => pickClient(e.target.value)}
                  placeholder="Напр. Кар Двіж"
                  autoCapitalize="words"
                />
              </label>
              {(regularClients.length > 0 || clientSuggestions.length > 0) && (
                <div className="suggest">
                  {regularClients.map((c) => (
                    <button key={c.id} className={`regular-chip ${clientName.trim().toLowerCase() === c.name.toLowerCase() ? 'on' : ''}`}
                      onPointerDown={keepFocus} onClick={() => pickClient(c.name)}>
                      ⭐ {c.name}
                    </button>
                  ))}
                  {clientSuggestions.map((c) => (
                    <button key={c.id} onPointerDown={keepFocus} onClick={() => pickClient(c.name)}>{c.name}</button>
                  ))}
                </div>
              )}
            </>
          )}

          {!unpaid && accounts.length > 0 && (
            <label className="field">
              <span className="lbl">Рахунок</span>
              <select value={account?.id ?? ''} onChange={(e) => setAccountId(e.target.value ? Number(e.target.value) : undefined)}>
                <option value="">— не враховувати в капіталі</option>
                {accounts.map((a) => <option key={a.id} value={a.id}>{KIND_ICON[a.kind]} {a.name}</option>)}
              </select>
            </label>
          )}

          <div className="field">
            <span className="lbl">{unpaid ? 'Очікую' : 'Дата'}</span>
            <div className="date-chips">
              {unpaid ? null : (
                <>
                  <button className={`chip ${date === today ? 'on' : ''}`} onClick={() => setDate(today)}>Сьогодні</button>
                  <button className={`chip ${date === yesterday ? 'on' : ''}`} onClick={() => setDate(yesterday)}>Вчора</button>
                </>
              )}
            </div>
            <input
              type="date"
              value={date}
              max={addDays(today, 366)}
              onChange={(e) => e.target.value && setDate(e.target.value)}
              style={{ textAlign: 'right' }}
            />
          </div>

          <label className="field">
            <span className="lbl">Коментар</span>
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Необов'язково" />
          </label>

          {showTag && (
            <>
              <label className="field">
                <span className="lbl">Подія</span>
                <input value={tag} onChange={(e) => setTag(e.target.value)} placeholder="Напр. Буковель" />
              </label>
              {tagSuggestions.length > 0 && (
                <div className="suggest">
                  {tagSuggestions.map((t) => (
                    <button key={t} onPointerDown={keepFocus} onClick={() => setTag(t)}>{t}</button>
                  ))}
                </div>
              )}
            </>
          )}

          {/* ---- Додаткові опції ---- */}
          <div className="opt-row">
            {type === 'income' && !editing && (
              <button className={`toggle-chip ${unpaid ? 'on' : ''}`} onClick={() => setUnpaid(!unpaid)}>
                📅 {unpaid ? 'Ще не отримано' : 'Ще не отримано?'}
              </button>
            )}
            {!showTag && (
              <button className="toggle-chip" onClick={() => setShowTag(true)}>📍 Подія</button>
            )}
            {!editing && !unpaid && (
              <button className={`toggle-chip ${asTemplate ? 'on' : ''}`} onClick={() => setAsTemplate(!asTemplate)}>
                {asTemplate ? '★ Шаблон' : '☆ Шаблон'}
              </button>
            )}
          </div>
        </div>

        <div className="hint">{hint}</div>
        <button className="save-btn" style={{ opacity: canSave ? 1 : 0.5 }} onClick={save}>
          {editing ? 'Зберегти зміни' : unpaid && type === 'income' ? 'Додати в очікувані' : 'Зберегти'}
        </button>
      </div>
    </>
  );
}
