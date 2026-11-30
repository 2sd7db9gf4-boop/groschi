import { useEffect, useState } from 'react';
import { checkPin, getLockConfig, verifyBiometric } from '../lock';
import PinPad from './PinPad';

export default function LockScreen({ onUnlock }: { onUnlock: () => void }) {
  const cfg = getLockConfig();
  const [error, setError] = useState('');

  async function tryFaceId() {
    if (!cfg?.credentialId) return;
    if (await verifyBiometric(cfg.credentialId)) onUnlock();
  }

  // Пробуємо Face ID одразу при відкритті
  useEffect(() => {
    tryFaceId();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="lock">
      <img className="lock-logo" src="./icon.svg" alt="" />
      <h2>Гроші</h2>
      <PinPad
        message="Введіть PIN-код"
        error={error}
        extra={cfg?.credentialId ? { label: 'Face ID', onClick: tryFaceId } : undefined}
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
