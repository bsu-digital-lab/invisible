import { useMemo } from "react";
import { Pin, PinOff } from "lucide-react";
import type { Message } from "../hooks/useMyServerChat";
import { getMessagePreview } from "../lib/message-actions";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";

interface PinnedMessagesDialogProps {
  open: boolean;
  onClose: () => void;
  messages: Message[];
  pinnedIds: string[];
  currentUserId: string;
  contactName: string;
  onJump: (messageId: string) => void;
  onUnpin: (messageId: string) => void;
  t: (key: string) => string;
}

export function PinnedMessagesDialog({
  open,
  onClose,
  messages,
  pinnedIds,
  currentUserId,
  contactName,
  onJump,
  onUnpin,
  t,
}: PinnedMessagesDialogProps) {
  const pinned = useMemo(() => {
    const byId = new Map(messages.map((message) => [message.id, message]));
    return [...pinnedIds]
      .reverse()
      .map((id) => byId.get(id))
      .filter((message): message is Message => Boolean(message));
  }, [messages, pinnedIds]);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="flex max-h-[86vh] w-[calc(100vw-1.5rem)] max-w-[calc(100vw-1.5rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg">
        <DialogHeader className="border-b border-foreground/5 px-4 py-4 pr-11 text-left">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Pin className="h-4 w-4 text-amber-500" />
            {t("pinnedMessages")}
            {pinned.length > 0 && (
              <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-200">
                {pinned.length}
              </span>
            )}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("pinnedMessagesHint")}
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto p-2">
          {pinned.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center text-sm text-muted-foreground">
              <Pin className="h-6 w-6 opacity-40" />
              {t("noPinnedMessages")}
            </div>
          ) : (
            <div className="space-y-1.5">
              {pinned.map((message) => {
                const sender = message.senderId === currentUserId ? t("you") : contactName;
                return (
                  <div
                    key={message.id}
                    className="group flex items-center gap-2 rounded-xl border border-foreground/5 bg-foreground/[0.025] p-2 transition hover:border-amber-400/25 hover:bg-amber-500/[0.06]"
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onJump(message.id);
                        onClose();
                      }}
                      className="min-w-0 flex-1 rounded-lg px-1.5 py-1 text-left"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-[11px] font-semibold text-amber-700 dark:text-amber-200">
                          {sender}
                        </span>
                        <span className="shrink-0 text-[10px] text-muted-foreground">
                          {message.time}
                        </span>
                      </div>
                      <p className="mt-0.5 line-clamp-3 break-words text-sm leading-relaxed text-foreground/90">
                        {getMessagePreview(message) || "…"}
                      </p>
                    </button>
                    <button
                      type="button"
                      onClick={() => onUnpin(message.id)}
                      title={t("unpinMessage")}
                      aria-label={t("unpinMessage")}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground"
                    >
                      <PinOff className="h-4 w-4" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
