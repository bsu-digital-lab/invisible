/**
 * Per-owner local chat conveniences: per-conversation drafts and pinned
 * message ids. They are scoped by owner (device id) so switching accounts does
 * not leak drafts or pins between users of the same browser.
 */

const DRAFTS_KEY_PREFIX = "invisible-drafts";
const PINS_KEY_PREFIX = "invisible-pins";

export type DraftMap = Record<string, string>;
export type PinMap = Record<string, string[]>;

function storageKey(prefix: string, ownerId: string): string {
  return `${prefix}:${ownerId || "local"}`;
}

function readRecord(ownerId: string, prefix: string): Record<string, unknown> {
  try {
    const raw = localStorage.getItem(storageKey(prefix, ownerId));
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function writeRecord(ownerId: string, prefix: string, value: unknown): void {
  try {
    localStorage.setItem(storageKey(prefix, ownerId), JSON.stringify(value));
  } catch {
    // Local conveniences are best-effort; in-memory state keeps working.
  }
}

export function loadDrafts(ownerId: string): DraftMap {
  const raw = readRecord(ownerId, DRAFTS_KEY_PREFIX);
  const drafts: DraftMap = {};
  for (const [contactId, value] of Object.entries(raw)) {
    if (typeof value === "string" && value.length > 0) drafts[contactId] = value;
  }
  return drafts;
}

export function saveDrafts(ownerId: string, drafts: DraftMap): void {
  const clean: DraftMap = {};
  for (const [contactId, value] of Object.entries(drafts)) {
    if (typeof value === "string" && value.length > 0) clean[contactId] = value;
  }
  writeRecord(ownerId, DRAFTS_KEY_PREFIX, clean);
}

export function loadPinnedMessages(ownerId: string): PinMap {
  const raw = readRecord(ownerId, PINS_KEY_PREFIX);
  const pins: PinMap = {};
  for (const [contactId, value] of Object.entries(raw)) {
    if (!Array.isArray(value)) continue;
    const ids = Array.from(
      new Set(value.filter((id): id is string => typeof id === "string" && id.length > 0)),
    );
    if (ids.length > 0) pins[contactId] = ids;
  }
  return pins;
}

export function savePinnedMessages(ownerId: string, pins: PinMap): void {
  const clean: PinMap = {};
  for (const [contactId, ids] of Object.entries(pins)) {
    const unique = Array.from(new Set(ids.filter((id) => typeof id === "string" && id.length > 0)));
    if (unique.length > 0) clean[contactId] = unique;
  }
  writeRecord(ownerId, PINS_KEY_PREFIX, clean);
}

export function updatePinnedIds(
  pins: PinMap,
  contactId: string,
  messageIds: string[],
  pinned: boolean,
): PinMap {
  const current = new Set(pins[contactId] || []);
  for (const id of messageIds) {
    if (!id) continue;
    if (pinned) current.add(id);
    else current.delete(id);
  }
  const next = { ...pins };
  if (current.size > 0) next[contactId] = [...current];
  else delete next[contactId];
  return next;
}
