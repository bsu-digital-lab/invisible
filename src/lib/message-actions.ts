/**
 * Shared helpers for message selection actions.
 *
 * The current backend does not expose a message-delete endpoint, so "delete
 * for everyone" and "delete for the contact" are sent as control actions over
 * the existing WebSocket connection. Both clients understand the format below;
 * a peer running an older build will simply ignore it.
 */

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
const REPLY_PREFIX = "\u21aa\ufe0e "; // ↪︎
const MAX_REPLY_PREVIEW = 160;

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
 * Reply metadata travels inside the encrypted text payload in a readable
 * format. Older clients see a normal quoted line instead of breaking on JSON.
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

export function encodeDeleteMessageAction(ids: string[]): string {
  return `${DELETE_ACTION_PREFIX}${encodeURIComponent(JSON.stringify(ids))}`;
}

export function parseDeleteMessageAction(action: string): string[] | null {
  if (!action.startsWith(DELETE_ACTION_PREFIX)) return null;
  try {
    const parsed = JSON.parse(
      decodeURIComponent(action.slice(DELETE_ACTION_PREFIX.length)),
    );
    if (!Array.isArray(parsed)) return null;
    return parsed.filter(
      (id): id is string => typeof id === "string" && id.length > 0,
    );
  } catch {
    return null;
  }
}

export function createClientId(): string {
  return `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * The legacy REST endpoint may return `{ id }`, `{ messageId }` or a nested
 * message object. Extracting it lets the sender and recipient share the same
 * id so WebSocket delete actions can target the right message.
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
