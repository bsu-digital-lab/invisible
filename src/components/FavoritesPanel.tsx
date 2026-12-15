import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  File as FileIcon,
  Film,
  Image as ImageIcon,
  Link2,
  Loader2,
  MessageSquare,
  Plus,
  Send,
  Smile,
  Star,
  Trash2,
  X,
} from "lucide-react";
import {
  FAVORITE_MAX_FILE_BYTES,
  FAVORITE_MAX_IMAGE_BYTES,
  FAVORITE_MAX_ITEMS,
  FAVORITES_CHANGED_EVENT,
  favoriteToFile,
  isSupportedFavoriteUrl,
  kindLabel,
  loadFavorites,
  makeFavorite,
  readFileAsDataUrl,
  saveFavorites,
  type FavoriteItem,
  type FavoriteKind,
} from "../lib/favorites";
import { cn } from "../lib/utils";

interface FavoritesPanelProps {
  ownerId: string;
  disabled?: boolean;
  language: "ru" | "en";
  onSendText: (text: string) => void;
  onSendFile: (file: File) => Promise<boolean | void>;
  t: (key: string) => string;
}

const TABS: Array<{ kind: FavoriteKind; icon: typeof Star }> = [
  { kind: "sticker", icon: Smile },
  { kind: "gif", icon: Film },
  { kind: "link", icon: Link2 },
  { kind: "image", icon: ImageIcon },
  { kind: "file", icon: FileIcon },
  { kind: "message", icon: MessageSquare },
];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function prettyUrl(value: string): string {
  try {
    const url = new URL(value);
    const path = url.pathname === "/" ? "" : url.pathname;
    return `${url.hostname.replace(/^www\./, "")}${path}`;
  } catch {
    return value;
  }
}

function hostLabel(value: string): string {
  try {
    return new URL(value).hostname.replace(/^www\./, "");
  } catch {
    return value.slice(0, 32);
  }
}

export function FavoritesPanel({
  ownerId,
  disabled,
  language,
  onSendText,
  onSendFile,
  t,
}: FavoritesPanelProps) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<FavoriteKind>("sticker");
  const [items, setItems] = useState<FavoriteItem[]>(() => loadFavorites(ownerId, language));
  const [linkDraft, setLinkDraft] = useState("");
  const [linkLabel, setLinkLabel] = useState("");
  const [gifDraft, setGifDraft] = useState("");
  const [stickerDraft, setStickerDraft] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [sentId, setSentId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const sentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const errorTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setItems(loadFavorites(ownerId, language));
  }, [ownerId, language]);

  useEffect(() => {
    const handleFavoritesChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ ownerId?: string }>).detail;
      if (detail?.ownerId && detail.ownerId !== ownerId) return;
      setItems(loadFavorites(ownerId, language));
    };
    window.addEventListener(FAVORITES_CHANGED_EVENT, handleFavoritesChanged);
    return () =>
      window.removeEventListener(FAVORITES_CHANGED_EVENT, handleFavoritesChanged);
  }, [ownerId, language]);

  useEffect(() => {
    return () => {
      if (sentTimerRef.current) clearTimeout(sentTimerRef.current);
      if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (panelRef.current?.contains(target) || triggerRef.current?.contains(target)) return;
      setOpen(false);
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  const showError = useCallback((message: string) => {
    setError(message);
    if (errorTimerRef.current) clearTimeout(errorTimerRef.current);
    errorTimerRef.current = setTimeout(() => setError(null), 3200);
  }, []);

  const persist = useCallback(
    (next: FavoriteItem[]) => {
      setItems(next);
      if (!saveFavorites(ownerId, next)) {
        showError(t("favoritesStorageFull"));
      }
    },
    [ownerId, showError, t],
  );

  const addItem = useCallback(
    (item: FavoriteItem) => {
      if (items.length >= FAVORITE_MAX_ITEMS) {
        showError(t("favoritesLimit"));
        return;
      }
      persist([...items, item]);
      setTab(item.kind);
    },
    [items, persist, showError, t],
  );

  const removeItem = useCallback(
    (id: string) => {
      persist(items.filter((item) => item.id !== id));
    },
    [items, persist],
  );

  const flashSent = useCallback((id: string) => {
    setSentId(id);
    if (sentTimerRef.current) clearTimeout(sentTimerRef.current);
    sentTimerRef.current = setTimeout(() => setSentId(null), 1400);
  }, []);

  const handleSendItem = useCallback(
    async (item: FavoriteItem) => {
      if (disabled || busyId) return;
      setError(null);
      if (item.kind === "sticker" || item.kind === "link" || item.kind === "message") {
        onSendText(item.value);
        flashSent(item.id);
        return;
      }
      setBusyId(item.id);
      try {
        const file = await favoriteToFile(item);
        await onSendFile(file);
        flashSent(item.id);
      } catch (sendError) {
        console.error("Could not send favorite", sendError);
        if (item.kind === "gif") {
          // Remote GIFs can be blocked by CORS — sharing the link still works.
          onSendText(item.value);
          flashSent(item.id);
        } else {
          showError(t("favoriteSendFailed"));
        }
      } finally {
        setBusyId(null);
      }
    },
    [busyId, disabled, flashSent, onSendFile, onSendText, showError, t],
  );

  const handleAddLink = useCallback(() => {
    if (!isSupportedFavoriteUrl(linkDraft)) {
      showError(t("favoriteInvalidUrl"));
      return;
    }
    addItem(makeFavorite("link", linkLabel.trim() || hostLabel(linkDraft), linkDraft.trim()));
    setLinkDraft("");
    setLinkLabel("");
    setError(null);
  }, [addItem, linkDraft, linkLabel, showError, t]);

  const handleAddGif = useCallback(() => {
    if (!isSupportedFavoriteUrl(gifDraft)) {
      showError(t("favoriteInvalidUrl"));
      return;
    }
    addItem(makeFavorite("gif", hostLabel(gifDraft), gifDraft.trim(), { mimeType: "image/gif" }));
    setGifDraft("");
    setError(null);
  }, [addItem, gifDraft, showError, t]);

  const handleAddSticker = useCallback(() => {
    const value = stickerDraft.trim();
    if (!value) return;
    addItem(makeFavorite("sticker", value, value));
    setStickerDraft("");
    setError(null);
  }, [addItem, stickerDraft]);

  const handlePickFile = useCallback(
    async (file: File, kind: "image" | "file") => {
      const limit = kind === "image" ? FAVORITE_MAX_IMAGE_BYTES : FAVORITE_MAX_FILE_BYTES;
      if (file.size > limit) {
        showError(t("favoriteFileTooLarge"));
        return;
      }
      try {
        const dataUrl = await readFileAsDataUrl(file);
        addItem(makeFavorite(kind, file.name, dataUrl, { mimeType: file.type, size: file.size }));
        setError(null);
      } catch (readError) {
        console.error(readError);
        showError(t("favoriteReadFailed"));
      }
    },
    [addItem, showError, t],
  );

  const counts = useMemo(() => {
    const map: Record<FavoriteKind, number> = { sticker: 0, gif: 0, link: 0, image: 0, file: 0, message: 0 };
    for (const item of items) map[item.kind] += 1;
    return map;
  }, [items]);

  const visibleItems = useMemo(
    () => items.filter((item) => item.kind === tab).sort((a, b) => a.createdAt - b.createdAt),
    [items, tab],
  );

  const isBusy = Boolean(busyId);

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        disabled={disabled}
        className={cn(
          "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border transition disabled:cursor-not-allowed disabled:opacity-40",
          open
            ? "border-violet-400/40 bg-violet-500/15 text-violet-700 shadow-glow-sm dark:text-violet-200"
            : "border-foreground/5 bg-foreground/[0.03] text-muted-foreground hover:border-foreground/10 hover:bg-foreground/[0.06] hover:text-foreground",
        )}
        aria-label={t("favorites")}
        title={t("favorites")}
      >
        <Star className={cn("h-5 w-5", open && "fill-current")} />
      </button>

      {open && (
        <div
          ref={panelRef}
          className="absolute bottom-full right-0 z-40 mb-3 w-[min(92vw,27rem)] animate-scale-in overflow-hidden rounded-[1.6rem] border border-foreground/10 bg-card/95 shadow-[0_30px_90px_-25px_rgba(0,0,0,0.9)] backdrop-blur-2xl"
        >
          <div className="flex items-center justify-between border-b border-foreground/5 px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-cyan-400 text-white shadow-glow-sm">
                <Star className="h-4 w-4" />
              </span>
              <div>
                <p className="text-sm font-semibold text-foreground">{t("favorites")}</p>
                <p className="text-[10px] text-muted-foreground/70">{t("favoritesHint")}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg p-1.5 text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground"
              aria-label={t("close")}
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid grid-cols-6 gap-1 border-b border-foreground/5 px-2 py-2">
            {TABS.map(({ kind, icon: Icon }) => (
              <button
                key={kind}
                type="button"
                onClick={() => {
                  setTab(kind);
                  setError(null);
                }}
                className={cn(
                  "flex flex-col items-center gap-1 rounded-xl px-1 py-1.5 text-[9px] font-medium transition",
                  tab === kind
                    ? "bg-violet-500/15 text-violet-700 ring-1 ring-violet-400/25 dark:text-violet-200"
                    : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground",
                )}
                title={kindLabel(kind, language)}
              >
                <Icon className="h-4 w-4" />
                <span className="w-full truncate text-center">{kindLabel(kind, language)}</span>
                <span className="text-[8px] text-muted-foreground/50">{counts[kind]}</span>
              </button>
            ))}
          </div>

          <div className="no-scrollbar max-h-[42vh] min-h-[9rem] overflow-y-auto p-3">
            {tab === "sticker" && (
              <div className="grid grid-cols-6 gap-1.5">
                {visibleItems.map((item) => (
                  <div key={item.id} className="group relative">
                    <button
                      type="button"
                      onClick={() => handleSendItem(item)}
                      className="flex aspect-square w-full items-center justify-center rounded-xl border border-foreground/[0.06] bg-foreground/[0.03] text-2xl transition hover:-translate-y-0.5 hover:border-violet-400/30 hover:bg-violet-500/10"
                      title={item.label}
                    >
                      <span>{item.value}</span>
                    </button>
                    <RemoveButton onClick={() => removeItem(item.id)} label={t("favoritesRemove")} />
                  </div>
                ))}
                {visibleItems.length === 0 && <EmptyState text={t("favoritesEmpty")} />}
              </div>
            )}

            {tab === "gif" && (
              <div className="grid grid-cols-2 gap-2">
                {visibleItems.map((item) => (
                  <FavoriteMediaCard
                    key={item.id}
                    item={item}
                    busy={busyId === item.id}
                    sent={sentId === item.id}
                    onSend={() => handleSendItem(item)}
                    onRemove={() => removeItem(item.id)}
                    removeLabel={t("favoritesRemove")}
                  />
                ))}
                {visibleItems.length === 0 && <EmptyState text={t("favoritesEmpty")} />}
              </div>
            )}

            {tab === "image" && (
              <div className="grid grid-cols-3 gap-2">
                {visibleItems.map((item) => (
                  <FavoriteMediaCard
                    key={item.id}
                    item={item}
                    square
                    busy={busyId === item.id}
                    sent={sentId === item.id}
                    onSend={() => handleSendItem(item)}
                    onRemove={() => removeItem(item.id)}
                    removeLabel={t("favoritesRemove")}
                  />
                ))}
                {visibleItems.length === 0 && <EmptyState text={t("favoritesEmptyImages")} />}
              </div>
            )}

            {tab === "link" && (
              <div className="space-y-1.5">
                {visibleItems.map((item) => (
                  <div
                    key={item.id}
                    className="group relative flex items-center gap-2.5 rounded-xl border border-foreground/[0.06] bg-foreground/[0.03] p-2.5"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-400/10 text-cyan-700 dark:text-cyan-300">
                      <Link2 className="h-4 w-4" />
                    </span>
                    <button
                      type="button"
                      onClick={() => handleSendItem(item)}
                      className="min-w-0 flex-1 text-left"
                      title={item.value}
                    >
                      <span className="block truncate text-xs font-medium text-foreground">{item.label}</span>
                      <span className="mt-0.5 block truncate text-[10px] text-muted-foreground/60">
                        {prettyUrl(item.value)}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSendItem(item)}
                      className="shrink-0 rounded-lg p-1.5 text-muted-foreground transition hover:bg-violet-500/15 hover:text-violet-700 dark:hover:text-violet-200"
                      aria-label={t("favoritesSend")}
                      title={t("favoritesSend")}
                    >
                      {sentId === item.id ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Send className="h-3.5 w-3.5" />}
                    </button>
                    <RemoveButton onClick={() => removeItem(item.id)} label={t("favoritesRemove")} inline />
                  </div>
                ))}
                {visibleItems.length === 0 && <EmptyState text={t("favoritesEmptyLinks")} />}
              </div>
            )}

            {tab === "file" && (
              <div className="space-y-1.5">
                {visibleItems.map((item) => (
                  <div
                    key={item.id}
                    className="group relative flex items-center gap-2.5 rounded-xl border border-foreground/[0.06] bg-foreground/[0.03] p-2.5"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-violet-500/10 text-violet-700 dark:text-violet-200">
                      <FileIcon className="h-4 w-4" />
                    </span>
                    <button
                      type="button"
                      onClick={() => handleSendItem(item)}
                      className="min-w-0 flex-1 text-left"
                      title={item.label}
                    >
                      <span className="block truncate text-xs font-medium text-foreground">{item.label}</span>
                      <span className="mt-0.5 block truncate text-[10px] text-muted-foreground/60">
                        {item.size ? formatBytes(item.size) : item.mimeType || t("file")}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSendItem(item)}
                      disabled={isBusy}
                      className="shrink-0 rounded-lg p-1.5 text-muted-foreground transition hover:bg-violet-500/15 hover:text-violet-700 disabled:opacity-50 dark:hover:text-violet-200"
                      aria-label={t("favoritesSend")}
                      title={t("favoritesSend")}
                    >
                      {busyId === item.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : sentId === item.id ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Send className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <RemoveButton onClick={() => removeItem(item.id)} label={t("favoritesRemove")} inline />
                  </div>
                ))}
                {visibleItems.length === 0 && <EmptyState text={t("favoritesEmptyFiles")} />}
              </div>
            )}

            {tab === "message" && (
              <div className="space-y-1.5">
                {visibleItems.map((item) => (
                  <div
                    key={item.id}
                    className="group relative flex items-start gap-2.5 rounded-xl border border-foreground/[0.06] bg-foreground/[0.03] p-2.5"
                  >
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-cyan-400/10 text-cyan-700 dark:text-cyan-300">
                      <MessageSquare className="h-4 w-4" />
                    </span>
                    <button
                      type="button"
                      onClick={() => handleSendItem(item)}
                      className="min-w-0 flex-1 text-left"
                      title={item.value}
                    >
                      <span className="block truncate text-xs font-medium text-foreground">{item.label}</span>
                      <span className="mt-0.5 line-clamp-2 whitespace-pre-wrap break-words text-[10px] leading-relaxed text-muted-foreground/70">
                        {item.value}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSendItem(item)}
                      className="shrink-0 rounded-lg p-1.5 text-muted-foreground transition hover:bg-violet-500/15 hover:text-violet-700 dark:hover:text-violet-200"
                      aria-label={t("favoritesSend")}
                      title={t("favoritesSend")}
                    >
                      {sentId === item.id ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Send className="h-3.5 w-3.5" />}
                    </button>
                    <RemoveButton onClick={() => removeItem(item.id)} label={t("favoritesRemove")} inline />
                  </div>
                ))}
                {visibleItems.length === 0 && <EmptyState text={t("favoritesEmptyMessages")} />}
              </div>
            )}
          </div>

          <div className="border-t border-foreground/5 bg-foreground/[0.02] p-3">
            {error && <p className="mb-2 animate-fade-in text-[11px] text-rose-600 dark:text-rose-300">{error}</p>}

            {tab === "sticker" && (
              <div className="flex gap-2">
                <input
                  value={stickerDraft}
                  onChange={(event) => setStickerDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      handleAddSticker();
                    }
                  }}
                  placeholder={t("favoritesAddSticker")}
                  maxLength={8}
                  className="min-w-0 flex-1 rounded-xl border border-foreground/10 bg-background/60 px-3 py-2 text-sm outline-none transition placeholder:text-muted-foreground/50 focus:border-violet-400/40 focus:shadow-glow-sm"
                />
                <AddButton onClick={handleAddSticker} disabled={!stickerDraft.trim()} label={t("favoritesAdd")} />
              </div>
            )}

            {tab === "gif" && (
              <div className="flex gap-2">
                <input
                  value={gifDraft}
                  onChange={(event) => setGifDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      handleAddGif();
                    }
                  }}
                  placeholder={t("favoritesGifUrl")}
                  className="min-w-0 flex-1 rounded-xl border border-foreground/10 bg-background/60 px-3 py-2 text-sm outline-none transition placeholder:text-muted-foreground/50 focus:border-violet-400/40 focus:shadow-glow-sm"
                />
                <AddButton onClick={handleAddGif} disabled={!gifDraft.trim()} label={t("favoritesAdd")} />
              </div>
            )}

            {tab === "link" && (
              <div className="space-y-2">
                <input
                  value={linkDraft}
                  onChange={(event) => setLinkDraft(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      handleAddLink();
                    }
                  }}
                  placeholder={t("favoritesLinkUrl")}
                  className="w-full rounded-xl border border-foreground/10 bg-background/60 px-3 py-2 text-sm outline-none transition placeholder:text-muted-foreground/50 focus:border-violet-400/40 focus:shadow-glow-sm"
                />
                <div className="flex gap-2">
                  <input
                    value={linkLabel}
                    onChange={(event) => setLinkLabel(event.target.value)}
                    placeholder={t("favoritesLinkLabel")}
                    className="min-w-0 flex-1 rounded-xl border border-foreground/10 bg-background/60 px-3 py-2 text-sm outline-none transition placeholder:text-muted-foreground/50 focus:border-violet-400/40 focus:shadow-glow-sm"
                  />
                  <AddButton onClick={handleAddLink} disabled={!linkDraft.trim()} label={t("favoritesAdd")} />
                </div>
              </div>
            )}

            {(tab === "image" || tab === "file") && (
              <div className="flex items-center justify-between gap-2">
                <p className="min-w-0 flex-1 text-[10px] leading-relaxed text-muted-foreground/70">
                  {tab === "image"
                    ? t("favoritesImageLimit")
                    : t("favoritesFileLimit").replace("{size}", formatBytes(FAVORITE_MAX_FILE_BYTES))}
                </p>
                <button
                  type="button"
                  onClick={() => (tab === "image" ? imageInputRef.current?.click() : fileInputRef.current?.click())}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-gradient-to-r from-violet-500 to-indigo-500 px-3 py-2 text-xs font-semibold text-white shadow-glow-sm transition hover:-translate-y-0.5 hover:shadow-glow"
                >
                  <Plus className="h-3.5 w-3.5" />
                  {tab === "image" ? t("favoritesAddImage") : t("favoritesAddFile")}
                </button>
              </div>
            )}

            {tab === "message" && (
              <p className="text-[10px] leading-relaxed text-muted-foreground/70">
                {t("favoritesMessageHint")}
              </p>
            )}
          </div>

          <input
            ref={imageInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void handlePickFile(file, "image");
              event.target.value = "";
            }}
          />
          <input
            ref={fileInputRef}
            type="file"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              if (file) void handlePickFile(file, "file");
              event.target.value = "";
            }}
          />
        </div>
      )}
    </>
  );
}

function AddButton({ onClick, disabled, label }: { onClick: () => void; disabled?: boolean; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-cyan-400 text-white shadow-glow-sm transition hover:scale-105 disabled:cursor-not-allowed disabled:opacity-40"
      aria-label={label}
      title={label}
    >
      <Plus className="h-4 w-4" />
    </button>
  );
}

function RemoveButton({ onClick, label, inline }: { onClick: () => void; label: string; inline?: boolean }) {
  return (
    <button
      type="button"
      onClick={(event) => {
        event.stopPropagation();
        onClick();
      }}
      className={cn(
        "z-10 rounded-md bg-black/45 p-1 text-white/80 backdrop-blur-md transition hover:bg-red-500/60 hover:text-white",
        inline
          ? "shrink-0 opacity-0 group-hover:opacity-100"
          : "absolute right-1 top-1 opacity-0 group-hover:opacity-100",
      )}
      aria-label={label}
      title={label}
    >
      <Trash2 className="h-2.5 w-2.5" />
    </button>
  );
}

function FavoriteMediaCard({
  item,
  busy,
  sent,
  square,
  onSend,
  onRemove,
  removeLabel,
}: {
  item: FavoriteItem;
  busy?: boolean;
  sent?: boolean;
  square?: boolean;
  onSend: () => void;
  onRemove: () => void;
  removeLabel: string;
}) {
  return (
    <div className="group relative overflow-hidden rounded-xl border border-foreground/[0.07] bg-foreground/[0.03]">
      <button type="button" onClick={onSend} className="block w-full text-left">
        <span className={cn("block w-full overflow-hidden", square ? "aspect-square" : "aspect-[16/10]")}>
          <img src={item.value} alt={item.label} className="h-full w-full object-cover transition duration-300 group-hover:scale-105" />
        </span>
        <span className="flex items-center justify-between gap-1 px-2 py-1.5">
          <span className="min-w-0 truncate text-[10px] font-medium text-foreground/85">{item.label}</span>
          {busy ? (
            <Loader2 className="h-3 w-3 shrink-0 animate-spin text-violet-500" />
          ) : sent ? (
            <Check className="h-3 w-3 shrink-0 text-emerald-500" />
          ) : (
            <Send className="h-3 w-3 shrink-0 text-muted-foreground/60" />
          )}
        </span>
      </button>
      <RemoveButton onClick={onRemove} label={removeLabel} />
    </div>
  );
}

function EmptyState({ text }: { text: string }) {
  return (
    <div className="col-span-full flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-foreground/10 px-4 py-6 text-center">
      <span className="text-xl opacity-60">🔖</span>
      <p className="max-w-[16rem] text-[11px] leading-relaxed text-muted-foreground/70">{text}</p>
    </div>
  );
}
