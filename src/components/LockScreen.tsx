import { useState } from 'react';
import { checkPin, getLockConfig, verifyBiometric } from '../lock';
import PinPad from './PinPad';

/**
 * Екран блокування. Face ID запускається кнопкою (а не автоматично):
 * iPhone дозволяє Face ID для веб-додатків лише у відповідь на натискання.
 */
export default function LockScreen({ onUnlock }: { onUnlock: () => void }) {
  const cfg = getLockConfig();
  const [error, setError] = useState('');
  const [bioError, setBioError] = useState('');
  const [busy, setBusy] = useState(false);

  function tryFaceId() {
    if (!cfg?.credentialId || busy) return;
    setBusy(true);
    setBioError('');
    // Виклик іде одразу в обробнику натискання — без жодного await перед ним
    verifyBiometric(cfg.credentialId).then((r) => {
      setBusy(false);
      if (r.ok) onUnlock();
      else setBioError(r.error);
    });
  }

  return (
    <div className="lock">
      <img className="lock-logo" src="./icon.svg" alt="" />
      <h2>Гроші</h2>
      {cfg?.credentialId && (
        <>
          <button className="faceid-btn" onClick={tryFaceId} disabled={busy}>
            <span style={{ fontSize: 22 }}>🙂</span> {busy ? 'Перевіряю…' : 'Розблокувати з Face ID'}
          </button>
          {bioError && <div className="pin-msg err" style={{ maxWidth: 300, marginTop: 8 }}>{bioError}</div>}
          <div className="faint" style={{ fontSize: 13, marginTop: 14 }}>або введіть PIN-код</div>
        </>
      )}
      <PinPad
        message={cfg?.credentialId ? '' : 'Введіть PIN-код'}
        error={error}
        onComplete={async (pin) => {
          if (await checkPin(pin)) {
            onUnlock();
            return true;
          }
          setError('Неправильний PIN');
          return false;
        }}
      />
    </div>
  );
}
