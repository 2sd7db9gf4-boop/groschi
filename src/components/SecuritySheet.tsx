import { useEffect, useState } from 'react';
import {
  biometricAvailable, biometricErrorText, checkPin, getLockConfig, hashPin, registerBiometric, saveLockConfig, verifyBiometric,
} from '../lock';
import PinPad from './PinPad';
import Sheet from './Sheet';

type Step = 'pin1' | 'pin2' | 'faceid' | 'unlock' | 'manage';

/**
 * Налаштування блокування.
 * Нове: PIN → повтор PIN → Face ID.
 * Уже ввімкнено: ввести PIN → керування (перевірити/підключити Face ID, змінити PIN, вимкнути).
 *
 * Face ID викликається ПРЯМО в обробнику натискання (без await перед ним) —
 * інакше Safari на iPhone мовчки відхиляє запит. Хеш PIN-коду рахуємо заздалегідь.
 */
export default function SecuritySheet({ onClose, toast }: { onClose: () => void; toast: (m: string) => void }) {
  const initial = getLockConfig();
  const [cfg, setCfg] = useState(initial);
  const [step, setStep] = useState<Step>(initial ? 'unlock' : 'pin1');
  const [firstPin, setFirstPin] = useState('');
  const [pinHash, setPinHash] = useState(initial?.pinHash ?? '');
  const [changingPin, setChangingPin] = useState(false);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [bioOk, setBioOk] = useState<boolean | null>(null);

  useEffect(() => { biometricAvailable().then(setBioOk); }, []);

  const save = (c: { pinHash: string; credentialId?: string }) => { saveLockConfig(c); setCfg(c); };

  function enableFaceId() {
    if (busy) return;
    setBusy(true);
    setError('');
    setInfo('');
    registerBiometric()
      .then((credentialId) => {
        save({ pinHash, credentialId });
        toast('Face ID увімкнено');
        onClose();
      })
      .catch((e) => setError(biometricErrorText(e)))
      .finally(() => setBusy(false));
  }

  function testFaceId() {
    if (!cfg?.credentialId || busy) return;
    setBusy(true);
    setError('');
    setInfo('');
    verifyBiometric(cfg.credentialId).then((r) => {
      setBusy(false);
      if (r.ok) setInfo('✓ Face ID працює');
      else setError(r.error);
    });
  }

  const titles: Record<Step, string> = {
    pin1: changingPin ? 'Новий PIN-код' : 'Придумайте PIN-код',
    pin2: 'Повторіть PIN-код',
    faceid: 'Face ID',
    unlock: 'Блокування',
    manage: 'Блокування',
  };

  return (
    <Sheet title={titles[step]} onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
        {step === 'pin1' && (
          <PinPad
            message="Запасний код — якщо Face ID не спрацює"
            onComplete={(pin) => { setFirstPin(pin); setError(''); setStep('pin2'); }}
          />
        )}

        {step === 'pin2' && (
          <PinPad
            message="Ще раз, для перевірки"
            error={error}
            onComplete={async (pin) => {
              if (pin !== firstPin) { setError('Коди не збігаються'); return false; }
              setError('');
              const h = await hashPin(pin);
              setPinHash(h);
              if (changingPin) {
                save({ pinHash: h, credentialId: cfg?.credentialId });
                toast('PIN-код змінено');
                onClose();
                return;
              }
              if (window.PublicKeyCredential) setStep('faceid');
              else {
                save({ pinHash: h });
                toast('Блокування PIN-кодом увімкнено');
                onClose();
              }
            }}
          />
        )}

        {step === 'faceid' && (
          <div style={{ width: '100%', textAlign: 'center' }}>
            <div style={{ fontSize: 56, margin: '6px 0' }}>🙂</div>
            <p className="muted" style={{ lineHeight: 1.5, marginTop: 0 }}>
              iPhone попросить підтвердити Face ID і запропонує зберегти «ключ входу» для «Гроші». Погодьтеся — це і є Face ID для додатка.
            </p>
            {bioOk === false && (
              <p className="pin-msg err" style={{ lineHeight: 1.5 }}>
                iPhone повідомляє, що Face ID для сайтів зараз недоступний. Перевірте, що Face ID налаштовано і ввімкнено «Паролі» в iCloud. Можна спробувати все одно.
              </p>
            )}
            {error && <p className="pin-msg err" style={{ lineHeight: 1.5 }}>{error}</p>}
            <button className="btn primary" onClick={enableFaceId} disabled={busy}>{busy ? 'Чекаю на Face ID…' : 'Увімкнути Face ID'}</button>
            <button className="btn" onClick={() => { save({ pinHash, credentialId: cfg?.credentialId }); toast('Блокування PIN-кодом увімкнено'); onClose(); }}>
              Тільки PIN-код
            </button>
          </div>
        )}

        {step === 'unlock' && (
          <PinPad
            message="Введіть поточний PIN-код"
            error={error}
            onComplete={async (pin) => {
              if (!(await checkPin(pin))) { setError('Неправильний PIN'); return false; }
              setError('');
              setStep('manage');
            }}
          />
        )}

        {step === 'manage' && cfg && (
          <div style={{ width: '100%' }}>
            <div className="card" style={{ textAlign: 'center', marginBottom: 6 }}>
              Зараз: <b>{cfg.credentialId ? 'Face ID + PIN' : 'тільки PIN'}</b>
            </div>
            {info && <p className="pin-msg" style={{ color: 'var(--income)' }}>{info}</p>}
            {error && <p className="pin-msg err" style={{ lineHeight: 1.5 }}>{error}</p>}
            {cfg.credentialId ? (
              <>
                <button className="btn primary" onClick={testFaceId} disabled={busy}>{busy ? 'Чекаю на Face ID…' : 'Перевірити Face ID'}</button>
                <button className="btn" onClick={enableFaceId} disabled={busy}>Підключити Face ID заново</button>
              </>
            ) : (
              <button className="btn primary" onClick={enableFaceId} disabled={busy}>{busy ? 'Чекаю на Face ID…' : 'Увімкнути Face ID'}</button>
            )}
            <button className="btn" onClick={() => { setChangingPin(true); setStep('pin1'); }}>Змінити PIN-код</button>
            <button className="btn danger" onClick={() => { saveLockConfig(null); toast('Блокування вимкнено'); onClose(); }}>
              Вимкнути блокування
            </button>
          </div>
        )}
      </div>
    </Sheet>
  );
}
