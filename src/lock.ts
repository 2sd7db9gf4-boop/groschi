/**
 * Блокування додатка: Face ID (через вбудований в iOS механізм «ключів входу» — WebAuthn)
 * + запасний PIN-код на випадок, якщо Face ID не спрацює.
 *
 * Чесно про межі захисту: це «замок на дверях» від сторонніх, хто взяв ваш телефон.
 * Самі дані на телефоні не шифруються.
 */

const KEY = 'groshi-lock';

export interface LockConfig {
  pinHash: string;
  credentialId?: string; // ідентифікатор ключа Face ID
}

export const getLockConfig = (): LockConfig | null => {
  try {
    return JSON.parse(localStorage.getItem(KEY) || 'null');
  } catch {
    return null;
  }
};

export const saveLockConfig = (c: LockConfig | null) =>
  c ? localStorage.setItem(KEY, JSON.stringify(c)) : localStorage.removeItem(KEY);

/** Блокування працює лише на захищеному з'єднанні (https або localhost) */
export const lockSupported = () => window.isSecureContext && !!crypto?.subtle;

export async function biometricAvailable(): Promise<boolean> {
  try {
    return !!window.PublicKeyCredential && (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable());
  } catch {
    return false;
  }
}

export async function hashPin(pin: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`groshi:${pin}`));
  return toB64(new Uint8Array(buf));
}

export async function checkPin(pin: string): Promise<boolean> {
  const cfg = getLockConfig();
  return !!cfg && cfg.pinHash === (await hashPin(pin));
}

/**
 * Пояснення помилки Face ID зрозумілою мовою.
 * ВАЖЛИВО: Safari дозволяє Face ID лише як пряму відповідь на натискання —
 * тому registerBiometric/verifyBiometric треба викликати одразу в обробнику кліку, без await перед ними.
 */
export function biometricErrorText(e: unknown): string {
  const name = (e as Error)?.name;
  if (name === 'NotAllowedError')
    return "Face ID скасовано або заблоковано системою. Перевірте, що на iPhone увімкнено «Паролі» в iCloud (Параметри → ваше ім'я → iCloud → Паролі) і що для iPhone налаштовано Face ID.";
  if (name === 'InvalidStateError') return 'Ключ Face ID для цього додатка вже існує. Спробуйте ще раз.';
  if (name === 'SecurityError') return "Face ID працює лише через захищене з'єднання (https) — відкрийте встановлений додаток.";
  if (name === 'NotSupportedError') return 'Цей браузер не підтримує Face ID для сайтів.';
  if (name === 'AbortError') return 'Запит Face ID перервано. Спробуйте ще раз.';
  return `Не вдалося використати Face ID (${name || 'невідома помилка'}).`;
}

/** Створює ключ Face ID. iPhone покаже системне вікно підтвердження. */
export async function registerBiometric(): Promise<string> {
  const cred = (await navigator.credentials.create({
    publicKey: {
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      rp: { name: 'Гроші' },
      user: { id: crypto.getRandomValues(new Uint8Array(16)), name: 'Гроші', displayName: 'Гроші — облік фінансів' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }, { type: 'public-key', alg: -257 }],
      authenticatorSelection: { authenticatorAttachment: 'platform', userVerification: 'required', residentKey: 'preferred' },
      timeout: 60000,
    },
  })) as PublicKeyCredential | null;
  if (!cred) throw new Error('no credential');
  return toB64(new Uint8Array(cred.rawId));
}

/** Перевірка Face ID. ok: true — підтверджено; інакше — текст помилки. */
export async function verifyBiometric(credentialId: string): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    const res = await navigator.credentials.get({
      publicKey: {
        challenge: crypto.getRandomValues(new Uint8Array(32)),
        allowCredentials: [{ type: 'public-key', id: fromB64(credentialId), transports: ['internal'] }],
        userVerification: 'required',
        timeout: 60000,
      },
    });
    return res ? { ok: true } : { ok: false, error: 'Face ID не підтверджено.' };
  } catch (e) {
    return { ok: false, error: biometricErrorText(e) };
  }
}

function toB64(bytes: Uint8Array): string {
  let s = '';
  bytes.forEach((b) => (s += String.fromCharCode(b)));
  return btoa(s);
}

function fromB64(s: string): Uint8Array<ArrayBuffer> {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
