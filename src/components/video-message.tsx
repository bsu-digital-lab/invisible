import { useEffect, useState } from "react";
import { Download, Loader2, TriangleAlert } from "lucide-react";
import { cn } from "../lib/utils";

interface VideoMessageProps {
  src: string;
  fileName: string;
  fileSize: number;
  isOwn?: boolean;
  downloading?: boolean;
  onDownload: () => void;
  fallbackDuration?: number;
}

function formatDuration(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.round(seconds)) : 0;
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}

function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

export function VideoMessage({
  src,
  fileName,
  fileSize,
  isOwn,
  downloading,
  onDownload,
  fallbackDuration,
}: VideoMessageProps) {
  const [duration, setDuration] = useState(fallbackDuration || 0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
    setDuration(fallbackDuration || 0);
  }, [src, fallbackDuration]);

  return (
    <div
      className={cn(
        "w-[17rem] max-w-full overflow-hidden rounded-xl border sm:w-[19rem]",
        isOwn
          ? "border-white/15 bg-black/20"
          : "border-foreground/10 bg-black/30",
      )}
    >
      <div className="relative bg-black">
        {failed ? (
          <div className="flex aspect-video flex-col items-center justify-center gap-2 px-4 text-center">
            <TriangleAlert className="h-6 w-6 text-amber-400" />
            <p className="text-xs text-white/70">
              Не удалось воспроизвести видео
            </p>
          </div>
        ) : (
          <video
            src={src}
            controls
            playsInline
            preload="metadata"
            className="max-h-[18rem] w-full bg-black object-contain"
            onLoadedMetadata={(event) => {
              const loadedDuration = event.currentTarget.duration;
              if (Number.isFinite(loadedDuration) && loadedDuration > 0) {
                setDuration(loadedDuration);
              }
            }}
            onError={() => setFailed(true)}
          />
        )}
      </div>
      <div
        className={cn(
          "flex items-center justify-between gap-2 px-2.5 py-2 text-[10px]",
          isOwn ? "text-white/70" : "text-muted-foreground/70",
        )}
      >
        <span className="min-w-0 truncate">
          {formatDuration(duration)} · {formatSize(fileSize)}
          <span className="sr-only"> {fileName}</span>
        </span>
        <button
          type="button"
          onClick={onDownload}
          disabled={downloading}
          className={cn(
            "shrink-0 rounded-md p-1 transition",
            isOwn
              ? "text-white/70 hover:bg-white/10 hover:text-white"
              : "text-muted-foreground hover:bg-foreground/5 hover:text-foreground",
          )}
          aria-label="Download video"
        >
          {downloading ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
          ) : (
            <Download className="h-3.5 w-3.5" />
          )}
        </button>
      </div>
    </div>
  );
}
