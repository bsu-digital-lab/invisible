import test from "node:test";
import assert from "node:assert/strict";
import {
  formatTimeRemaining,
  getDisappearingSeconds,
  getExpiryForTtl,
  getMessageExpiry,
  getSecondsRemaining,
  hashPin,
  isMessageExpired,
  loadPrivacyPreferences,
  normalizeDisappearingSeconds,
  savePrivacyPreferences,
  verifyPin,
} from "../src/lib/privacy-preferences.ts";

const storage = new Map<string, string>();
const localStorageShim = {
  get length() {
    return storage.size;
  },
  clear: () => storage.clear(),
  getItem: (key: string) => (storage.has(key) ? storage.get(key)! : null),
  key: (index: number) => Array.from(storage.keys())[index] ?? null,
  removeItem: (key: string) => {
    storage.delete(key);
  },
  setItem: (key: string, value: string) => {
    storage.set(key, String(value));
  },
};

Object.defineProperty(globalThis, "localStorage", {
  value: localStorageShim,
  configurable: true,
  writable: true,
});

test("PIN hashing uses a random salt and verifies only the matching PIN", async () => {
  const first = await hashPin("4829");
  const second = await hashPin("4829");

  assert.notEqual(first.salt, second.salt);
  assert.notEqual(first.hash, second.hash);
  assert.equal(Buffer.from(first.salt, "base64").length, 16);
  assert.equal(Buffer.from(first.hash, "base64").length, 32);

  assert.equal(await verifyPin("4829", first.salt, first.hash), true);
  assert.equal(await verifyPin("0000", first.salt, first.hash), false);
  assert.equal(await verifyPin("4829", second.salt, first.hash), false);
  assert.equal(await verifyPin("4829", "%%%not-base64%%%", first.hash), false);
});

test("saved privacy preferences contain only a salted PIN hash, never the plaintext PIN", async () => {
  storage.clear();
  const pin = "13579";
  const { hash, salt } = await hashPin(pin);
  savePrivacyPreferences("owner-a", {
    disappearingSeconds: 60,
    autoLockMinutes: 5,
    lockOnHide: true,
    pinHash: hash,
    pinSalt: salt,
  });

  const raw = storage.get("invisible-privacy:owner-a") || "";
  assert.ok(raw.length > 0);
  assert.ok(raw.includes(hash));
  assert.ok(raw.includes(salt));
  assert.ok(!raw.includes(pin));
  assert.ok(!Object.keys(JSON.parse(raw)).some((key) => /^pin$/i.test(key)));

  const loaded = loadPrivacyPreferences("owner-a");
  assert.deepEqual(loaded, {
    disappearingSeconds: 60,
    autoLockMinutes: 5,
    lockOnHide: true,
    pinHash: hash,
    pinSalt: salt,
  });
  assert.equal(await verifyPin(pin, loaded.pinSalt!, loaded.pinHash!), true);

  const otherOwner = loadPrivacyPreferences("owner-b");
  assert.equal(otherOwner.pinHash, null);
  assert.equal(otherOwner.disappearingSeconds, 0);
});

test("privacy preferences normalize malformed or incomplete PIN data", () => {
  storage.clear();
  storage.set(
    "invisible-privacy:owner-a",
    JSON.stringify({
      disappearingSeconds: -10,
      autoLockMinutes: 99,
      lockOnHide: "yes",
      pinHash: "orphan-hash",
      pinSalt: null,
    }),
  );

  const loaded = loadPrivacyPreferences("owner-a");
  assert.equal(loaded.disappearingSeconds, 0);
  assert.equal(loaded.autoLockMinutes, 5);
  assert.equal(loaded.lockOnHide, true);
  assert.equal(loaded.pinHash, null);
  assert.equal(loaded.pinSalt, null);
});

test("TTL normalization clamps values and disables invalid timers", () => {
  assert.equal(normalizeDisappearingSeconds(0), 0);
  assert.equal(normalizeDisappearingSeconds(-5), 0);
  assert.equal(normalizeDisappearingSeconds(Number.NaN), 0);
  assert.equal(normalizeDisappearingSeconds(12.9), 12);
  assert.equal(normalizeDisappearingSeconds(7 * 24 * 60 * 60 + 100), 7 * 24 * 60 * 60);
});

test("expiry helpers produce the same expiration for an explicit TTL at a fixed moment", () => {
  const now = 1_700_000_000_000;
  assert.equal(getExpiryForTtl(0, now), undefined);
  assert.equal(getExpiryForTtl(-3, now), undefined);
  assert.equal(getExpiryForTtl(45, now), now + 45_000);
  assert.equal(getExpiryForTtl(7 * 24 * 60 * 60 + 99, now), now + 7 * 24 * 60 * 60 * 1000);

  assert.equal(isMessageExpired(undefined, now), false);
  assert.equal(isMessageExpired(now, now), true);
  assert.equal(isMessageExpired(now + 1, now), false);

  assert.equal(getSecondsRemaining(now + 45_000, now), 45);
  assert.equal(getSecondsRemaining(now + 1_500, now), 2);
  assert.equal(getSecondsRemaining(now - 5_000, now), 0);
  assert.equal(formatTimeRemaining(now + 65_000, now), "1:05");
  assert.equal(formatTimeRemaining(now + 3_665_000, now), "1:01:05");
});

test("message expiry follows the owner's persisted disappearing setting", () => {
  storage.clear();
  const now = 1_700_000_000_000;
  savePrivacyPreferences("timer-owner", {
    disappearingSeconds: 30,
    autoLockMinutes: 1,
    lockOnHide: false,
    pinHash: null,
    pinSalt: null,
  });

  assert.equal(getDisappearingSeconds("timer-owner"), 30);
  assert.equal(getExpiryForTtl(getDisappearingSeconds("timer-owner"), now), now + 30_000);
  assert.equal(getMessageExpiry("timer-owner", now), now + 30_000);
  assert.equal(getMessageExpiry("unknown-owner", now), undefined);
});
