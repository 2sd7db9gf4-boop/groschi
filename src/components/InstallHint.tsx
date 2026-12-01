import { useState } from 'react';

/**
 * Підказка, якщо «Гроші» відкрито всередині Safari, а не як окремий додаток.
 * У Safari внизу є місце під панель браузера — через це під нашою нижньою панеллю
 * порожня смуга, а сама панель стрибає, коли Safari показує/ховає свої кнопки.
 * Виправляється лише встановленням як веб-програми (з увімкненим «Відкривати як веб-програму»).
 */

const isIOS = () =>
  /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export const isStandaloneApp = () =>
  (navigator as Navigator & { standalone?: boolean }).standalone === true ||
  window.matchMedia?.('(display-mode: standalone)').matches;

const HIDE_KEY = 'groshi-install-hint-hidden';

export default function InstallHint() {
  const [hidden, setHidden] = useState(() => sessionStorage.getItem(HIDE_KEY) === '1');
  if (hidden || !isIOS() || isStandaloneApp()) return null;

  return (
    <div className="card install-hint">
      <div className="ih-head">
        <b>📱 Відкрито в Safari, а не як додаток</b>
        <button className="link" onClick={() => { sessionStorage.setItem(HIDE_KEY, '1'); setHidden(true); }} aria-label="Сховати">✕</button>
      </div>
      <div className="ih-text">
        Через це внизу порожня смуга під кнопки Safari, а нижня панель стрибає. Щоб «Гроші» працювали як окремий
        додаток на весь екран:
      </div>
      <ol className="ih-steps">
        <li><b>Збережіть дані:</b> там, де ваші справжні записи, — ⚙️ → «Зберегти резервну копію» → «Зберегти у Файли».</li>
        <li>Видаліть стару іконку «Гроші» з початкового екрана — <b>лише якщо ця підказка з'являється й при запуску з іконки</b>.</li>
        <li>У Safari: <b>Поділитися</b> → <b>На початковий екран</b> → увімкніть <b>«Відкривати як веб-програму»</b> → «Додати».</li>
        <li>Відкрийте нову іконку → ⚙️ → <b>«Відновити з копії»</b> і виберіть збережений файл.</li>
      </ol>
      <div className="ih-text faint">
        Цієї підказки не буде, коли «Гроші» відкрито як додаток.
      </div>
    </div>
  );
}
