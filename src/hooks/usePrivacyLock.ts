import { useCallback, useEffect, useState } from "react";
import {
  hashPin,
  loadPrivacyPreferences,
  savePrivacyPreferences,
  verifyPin,
  type PrivacyPreferences,
} from "../lib/privacy-preferences";

function hasStoredPin(preferences: PrivacyPreferences): boolean {
  return Boolean(preferences.pinHash && preferences.pinSalt);
}

export function usePrivacyLock(ownerId: string) {
  const [preferences, setPreferences] = useState<PrivacyPreferences>(() =>
    loadPrivacyPreferences(ownerId),
  );
  const [isLocked, setIsLocked] = useState<boolean>(() => {
    const loaded = loadPrivacyPreferences(ownerId);
    return hasStoredPin(loaded);
  });

  const hasPin = hasStoredPin(preferences);

  useEffect(() => {
    const loaded = loadPrivacyPreferences(ownerId);
    setPreferences(loaded);
    setIsLocked(hasStoredPin(loaded));
  }, [ownerId]);

  const updatePreferences = useCallback(
    (patch: Partial<PrivacyPreferences>) => {
      setPreferences((prev) => {
        const next = { ...prev, ...patch };
        savePrivacyPreferences(ownerId, next);
        return next;
      });
    },
    [ownerId],
  );

  const setPin = useCallback(
    async (pin: string) => {
      const { hash, salt } = await hashPin(pin);
      updatePreferences({ pinHash: hash, pinSalt: salt });
    },
    [updatePreferences],
  );

  const removePin = useCallback(() => {
    updatePreferences({ pinHash: null, pinSalt: null });
    setIsLocked(false);
  }, [updatePreferences]);

  const unlock = useCallback(
    async (pin: string) => {
      if (!preferences.pinHash || !preferences.pinSalt) {
        setIsLocked(false);
        return true;
      }
      const valid = await verifyPin(pin, preferences.pinSalt, preferences.pinHash);
      if (valid) setIsLocked(false);
      return valid;
    },
    [preferences.pinHash, preferences.pinSalt],
  );

  const lock = useCallback(() => {
    if (hasPin) setIsLocked(true);
  }, [hasPin]);

  // Lock when the window/tab is hidden (minimized or switched away).
  useEffect(() => {
    if (!hasPin || !preferences.lockOnHide || isLocked) return;
    const handleVisibilityChange = () => {
      if (document.visibilityState === "hidden") setIsLocked(true);
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    return () => document.removeEventListener("visibilitychange", handleVisibilityChange);
  }, [hasPin, isLocked, preferences.lockOnHide]);

  // Lock after a period of inactivity.
  useEffect(() => {
    if (!hasPin || isLocked || preferences.autoLockMinutes <= 0) return;
    const delay = preferences.autoLockMinutes * 60_000;
    let timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setIsLocked(true), delay);
    };
    const events = ["pointerdown", "keydown", "wheel", "touchstart"] as const;
    events.forEach((event) => window.addEventListener(event, schedule, { passive: true }));
    schedule();
    return () => {
      clearTimeout(timer);
      events.forEach((event) => window.removeEventListener(event, schedule));
    };
  }, [hasPin, isLocked, preferences.autoLockMinutes]);

  return {
    preferences,
    hasPin,
    isLocked,
    updatePreferences,
    setPin,
    removePin,
    unlock,
    lock,
  };
}
