/**
 * Shared helpers for message actions and the small protocol layered on top of
 * the legacy backend.
 *
 * The backend only exposes "send message" and "get message". Everything else
 * (delete, reactions, edits, synchronized disappearing timers, reply/TTL
 * metadata) travels either inside the encrypted text payload or as control
 * actions over the existing WebSocket connection. Messages always stay
 * end-to-end encrypted: edit actions carry an encrypted package, never
 * plaintext.
 */

import type { EncryptedPackage } from "./crypto";

export type MessageDeleteScope = "self" | "everyone" | "contact";

export interface MessageDeleteResult {
  /** Whether the local message list changed. */
  local: boolean;
  /** Whether a remote control action was sent to the contact. */
  delivered: boolean;
}

export interface MessageReply {
  /** Local message id, used for jump-to-message inside the current chat. */
  id: string;
  senderId: string;
  senderName: string;
  preview: string;
  kind: "text" | "file";
}

export interface MessageReaction {
  emoji: string;
  userIds: string[];
}

export type ReactionOp = "add" | "remove";

export interface ReactionAction {
  ids: string[];
  emoji: string;
  op: ReactionOp;
}

export interface EditAction {
  ids: string[];
  encrypted: EncryptedPackage;
}

export interface TtlAction {
  ids: string[];
  ttlSeconds: number;
}

export interface MessageEnvelope {
  text: string;
  replyTo?: MessageReply;
  /**
   * Sender-selected disappearing-message lifetime in seconds. `0` explicitly
   * disables the timer for this message (synchronizing the setting with the
   * recipient). `undefined` means the payload came from an older client.
   */
  ttlSeconds?: number;
  forwardedFrom?: string;
}

export interface ParsedMessageEnvelope extends MessageEnvelope {
  /** True when the payload used the new metadata envelope. */
  hasMetadata: boolean;
}

interface MessagePreviewSource {
  type: "text" | "file";
  content?: string;
  fileData?: {
    metadata: {
      name: string;
      type: string;
      duration?: number;
    };
  };
}

interface ReplySource extends MessagePreviewSource {
  id: string;
  senderId: string;
}

const DELETE_ACTION_PREFIX = "invisible:delete:";
const REACTION_ACTION_PREFIX = "invisible:reaction:";
const EDIT_ACTION_PREFIX = "invisible:edit:";
const TTL_ACTION_PREFIX = "invisible:ttl:";
const ENVELOPE_PREFIX = "\u2063invisible:v1:";
const REPLY_PREFIX = "\u21aa\ufe0e "; // ↪︎
const MAX_REPLY_PREVIEW = 160;

export const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🔥"] as const;

export function getMessagePreview(message: MessagePreviewSource): string {
  if (message.type === "text") return (message.content || "").trim();
  const metadata = message.fileData?.metadata;
  if (!metadata) return "";
  if (metadata.type.startsWith("audio/")) return "🎤 Голосовое сообщение";
  if (metadata.type.startsWith("video/")) return "🎥 Видеосообщение";
  if (metadata.type.startsWith("image/")) return `🖼️ ${metadata.name}`;
  return `📎 ${metadata.name}`;
}

export function getLastMessagePreview(messages: MessagePreviewSource[]): string {
  const last = messages[messages.length - 1];
  return last ? getMessagePreview(last) : "";
}

export function createReplySnapshot(message: ReplySource, senderName: string): MessageReply {
  return {
    id: message.id,
    senderId: message.senderId,
    senderName: senderName.trim() || message.senderId,
    preview: getMessagePreview(message).slice(0, MAX_REPLY_PREVIEW) || "…",
    kind: message.type,
  };
}

/**
 * Legacy reply format. Kept so messages sent by older clients still render as
 * quoted replies. New clients use the metadata envelope below.
 */
export function formatReplyText(replyTo: MessageReply, text: string): string {
  const preview = replyTo.preview.replace(/\s+/g, " ").trim().slice(0, MAX_REPLY_PREVIEW) || "…";
  return `${REPLY_PREFIX}${replyTo.senderName}: ${preview}\n\n${text}`;
}

export function parseReplyText(raw: string): { text: string; replyTo?: MessageReply } {
  if (!raw.startsWith(REPLY_PREFIX)) return { text: raw };
  const firstNewline = raw.indexOf("\n");
  if (firstNewline < 0) return { text: raw };

  const header = raw.slice(REPLY_PREFIX.length, firstNewline);
  const separator = header.indexOf(": ");
  if (separator < 0) return { text: raw };

  const senderName = header.slice(0, separator).trim();
  const preview = header.slice(separator + 2).trim();
  const text = raw.slice(firstNewline + 1).replace(/^\r?\n/, "");

  return {
    text,
    replyTo: {
      id: "",
      senderId: "",
      senderName: senderName || "…",
      preview: preview || "…",
      kind: "text",
    },
  };
}

function normalizeIds(ids: unknown): string[] {
  if (!Array.isArray(ids)) return [];
  return Array.from(
    new Set(ids.filter((id): id is string => typeof id === "string" && id.length > 0)),
  );
}

function normalizeReply(raw: unknown): MessageReply | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const value = raw as Partial<MessageReply>;
  if (typeof value.preview !== "string" && typeof value.senderName !== "string") {
    return undefined;
  }
  return {
    id: typeof value.id === "string" ? value.id : "",
    senderId: typeof value.senderId === "string" ? value.senderId : "",
    senderName:
      typeof value.senderName === "string" && value.senderName.trim()
        ? value.senderName.slice(0, 80)
        : "…",
    preview:
      typeof value.preview === "string"
        ? value.preview.replace(/\s+/g, " ").trim().slice(0, MAX_REPLY_PREVIEW) || "…"
        : "…",
    kind: value.kind === "file" ? "file" : "text",
  };
}

/**
 * Metadata envelope for new outgoing text messages. It carries reply details,
 * the sender's disappearing-message TTL and the forwarded-from label, so the
 * recipient can reproduce the same message state.
 */
export function encodeMessageEnvelope(envelope: MessageEnvelope): string {
  const payload: MessageEnvelope = { text: envelope.text };
  if (envelope.replyTo && (envelope.replyTo.preview || envelope.replyTo.senderName)) {
    payload.replyTo = normalizeReply(envelope.replyTo);
  }
  if (typeof envelope.ttlSeconds === "number" && Number.isFinite(envelope.ttlSeconds)) {
    payload.ttlSeconds = Math.max(0, Math.floor(envelope.ttlSeconds));
  }
  if (envelope.forwardedFrom && envelope.forwardedFrom.trim()) {
    payload.forwardedFrom = envelope.forwardedFrom.trim().slice(0, 120);
  }
  return `${ENVELOPE_PREFIX}${JSON.stringify(payload)}`;
}

export function parseMessageEnvelope(raw: string): ParsedMessageEnvelope {
  if (raw.startsWith(ENVELOPE_PREFIX)) {
    try {
      const parsed = JSON.parse(raw.slice(ENVELOPE_PREFIX.length)) as Partial<MessageEnvelope>;
      if (parsed && typeof parsed === "object" && typeof parsed.text === "string") {
        const ttl =
          typeof parsed.ttlSeconds === "number" &&
          Number.isFinite(parsed.ttlSeconds) &&
          parsed.ttlSeconds >= 0
            ? Math.floor(parsed.ttlSeconds)
            : undefined;
        return {
          text: parsed.text,
          replyTo: normalizeReply(parsed.replyTo),
          ttlSeconds: ttl,
          forwardedFrom:
            typeof parsed.forwardedFrom === "string" && parsed.forwardedFrom.trim()
              ? parsed.forwardedFrom.trim().slice(0, 120)
              : undefined,
          hasMetadata: true,
        };
      }
    } catch {
      // Fall through to legacy parsing if the payload is malformed.
    }
  }

  const legacy = parseReplyText(raw);
  return {
    text: legacy.text,
    replyTo: legacy.replyTo,
    hasMetadata: false,
  };
}

export function applyReaction(
  reactions: MessageReaction[] | undefined,
  emoji: string,
  userId: string,
  op: ReactionOp,
): MessageReaction[] {
  const cleanEmoji = emoji.trim();
  if (!cleanEmoji || !userId) return reactions ? reactions.map((item) => ({ ...item, userIds: [...item.userIds] })) : [];

  const next = (reactions || []).map((reaction) => ({
    emoji: reaction.emoji,
    userIds: [...reaction.userIds],
  }));
  const existing = next.find((reaction) => reaction.emoji === cleanEmoji);

  if (op === "add") {
    if (existing) {
      if (!existing.userIds.includes(userId)) existing.userIds.push(userId);
    } else {
      next.push({ emoji: cleanEmoji, userIds: [userId] });
    }
  } else if (existing) {
    existing.userIds = existing.userIds.filter((id) => id !== userId);
  }

  return next.filter((reaction) => reaction.userIds.length > 0);
}

export function encodeDeleteMessageAction(ids: string[]): string {
  return `${DELETE_ACTION_PREFIX}${encodeURIComponent(JSON.stringify(normalizeIds(ids)))}`;
}

export function parseDeleteMessageAction(action: string): string[] | null {
  if (!action.startsWith(DELETE_ACTION_PREFIX)) return null;
  try {
    return normalizeIds(JSON.parse(decodeURIComponent(action.slice(DELETE_ACTION_PREFIX.length))));
  } catch {
    return null;
  }
}

export function encodeReactionAction({ ids, emoji, op }: ReactionAction): string {
  return `${REACTION_ACTION_PREFIX}${encodeURIComponent(
    JSON.stringify({ ids: normalizeIds(ids), emoji, op }),
  )}`;
}

export function parseReactionAction(action: string): ReactionAction | null {
  if (!action.startsWith(REACTION_ACTION_PREFIX)) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(action.slice(REACTION_ACTION_PREFIX.length))) as Partial<ReactionAction>;
    const ids = normalizeIds(parsed.ids);
    const emoji = typeof parsed.emoji === "string" ? parsed.emoji.trim().slice(0, 16) : "";
    if (ids.length === 0 || !emoji || (parsed.op !== "add" && parsed.op !== "remove")) return null;
    return { ids, emoji, op: parsed.op };
  } catch {
    return null;
  }
}

export function encodeEditAction({ ids, encrypted }: EditAction): string {
  return `${EDIT_ACTION_PREFIX}${encodeURIComponent(
    JSON.stringify({ ids: normalizeIds(ids), encrypted }),
  )}`;
}

export function parseEditAction(action: string): EditAction | null {
  if (!action.startsWith(EDIT_ACTION_PREFIX)) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(action.slice(EDIT_ACTION_PREFIX.length))) as Partial<EditAction>;
    const ids = normalizeIds(parsed.ids);
    const encrypted = parsed.encrypted;
    if (ids.length === 0 || !encrypted || typeof encrypted !== "object") return null;
    if (!("ciphertext" in encrypted) || !("ephemeralPublicKey" in encrypted)) return null;
    return { ids, encrypted };
  } catch {
    return null;
  }
}

export function encodeTtlAction({ ids, ttlSeconds }: TtlAction): string {
  return `${TTL_ACTION_PREFIX}${encodeURIComponent(
    JSON.stringify({
      ids: normalizeIds(ids),
      ttlSeconds: Math.max(0, Math.floor(Number.isFinite(ttlSeconds) ? ttlSeconds : 0)),
    }),
  )}`;
}

export function parseTtlAction(action: string): TtlAction | null {
  if (!action.startsWith(TTL_ACTION_PREFIX)) return null;
  try {
    const parsed = JSON.parse(decodeURIComponent(action.slice(TTL_ACTION_PREFIX.length))) as Partial<TtlAction>;
    const ids = normalizeIds(parsed.ids);
    if (ids.length === 0) return null;
    if (typeof parsed.ttlSeconds !== "number" || !Number.isFinite(parsed.ttlSeconds) || parsed.ttlSeconds < 0) {
      return null;
    }
    return { ids, ttlSeconds: Math.floor(parsed.ttlSeconds) };
  } catch {
    return null;
  }
}

export function messageMatchesIds(
  message: { id: string; clientId?: string },
  ids: Iterable<string>,
): boolean {
  for (const id of ids) {
    if (id && (message.id === id || message.clientId === id)) return true;
  }
  return false;
}

export function createClientId(): string {
  return `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * The legacy REST endpoint may return `{ id }`, `{ messageId }` or a nested
 * message object. Extracting it lets the sender and recipient share the same
 * id so WebSocket actions can target the right message.
 */
export function extractMessageId(response: unknown): string | undefined {
  if (!response || typeof response !== "object") return undefined;
  const record = response as Record<string, unknown>;
  for (const key of ["messageId", "message_id", "id"]) {
    const value = record[key];
    if (typeof value === "string" && value.length > 0) return value;
  }
  const nested = record.message;
  if (nested && typeof nested === "object") {
    const value = (nested as Record<string, unknown>).id;
    if (typeof value === "string" && value.length > 0) return value;
  }
  return undefined;
}
