/**
 * Захист від обрізання низу екрана на iPhone (режим «на початковому екрані»).
 *
 * Що траплялося: iOS розміщував «прикріплені» до низу елементи (нижню панель, шторки)
 * по повному екрану, а показував лише видиме вікно, коротше на висоту смуги з годинником (~59 pt).
 * Через це низ панелі «зникав» — ніби його щось перекривало.
 *
 * Основне виправлення — в index.html (смуга з годинником більше не прозора).
 * Тут — лише вимірювання для діагностики (рядок унизу Налаштувань) і ручне підлаштування «Вище / Нижче».
 * (Раніше тут була автоматична страховка-підйом; на iPhone 15 Pro вона піднімала панель зайве — вимкнено.)
 * Колишній опис страховки: міряємо висоту «фіксованого» шару і видимого вікна. Якщо шар довший,
 * записуємо різницю в CSS-змінну --bottom-gap, і панель та шторки піднімаються у видиму частину.
 */

const isStandalone = () =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true ||
  window.matchMedia?.('(display-mode: standalone)').matches;

export interface ViewportInfo {
  standalone: boolean;
  screenH: number;
  /** Видиме вікно (window.innerHeight) */
  innerH: number;
  /** Висота документа (clientHeight) */
  clientH: number;
  /** Висота шару position: fixed; inset: 0 */
  fixedH: number;
  /** На скільки піднято панель і шторки */
  gap: number;
  safeTop: number;
  safeBottom: number;
  /** Видима область за visualViewport */
  vvH: number;
  vvTop: number;
  /** Висота «тіла» сторінки (body) */
  bodyH: number;
  /** Мілісекунди від запуску, коли зроблено вимір */
  at: number;
}

let info: ViewportInfo = { standalone: false, screenH: 0, innerH: 0, clientH: 0, fixedH: 0, gap: 0, safeTop: 0, safeBottom: 0, vvH: 0, vvTop: 0, bodyH: 0, at: 0 };
/** Перший вимір — у момент запуску (до можливого «стрибка») */
let firstInfo: ViewportInfo | null = null;
export const viewportInfo = () => info;
export const viewportFirst = () => firstInfo;
const startedAt = performance.now();

let probe: HTMLDivElement | null = null;
let safeProbe: HTMLDivElement | null = null;

function measure() {
  if (!document.body) return;
  if (!probe) {
    probe = document.createElement('div');
    probe.style.cssText = 'position:fixed;top:0;left:0;right:0;bottom:0;visibility:hidden;pointer-events:none;z-index:-1';
    document.body.appendChild(probe);
    safeProbe = document.createElement('div');
    safeProbe.style.cssText =
      'position:fixed;visibility:hidden;pointer-events:none;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)';
    document.body.appendChild(safeProbe);
  }
  const fixedH = Math.round(probe.getBoundingClientRect().height);
  const innerH = Math.round(window.innerHeight);
  const clientH = Math.round(document.documentElement.clientHeight);
  const cs = getComputedStyle(safeProbe!);
  // Різницю між фіксованим шаром і вікном лише показуємо в діагностиці.
  // Автоматично НЕ піднімаємо: на iPhone 15 Pro iOS через мить після запуску повідомляв «зазор»,
  // і панель стрибала вгору з правильного місця (після того як смуга статусу стала непрозорою, обрізання немає).
  const gap = Math.max(0, fixedH - innerH);
  info = {
    standalone: isStandalone(),
    screenH: Math.round(Math.max(screen.height, screen.width)),
    innerH, clientH, fixedH, gap,
    safeTop: Math.round(parseFloat(cs.paddingTop) || 0),
    safeBottom: Math.round(parseFloat(cs.paddingBottom) || 0),
    vvH: Math.round(window.visualViewport?.height ?? 0),
    vvTop: Math.round(window.visualViewport?.offsetTop ?? 0),
    bodyH: Math.round(document.body.getBoundingClientRect().height),
    at: Math.round(performance.now() - startedAt),
  };
  if (!firstInfo) firstInfo = info;
  document.documentElement.style.setProperty('--bottom-gap', '0px');
  applyBarOffset();
}

// ---------- Ручне підлаштування: «Вище / Нижче» в Налаштуваннях ----------
// Додатне значення — панель нижче (на стільки pt), від'ємне — вище. За замовчуванням 0.
// Ключ «-v2»: попередні значення підбиралися, коли панель ще піднімалася автоматично, — їх ігноруємо.
const OFFSET_KEY = 'groshi-bar-offset-v2';
localStorage.removeItem('groshi-bar-offset');
export const BAR_OFFSET_STEP = 4;

export function getBarOffset(): number {
  const v = localStorage.getItem(OFFSET_KEY);
  if (v !== null && v !== '') return Number(v) || 0;
  return 0;
}
export function setBarOffset(v: number | null) {
  if (v === null) localStorage.removeItem(OFFSET_KEY);
  else localStorage.setItem(OFFSET_KEY, String(Math.max(-60, Math.min(80, v))));
  applyBarOffset();
}
function applyBarOffset() {
  document.documentElement.style.setProperty('--bar-offset', `${getBarOffset()}px`);
}

export function initViewportFix() {
  measure();
  window.addEventListener('resize', measure);
  window.visualViewport?.addEventListener('resize', measure);
  window.addEventListener('orientationchange', () => setTimeout(measure, 300));
  // iOS інколи уточнює розміри вже після першого показу
  setTimeout(measure, 300);
  setTimeout(measure, 1500);
}
