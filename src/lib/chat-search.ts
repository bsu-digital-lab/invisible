import { getMessagePreview } from "./message-actions.ts";
import type { Contact, Message } from "../hooks/useMyServerChat";

export interface MessageSearchResult {
  contact: Contact;
  message: Message;
  preview: string;
}

export const DEFAULT_SEARCH_LIMIT = 60;

export function normalizeSearchQuery(query: string): string {
  return query.trim().toLowerCase();
}

export function messageMatchesQuery(message: Message, query: string): boolean {
  const needle = normalizeSearchQuery(query);
  if (!needle) return false;
  const preview = getMessagePreview(message);
  const haystack = [
    message.content || "",
    preview,
    message.fileData?.metadata?.name || "",
    message.forwardedFrom || "",
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(needle);
}

/**
 * Full-history search across every conversation known to the app (all loaded
 * and cached messages, not just the currently open chat).
 */
export function searchMessagesInHistory(
  contacts: Contact[],
  messagesByContact: Record<string, Message[]>,
  query: string,
  limit = DEFAULT_SEARCH_LIMIT,
): MessageSearchResult[] {
  const needle = normalizeSearchQuery(query);
  if (!needle || limit <= 0) return [];

  const results: MessageSearchResult[] = [];
  for (const contact of contacts) {
    const messages = messagesByContact[contact.id] || [];
    for (const message of messages) {
      if (!messageMatchesQuery(message, needle)) continue;
      results.push({
        contact,
        message,
        preview:
          message.type === "text" ? message.content || "" : getMessagePreview(message),
      });
      if (results.length >= limit) return results;
    }
  }
  return results;
}
