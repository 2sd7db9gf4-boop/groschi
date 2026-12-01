import { useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, type Account, type AccountKind } from '../db';
import { accountUah, capitalTotal, deleteAccount, formatAccount, KIND_ICON, KIND_LABEL } from '../accounts';
import { money, plural } from '../format';
import { CurrencySwitch, Money, useCurrency } from '../components/Money';
import Sheet from '../components/Sheet';

/** Вкладка «Капітал»: скільки грошей є зараз, по рахунках */
export default function Capital({ toast }: { toast: (m: string) => void }) {
  const accounts = useLiveQuery(() => db.accounts.orderBy('order').toArray(), []);
  const linked = useLiveQuery(async () => {
    const counts = new Map<number, number>();
    await db.transactions.where('accountId').above(0).each((t) => counts.set(t.accountId!, (counts.get(t.accountId!) ?? 0) + 1));
    return counts;
  }, []);
  const { rates } = useCurrency();
  const [edit, setEdit] = useState<Partial<Account> | null>(null);

  if (!accounts) return null;
  const { total, missingRate } = capitalTotal(accounts, rates);

  return (
    <>
      <div className="home-head">
        <h1 className="screen-title">Капітал</h1>
        <CurrencySwitch compact />
      </div>

      <div className="hero capital-hero">
        <div className="hero-caption">Зараз у мене</div>
        <div className="hero-balance num"><Money kop={total} /></div>
        <div className="hero-caption">
          {plural(accounts.length, 'рахунок', 'рахунки', 'рахунків')}
        </div>
        {missingRate && (
          <div className="cur-warning" style={{ textAlign: 'left', maxWidth: 'none' }}>
            ⚠️ Немає курсу валют — валютні рахунки не враховано в сумі. Потрібен інтернет.
          </div>
        )}
      </div>

      <div className="section-title" style={{ display: 'flex', justifyContent: 'space-between' }}>
        <span>Рахунки</span>
        <button className="link" style={{ fontSize: 13, padding: 0, textTransform: 'none', letterSpacing: 0 }}
          onClick={() => setEdit({ kind: 'card', currency: 'UAH' })}>+ Додати</button>
      </div>
      {accounts.length === 0 ? (
        <div className="empty"><div className="big">💼</div>Рахунків ще немає.</div>
      ) : (
        <div className="list">
          {accounts.map((a) => {
            const uahValue = a.currency !== 'UAH' ? accountUah(a, rates) : null;
            return (
              <button key={a.id} className="row" onClick={() => setEdit(a)}>
                <span className="row-ic" style={{ background: 'var(--card-2)' }}>{KIND_ICON[a.kind]}</span>
                <span className="grow">
                  <div>{a.name}</div>
                  <div className="faint" style={{ fontSize: 12 }}>
                    {KIND_LABEL[a.kind]}{a.currency !== 'UAH' && ` · ${a.currency}`}
                    {linked?.get(a.id!) ? ` · ${plural(linked.get(a.id!)!, 'запис', 'записи', 'записів')}` : ''}
                  </div>
                </span>
                <span style={{ textAlign: 'right' }}>
                  <div className="num" style={{ fontWeight: 700 }}>{formatAccount(a.balance, a.currency)}</div>
                  {uahValue !== null && <div className="faint num" style={{ fontSize: 12 }}>≈ {money(uahValue)}</div>}
                </span>
              </button>
            );
          })}
        </div>
      )}

      <div className="faint" style={{ fontSize: 13, lineHeight: 1.5, margin: '12px 4px 0' }}>
        Коли під час додавання доходу чи витрати ви вибираєте рахунок, його баланс змінюється автоматично.
        Старі записи без рахунку на капітал не впливають. Якщо сума не збігається з реальною — натисніть на рахунок
        і зробіть «Коригування балансу».
      </div>

      {edit && <AccountEditor initial={edit} linkedCount={edit.id ? linked?.get(edit.id) ?? 0 : 0} onClose={() => setEdit(null)} toast={toast} />}
    </>
  );
}

// ---------------- Редактор рахунку ----------------

const KINDS: AccountKind[] = ['card', 'cash', 'currency', 'other'];

const toInput = (minor: number) => String(Math.round(minor) / 100).replace('.', ',');
const parse = (s: string): number | null => {
  const v = Number(s.replace(/\s| /g, '').replace(',', '.'));
  return s.trim() !== '' && Number.isFinite(v) ? Math.round(v * 100) : null;
};

function AccountEditor({ initial, linkedCount, onClose, toast }: {
  initial: Partial<Account>;
  linkedCount: number;
  onClose: () => void;
  toast: (m: string) => void;
}) {
  const isNew = !initial.id;
  const [name, setName] = useState(initial.name ?? '');
  const [kind, setKind] = useState<AccountKind>(initial.kind ?? 'card');
  const [currency, setCurrency] = useState<Account['currency']>(initial.currency ?? 'UAH');
  const [balance, setBalance] = useState(isNew ? '' : toInput(initial.balance ?? 0));
  const newBalance = parse(balance);
  const diff = !isNew && newBalance !== null ? newBalance - (initial.balance ?? 0) : 0;

  function pickKind(k: AccountKind) {
    setKind(k);
    if (isNew && k === 'currency' && currency === 'UAH') setCurrency('USD');
    if (isNew && k !== 'currency') setCurrency('UAH');
  }

  async function save() {
    const n = name.trim();
    if (!n) return;
    if (isNew) {
      const last = await db.accounts.orderBy('order').last();
      await db.accounts.add({ name: n, kind, currency, balance: newBalance ?? 0, order: (last?.order ?? 0) + 1, createdAt: Date.now() });
      toast('Рахунок додано');
    } else {
      await db.accounts.update(initial.id!, { name: n, kind, balance: newBalance ?? initial.balance! });
      toast(diff !== 0 ? `Баланс скориговано: ${diff > 0 ? '+' : '−'}${formatAccount(Math.abs(diff), initial.currency!)}` : 'Збережено');
    }
    onClose();
  }

  async function remove() {
    const msg = linkedCount > 0
      ? `Видалити рахунок «${initial.name}»? ${plural(linkedCount, 'запис', 'записи', 'записів')} залишаться в історії, але без рахунку.`
      : `Видалити рахунок «${initial.name}»?`;
    if (!confirm(msg)) return;
    await deleteAccount(initial.id!);
    toast('Рахунок видалено');
    onClose();
  }

  return (
    <Sheet title={isNew ? 'Новий рахунок' : 'Рахунок'} onClose={onClose}>
      <label className="field">
        <span className="lbl">Назва</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Напр. Монобанк, Готівка" autoFocus={isNew} />
      </label>

      <div className="section-title" style={{ marginTop: 14 }}>Тип</div>
      <div className="kind-row">
        {KINDS.map((k) => (
          <button key={k} className={kind === k ? 'on' : ''} onClick={() => pickKind(k)}>
            <span>{KIND_ICON[k]}</span>{KIND_LABEL[k]}
          </button>
        ))}
      </div>

      <div className="section-title">Валюта</div>
      {isNew ? (
        <div className="cur-switch">
          {(['UAH', 'USD', 'EUR'] as const).map((c) => (
            <button key={c} className={currency === c ? 'on' : ''} onClick={() => setCurrency(c)}>
              {c === 'UAH' ? '₴ гривня' : c === 'USD' ? '$ долар' : '€ євро'}
            </button>
          ))}
        </div>
      ) : (
        <div className="faint" style={{ fontSize: 14, margin: '0 4px' }}>
          {currency === 'UAH' ? '₴ гривня' : currency === 'USD' ? '$ долар' : '€ євро'} (валюту наявного рахунку змінити не можна)
        </div>
      )}

      <div className="section-title">{isNew ? 'Скільки зараз на рахунку' : 'Коригування балансу'}</div>
      <label className="field">
        <span className="lbl">Баланс</span>
        <input inputMode="decimal" value={balance} onChange={(e) => setBalance(e.target.value)} placeholder="0" />
        <span className="faint">{currency === 'UAH' ? '₴' : currency === 'USD' ? '$' : '€'}</span>
      </label>
      {!isNew && (
        <div className="faint" style={{ fontSize: 12, margin: '6px 4px 0', lineHeight: 1.4 }}>
          Вкажіть, скільки реально є на рахунку зараз.
          {diff !== 0 && <> Зміна: <b style={{ color: diff > 0 ? 'var(--income)' : 'var(--danger)' }}>{diff > 0 ? '+' : '−'}{formatAccount(Math.abs(diff), currency)}</b></>}
        </div>
      )}

      <button className="btn primary" style={{ marginTop: 18, opacity: name.trim() ? 1 : 0.5 }} onClick={save}>Зберегти</button>
      {!isNew && <button className="btn danger" onClick={remove}>Видалити рахунок</button>}
    </Sheet>
  );
}
