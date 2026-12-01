import { useState } from 'react';
import Sheet from '../components/Sheet';
import { evaluate } from '../calc';
import { toKop } from '../format';
import PlanningSheets, { type PlanningKind } from '../components/Planning';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, nextCategoryOrder, type Category, type Client, type TxType } from '../db';
import { money, plural } from '../format';
import { useLookups } from '../hooks';
import { formatAccount } from '../accounts';
import { syncRegularPending, ensureRegularExpectations } from '../future';
import { exportBackup, lastBackupAt, readBackup, restoreBackup } from '../backup';
import { getLockConfig, lockSupported } from '../lock';
import ImportSheet from '../components/ImportSheet';
import SecuritySheet from '../components/SecuritySheet';
import { CurrencySwitch } from '../components/Money';
import { BAR_OFFSET_STEP, getBarOffset, setBarOffset, viewportFirst, viewportInfo, type ViewportInfo } from '../viewport';

const EMOJIS = [
  '🍔', '🛒', '☕', '🍕', '🚕', '🚌', '⛽', '🚗', '📷', '🎥', '💻', '🎧', '📱', '💡', '🏠', '🧾',
  '📣', '🎁', '💐', '👕', '👟', '💇', '🎮', '🎬', '✈️', '🏔️', '🏨', '💊', '🏋️', '📚', '🐶', '📦',
  '📸', '🎬', '✂️', '🖼️', '🔑', '💼', '💰', '💳', '🤝', '⭐', '🎓', '🛠️', '🎨', '🎤', '🧳', '❤️',
];
const COLORS = ['#3b82f6', '#6366f1', '#8b5cf6', '#a855f7', '#ec4899', '#f43f5e', '#f59e0b', '#eab308', '#84cc16', '#10b981', '#14b8a6', '#06b6d4', '#64748b', '#94a3b8'];

export default function Settings({ toast, onBack }: { toast: (m: string) => void; onBack: () => void }) {
  const { categories, clients } = useLookups();
  const [catType, setCatType] = useState<TxType>('expense');
  const [editCat, setEditCat] = useState<Partial<Category> | null>(null);
  const [editClient, setEditClient] = useState<Client | null>(null);
  const [importing, setImporting] = useState(false);
  const [plan, setPlan] = useState<PlanningKind | null>(null);
  const [security, setSecurity] = useState(false);
  const [lockCfg, setLockCfg] = useState(getLockConfig());
  const [lastBackup, setLastBackup] = useState(lastBackupAt());
  const backupOld = !lastBackup || Date.now() - lastBackup > 14 * 86400000;

  async function doExport() {
    const res = await exportBackup();
    if (res !== 'cancelled') {
      setLastBackup(lastBackupAt());
      toast(res === 'shared' ? 'Копію збережено' : 'Файл копії завантажено');
    }
  }

  async function doRestore(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const data = await readBackup(file);
      const when = new Date(data.exportedAt).toLocaleString('uk-UA');
      if (!confirm(`Відновити копію від ${when} (${data.transactions.length} записів)?\n\nУСІ поточні дані буде замінено даними з копії.`)) return;
      await restoreBackup(data);
      toast('Дані відновлено');
    } catch (err) {
      alert((err as Error).message);
    }
  }

  const all = useLiveQuery(() => db.transactions.toArray(), []) ?? [];
  const clientStats = new Map<number, { count: number; sum: number }>();
  all.forEach((t) => {
    if (!t.clientId) return;
    const s = clientStats.get(t.clientId) ?? { count: 0, sum: 0 };
    s.count++;
    s.sum += t.type === 'income' ? t.amount : 0;
    clientStats.set(t.clientId, s);
  });
  // Постійні клієнти — першими, далі за сумою доходу
  const sortedClients = [...clients].sort((a, b) =>
    Number(!!b.regular) - Number(!!a.regular) || (clientStats.get(b.id!)?.sum ?? 0) - (clientStats.get(a.id!)?.sum ?? 0));

  const visible = categories.filter((c) => c.type === catType && !c.archived);
  const archived = categories.filter((c) => c.type === catType && c.archived);

  return (
    <>
      <button className="link back-link" onClick={onBack}>‹ Головна</button>
      <h1 className="screen-title">Налаштування</h1>

      <div className="section-title" style={{ marginTop: 0 }}>Валюта показу</div>
      <div className="card">
        <CurrencySwitch />
        <div className="faint" style={{ fontSize: 12, marginTop: 8, lineHeight: 1.4 }}>
          Усі суми в додатку буде перераховано за курсом. Записи зберігаються в гривнях — нічого не змінюється.
        </div>
      </div>

      <div className="section-title">Категорії</div>
      <div className="seg" style={{ marginBottom: 10 }}>
        <button className={catType === 'expense' ? 'on' : ''} onClick={() => setCatType('expense')}>Витрати</button>
        <button className={catType === 'income' ? 'on' : ''} onClick={() => setCatType('income')}>Доходи</button>
      </div>
      <div className="list">
        {visible.map((c) => (
          <button key={c.id} className="row" onClick={() => setEditCat(c)}>
            <span className="row-ic" style={{ background: c.color + '2e' }}>{c.icon}</span>
            <span className="grow">{c.name}</span>
            <span className="chev">›</span>
          </button>
        ))}
        <button className="row" onClick={() => setEditCat({ type: catType, icon: catType === 'income' ? '💰' : '📦', color: COLORS[0], name: '' })}>
          <span className="row-ic" style={{ background: 'var(--card-2)', color: 'var(--accent-2)' }}>＋</span>
          <span className="grow" style={{ color: 'var(--accent-2)', fontWeight: 600 }}>Нова категорія</span>
        </button>
      </div>
      {archived.length > 0 && (
        <>
          <div className="section-title">Приховані</div>
          <div className="list">
            {archived.map((c) => (
              <button key={c.id} className="row" onClick={() => setEditCat(c)} style={{ opacity: 0.6 }}>
                <span className="row-ic" style={{ background: c.color + '2e' }}>{c.icon}</span>
                <span className="grow">{c.name}</span>
                <span className="chev">›</span>
              </button>
            ))}
          </div>
        </>
      )}

      <div className="section-title" style={{ display: 'flex', justifyContent: 'space-between' }}>
        <span>Клієнти</span>
        <button className="link" style={{ fontSize: 13, padding: 0, textTransform: 'none', letterSpacing: 0 }}
          onClick={() => setEditClient({ name: '', createdAt: Date.now(), regular: { amount: 0, currency: 'UAH' } })}>+ Постійний клієнт</button>
      </div>
      {sortedClients.length === 0 ? (
        <div className="card faint" style={{ fontSize: 14, lineHeight: 1.5 }}>
          Клієнти з'являться тут автоматично, коли ви вкажете клієнта в доході.
        </div>
      ) : (
        <div className="list">
          {sortedClients.map((c) => {
            const s = clientStats.get(c.id!);
            return (
              <button key={c.id} className="row" onClick={() => setEditClient(c)}>
                <span className="row-ic" style={{ background: 'var(--card-2)' }}>{c.regular ? '⭐' : '👤'}</span>
                <span className="grow">
                  <div>{c.name}</div>
                  <div className="faint" style={{ fontSize: 13 }}>
                    {c.regular && <span style={{ color: 'var(--accent-2)' }}>{formatAccount(c.regular.amount, c.regular.currency)}/міс{c.regular.day ? `, ${c.regular.day}-го` : ''} · </span>}
                    {plural(s?.count ?? 0, 'запис', 'записи', 'записів')}
                  </div>
                </span>
                <span className="num income" style={{ fontWeight: 600 }}>{money(s?.sum ?? 0)}</span>
              </button>
            );
          })}
        </div>
      )}

      <div className="section-title">Планування</div>
      <div className="list">
        {([
          ['budgets', '📊', 'Бюджети на категорії'],
          ['recurring', '🔁', 'Регулярні платежі'],
          ['goals', '🎯', 'Цілі накопичення'],
          ['templates', '⭐', 'Шаблони записів'],
        ] as [PlanningKind, string, string][]).map(([k, ic, label]) => (
          <button key={k} className="row" onClick={() => setPlan(k)}>
            <span className="row-ic" style={{ background: 'var(--card-2)' }}>{ic}</span>
            <span className="grow">{label}</span>
            <span className="chev">›</span>
          </button>
        ))}
      </div>

      <div className="section-title">Нижня панель</div>
      <BarAdjust />

      <div className="section-title">Безпека</div>
      <div className="list">
        <button className="row switch-row" onClick={() => (lockSupported() ? setSecurity(true) : alert(
          "Face ID і PIN запрацюють, коли додаток буде відкрито через захищене з'єднання (https) — тобто після встановлення з інтернету. У режимі перевірки через Wi-Fi вони недоступні."))}>
          <span className="row-ic" style={{ background: 'var(--card-2)' }}>🔐</span>
          <span className="grow">Блокування (Face ID / PIN)</span>
          <span className="state">{lockCfg ? (lockCfg.credentialId ? 'Face ID' : 'PIN') : 'Вимкнено'}</span>
          <span className="chev">›</span>
        </button>
      </div>

      <div className="section-title">Дані</div>
      <div className="list">
        <button className="row" onClick={() => setImporting(true)}>
          <span className="row-ic" style={{ background: 'var(--card-2)' }}>📝</span>
          <span className="grow">Імпорт з нотаток</span>
          <span className="chev">›</span>
        </button>
        <button className="row" onClick={doExport}>
          <span className="row-ic" style={{ background: 'var(--card-2)' }}>💾</span>
          <span className="grow">
            <div>Зберегти резервну копію</div>
            <div className="faint" style={{ fontSize: 13 }}>
              {lastBackup ? `Остання: ${new Date(lastBackup).toLocaleDateString('uk-UA')}` : 'Ще не робили'}
            </div>
          </span>
          <span className="chev">›</span>
        </button>
        <label className="row" style={{ cursor: 'pointer' }}>
          <span className="row-ic" style={{ background: 'var(--card-2)' }}>♻️</span>
          <span className="grow">Відновити з копії</span>
          <span className="chev">›</span>
          <input type="file" accept="application/json,.json" hidden onChange={doRestore} />
        </label>
      </div>
      {backupOld && all.length > 0 && (
        <div className="import-check warn" style={{ margin: '8px 4px 0' }}>
          ⚠️ Резервну копію давно не робили. Якщо телефон загубиться, дані зникнуть разом з ним.
        </div>
      )}
      <div className="faint" style={{ fontSize: 13, lineHeight: 1.5, margin: '10px 4px 0' }}>
        🔒 Усі записи ({all.length}) зберігаються тільки на цьому пристрої й нікуди не надсилаються.
        Резервну копію збережіть у «Файли» (iCloud Drive) або надішліть собі в Telegram.
      </div>
      <div className="card faint diag-box">
        <div style={{ fontWeight: 600, marginBottom: 4 }}>Діагностика екрана</div>
        <DiagLine label="запуск" v={viewportFirst()} />
        <DiagLine label="зараз" v={viewportInfo()} />
        екран {viewportInfo().screenH} · верх {viewportInfo().safeTop} · низ {viewportInfo().safeBottom} ·
        {viewportInfo().standalone ? ' додаток' : ' Safari'} · iOS {(navigator.userAgent.match(/OS (\d+[_\d]*)/)?.[1] ?? '?').replace(/_/g, '.')}
      </div>

      {plan && <PlanningSheets kind={plan} onClose={() => setPlan(null)} toast={toast} />}
      {importing && <ImportSheet onClose={() => setImporting(false)} toast={toast} />}
      {security && <SecuritySheet onClose={() => { setSecurity(false); setLockCfg(getLockConfig()); }} toast={toast} />}
      {editCat && <CategoryEditor initial={editCat} onClose={() => setEditCat(null)} toast={toast} />}
      {editClient && <ClientEditor client={editClient} count={clientStats.get(editClient.id!)?.count ?? 0} onClose={() => setEditClient(null)} toast={toast} />}
    </>
  );
}

// ---------------- Редактор категорії ----------------

function CategoryEditor({ initial, onClose, toast }: { initial: Partial<Category>; onClose: () => void; toast: (m: string) => void }) {
  const [name, setName] = useState(initial.name ?? '');
  const [icon, setIcon] = useState(initial.icon ?? '📦');
  const [color, setColor] = useState(initial.color ?? COLORS[0]);
  const [budget, setBudget] = useState(initial.budget ? String(initial.budget / 100) : '');
  const isNew = !initial.id;
  const isExpense = initial.type === 'expense';

  async function save() {
    const n = name.trim();
    if (!n) return;
    const b = evaluate(budget);
    const budgetKop = isExpense && b && b > 0 ? toKop(b) : undefined;
    if (isNew) {
      await db.categories.add({ name: n, icon, color, type: initial.type!, order: await nextCategoryOrder(), budget: budgetKop });
      toast('Категорію додано');
    } else {
      await db.categories.update(initial.id!, { name: n, icon, color, budget: budgetKop });
      toast('Категорію збережено');
    }
    onClose();
  }

  async function remove() {
    const used = await db.transactions.where('categoryId').equals(initial.id!).count();
    if (used > 0) {
      if (!confirm(`Категорія використовується в ${used} записах. Її буде приховано, а записи залишаться. Продовжити?`)) return;
      await db.categories.update(initial.id!, { archived: true });
      toast('Категорію приховано');
    } else {
      if (!confirm('Видалити категорію?')) return;
      await db.categories.delete(initial.id!);
      toast('Категорію видалено');
    }
    onClose();
  }

  async function restore() {
    await db.categories.update(initial.id!, { archived: false });
    toast('Категорію повернуто');
    onClose();
  }

  return (
    <Sheet title={isNew ? 'Нова категорія' : 'Категорія'} onClose={onClose}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
        <span className="row-ic" style={{ width: 52, height: 52, fontSize: 26, background: color + '2e' }}>{icon}</span>
        <label className="field" style={{ flex: 1 }}>
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Назва категорії" autoFocus={isNew} />
        </label>
      </div>
      {isExpense && (
        <>
          <label className="field" style={{ marginBottom: 4 }}>
            <span className="lbl">Ліміт / міс</span>
            <input inputMode="decimal" value={budget} onChange={(e) => setBudget(e.target.value)} placeholder="Без ліміту" />
            <span className="faint">₴</span>
          </label>
          <div className="faint" style={{ fontSize: 12, margin: '0 4px 14px' }}>
            На головній буде видно, скільки з ліміту вже витрачено цього місяця.
          </div>
        </>
      )}
      <div className="section-title" style={{ marginTop: 0 }}>Іконка</div>
      <div className="emoji-grid">
        {EMOJIS.map((e, i) => (
          <button key={i} className={icon === e ? 'on' : ''} onClick={() => setIcon(e)}>{e}</button>
        ))}
      </div>
      <div className="section-title">Колір</div>
      <div className="color-row">
        {COLORS.map((c) => (
          <button key={c} className={color === c ? 'on' : ''} style={{ background: c }} onClick={() => setColor(c)} aria-label={c} />
        ))}
      </div>
      <button className="btn primary" style={{ marginTop: 20, opacity: name.trim() ? 1 : 0.5 }} onClick={save}>Зберегти</button>
      {!isNew && (initial.archived ? (
        <button className="btn" onClick={restore}>Повернути категорію</button>
      ) : (
        <button className="btn danger" onClick={remove}>Видалити</button>
      ))}
    </Sheet>
  );
}

// ---------------- Редактор клієнта ----------------

function ClientEditor({ client, count, onClose, toast }: { client: Client; count: number; onClose: () => void; toast: (m: string) => void }) {
  const { categories } = useLookups();
  const isNew = !client.id;
  const [name, setName] = useState(client.name);
  const [isRegular, setIsRegular] = useState(!!client.regular);
  const [amount, setAmount] = useState(client.regular?.amount ? String(client.regular.amount / 100).replace('.', ',') : '');
  const [currency, setCurrency] = useState<'UAH' | 'USD' | 'EUR'>(client.regular?.currency ?? 'UAH');
  const [day, setDay] = useState(client.regular?.day ? String(client.regular.day) : '');
  const incomeCats = categories.filter((c) => c.type === 'income' && !c.archived);
  const [chosenCat, setCategoryId] = useState<number | undefined>(client.regular?.categoryId);
  // Категорії завантажуються асинхронно — типову («Зарплата») визначаємо під час кожного показу
  const categoryId = chosenCat ?? incomeCats.find((c) => c.name.toLowerCase() === 'зарплата')?.id ?? incomeCats[0]?.id;
  const amountKop = (() => {
    const v = Number(amount.replace(/\s|\u00a0/g, '').replace(',', '.'));
    return amount.trim() && Number.isFinite(v) && v > 0 ? Math.round(v * 100) : null;
  })();
  const dayNum = day ? Math.min(31, Math.max(1, parseInt(day) || 1)) : undefined;
  const canSave = !!name.trim() && (!isRegular || !!amountKop);

  async function save() {
    const n = name.trim();
    if (!canSave) return;
    const regular = isRegular
      ? { amount: amountKop!, currency, day: dayNum, categoryId, generatedThrough: client.regular?.generatedThrough }
      : undefined;
    const all = await db.clients.toArray();
    const twin = all.find((c) => c.id !== client.id && c.name.toLowerCase() === n.toLowerCase());
    let id = client.id;
    if (twin && isNew) {
      // Клієнт з таким ім'ям уже є — робимо його постійним
      id = twin.id;
      await db.clients.update(twin.id!, { regular: regular ? { ...regular, generatedThrough: twin.regular?.generatedThrough } : twin.regular });
    } else if (twin) {
      // Такий клієнт уже є — пропонуємо об'єднати
      if (!confirm(`Клієнт «${twin.name}» вже існує. Об'єднати записи в одного клієнта?`)) return;
      await db.transaction('rw', db.transactions, db.clients, db.pending, async () => {
        await db.transactions.where('clientId').equals(client.id!).modify({ clientId: twin.id });
        await db.pending.where('clientId').equals(client.id!).modify({ clientId: twin.id });
        await db.clients.delete(client.id!);
      });
      toast('Клієнтів об\'єднано');
      onClose();
      return;
    } else if (isNew) {
      id = await db.clients.add({ name: n, createdAt: Date.now(), regular });
    } else {
      await db.clients.update(client.id!, { name: n, regular });
    }
    const saved = await db.clients.get(id!);
    if (saved) await syncRegularPending(saved); // оновити/прибрати майбутні очікування за новими умовами
    await ensureRegularExpectations();
    toast(isRegular ? 'Постійного клієнта збережено' : 'Збережено');
    onClose();
  }

  async function remove() {
    const msg = count > 0
      ? `Видалити клієнта? ${count} записів залишаться, але без клієнта.`
      : 'Видалити клієнта?';
    if (!confirm(msg)) return;
    await db.transaction('rw', db.transactions, db.clients, db.pending, async () => {
      await db.transactions.where('clientId').equals(client.id!).modify((t) => { delete t.clientId; });
      // Майбутні автоматичні очікування цього клієнта більше не потрібні
      await db.pending.where('clientId').equals(client.id!).filter((p) => !!p.auto && p.amount === p.total).delete();
      await db.clients.delete(client.id!);
    });
    toast('Клієнта видалено');
    onClose();
  }

  return (
    <Sheet title={isNew ? 'Постійний клієнт' : 'Клієнт'} onClose={onClose}>
      <label className="field">
        <span className="lbl">Назва</span>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Напр. Віп рент" autoFocus={isNew} />
      </label>

      <button className={`toggle-chip ${isRegular ? 'on' : ''}`} style={{ marginTop: 12 }} onClick={() => setIsRegular(!isRegular)}>
        ⭐ {isRegular ? 'Постійний клієнт — фіксована сума щомісяця' : 'Зробити постійним клієнтом'}
      </button>

      {isRegular && (
        <div style={{ marginTop: 10, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div className="field" style={{ margin: 0 }}>
            <span className="lbl">Сума</span>
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Напр. 15000" />
            <div className="cur-switch" style={{ flex: 'none' }}>
              {(['UAH', 'USD', 'EUR'] as const).map((c) => (
                <button key={c} className={currency === c ? 'on' : ''} onClick={() => setCurrency(c)}>{c === 'UAH' ? '₴' : c === 'USD' ? '$' : '€'}</button>
              ))}
            </div>
          </div>
          <label className="field" style={{ margin: 0 }}>
            <span className="lbl">Періодичність</span>
            <span className="muted">щомісяця</span>
          </label>
          <label className="field" style={{ margin: 0 }}>
            <span className="lbl">День виплати</span>
            <input type="number" inputMode="numeric" min={1} max={31} value={day} onChange={(e) => setDay(e.target.value)} placeholder="необов'язково" />
          </label>
          <label className="field" style={{ margin: 0 }}>
            <span className="lbl">Категорія</span>
            <select value={categoryId} onChange={(e) => setCategoryId(Number(e.target.value))}>
              {incomeCats.map((c) => <option key={c.id} value={c.id}>{c.icon} {c.name}</option>)}
            </select>
          </label>
          <div className="faint" style={{ fontSize: 12, lineHeight: 1.5, margin: '0 4px' }}>
            Додаток сам додасть очікуване надходження на поточний і наступний місяць
            {dayNum ? ` (на ${dayNum}-те число)` : ' (без дня виплати — на останній день місяця)'}.
            Під час додавання доходу від цього клієнта сума підставиться автоматично.
          </div>
        </div>
      )}

      <button className="btn primary" style={{ marginTop: 16, opacity: canSave ? 1 : 0.5 }} onClick={save}>Зберегти</button>
      {!isNew && <button className="btn danger" onClick={remove}>Видалити клієнта</button>}
    </Sheet>
  );
}


/** Ручне підлаштування положення нижньої панелі (iPhone у режимі «на початковому екрані» поводиться по-різному) */
function BarAdjust() {
  const [offset, setOffset] = useState(getBarOffset());
  const change = (v: number | null) => { setBarOffset(v); setOffset(getBarOffset()); };
  return (
    <div className="card">
      <div className="bar-adjust">
        <button onClick={() => change(offset - BAR_OFFSET_STEP)}>▲ Вище</button>
        <span className="val num">{offset === 0 ? 'стандартно' : `${offset > 0 ? 'нижче' : 'вище'} на ${Math.abs(offset)}`}</span>
        <button onClick={() => change(offset + BAR_OFFSET_STEP)}>▼ Нижче</button>
      </div>
      <div className="faint" style={{ fontSize: 12, marginTop: 8, lineHeight: 1.5 }}>
        Натискайте й дивіться на панель унизу — вона рухається одразу. Якщо підписи під значками почали ховатися — поверніть на крок вище.{' '}
        <button className="link" style={{ fontSize: 12, padding: 0 }} onClick={() => change(null)}>Скинути</button>
      </div>
    </div>
  );
}

/** Рядок діагностики розмірів екрана (для пошуку причини «стрибка» нижньої панелі на iPhone) */
function DiagLine({ label, v }: { label: string; v: ViewportInfo | null }) {
  if (!v) return null;
  return (
    <div>
      {label} ({v.at} мс): вікно {v.innerH}/{v.clientH} · шар {v.fixedH} · vv {v.vvH}+{v.vvTop} · body {v.bodyH}
    </div>
  );
}
