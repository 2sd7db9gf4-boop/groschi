// ---------- Гроші ----------

const nf0 = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 123456 копійок → «1 234,56 ₴»; цілі суми без копійок → «1 234 ₴». Завжди в гривнях. */
export function uah(kop: number, opts: { sign?: boolean } = {}): string {
  const abs = Math.abs(kop);
  const v = abs / 100;
  const body = abs % 100 === 0 ? nf0.format(v) : nf2.format(v);
  let prefix = kop < 0 ? '−' : '';
  if (opts.sign && kop > 0) prefix = '+';
  return `${prefix}${body} ₴`;
}

// ---------- Валюта показу (₴ / $ / €) ----------
// Усі суми зберігаються в гривнях; для показу їх можна перерахувати в $ або €.
// Значення встановлює CurrencyProvider (components/Money.tsx) перед кожним рендером.

export type DisplayCur = 'UAH' | 'USD' | 'EUR';
const DISPLAY_SYMBOL: Record<DisplayCur, string> = { UAH: '₴', USD: '$', EUR: '€' };
let display: { cur: DisplayCur; rate: number } = { cur: 'UAH', rate: 1 };

export function setDisplay(cur: DisplayCur, rate: number | null) {
  display = cur !== 'UAH' && rate ? { cur, rate } : { cur: 'UAH', rate: 1 };
}

/** Копійки → число у валюті показу */
export const toDisplayUnits = (kop: number) => kop / 100 / display.rate;

/** Сума у валюті показу: «1 234 ₴» або «$27,5» / «$1 234» */
export function money(kop: number, opts: { sign?: boolean } = {}): string {
  if (display.cur === 'UAH') return uah(kop, opts);
  const v = Math.abs(toDisplayUnits(kop));
  const body = v >= 100 ? nf0.format(Math.round(v)) : nf2.format(Math.round(v * 100) / 100).replace(/,00$/, '');
  let prefix = kop < 0 ? '−' : '';
  if (opts.sign && kop > 0) prefix = '+';
  return `${prefix}${DISPLAY_SYMBOL[display.cur]}${body}`;
}

export const toKop = (uah: number) => Math.round(uah * 100);
export const fromKop = (kop: number) => kop / 100;

/** Українська множина: plural(5, 'запис', 'записи', 'записів') → «5 записів» */
export function plural(n: number, one: string, few: string, many: string): string {
  const m10 = n % 10, m100 = n % 100;
  const word = m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
  return `${n} ${word}`;
}

// ---------- Дати ----------

export function isoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export const todayISO = () => isoDate(new Date());

export function addDays(iso: string, days: number): string {
  const d = parseISO(iso);
  d.setDate(d.getDate() + days);
  return isoDate(d);
}

export function parseISO(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}

const MONTHS = ['Січень', 'Лютий', 'Березень', 'Квітень', 'Травень', 'Червень', 'Липень', 'Серпень', 'Вересень', 'Жовтень', 'Листопад', 'Грудень'];
const MONTHS_GEN = ['січня', 'лютого', 'березня', 'квітня', 'травня', 'червня', 'липня', 'серпня', 'вересня', 'жовтня', 'листопада', 'грудня'];
const WEEKDAYS = ['неділя', 'понеділок', 'вівторок', 'середа', 'четвер', "п'ятниця", 'субота'];

export const monthName = (m: number) => MONTHS[m];

/** Заголовок дня у списку: «Сьогодні», «Вчора», «28 листопада, пʼятниця» */
export function dayTitle(iso: string): string {
  const today = todayISO();
  if (iso === today) return 'Сьогодні';
  if (iso === addDays(today, -1)) return 'Вчора';
  const d = parseISO(iso);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}${sameYear ? '' : ' ' + d.getFullYear()}, ${WEEKDAYS[d.getDay()]}`;
}

/** Коротка дата: «28 лист.» */
export function shortDate(iso: string): string {
  const d = parseISO(iso);
  return `${d.getDate()} ${MONTHS_GEN[d.getMonth()].slice(0, 4)}.`;
}

/** Межі місяця: [перший день, останній день] у форматі ISO */
export function monthRange(year: number, month: number): [string, string] {
  return [isoDate(new Date(year, month, 1)), isoDate(new Date(year, month + 1, 0))];
}
