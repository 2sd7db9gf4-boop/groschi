// ---------- Гроші ----------

const nf0 = new Intl.NumberFormat('uk-UA', { maximumFractionDigits: 0 });
const nf2 = new Intl.NumberFormat('uk-UA', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** 123456 копійок → «1 234,56 ₴»; цілі суми без копійок → «1 234 ₴» */
export function money(kop: number, opts: { sign?: boolean } = {}): string {
  const abs = Math.abs(kop);
  const uah = abs / 100;
  const body = abs % 100 === 0 ? nf0.format(uah) : nf2.format(uah);
  let prefix = kop < 0 ? '−' : '';
  if (opts.sign && kop > 0) prefix = '+';
  return `${prefix}${body} ₴`;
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
