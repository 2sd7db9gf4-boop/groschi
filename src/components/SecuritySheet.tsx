import { useEffect, useState } from 'react';
import { biometricAvailable, checkPin, getLockConfig, hashPin, registerBiometric, saveLockConfig } from '../lock';
import PinPad from './PinPad';

type Step = 'pin1' | 'pin2' | 'faceid' | 'disable';

/** Увімкнення/вимкнення блокування. Спершу PIN (запасний), потім Face ID. */
export default function SecuritySheet({ onClose, toast }: { onClose: () => void; toast: (m: string) => void }) {
  const enabled = !!getLockConfig();
  const [step, setStep] = useState<Step>(enabled ? 'disable' : 'pin1');
  const [firstPin, setFirstPin] = useState('');
  const [error, setError] = useState('');
  const [bioOk, setBioOk] = useState<boolean | null>(null);

  useEffect(() => {
    biometricAvailable().then(setBioOk);
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = ''; };
  }, []);

  async function finish(withFaceId: boolean) {
    const pinHash = await hashPin(firstPin);
    if (withFaceId) {
      try {
        const credentialId = await registerBiometric();
        saveLockConfig({ pinHash, credentialId });
        toast('Face ID увімкнено');
      } catch {
        setError('Не вдалося підключити Face ID. Спробуйте ще раз або залиште тільки PIN.');
        return;
      }
    } else {
      saveLockConfig({ pinHash });
      toast('Блокування PIN-кодом увімкнено');
    }
    onClose();
  }

  const titles: Record<Step, string> = {
    pin1: 'Придумайте PIN-код',
    pin2: 'Повторіть PIN-код',
    faceid: 'Face ID',
    disable: 'Вимкнути блокування',
  };

  return (
    <>
      <div className="overlay" onClick={onClose} />
      <div className="sheet">
        <div className="sheet-grip" />
        <div className="sheet-head">
          <button className="link" onClick={onClose}>Скасувати</button>
          <div className="title">{titles[step]}</div>
          <span style={{ width: 76 }} />
        </div>
        <div className="sheet-scroll" style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', paddingBottom: 24 }}>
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
              onComplete={(pin) => {
                if (pin !== firstPin) { setError('Коди не збігаються'); return false; }
                setError('');
                if (bioOk) setStep('faceid');
                else finish(false);
              }}
            />
          )}
          {step === 'faceid' && (
            <div style={{ width: '100%', textAlign: 'center' }}>
              <div style={{ fontSize: 56, margin: '10px 0' }}>🙂</div>
              <p className="muted" style={{ lineHeight: 1.5 }}>
                iPhone попросить підтвердити й запропонує зберегти «ключ входу» для додатка «Гроші» — це і є Face ID для додатка.
              </p>
              {error && <p className="pin-msg err">{error}</p>}
              <button className="btn primary" onClick={() => finish(true)}>Увімкнути Face ID</button>
              <button className="btn" onClick={() => finish(false)}>Тільки PIN-код</button>
            </div>
          )}
          {step === 'disable' && (
            <PinPad
              message="Введіть поточний PIN-код"
              error={error}
              onComplete={async (pin) => {
                if (!(await checkPin(pin))) { setError('Неправильний PIN'); return false; }
                saveLockConfig(null);
                toast('Блокування вимкнено');
                onClose();
              }}
            />
          )}
        </div>
      </div>
    </>
  );
}
