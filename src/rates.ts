import { useEffect, useState } from 'react';

/**
 * Курси валют. Основне джерело — Monobank (купівля/продаж), запасне — НБУ.
 * Курс зберігається на телефоні: без інтернету показується останній відомий.
 */

export type Currency = 'UAH' | 'USD' | 'EUR';

export interface RatePair {
  buy: number; // банк купує (ви продаєте валюту)
  sell: number; // банк продає (ви купуєте валюту)
  mid: number; // середній — для перерахунків
}

export interface Rates {
  USD: RatePair;
  EUR: RatePair;
  source: 'Monobank' | 'НБУ';
  updatedAt: number;
}

export const SYMBOL: Record<Currency, string> = { UAH: '₴', USD: '$', EUR: '€' };

const KEY = 'groshi-rates';
const FRESH_MS = 60 * 60 * 1000; // оновлюємо не частіше ніж раз на годину

export function cachedRates(): Rates | null {
  try {
    return JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch {
    return null;
  }
}

const pair = (buy: number, sell: number): RatePair => ({ buy, sell, mid: (buy + sell) / 2 });

async function fromMonobank(): Promise<Rates> {
  const res = await fetch('https://api.monobank.ua/bank/currency');
  if (!res.ok) throw new Error(String(res.status));
  const list: { currencyCodeA: number; currencyCodeB: number; rateBuy?: number; rateSell?: number }[] = await res.json();
  const get = (code: number) => {
    const r = list.find((x) => x.currencyCodeA === code && x.currencyCodeB === 980);
    if (!r?.rateBuy || !r?.rateSell) throw new Error('no rate');
    return pair(r.rateBuy, r.rateSell);
  };
  return { USD: get(840), EUR: get(978), source: 'Monobank', updatedAt: Date.now() };
}

async function fromNbu(): Promise<Rates> {
  const res = await fetch('https://bank.gov.ua/NBUStatService/v1/statdirectory/exchange?json');
  if (!res.ok) throw new Error(String(res.status));
  const list: { cc: string; rate: number }[] = await res.json();
  const get = (cc: string) => {
    const r = list.find((x) => x.cc === cc);
    if (!r) throw new Error('no rate');
    return pair(r.rate, r.rate);
  };
  return { USD: get('USD'), EUR: get('EUR'), source: 'НБУ', updatedAt: Date.now() };
}

let inflight: Promise<Rates | null> | null = null;

export function refreshRates(force = false): Promise<Rates | null> {
  const cached = cachedRates();
  if (!force && cached && Date.now() - cached.updatedAt < FRESH_MS) return Promise.resolve(cached);
  if (inflight) return inflight;
  inflight = (async () => {
    try {
      const r = await fromMonobank().catch(() => fromNbu());
      localStorage.setItem(KEY, JSON.stringify(r));
      return r;
    } catch {
      return cached; // немає інтернету — лишаємо старий курс
    } finally {
      inflight = null;
    }
  })();
  return inflight;
}

/** Хук: повертає курс (спочатку з пам'яті, потім оновлює з інтернету) */
export function useRates(): Rates | null {
  const [rates, setRates] = useState<Rates | null>(cachedRates);
  useEffect(() => {
    let alive = true;
    refreshRates().then((r) => alive && r && setRates(r));
    return () => { alive = false; };
  }, []);
  return rates;
}

/** Гривні (копійки) → сума у валюті */
export const convertFromUah = (kop: number, rate: number) => kop / 100 / rate;

const fmt = new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 0, maximumFractionDigits: 2 });

export function formatForeign(value: number, cur: Exclude<Currency, 'UAH'>): string {
  const abs = Math.abs(value);
  const rounded = abs >= 100 ? Math.round(abs) : Math.round(abs * 100) / 100;
  return `${value < 0 ? '−' : ''}${SYMBOL[cur]}${fmt.format(rounded)}`;
}

export const rateStr = (n: number) => n.toFixed(2).replace('.', ',');
