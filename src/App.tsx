import { useEffect, useRef, useState } from 'react';
import type { Transaction, TxType } from './db';
import AddSheet from './components/AddSheet';
import { IconChart, IconHome, IconList, IconPlus, IconWallet } from './components/Icons';
import Home from './screens/Home';
import Records from './screens/Records';
import Stats from './screens/Stats';
import Settings from './screens/Settings';
import Capital from './screens/Capital';
import LockScreen from './components/LockScreen';
import PendingSheet from './components/PendingSheet';
import { CurrencyProvider } from './components/Money';
import PlanningSheets, { type PlanningKind } from './components/Planning';
import { processRecurring } from './recurring';
import { ensureRegularExpectations } from './future';
import { plural } from './format';
import { getLockConfig, lockSupported } from './lock';

type Tab = 'home' | 'records' | 'capital' | 'stats' | 'settings';

export default function App() {
  const [tab, setTab] = useState<Tab>('home');
  // З якими фільтрами відкрити «Записи» (наприклад, «Детальніше» з головної — лише доходи)
  const [recordsFilter, setRecordsFilter] = useState<{ type: TxType | 'all'; n: number }>({ type: 'all', n: 0 });
  const [sheet, setSheet] = useState<{ editing?: Transaction; unpaid?: boolean } | null>(null);
  const [pendingOpen, setPendingOpen] = useState(false);
  const [plan, setPlan] = useState<PlanningKind | null>(null);

  // Регулярні платежі з автозаписом: перевіряємо при запуску й коли додаток знову відкрили
  useEffect(() => {
    const run = () => {
      processRecurring().then((n) => n > 0 && toast(`Автоматично записано: ${plural(n, 'регулярний платіж', 'регулярні платежі', 'регулярних платежів')}`)).catch(() => {});
      ensureRegularExpectations().catch(() => {}); // очікування від постійних клієнтів на цей і наступний місяць
    };
    run();
    const onVis = () => { if (!document.hidden) run(); };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Запам'ятовуємо останній тип запису (витрата/дохід), щоб наступного разу відкривався він
  const [lastType, setLastType] = useState<TxType>(() => (localStorage.getItem('lastType') as TxType) || 'expense');
  const [toastMsg, setToastMsg] = useState('');
  const toastTimer = useRef<number>(0);

  const toast = (m: string) => {
    setToastMsg(m);
    clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToastMsg(''), 2200);
  };

  // Гортається вся сторінка (див. коментар у styles.css) — при зміні вкладки повертаємось угору
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => { window.scrollTo(0, 0); }, [tab]);

  // Блокування: при запуску, і якщо додаток був згорнутий довше хвилини
  const [locked, setLocked] = useState(() => !!getLockConfig() && lockSupported());
  useEffect(() => {
    let hiddenAt = 0;
    const onVis = () => {
      if (document.hidden) hiddenAt = Date.now();
      else if (getLockConfig() && lockSupported() && hiddenAt && Date.now() - hiddenAt > 60_000) setLocked(true);
    };
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  if (locked) return <LockScreen onUnlock={() => setLocked(false)} />;

  const openTab = (t: Tab) => {
    if (t === 'records') setRecordsFilter((f) => ({ type: 'all', n: f.n + 1 }));
    setTab(t);
  };

  return (
    <CurrencyProvider>
      {() => (
      <>
      <div className="shell">
      <div className="scroller" ref={scrollRef}>
      <main className="app">
        {tab === 'home' && (
          <Home
            onOpen={(t) => setSheet({ editing: t })}
            onShowAll={(type) => { setRecordsFilter((f) => ({ type, n: f.n + 1 })); setTab('records'); }}
            onPending={() => setPendingOpen(true)}
            onPlan={setPlan}
            onCapital={() => setTab('capital')}
            onSettings={() => setTab('settings')}
            toast={toast}
          />
        )}
        {tab === 'records' && (
          <Records key={recordsFilter.n} initialType={recordsFilter.type} onOpen={(t) => setSheet({ editing: t })} />
        )}
        {tab === 'capital' && <Capital toast={toast} />}
        {tab === 'stats' && <Stats />}
        {tab === 'settings' && <Settings toast={toast} onBack={() => setTab('home')} />}
      </main>
      </div>

      <nav className="tabbar">
        <div className="tabbar-inner">
          <button className={`tab ${tab === 'home' ? 'active' : ''}`} onClick={() => openTab('home')}><IconHome />Головна</button>
          <button className={`tab ${tab === 'records' ? 'active' : ''}`} onClick={() => openTab('records')}><IconList />Записи</button>
          <button className="fab" onClick={() => setSheet({})} aria-label="Додати запис"><IconPlus /></button>
          <button className={`tab ${tab === 'capital' ? 'active' : ''}`} onClick={() => openTab('capital')}><IconWallet />Капітал</button>
          <button className={`tab ${tab === 'stats' ? 'active' : ''}`} onClick={() => openTab('stats')}><IconChart />Статистика</button>
        </div>
      </nav>
      </div>

      {plan && <PlanningSheets kind={plan} onClose={() => setPlan(null)} toast={toast} />}

      {pendingOpen && (
        <PendingSheet onClose={() => setPendingOpen(false)} onAdd={() => setSheet({ unpaid: true })} toast={toast} />
      )}

      {sheet && (
        <AddSheet
          key={sheet.editing?.id ?? (sheet.unpaid ? 'unpaid' : 'new')}
          editing={sheet.editing}
          presetUnpaid={sheet.unpaid}
          defaultType={lastType}
          onClose={() => setSheet(null)}
          onSaved={(m, type) => {
            toast(m);
            setLastType(type);
            localStorage.setItem('lastType', type);
          }}
        />
      )}

      {toastMsg && <div className="toast">{toastMsg}</div>}
          </>
      )}
    </CurrencyProvider>
  );
}
