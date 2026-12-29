import { useEffect, useMemo, useState } from "react";
import { Forward, Loader2, Search } from "lucide-react";
import type { Contact } from "../hooks/useMyServerChat";
import { avatarDataUri } from "../lib/avatar";
import { cn } from "../lib/utils";
import { Avatar, AvatarFallback, AvatarImage } from "./ui/avatar";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";

interface ForwardDialogProps {
  open: boolean;
  onClose: () => void;
  contacts: Contact[];
  selectedCount: number;
  onForward: (contactId: string) => Promise<boolean>;
  t: (key: string) => string;
}

export function ForwardDialog({
  open,
  onClose,
  contacts,
  selectedCount,
  onForward,
  t,
}: ForwardDialogProps) {
  const [query, setQuery] = useState("");
  const [sendingTo, setSendingTo] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setSendingTo(null);
    }
  }, [open]);

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return contacts;
    return contacts.filter(
      (contact) =>
        contact.name.toLowerCase().includes(needle) ||
        contact.id.toLowerCase().includes(needle),
    );
  }, [contacts, query]);

  const handlePick = async (contactId: string) => {
    if (sendingTo) return;
    setSendingTo(contactId);
    try {
      const success = await onForward(contactId);
      if (!success) setSendingTo(null);
    } catch (error) {
      console.error("Could not forward messages", error);
      setSendingTo(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="flex max-h-[86vh] w-[calc(100vw-1.5rem)] max-w-[calc(100vw-1.5rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-md">
        <DialogHeader className="border-b border-foreground/5 px-4 py-4 pr-11 text-left">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Forward className="h-4 w-4 text-violet-500" />
            {t("forwardTo")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {selectedCount} · {t("forwardToHint")}
          </DialogDescription>
        </DialogHeader>

        <div className="p-3">
          <div className="flex items-center gap-2 rounded-xl border border-foreground/10 bg-foreground/[0.04] px-3 py-2">
            <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
            <input
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder={t("searchPlaceholder")}
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-muted-foreground/60"
              autoFocus
            />
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-3">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 px-4 py-10 text-center text-sm text-muted-foreground">
              <Forward className="h-6 w-6 opacity-40" />
              {contacts.length === 0 ? t("noContactsToForward") : t("searchNoResults")}
            </div>
          ) : (
            <div className="space-y-1">
              {filtered.map((contact) => {
                const sending = sendingTo === contact.id;
                return (
                  <button
                    key={contact.id}
                    type="button"
                    onClick={() => void handlePick(contact.id)}
                    disabled={Boolean(sendingTo)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition hover:bg-foreground/[0.05] disabled:cursor-not-allowed disabled:opacity-60",
                      sending && "bg-violet-500/10",
                    )}
                  >
                    <Avatar className="h-10 w-10 shrink-0">
                      <AvatarImage
                        src={contact.avatar || avatarDataUri(contact.name)}
                        alt={contact.name}
                      />
                      <AvatarFallback>{contact.name.slice(0, 1).toUpperCase()}</AvatarFallback>
                    </Avatar>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground">{contact.name}</p>
                      <p className="truncate text-[11px] text-muted-foreground">{contact.id}</p>
                    </div>
                    {sending ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin text-violet-500" />
                    ) : (
                      <Forward className="h-4 w-4 shrink-0 text-muted-foreground" />
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
