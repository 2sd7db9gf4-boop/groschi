import type { Category, Transaction, TxType } from './db';
import { evaluate } from './calc';
import { isoDate, monthName, todayISO } from './format';

/**
 * Розпізнавання тексту з Нотаток у форматі:
 *
 *   Гроші                ← далі йдуть доходи
 *   Вересень:            ← місяць
 *   Кар Двіж 1200 + 1200 ← запис: назва + сума (можна з + та x)
 *   Заробіток за вересень: 28 000   ← підсумок (для звірки, не імпортується)
 *   Витрати              ← далі йдуть витрати
 *   Буковель:            ← подія (до наступного місяця)
 *   Таксі 226 + 144 (віп рент)      ← у дужках — коментар
 */

export interface ParsedRow {
  key: number;
  type: TxType;
  /** Для доходу — клієнт, для витрати — коментар */
  name: string;
  amount: number; // копійки
  expr: string; // як було записано: «1200 + 1200»
  date: string;
  monthKey: string; // YYYY-MM
  categoryId?: number;
  note: string; // коментар з дужок
  tag?: string;
  include: boolean;
  raw: string;
}

export interface MonthSummary {
  type: TxType;
  monthKey: string;
  amount: number; // копійки — як записано в нотатках
}

export interface ParseResult {
  rows: ParsedRow[];
  unknown: string[];
  summaries: MonthSummary[];
}

const MONTHS = ['січень', 'лютий', 'березень', 'квітень', 'травень', 'червень', 'липень', 'серпень', 'вересень', 'жовтень', 'листопад', 'грудень'];

const NUM = String.raw`\d+(?:[  ]\d{3})*(?:[.,]\d+)?\s*[кk]?`;
const EXPR = String.raw`${NUM}(?:\s*[+xх×*]\s*${NUM})*`;
const ITEM_RE = new RegExp(String.raw`^(.*?\S)\s+(${EXPR})\s*(?:грн|₴|uah)?\.?\s*(?:\((.*)\))?\s*$`, 'i');
const SUMMARY_RE = new RegExp(String.raw`^(заробіток|зароблено|всього|разом|підсумок|итого|витрачено)(?![а-яіїєґ]).*?(${NUM})\s*(?:грн|₴)?\s*$`, 'i');
const MONTH_RE = /^([а-яіїєґ']+)(?:\s+(\d{4}))?\s*:?\s*$/i;
const INCOME_HEAD = /^(гроші|доходи?|заробіток|надходження)\s*:?\s*$/i;
const EXPENSE_HEAD = /^(витрати|розходи|покупки)\s*:?\s*$/i;

// Ключові слова → назва категорії витрат (перше збігання перемагає)
const EXPENSE_RULES: [RegExp, string][] = [
  [/подар|браслет|квіт|рошен/i, 'Подарунки'],
  [/реклам|тікток|tiktok|таргет|інстаграм/i, 'Реклама'],
  [/таксі|uber|bolt|уклон|маршрут|автобус|метро|трамв|тролейб|поїзд|квиток|бензин|паливо|окко|wog/i, 'Транспорт'],
  [/сільпо|атб|новус|фора|ашан|метро кеш|продукт|варус/i, 'Продукти'],
  [/паніні|скоринк|піц|кфс|kfc|(?<![а-яіїєґ])мак(?![а-яіїєґ])|макдон|їдальн|нор[іи]|кюртош|кава|кафе|ресторан|бургер|шаурм|сік|вода|солодк|снек|обід|сніданок|вечер/i, 'Їжа та кафе'],
  [/сімк|підписк|зв.язок|мобільн|інтернет|icloud|spotify|netflix|youtube|adobe/i, "Зв'язок і підписки"],
  [/камер|об.єктив|лінз|акум|батаре|карт[аи] пам|флешк|штатив|мікрофон|світло|дрон|ноутбук|ssd|диск/i, 'Техніка'],
  [/джинс|куртк|футболк|худі|кросів|взутт|штан|светр|одяг/i, 'Одяг'],
  [/пс4|пс5|ps4|ps5|кіно|боулінг|гра|ігр|концерт|клуб/i, 'Розваги'],
  [/оренд.*квартир|квартир|комунал|світло за/i, 'Житло'],
  [/аптек|лік|лікар|стоматол/i, "Здоров'я"],
];

const INCOME_RULES: [RegExp, string][] = [
  [/оренд/i, 'Оренда'],
  [/монтаж/i, 'Монтаж'],
  [/відео|рілс|reels/i, 'Відеозйомка'],
  [/сток|продаж фото/i, 'Продаж фото'],
];

export function parseNotes(text: string, categories: Category[], history: Transaction[], today = new Date()): ParseResult {
  const rows: ParsedRow[] = [];
  const unknown: string[] = [];
  const summaries: MonthSummary[] = [];

  // Що людина раніше обирала для такого ж коментаря — використовуємо як підказку
  const learned = new Map<string, number>();
  [...history].sort((a, b) => a.createdAt - b.createdAt).forEach((t) => {
    if (t.note) learned.set(`${t.type}:${t.note.toLowerCase()}`, t.categoryId);
  });

  const catByName = (type: TxType, name: string) =>
    categories.find((c) => c.type === type && !c.archived && c.name.toLowerCase() === name.toLowerCase())?.id;
  const fallback = (type: TxType) =>
    catByName(type, type === 'income' ? 'Фотозйомка' : 'Інше') ?? categories.find((c) => c.type === type && !c.archived)?.id;

  let type: TxType = 'expense';
  let year = today.getFullYear();
  let month = today.getMonth();
  let tag: string | undefined;
  let key = 0;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/^[\s•\-–*·]+/, '').trim();
    if (!line) continue;

    if (INCOME_HEAD.test(line)) { type = 'income'; tag = undefined; continue; }
    if (EXPENSE_HEAD.test(line)) { type = 'expense'; tag = undefined; continue; }

    const mm = line.match(MONTH_RE);
    if (mm && MONTHS.includes(mm[1].toLowerCase())) {
      month = MONTHS.indexOf(mm[1].toLowerCase());
      // Без року: якщо місяць ще не настав цього року — це минулий рік
      year = mm[2] ? Number(mm[2]) : month > today.getMonth() ? today.getFullYear() - 1 : today.getFullYear();
      tag = undefined;
      continue;
    }

    const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;

    const sm = line.match(SUMMARY_RE);
    if (sm) {
      const v = evaluate(sm[2]);
      if (v !== null) summaries.push({ type, monthKey, amount: Math.round(v * 100) });
      continue;
    }

    const im = line.match(ITEM_RE);
    if (im) {
      const value = evaluate(im[2]);
      if (value === null || value <= 0) { unknown.push(line); continue; }
      const name = im[1].trim();
      const note = (im[3] ?? '').trim();

      // Дата невідома — ставимо 15-те число (або сьогодні, якщо 15-те ще не настало)
      let date = isoDate(new Date(year, month, 15));
      if (date > todayISO()) date = todayISO();

      let categoryId = learned.get(`${type}:${name.toLowerCase()}`);
      let rowName = name;
      if (type === 'income') {
        if (!categoryId) {
          const rule = INCOME_RULES.find(([re]) => re.test(name));
          categoryId = rule ? catByName('income', rule[1]) : undefined;
        }
        // «Макс оренда» → клієнт «Макс»
        rowName = name.replace(/\s*оренд[а-яі]*\s*/i, ' ').trim() || name;
      } else if (!categoryId) {
        const rule = EXPENSE_RULES.find(([re]) => re.test(name));
        categoryId = rule ? catByName('expense', rule[1]) : undefined;
      }

      rows.push({
        key: key++,
        type,
        name: rowName,
        amount: Math.round(value * 100),
        expr: im[2].trim(),
        date,
        monthKey,
        categoryId: categoryId ?? fallback(type),
        note,
        tag,
        include: true,
        raw: line,
      });
      continue;
    }

    // Рядок із двокрапкою без суми — назва події («Буковель:»)
    if (/:\s*$/.test(line) && !/\d/.test(line)) {
      tag = line.replace(/:\s*$/, '').trim();
      continue;
    }

    unknown.push(line);
  }

  return { rows, unknown, summaries };
}

export function monthKeyLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return `${monthName(m - 1)} ${y}`;
}
