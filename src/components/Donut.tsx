import { money } from '../format';

export interface Slice {
  key: string;
  label: string;
  icon?: string;
  color: string;
  value: number; // копійки
}

interface Props {
  slices: Slice[];
  selected: string | null;
  onSelect: (key: string | null) => void;
  centerCaption: string;
}

const SIZE = 200;
const R = 80; // радіус середини кільця
const W = 26; // товщина кільця
const GAP = 2; // проміжок між сегментами (px по дузі)

/** Кільцева діаграма. Натискання на сегмент виділяє його й показує суму в центрі. */
export default function Donut({ slices, selected, onSelect, centerCaption }: Props) {
  const total = slices.reduce((s, x) => s + x.value, 0);
  const circ = 2 * Math.PI * R;
  let acc = 0;
  const sel = slices.find((s) => s.key === selected);

  return (
    <svg viewBox={`0 0 ${SIZE} ${SIZE}`} width="100%" style={{ maxWidth: 220, display: 'block', margin: '0 auto' }} role="img" aria-label="Розподіл за категоріями">
      <g transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}>
        {slices.map((s) => {
          const len = total ? (s.value / total) * circ : 0;
          const dash = Math.max(len - (slices.length > 1 ? GAP : 0), 0.5);
          const el = (
            <circle
              key={s.key}
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={R}
              fill="none"
              stroke={s.color}
              strokeWidth={selected === s.key ? W + 6 : W}
              strokeDasharray={`${dash} ${circ - dash}`}
              strokeDashoffset={-acc}
              opacity={selected && selected !== s.key ? 0.35 : 1}
              style={{ cursor: 'pointer', transition: 'opacity .2s, stroke-width .2s' }}
              onClick={() => onSelect(selected === s.key ? null : s.key)}
            />
          );
          acc += len;
          return el;
        })}
      </g>
      <text x="50%" y="46%" textAnchor="middle" fill="var(--text-2)" fontSize="11">
        {sel ? `${sel.icon ?? ''} ${sel.label}`.trim().slice(0, 22) : centerCaption}
      </text>
      <text x="50%" y="57%" textAnchor="middle" fill="var(--text)" fontSize="19" fontWeight="700">
        {money(sel ? sel.value : total)}
      </text>
      {sel && total > 0 && (
        <text x="50%" y="66%" textAnchor="middle" fill="var(--text-3)" fontSize="11">
          {Math.round((sel.value / total) * 100)}%
        </text>
      )}
    </svg>
  );
}
