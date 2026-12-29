/**
 * Encrypted local cache of the server-mode message history.
 *
 * The legacy server has no history search endpoint, so decrypted messages are
 * cached locally (AES-GCM, key derived from the locally stored private key) to
 * make full-history search work across chats and restarts. Cached data never
 * leaves the device and is cleared on logout.
 */

import { STORAGE_KEYS } from "./constants";
import type { EncryptedPackage } from "./crypto";
import type { Message } from "../hooks/useMyServerChat";

const HISTORY_KEY_PREFIX = "invisible-history";
const MAX_MESSAGES_PER_CONTACT = 200;
const MAX_TOTAL_MESSAGES = 1200;
const MAX_INLINE_FILE_CHARS = 120_000;

const EMPTY_ENCRYPTED: EncryptedPackage = {
  ephemeralPublicKey: {},
  iv: [],
  ciphertext: "",
};

function storageKey(ownerId: string): string {
  return `${HISTORY_KEY_PREFIX}:${ownerId}`;
}

function getWebCrypto(): Crypto {
  if (typeof window !== "undefined" && window.crypto) return window.crypto;
  return globalThis.crypto;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 8192;
  for (let index = 0; index < bytes.length; index += chunkSize) {
    const chunk = bytes.subarray(index, Math.min(index + chunkSize, bytes.length));
    binary += String.fromCharCode(...chunk);
  }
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

async function deriveHistoryKey(): Promise<CryptoKey | null> {
  try {
    const privateKey = localStorage.getItem(STORAGE_KEYS.PRIVATE_KEY);
    if (!privateKey) return null;
    const webCrypto = getWebCrypto();
    const digest = await webCrypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(`invisible-history-cache:${privateKey}`),
    );
    return webCrypto.subtle.importKey("raw", digest, { name: "AES-GCM" }, false, [
      "encrypt",
      "decrypt",
    ]);
  } catch {
    return null;
  }
}

function compactMessage(message: Message): Message {
  const next: Message = { ...message };
  delete next.localPreviewUrl;
  if (next.fileData) {
    const encrypted = next.fileData.encrypted;
    const ciphertext = encrypted?.ciphertext;
    const isLarge =
      (typeof ciphertext === "string" && ciphertext.length > MAX_INLINE_FILE_CHARS) ||
      (Array.isArray(ciphertext) && ciphertext.length > MAX_INLINE_FILE_CHARS);
    next.fileData = {
      metadata: { ...next.fileData.metadata },
      file_url: next.fileData.file_url,
      encrypted: isLarge ? { ...EMPTY_ENCRYPTED } : encrypted,
    };
  }
  return next;
}

function compactHistory(messagesByContact: Record<string, Message[]>): Record<string, Message[]> {
  const compact: Record<string, Message[]> = {};
  let total = 0;
  for (const [contactId, list] of Object.entries(messagesByContact)) {
    if (!Array.isArray(list) || list.length === 0) continue;
    const trimmed = list.slice(-MAX_MESSAGES_PER_CONTACT).map(compactMessage);
    const remaining = Math.max(0, MAX_TOTAL_MESSAGES - total);
    if (remaining === 0) break;
    const allowed = trimmed.slice(-remaining);
    if (allowed.length === 0) continue;
    compact[contactId] = allowed;
    total += allowed.length;
  }
  return compact;
}

function validateHistory(raw: unknown): Record<string, Message[]> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<string, Message[]> = {};
  for (const [contactId, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    const messages = list.filter((item): item is Message => {
      if (!item || typeof item !== "object") return false;
      const message = item as Partial<Message>;
      return (
        typeof message.id === "string" &&
        typeof message.senderId === "string" &&
        (message.type === "text" || message.type === "file")
      );
    });
    if (messages.length > 0) result[contactId] = messages;
  }
  return result;
}

export async function saveHistoryCache(
  ownerId: string,
  messagesByContact: Record<string, Message[]>,
): Promise<void> {
  try {
    if (!ownerId) return;
    const compact = compactHistory(messagesByContact);
    if (Object.keys(compact).length === 0) {
      localStorage.removeItem(storageKey(ownerId));
      return;
    }
    const key = await deriveHistoryKey();
    if (!key) return;
    const webCrypto = getWebCrypto();
    const iv = webCrypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(JSON.stringify(compact));
    const encrypted = await webCrypto.subtle.encrypt({ name: "AES-GCM", iv }, key, encoded);
    localStorage.setItem(
      storageKey(ownerId),
      JSON.stringify({
        iv: Array.from(iv),
        ciphertext: bytesToBase64(new Uint8Array(encrypted)),
      }),
    );
  } catch {
    // Quota/privacy mode/etc. — search keeps working with in-memory history.
  }
}

export async function loadHistoryCache(
  ownerId: string,
): Promise<Record<string, Message[]> | null> {
  try {
    if (!ownerId) return null;
    const raw = localStorage.getItem(storageKey(ownerId));
    if (!raw) return null;
    const stored = JSON.parse(raw) as { iv?: number[]; ciphertext?: string };
    if (!Array.isArray(stored.iv) || typeof stored.ciphertext !== "string") return null;
    const key = await deriveHistoryKey();
    if (!key) return null;
    const webCrypto = getWebCrypto();
    const decrypted = await webCrypto.subtle.decrypt(
      { name: "AES-GCM", iv: new Uint8Array(stored.iv) },
      key,
      base64ToBytes(stored.ciphertext),
    );
    const parsed = JSON.parse(new TextDecoder().decode(decrypted));
    return validateHistory(parsed);
  } catch {
    return null;
  }
}
