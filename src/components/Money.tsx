import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { money, setDisplay, uah, type DisplayCur } from '../format';
import { cachedRates, convertFromUah, formatForeign, rateStr, refreshRates, type Rates } from '../rates';

/**
 * Валюта показу (₴ / $ / €) для всього додатка + віконце з курсом при натисканні на суму.
 *
 * Вибір валюти зберігається на телефоні (переживає перезапуск).
 * Якщо курсу немає (не було інтернету при першому запуску) — суми лишаються в гривнях,
 * а перемикач показує зрозуміле попередження.
 */

const DISPLAY_KEY = 'groshi-display-currency';

interface CurrencyCtx {
  /** Що обрав користувач */
  chosen: DisplayCur;
  /** Що реально показуємо (може бути UAH, якщо курсу немає) */
  shown: DisplayCur;
  rates: Rates | null;
  loading: boolean;
  setChosen: (c: DisplayCur) => void;
  refresh: () => void;
  showPopover: (kop: number, rect: DOMRect) => void;
}

const Ctx = createContext<CurrencyCtx>(null as unknown as CurrencyCtx);
export const useCurrency = () => useContext(Ctx);

export function Money({ kop, sign, className }: { kop: number; sign?: boolean; className?: string }) {
  const { showPopover } = useCurrency();
  return (
    <span
      role="button"
      tabIndex={0}
      className={`money-tap ${className ?? ''}`}
      onClick={(e) => {
        e.stopPropagation();
        showPopover(kop, e.currentTarget.getBoundingClientRect());
      }}
    >
      {money(kop, { sign })}
    </span>
  );
}

/** Перемикач ₴ / $ / € + попередження, якщо курсу немає */
export function CurrencySwitch({ compact }: { compact?: boolean }) {
  const { chosen, shown, rates, loading, setChosen, refresh } = useCurrency();
  const missing = chosen !== shown;
  return (
    <div className={compact ? 'cur-switch-wrap compact' : 'cur-switch-wrap'}>
      <div className="cur-switch" role="group" aria-label="Валюта показу">
        {(['UAH', 'USD', 'EUR'] as DisplayCur[]).map((c) => (
          <button key={c} className={chosen === c ? 'on' : ''} onClick={() => setChosen(c)}>
            {c === 'UAH' ? '₴' : c === 'USD' ? '$' : '€'}
          </button>
        ))}
      </div>
      {missing && (
        <div className="cur-warning">
          ⚠️ Немає курсу {chosen === 'USD' ? 'долара' : 'євро'} — суми показано в гривнях.{' '}
          <button className="link" onClick={refresh}>{loading ? 'завантажую…' : 'спробувати ще'}</button>
        </div>
      )}
      {!compact && !missing && rates && (
        <div className="faint" style={{ fontSize: 12, marginTop: 6 }}>
          Курс {rates.source}: $ {rateStr(rates.USD.mid)} · € {rateStr(rates.EUR.mid)} ·{' '}
          {new Date(rates.updatedAt).toLocaleString('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
        </div>
      )}
    </div>
  );
}

/**
 * children — функція: провайдер викликає її при кожній зміні валюти, тож усі екрани
 * перемальовуються з новими сумами, але НЕ перезапускаються (вибраний місяць, період тощо зберігаються).
 */
export function CurrencyProvider({ children }: { children: () => ReactNode }) {
  const [rates, setRates] = useState<Rates | null>(cachedRates);
  const [chosen, setChosenState] = useState<DisplayCur>(() => (localStorage.getItem(DISPLAY_KEY) as DisplayCur) || 'UAH');
  const [loading, setLoading] = useState(false);
  const [pop, setPop] = useState<{ kop: number; rect: DOMRect } | null>(null);

  function refresh(force = true) {
    setLoading(true);
    refreshRates(force).then((r) => {
      if (r) setRates(r);
      setLoading(false);
    });
  }

  // Оновлюємо курс при запуску (не частіше ніж раз на годину — див. rates.ts)
  useEffect(() => { refresh(false); }, []);

  const setChosen = (c: DisplayCur) => {
    setChosenState(c);
    localStorage.setItem(DISPLAY_KEY, c);
    if (c !== 'UAH' && !rates) refresh(true);
  };

  const rate = chosen === 'UAH' ? 1 : rates?.[chosen].mid ?? null;
  const shown: DisplayCur = rate ? chosen : 'UAH';
  // Встановлюємо валюту показу для функції money() перед рендером дочірніх компонентів
  setDisplay(shown, rate);

  // Позиція віконця: під сумою, а якщо внизу екрана — над нею
  let style: React.CSSProperties = {};
  if (pop) {
    const W = Math.min(300, window.innerWidth - 24);
    const left = Math.max(12, Math.min(window.innerWidth - W - 12, pop.rect.left + pop.rect.width / 2 - W / 2));
    const below = pop.rect.bottom + 180 < window.innerHeight;
    style = below ? { left, width: W, top: pop.rect.bottom + 8 } : { left, width: W, bottom: window.innerHeight - pop.rect.top + 8 };
  }

  const value: CurrencyCtx = {
    chosen, shown, rates, loading, setChosen, refresh: () => refresh(true),
    showPopover: (kop, rect) => { setPop({ kop, rect }); refreshRates().then((x) => x && setRates(x)); },
  };

  return (
    <Ctx.Provider value={value}>
      {children()}
      {pop && (
        <>
          <div className="pop-overlay" onClick={() => setPop(null)} />
          <div className="currency-pop" style={style} onClick={() => setPop(null)}>
            <div className="cp-uah num">{uah(pop.kop)}</div>
            {rates ? (
              <>
                <div className="cp-row num">
                  <span>{formatForeign(convertFromUah(pop.kop, rates.USD.mid), 'USD')}</span>
                  <span>{formatForeign(convertFromUah(pop.kop, rates.EUR.mid), 'EUR')}</span>
                </div>
                <div className="cp-meta">
                  {rates.source}: $ {rateStr(rates.USD.buy)}{rates.USD.buy !== rates.USD.sell && ` / ${rateStr(rates.USD.sell)}`} · € {rateStr(rates.EUR.buy)}{rates.EUR.buy !== rates.EUR.sell && ` / ${rateStr(rates.EUR.sell)}`}
                  <br />
                  Оновлено {new Date(rates.updatedAt).toLocaleString('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  {' · '}
                  <button className="link" style={{ fontSize: 12, padding: 0 }} onClick={(e) => { e.stopPropagation(); refresh(true); }}>
                    {loading ? 'оновлюю…' : 'оновити'}
                  </button>
                </div>
              </>
            ) : (
              <div className="cp-meta">Курс ще не завантажено — потрібен інтернет.</div>
            )}
          </div>
        </>
      )}
    </Ctx.Provider>
  );
}
