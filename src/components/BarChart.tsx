import { useState } from 'react';
import { money, toDisplayUnits } from '../format';
import { compact, type Bucket } from '../stats';

// Кольори перевірені на розрізнюваність (у т.ч. для дальтонізму) на темно-синьому фоні
export const INCOME_COLOR = '#199e70';
export const EXPENSE_COLOR = '#3987e5';

const H = 170; // висота області графіка
const PAD_L = 34; // місце під підписи осі Y
const PAD_B = 20; // місце під підписи осі X
const PAD_T = 8; // запас зверху, щоб верхній підпис не обрізався
const VW = 340; // ширина viewBox

/** Стовпчики доходів і витрат за періодами. Натискання на стовпчик показує суми. */
export default function BarChart({ data }: { data: Bucket[] }) {
  const [active, setActive] = useState<number | null>(null);
  const max = Math.max(1, ...data.map((d) => Math.max(d.income, d.expense)));
  // «Красивий» верх осі рахуємо у валюті показу (₴/$/€), щоб підписи були круглими
  const unit = toDisplayUnits(1);
  const nice = niceMax(max * unit) / unit;
  const plotW = VW - PAD_L;
  const slot = plotW / data.length;
  const barW = Math.max(1.5, Math.min(14, (slot - 4) / 2));
  const y = (v: number) => H - (v / nice) * H;
  // Підписи на осі X: не більше ~8, щоб не налазили один на одного
  const step = Math.ceil(data.length / 8);
  const a = active !== null ? data[active] : null;

  return (
    <div>
      <div className="chart-legend">
        <span><i style={{ background: INCOME_COLOR }} />Доходи</span>
        <span><i style={{ background: EXPENSE_COLOR }} />Витрати</span>
      </div>

      <div className="chart-tip">
        {a ? (
          <>
            <strong>{a.title}</strong>
            <span><i style={{ background: INCOME_COLOR }} />{money(a.income)}</span>
            <span><i style={{ background: EXPENSE_COLOR }} />{money(a.expense)}</span>
          </>
        ) : (
          <span className="faint">Натисніть на стовпчик, щоб побачити суми</span>
        )}
      </div>

      <svg viewBox={`0 -${PAD_T} ${VW} ${H + PAD_B + PAD_T}`} width="100%" role="img" aria-label="Динаміка доходів і витрат">
        {/* Сітка: 0, половина, максимум */}
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line x1={PAD_L} x2={VW} y1={y(nice * f)} y2={y(nice * f)} stroke={f === 0 ? '#2d3e66' : '#1c2a4b'} strokeWidth="1" />
            <text x={PAD_L - 6} y={y(nice * f) + 4} textAnchor="end" fontSize="10" fill="var(--text-3)">{compact(nice * f)}</text>
          </g>
        ))}

        {data.map((d, i) => {
          const x0 = PAD_L + i * slot + (slot - (barW * 2 + 2)) / 2;
          return (
            <g key={d.key} onClick={() => setActive(active === i ? null : i)} style={{ cursor: 'pointer' }}>
              {/* Невидима зона натискання на всю висоту стовпця */}
              <rect x={PAD_L + i * slot} y={0} width={slot} height={H} fill={active === i ? 'rgba(255,255,255,0.06)' : 'transparent'} rx="4" />
              <Bar x={x0} w={barW} top={y(d.income)} color={INCOME_COLOR} dim={active !== null && active !== i} />
              <Bar x={x0 + barW + 2} w={barW} top={y(d.expense)} color={EXPENSE_COLOR} dim={active !== null && active !== i} />
              {i % step === 0 && (
                <text x={PAD_L + i * slot + slot / 2} y={H + 14} textAnchor="middle" fontSize="10" fill="var(--text-3)">{d.label}</text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

/** Стовпчик із заокругленим верхом (4px), що стоїть на нульовій лінії */
function Bar({ x, w, top, color, dim }: { x: number; w: number; top: number; color: string; dim: boolean }) {
  const h = H - top;
  if (h < 0.5) return null;
  const r = Math.min(4, w / 2, h);
  const d = `M${x},${H} V${top + r} Q${x},${top} ${x + r},${top} H${x + w - r} Q${x + w},${top} ${x + w},${top + r} V${H} Z`;
  return <path d={d} fill={color} opacity={dim ? 0.35 : 1} />;
}

/** «Красиве» число для верху осі: 1, 2, 2.5, 5 × 10ⁿ */
function niceMax(v: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
