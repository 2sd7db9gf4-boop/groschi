import { useState } from 'react';

interface Props {
  /** Викликається, коли введено 4 цифри. Поверніть false — і поле струсне й очиститься. */
  onComplete: (pin: string) => Promise<boolean | void> | boolean | void;
  message?: string;
  error?: string;
  /** Додаткова кнопка зліва від нуля (наприклад, «Face ID») */
  extra?: { label: string; onClick: () => void };
}

export const PIN_LENGTH = 4;

export default function PinPad({ onComplete, message, error, extra }: Props) {
  const [pin, setPin] = useState('');
  const [shake, setShake] = useState(false);

  async function press(d: string) {
    if (pin.length >= PIN_LENGTH) return;
    const next = pin + d;
    setPin(next);
    if (next.length === PIN_LENGTH) {
      const ok = await onComplete(next);
      if (ok === false) {
        setShake(true);
        setTimeout(() => { setShake(false); setPin(''); }, 380);
      } else {
        setPin('');
      }
    }
  }

  return (
    <>
      <div className={`pin-msg ${error ? 'err' : ''}`}>{error || message}</div>
      <div className={`pin-dots ${shake ? 'shake' : ''}`}>
        {Array.from({ length: PIN_LENGTH }, (_, i) => <i key={i} className={i < pin.length ? 'on' : ''} />)}
      </div>
      <div className="pin-pad">
        {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
          <button key={d} onClick={() => press(d)}>{d}</button>
        ))}
        {extra ? <button className="ghost" onClick={extra.onClick}>{extra.label}</button> : <span />}
        <button onClick={() => press('0')}>0</button>
        <button className="ghost" onClick={() => setPin(pin.slice(0, -1))} aria-label="Стерти">⌫</button>
      </div>
    </>
  );
}
