/**
 * Виправлення для iPhone у режимі «на початковому екрані».
 *
 * Коли сторінка сама не гортається (у нас гортається лише вміст усередині), iOS інколи
 * робить «вікно» коротшим за екран на висоту смужки жесту «додому» (~34 px).
 * Тоді все, що «притиснуте» до низу (нижня панель, шторки), опиняється вище, ніж треба,
 * а відступ під смужку додається двічі.
 *
 * Тут ми вимірюємо цей зазор і записуємо його в CSS-змінну --bottom-gap:
 * панель і шторки опускаються на цю величину — до самого краю екрана.
 * Якщо зазору немає (звичайний браузер, комп'ютер) — значення 0 і нічого не змінюється.
 */

const isStandalone = () =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true ||
  window.matchMedia?.('(display-mode: standalone)').matches;

export interface ViewportInfo {
  standalone: boolean;
  screenH: number;
  windowH: number;
  gap: number;
  /** Системний відступ знизу (смужка «додому»), px */
  safeBottom: number;
  innerH: number;
}

let info: ViewportInfo = { standalone: false, screenH: 0, windowH: 0, gap: 0, safeBottom: 0, innerH: 0 };

/** Скільки пікселів займає env(safe-area-inset-bottom) */
function readSafeBottom(): number {
  const el = document.createElement('div');
  el.style.cssText = 'position:fixed;visibility:hidden;padding-bottom:env(safe-area-inset-bottom,0px)';
  document.body.appendChild(el);
  const v = parseFloat(getComputedStyle(el).paddingBottom) || 0;
  el.remove();
  return Math.round(v);
}
export const viewportInfo = () => info;

function measure() {
  const standalone = isStandalone();
  const portrait = window.innerHeight >= window.innerWidth;
  // Висота «вікна», яку бачить сторінка (те, до чого прив'язано position: fixed)
  const windowH = Math.round(document.documentElement.clientHeight || window.innerHeight);
  const screenH = Math.round(portrait ? Math.max(screen.height, screen.width) : Math.min(screen.height, screen.width));
  let gap = 0;
  if (standalone && portrait) {
    gap = Math.max(0, screenH - windowH);
    if (gap > 60) gap = 0; // це вже не смужка «додому» — нічого не чіпаємо
  }
  info = { standalone, screenH, windowH, gap, safeBottom: document.body ? readSafeBottom() : 0, innerH: Math.round(window.innerHeight) };
  document.documentElement.style.setProperty('--bottom-gap', `${gap}px`);
}

export function initViewportFix() {
  measure();
  window.addEventListener('resize', measure);
  window.addEventListener('orientationchange', () => setTimeout(measure, 300));
  // iOS інколи уточнює розміри вже після першого показу
  setTimeout(measure, 500);
}
