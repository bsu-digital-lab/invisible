/**
 * Local privacy preferences: disappearing messages and app PIN lock.
 *
 * Everything here lives only on this device. The PIN itself is never stored:
 * only a salted PBKDF2 hash is persisted in localStorage.
 */

export interface PrivacyPreferences {
  disappearingSeconds: number;
  autoLockMinutes: number;
  lockOnHide: boolean;
  pinHash: string | null;
  pinSalt: string | null;
}

const PRIVACY_KEY_PREFIX = "invisible-privacy";
const PBKDF2_ITERATIONS = 120_000;
const PIN_SALT_BYTES = 16;

export const DEFAULT_AUTO_LOCK_MINUTES = 5;

const DEFAULT_PREFERENCES: PrivacyPreferences = {
  disappearingSeconds: 0,
  autoLockMinutes: DEFAULT_AUTO_LOCK_MINUTES,
  lockOnHide: true,
  pinHash: null,
  pinSalt: null,
};

function storageKey(ownerId: string): string {
  return `${PRIVACY_KEY_PREFIX}:${ownerId}`;
}

function getWebCrypto(): Crypto {
  if (typeof window !== "undefined" && window.crypto) return window.crypto;
  return globalThis.crypto;
}

/** Clamp a TTL value to the supported range (0 = disabled, max 7 days). */
export function normalizeDisappearingSeconds(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(Math.floor(value), 7 * 24 * 60 * 60);
}

export function getDisappearingSeconds(ownerId: string): number {
  return loadPrivacyPreferences(ownerId).disappearingSeconds;
}

/** Expiration timestamp for an explicit TTL, independent from the local clock moment. */
export function getExpiryForTtl(ttlSeconds: number, now = Date.now()): number | undefined {
  const seconds = normalizeDisappearingSeconds(ttlSeconds);
  if (!seconds) return undefined;
  return now + seconds * 1000;
}

export function isMessageExpired(expiresAt: number | undefined, now = Date.now()): boolean {
  return typeof expiresAt === "number" && expiresAt <= now;
}

/** Whole seconds until a message disappears (never negative). */
export function getSecondsRemaining(expiresAt: number, now = Date.now()): number {
  return Math.max(0, Math.ceil((expiresAt - now) / 1000));
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function normalizePreferences(raw: unknown): PrivacyPreferences {
  if (!raw || typeof raw !== "object") return { ...DEFAULT_PREFERENCES };
  const value = raw as Partial<PrivacyPreferences>;
  const disappearingSeconds =
    typeof value.disappearingSeconds === "number"
      ? normalizeDisappearingSeconds(value.disappearingSeconds)
      : 0;
  const autoLockMinutes = [0, 1, 5, 15].includes(Number(value.autoLockMinutes))
    ? Number(value.autoLockMinutes)
    : DEFAULT_AUTO_LOCK_MINUTES;
  const pinHash = typeof value.pinHash === "string" && value.pinHash ? value.pinHash : null;
  const pinSalt = typeof value.pinSalt === "string" && value.pinSalt ? value.pinSalt : null;

  return {
    disappearingSeconds,
    autoLockMinutes,
    lockOnHide: typeof value.lockOnHide === "boolean" ? value.lockOnHide : true,
    pinHash: pinHash && pinSalt ? pinHash : null,
    pinSalt: pinHash && pinSalt ? pinSalt : null,
  };
}

export function loadPrivacyPreferences(ownerId: string): PrivacyPreferences {
  try {
    const raw = localStorage.getItem(storageKey(ownerId));
    if (!raw) return { ...DEFAULT_PREFERENCES };
    return normalizePreferences(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_PREFERENCES };
  }
}

export function savePrivacyPreferences(ownerId: string, preferences: PrivacyPreferences): void {
  try {
    localStorage.setItem(storageKey(ownerId), JSON.stringify(preferences));
  } catch {
    // Preferences are local convenience; in-memory state keeps working.
  }
}

async function derivePinHash(pin: string, salt: Uint8Array): Promise<string> {
  const webCrypto = getWebCrypto();
  const keyMaterial = await webCrypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(pin),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await webCrypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      salt,
      iterations: PBKDF2_ITERATIONS,
      hash: "SHA-256",
    },
    keyMaterial,
    256,
  );
  return bytesToBase64(new Uint8Array(bits));
}

export async function hashPin(pin: string): Promise<{ hash: string; salt: string }> {
  const saltBytes = getWebCrypto().getRandomValues(new Uint8Array(PIN_SALT_BYTES));
  const hash = await derivePinHash(pin, saltBytes);
  return { hash, salt: bytesToBase64(saltBytes) };
}

export async function verifyPin(pin: string, salt: string, expectedHash: string): Promise<boolean> {
  try {
    const actualHash = await derivePinHash(pin, base64ToBytes(salt));
    if (actualHash.length !== expectedHash.length) return false;
    let diff = 0;
    for (let index = 0; index < actualHash.length; index += 1) {
      diff |= actualHash.charCodeAt(index) ^ expectedHash.charCodeAt(index);
    }
    return diff === 0;
  } catch {
    return false;
  }
}

/** Expiration timestamp for a new message, based on the owner's current setting. */
export function getMessageExpiry(ownerId: string, now = Date.now()): number | undefined {
  return getExpiryForTtl(getDisappearingSeconds(ownerId), now);
}

export function formatTimeRemaining(expiresAt: number, now = Date.now()): string {
  const totalSeconds = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  }
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
