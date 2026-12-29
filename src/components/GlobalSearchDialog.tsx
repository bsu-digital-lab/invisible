import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { ChevronRight, MessageSquare, Search } from "lucide-react";
import { avatarDataUri } from "../lib/avatar";
import {
  normalizeSearchQuery,
  searchMessagesInHistory,
  type MessageSearchResult,
} from "../lib/chat-search";
import { cn } from "../lib/utils";
import type { Contact, Message } from "../hooks/useMyServerChat";
import { Avatar, AvatarFallback, AvatarImage } from "./ui/avatar";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "./ui/dialog";

interface GlobalSearchDialogProps {
  open: boolean;
  onClose: () => void;
  contacts: Contact[];
  messagesByContact: Record<string, Message[]>;
  language: "ru" | "en";
  t: (key: string) => string;
  onSelectContact: (contactId: string) => void;
  onSelectMessage: (contactId: string, message: Message) => void;
}

type FlatResult =
  | { kind: "contact"; contact: Contact }
  | { kind: "message"; contact: Contact; message: Message };

function HighlightedText({ text, query }: { text: string; query: string }) {
  if (!query) return <>{text}</>;
  const lowerText = text.toLowerCase();
  const lowerQuery = query.toLowerCase();
  const parts: ReactNode[] = [];
  let cursor = 0;
  let key = 0;
  while (cursor < text.length) {
    const matchIndex = lowerText.indexOf(lowerQuery, cursor);
    if (matchIndex === -1) {
      parts.push(text.slice(cursor));
      break;
    }
    if (matchIndex > cursor) parts.push(text.slice(cursor, matchIndex));
    parts.push(
      <mark
        key={`match-${key}`}
        className="rounded bg-amber-300/35 px-0.5 text-foreground dark:bg-amber-300/25"
      >
        {text.slice(matchIndex, matchIndex + query.length)}
      </mark>,
    );
    key += 1;
    cursor = matchIndex + query.length;
  }
  return <>{parts}</>;
}

export function GlobalSearchDialog({
  open,
  onClose,
  contacts,
  messagesByContact,
  language,
  t,
  onSelectContact,
  onSelectMessage,
}: GlobalSearchDialogProps) {
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    if (open) {
      setQuery("");
      setActiveIndex(0);
    }
  }, [open]);

  const normalizedQuery = normalizeSearchQuery(query);

  const contactResults = useMemo(() => {
    if (!normalizedQuery) return contacts.slice(0, 7);
    return contacts
      .filter((contact) => {
        const haystack = `${contact.name} ${contact.id} ${contact.lastMessage || ""}`.toLowerCase();
        return haystack.includes(normalizedQuery);
      })
      .slice(0, 10);
  }, [contacts, normalizedQuery]);

  const messageResults = useMemo<MessageSearchResult[]>(
    () => searchMessagesInHistory(contacts, messagesByContact, normalizedQuery),
    [contacts, messagesByContact, normalizedQuery],
  );

  const flatResults = useMemo<FlatResult[]>(
    () => [
      ...contactResults.map((contact) => ({ kind: "contact" as const, contact })),
      ...messageResults.map(({ contact, message }) => ({
        kind: "message" as const,
        contact,
        message,
      })),
    ],
    [contactResults, messageResults],
  );

  useEffect(() => {
    setActiveIndex(0);
  }, [normalizedQuery]);

  const selectResult = (result: FlatResult | undefined) => {
    if (!result) return;
    if (result.kind === "contact") {
      onSelectContact(result.contact.id);
    } else {
      onSelectMessage(result.contact.id, result.message);
    }
    onClose();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      if (flatResults.length === 0) return;
      setActiveIndex((prev) => (prev + 1) % flatResults.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      if (flatResults.length === 0) return;
      setActiveIndex((prev) => (prev - 1 + flatResults.length) % flatResults.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      selectResult(flatResults[activeIndex] ?? flatResults[0]);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(nextOpen) => !nextOpen && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="z-[70] gap-0 overflow-hidden rounded-[1.75rem] border-foreground/10 bg-card/95 p-0 shadow-[0_40px_120px_-30px_rgba(0,0,0,0.9)] backdrop-blur-2xl sm:max-w-xl"
      >
        <DialogTitle className="sr-only">{t("globalSearch")}</DialogTitle>
        <DialogDescription className="sr-only">{t("searchHint")}</DialogDescription>

        <div className="flex items-center gap-3 border-b border-foreground/10 px-4 py-3.5">
          <Search className="h-4.5 w-4.5 shrink-0 text-violet-600 dark:text-violet-300" />
          <input
            type="text"
            autoFocus
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={handleKeyDown}
            placeholder={t("searchPlaceholder")}
            aria-label={t("searchPlaceholder")}
            className="min-w-0 flex-1 bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground/55"
          />
          <kbd className="hidden shrink-0 rounded-lg border border-foreground/10 bg-foreground/5 px-2 py-1 text-[10px] font-medium text-muted-foreground sm:inline-flex">
            Esc
          </kbd>
        </div>

        <div className="max-h-[min(60vh,28rem)] overflow-y-auto p-2">
          {flatResults.length === 0 ? (
            <div className="flex flex-col items-center justify-center px-6 py-12 text-center">
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-foreground/5 text-muted-foreground">
                <Search className="h-5 w-5" />
              </div>
              <p className="text-sm font-medium text-foreground">
                {normalizedQuery ? t("searchNoResults") : t("searchHint")}
              </p>
              {normalizedQuery && (
                <p className="mt-1 text-xs text-muted-foreground/70">
                  {t("searchTryAnother")}
                </p>
              )}
            </div>
          ) : (
            <>
              {contactResults.length > 0 && (
                <div>
                  <p className="px-3 pb-1.5 pt-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground/55">
                    {t("searchChats")}
                  </p>
                  <div className="space-y-0.5">
                    {contactResults.map((contact, index) => {
                      const subtitle = contact.lastMessage
                        ? `${contact.id} · ${contact.lastMessage}`
                        : contact.id;
                      const isActive = activeIndex === index;
                      return (
                        <button
                          key={contact.id}
                          type="button"
                          onClick={() =>
                            selectResult({ kind: "contact", contact })
                          }
                          onMouseEnter={() => setActiveIndex(index)}
                          className={cn(
                            "flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left transition",
                            isActive ? "bg-violet-500/10" : "hover:bg-foreground/[0.04]",
                          )}
                        >
                          <Avatar className="h-9 w-9 shrink-0 ring-1 ring-foreground/10">
                            <AvatarImage
                              src={contact.avatar || avatarDataUri(contact.name)}
                              alt={contact.name}
                            />
                            <AvatarFallback className="bg-gradient-to-br from-violet-500 to-cyan-400 text-[10px] font-semibold text-white">
                              {contact.name.slice(0, 2).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-foreground">
                              <HighlightedText text={contact.name} query={query.trim()} />
                            </p>
                            <p className="truncate text-[11px] text-muted-foreground/65">
                              <HighlightedText text={subtitle} query={query.trim()} />
                            </p>
                          </div>
                          {typeof contact.unread === "number" && contact.unread > 0 && (
                            <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-indigo-500 px-1.5 text-[10px] font-semibold text-white">
                              {contact.unread > 99 ? "99+" : contact.unread}
                            </span>
                          )}
                          <ChevronRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground/40" />
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {messageResults.length > 0 && (
                <div className={cn(contactResults.length > 0 && "mt-2")}>
                  <p className="px-3 pb-1.5 pt-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-muted-foreground/55">
                    {t("searchMessages")}
                  </p>
                  <div className="space-y-0.5">
                    {messageResults.map(({ contact, message, preview }, index) => {
                      const flatIndex = contactResults.length + index;
                      const isActive = activeIndex === flatIndex;
                      return (
                        <button
                          key={`${contact.id}-${message.id}`}
                          type="button"
                          onClick={() =>
                            selectResult({ kind: "message", contact, message })
                          }
                          onMouseEnter={() => setActiveIndex(flatIndex)}
                          className={cn(
                            "flex w-full items-start gap-3 rounded-xl px-3 py-2.5 text-left transition",
                            isActive ? "bg-violet-500/10" : "hover:bg-foreground/[0.04]",
                          )}
                        >
                          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-foreground/[0.05] text-muted-foreground">
                            <MessageSquare className="h-4 w-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center justify-between gap-2">
                              <p className="truncate text-xs font-semibold text-foreground">
                                {contact.name}
                              </p>
                              <span className="shrink-0 text-[10px] text-muted-foreground/55">
                                {message.time}
                              </span>
                            </div>
                            <p className="mt-0.5 line-clamp-2 text-[11px] leading-relaxed text-muted-foreground">
                              <HighlightedText text={preview} query={query.trim()} />
                            </p>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-foreground/10 bg-foreground/[0.02] px-4 py-2.5 text-[10px] text-muted-foreground/60">
          <div className="min-w-0">
            <p className="truncate font-medium text-muted-foreground/75">{t("searchHistoryScope")}</p>
            <p className="truncate">
              {language === "en" ? "↑↓ navigate · Enter open" : "↑↓ выбрать · Enter открыть"}
            </p>
          </div>
          <span className="shrink-0 font-mono">Ctrl K</span>
        </div>
      </DialogContent>
    </Dialog>
  );
}
