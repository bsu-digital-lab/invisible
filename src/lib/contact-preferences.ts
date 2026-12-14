/**
 * Per-contact preferences that live only on this device.
 *
 * Muting is a local notification preference, so it is intentionally not sent
 * to the server. The owner id (device id / demo id) namespaces the storage so
 * two accounts on the same machine do not share their mute lists.
 */

const MUTED_KEY_PREFIX = "invisible-muted-contacts";

function storageKey(ownerId: string): string {
  return `${MUTED_KEY_PREFIX}:${ownerId}`;
}

export function loadMutedContactIds(ownerId: string): string[] {
  try {
    const raw = localStorage.getItem(storageKey(ownerId));
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((value): value is string => typeof value === "string");
  } catch {
    return [];
  }
}

export function saveMutedContactIds(ownerId: string, ids: string[]): void {
  try {
    localStorage.setItem(storageKey(ownerId), JSON.stringify([...new Set(ids)]));
  } catch {
    // Preferences are a convenience: the in-memory behaviour still works.
  }
}
