import { createContext, useContext, useState, type ReactNode } from 'react';
import { money } from '../format';
import { convertFromUah, formatForeign, rateStr, refreshRates, useRates, type Rates } from '../rates';

/**
 * <Money kop={...} /> — сума в гривнях, яку можна натиснути,
 * щоб побачити її в доларах і євро за актуальним курсом.
 */

type Show = (kop: number, rect: DOMRect) => void;
const Ctx = createContext<Show>(() => {});

export function Money({ kop, sign, className }: { kop: number; sign?: boolean; className?: string }) {
  const show = useContext(Ctx);
  return (
    <span
      role="button"
      tabIndex={0}
      className={`money-tap ${className ?? ''}`}
      onClick={(e) => {
        e.stopPropagation();
        show(kop, e.currentTarget.getBoundingClientRect());
      }}
    >
      {money(kop, { sign })}
    </span>
  );
}

export function CurrencyProvider({ children }: { children: ReactNode }) {
  const initial = useRates();
  const [rates, setRates] = useState<Rates | null>(null);
  const [state, setState] = useState<{ kop: number; rect: DOMRect } | null>(null);
  const [loading, setLoading] = useState(false);
  const r = rates ?? initial;

  async function update() {
    setLoading(true);
    const fresh = await refreshRates(true);
    if (fresh) setRates(fresh);
    setLoading(false);
  }

  // Позиція підказки: під сумою, а якщо внизу екрана — над нею
  let style: React.CSSProperties = {};
  if (state) {
    const W = Math.min(300, window.innerWidth - 24);
    const left = Math.max(12, Math.min(window.innerWidth - W - 12, state.rect.left + state.rect.width / 2 - W / 2));
    const below = state.rect.bottom + 180 < window.innerHeight;
    style = below
      ? { left, width: W, top: state.rect.bottom + 8 }
      : { left, width: W, bottom: window.innerHeight - state.rect.top + 8 };
  }

  return (
    <Ctx.Provider value={(kop, rect) => { setState({ kop, rect }); refreshRates().then((x) => x && setRates(x)); }}>
      {children}
      {state && (
        <>
          <div className="pop-overlay" onClick={() => setState(null)} />
          <div className="currency-pop" style={style} onClick={() => setState(null)}>
            <div className="cp-uah num">{money(state.kop)}</div>
            {r ? (
              <>
                <div className="cp-row num">
                  <span>{formatForeign(convertFromUah(state.kop, r.USD.mid), 'USD')}</span>
                  <span>{formatForeign(convertFromUah(state.kop, r.EUR.mid), 'EUR')}</span>
                </div>
                <div className="cp-meta">
                  {r.source}: $ {rateStr(r.USD.buy)}{r.USD.buy !== r.USD.sell && ` / ${rateStr(r.USD.sell)}`} · € {rateStr(r.EUR.buy)}{r.EUR.buy !== r.EUR.sell && ` / ${rateStr(r.EUR.sell)}`}
                  <br />
                  Оновлено {new Date(r.updatedAt).toLocaleString('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  {' · '}
                  <button className="link" style={{ fontSize: 12, padding: 0 }} onClick={(e) => { e.stopPropagation(); update(); }}>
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
