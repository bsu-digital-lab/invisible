import { useEffect, useMemo, useState } from "react";
import {
  Download,
  File as FileIcon,
  Film,
  Image as ImageIcon,
  Images,
  Link2,
  Loader2,
  Mic,
  LayoutGrid,
  X,
  type LucideIcon,
} from "lucide-react";
import type { Message } from "../hooks/useMyServerChat";
import type { EncryptedPackage } from "../lib/crypto";
import {
  collectGalleryItems,
  filterGalleryItems,
  getGalleryCounts,
  getLinkHostname,
  type GalleryFileItem,
  type MediaCategory,
} from "../lib/chat-media";
import { cn } from "../lib/utils";
import { FileMessage } from "./FileMessage";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "./ui/dialog";

interface MediaGalleryDialogProps {
  open: boolean;
  onClose: () => void;
  messages: Message[];
  currentUserId: string;
  contactName: string;
  onDownloadFile: (encryptedData: EncryptedPackage, metadata: any) => Promise<void>;
  onGetFileData: (encryptedData: EncryptedPackage) => Promise<ArrayBuffer>;
  t: (key: string) => string;
}

const CATEGORIES: { key: MediaCategory; labelKey: string; icon: LucideIcon }[] = [
  { key: "all", labelKey: "galleryAll", icon: LayoutGrid },
  { key: "image", labelKey: "galleryImages", icon: ImageIcon },
  { key: "video", labelKey: "galleryVideos", icon: Film },
  { key: "audio", labelKey: "galleryVoice", icon: Mic },
  { key: "file", labelKey: "galleryFiles", icon: FileIcon },
  { key: "link", labelKey: "galleryLinks", icon: Link2 },
];

function triggerDownload(url: string, fileName: string) {
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.click();
}

function GalleryImageCard({
  item,
  onDownloadFile,
  onGetFileData,
  t,
}: {
  item: GalleryFileItem;
  onDownloadFile: MediaGalleryDialogProps["onDownloadFile"];
  onGetFileData: MediaGalleryDialogProps["onGetFileData"];
  t: (key: string) => string;
}) {
  const { message, name, mimeType } = item;
  const localPreviewUrl = message.localPreviewUrl;
  const encrypted = message.fileData?.encrypted;
  const [src, setSrc] = useState<string | null>(localPreviewUrl || null);
  const [loading, setLoading] = useState(!localPreviewUrl);
  const [failed, setFailed] = useState(false);
  const [zoomed, setZoomed] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    if (localPreviewUrl) {
      setSrc(localPreviewUrl);
      setLoading(false);
      setFailed(false);
      return;
    }
    if (!encrypted) {
      setSrc(null);
      setLoading(false);
      setFailed(true);
      return;
    }
    setLoading(true);
    setFailed(false);
    onGetFileData(encrypted)
      .then((buffer) => {
        if (!active) return;
        if (!buffer || buffer.byteLength === 0) {
          setFailed(true);
          return;
        }
        const blob = new Blob([buffer], { type: mimeType || "image/*" });
        objectUrl = URL.createObjectURL(blob);
        setSrc(objectUrl);
      })
      .catch(() => {
        if (active) setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [encrypted, localPreviewUrl, mimeType, onGetFileData]);

  const handleDownload = async () => {
    try {
      if (localPreviewUrl) {
        const response = await fetch(localPreviewUrl);
        const blob = await response.blob();
        const url = URL.createObjectURL(blob);
        triggerDownload(url, name);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      } else if (encrypted) {
        await onDownloadFile(encrypted, message.fileData?.metadata || { name, type: mimeType, size: item.size });
      }
    } catch (error) {
      console.error("Could not download gallery image", error);
    }
  };

  return (
    <>
      <div className="group relative aspect-square overflow-hidden rounded-xl border border-foreground/10 bg-foreground/[0.04]">
        {loading ? (
          <div className="flex h-full items-center justify-center">
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          </div>
        ) : failed || !src ? (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 px-2 text-center text-muted-foreground">
            <ImageIcon className="h-6 w-6 opacity-40" />
            <span className="line-clamp-2 text-[10px]">{name}</span>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setZoomed(true)}
            className="block h-full w-full cursor-zoom-in"
            aria-label={name}
          >
            <img src={src} alt={name} className="h-full w-full object-cover transition duration-200 group-hover:scale-[1.03]" />
          </button>
        )}
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            void handleDownload();
          }}
          title={t("download")}
          aria-label={t("download")}
          className="absolute bottom-2 right-2 flex h-8 w-8 items-center justify-center rounded-lg bg-black/55 text-white opacity-90 backdrop-blur transition hover:bg-black/70 sm:opacity-0 sm:group-hover:opacity-100"
        >
          <Download className="h-4 w-4" />
        </button>
      </div>
      {zoomed && src && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-black/90 p-4"
          onClick={() => setZoomed(false)}
        >
          <button
            type="button"
            className="absolute right-4 top-4 rounded-full bg-black/50 p-2 text-white transition hover:bg-black/70"
            onClick={() => setZoomed(false)}
            aria-label={t("close") || "Close"}
          >
            <X className="h-5 w-5" />
          </button>
          <img
            src={src}
            alt={name}
            className="max-h-[90vh] max-w-[92vw] rounded-lg object-contain"
            onClick={(event) => event.stopPropagation()}
          />
        </div>
      )}
    </>
  );
}

export function MediaGalleryDialog({
  open,
  onClose,
  messages,
  currentUserId,
  contactName,
  onDownloadFile,
  onGetFileData,
  t,
}: MediaGalleryDialogProps) {
  const [category, setCategory] = useState<MediaCategory>("all");
  const items = useMemo(() => collectGalleryItems(messages), [messages]);
  const counts = useMemo(() => getGalleryCounts(items), [items]);
  const filtered = useMemo(() => filterGalleryItems(items, category), [category, items]);

  useEffect(() => {
    if (!open) setCategory("all");
  }, [open]);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="flex max-h-[88vh] w-[calc(100vw-1.5rem)] max-w-[calc(100vw-1.5rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="border-b border-foreground/5 px-4 py-4 pr-11 text-left">
          <DialogTitle className="flex items-center gap-2 text-base">
            <Images className="h-4 w-4 text-violet-500" />
            {t("mediaGallery")}
          </DialogTitle>
          <DialogDescription className="text-xs">
            {t("gallerySubtitle")}
          </DialogDescription>
        </DialogHeader>

        <div className="no-scrollbar flex gap-1 overflow-x-auto border-b border-foreground/5 px-3 py-2">
          {CATEGORIES.map(({ key, labelKey, icon: Icon }) => (
            <button
              key={key}
              type="button"
              onClick={() => setCategory(key)}
              className={cn(
                "flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-medium transition",
                category === key
                  ? "bg-violet-500/15 text-violet-700 ring-1 ring-violet-400/30 dark:text-violet-200"
                  : "text-muted-foreground hover:bg-foreground/[0.05] hover:text-foreground",
              )}
            >
              <Icon className="h-3.5 w-3.5" />
              {t(labelKey)}
              <span className="rounded-full bg-foreground/[0.06] px-1.5 text-[10px] tabular-nums">
                {counts[key]}
              </span>
            </button>
          ))}
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-4">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center text-sm text-muted-foreground">
              <Images className="h-7 w-7 opacity-40" />
              {t("emptyGallery")}
            </div>
          ) : category === "image" || (category === "all" && filtered.every((item) => item.category === "image")) ? (
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {filtered.map((item) =>
                item.kind === "file" ? (
                  <GalleryImageCard
                    key={`${item.message.id}-${item.name}`}
                    item={item}
                    onDownloadFile={onDownloadFile}
                    onGetFileData={onGetFileData}
                    t={t}
                  />
                ) : null,
              )}
            </div>
          ) : (
            <div className="space-y-3">
              {filtered.map((item, index) => {
                const message = item.message;
                const sender = message.senderId === currentUserId ? t("you") : contactName;
                if (item.kind === "link") {
                  return (
                    <a
                      key={`${message.id}-link-${index}`}
                      href={item.url}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="flex items-start gap-3 rounded-xl border border-foreground/10 bg-foreground/[0.03] p-3 transition hover:border-violet-400/30 hover:bg-violet-500/[0.06]"
                    >
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-violet-500/15 text-violet-600 dark:text-violet-300">
                        <Link2 className="h-4.5 w-4.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-foreground">{getLinkHostname(item.url)}</p>
                        <p className="mt-0.5 break-all text-xs text-violet-600/80 dark:text-violet-300/80">{item.url}</p>
                        <p className="mt-1 text-[10px] text-muted-foreground">{sender} · {message.time}</p>
                      </div>
                    </a>
                  );
                }

                if (item.category === "image") {
                  return (
                    <div key={`${message.id}-${item.name}-${index}`} className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                      <GalleryImageCard
                        item={item}
                        onDownloadFile={onDownloadFile}
                        onGetFileData={onGetFileData}
                        t={t}
                      />
                    </div>
                  );
                }

                const encrypted = message.fileData?.encrypted || { ephemeralPublicKey: {}, iv: [], ciphertext: "" };
                return (
                  <div key={`${message.id}-${item.name}-${index}`} className="rounded-xl border border-foreground/5 bg-foreground/[0.02] p-2">
                    <FileMessage
                      fileName={item.name}
                      fileType={item.mimeType}
                      fileSize={item.size}
                      encryptedData={encrypted}
                      metadata={message.fileData?.metadata}
                      localPreviewUrl={message.localPreviewUrl}
                      duration={item.duration}
                      onDecryptAndDownload={onDownloadFile}
                      onDecryptAndGetData={onGetFileData}
                    />
                    <p className="mt-1.5 px-1 text-[10px] text-muted-foreground">{sender} · {message.time}</p>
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
