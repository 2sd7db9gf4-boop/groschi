import { useState } from 'react';
import Sheet from '../components/Sheet';
import { evaluate } from '../calc';
import { toKop } from '../format';
import PlanningSheets, { type PlanningKind } from '../components/Planning';
import { useLiveQuery } from 'dexie-react-hooks';
import { db, nextCategoryOrder, type Category, type Client, type TxType } from '../db';
import { money, plural } from '../format';
import { useLookups } from '../hooks';
import { exportBackup, lastBackupAt, readBackup, restoreBackup } from '../backup';
import { getLockConfig, lockSupported } from '../lock';
import ImportSheet from '../components/ImportSheet';
import SecuritySheet from '../components/SecuritySheet';
import { CurrencySwitch } from '../components/Money';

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
  const sortedClients = [...clients].sort((a, b) => (clientStats.get(b.id!)?.sum ?? 0) - (clientStats.get(a.id!)?.sum ?? 0));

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

      <div className="section-title">Клієнти</div>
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
                <span className="row-ic" style={{ background: 'var(--card-2)' }}>👤</span>
                <span className="grow">
                  <div>{c.name}</div>
                  <div className="faint" style={{ fontSize: 13 }}>{plural(s?.count ?? 0, 'запис', 'записи', 'записів')}</div>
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
  const [name, setName] = useState(client.name);

  async function save() {
    const n = name.trim();
    if (!n) return;
    const all = await db.clients.toArray();
    const twin = all.find((c) => c.id !== client.id && c.name.toLowerCase() === n.toLowerCase());
    if (twin) {
      // Такий клієнт уже є — пропонуємо об'єднати
      if (!confirm(`Клієнт «${twin.name}» вже існує. Об'єднати записи в одного клієнта?`)) return;
      await db.transaction('rw', db.transactions, db.clients, async () => {
        await db.transactions.where('clientId').equals(client.id!).modify({ clientId: twin.id });
        await db.clients.delete(client.id!);
      });
      toast('Клієнтів об\'єднано');
    } else {
      await db.clients.update(client.id!, { name: n });
      toast('Збережено');
    }
    onClose();
  }

  async function remove() {
    const msg = count > 0
      ? `Видалити клієнта? ${count} записів залишаться, але без клієнта.`
      : 'Видалити клієнта?';
    if (!confirm(msg)) return;
    await db.transaction('rw', db.transactions, db.clients, async () => {
      await db.transactions.where('clientId').equals(client.id!).modify((t) => { delete t.clientId; });
      await db.clients.delete(client.id!);
    });
    toast('Клієнта видалено');
    onClose();
  }

  return (
    <Sheet title="Клієнт" onClose={onClose}>
      <label className="field">
        <span className="lbl">Ім'я</span>
        <input value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <button className="btn primary" style={{ marginTop: 16 }} onClick={save}>Зберегти</button>
      <button className="btn danger" onClick={remove}>Видалити</button>
    </Sheet>
  );
}

