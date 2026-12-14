import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Loader2,
  RotateCcw,
  Send,
  Square,
  Trash2,
  Video,
  VideoOff,
  X,
} from "lucide-react";
import { cn } from "../lib/utils";

const MAX_DURATION_SECONDS = 60;
const MAX_VIDEO_BYTES = 10 * 1024 * 1024;

type RecorderStatus =
  | "requesting"
  | "recording"
  | "preview"
  | "sending"
  | "error";

interface RecordedVideo {
  file: File;
  url: string;
  duration: number;
}

interface VideoRecorderProps {
  onClose: () => void;
  onSend: (file: File, duration: number) => Promise<boolean>;
  t: (key: string) => string;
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

function pickVideoMimeType(): string {
  const candidates = [
    "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
    "video/mp4",
    "video/webm;codecs=vp9,opus",
    "video/webm;codecs=vp8,opus",
    "video/webm;codecs=h264,opus",
    "video/webm",
  ];
  for (const candidate of candidates) {
    if (
      typeof MediaRecorder !== "undefined" &&
      MediaRecorder.isTypeSupported(candidate)
    ) {
      return candidate;
    }
  }
  return "";
}

function videoExtension(mimeType: string): string {
  if (mimeType.includes("mp4")) return "mp4";
  if (mimeType.includes("ogg")) return "ogv";
  if (mimeType.includes("matroska")) return "mkv";
  return "webm";
}

export function VideoRecorder({ onClose, onSend, t }: VideoRecorderProps) {
  const [status, setStatus] = useState<RecorderStatus>("requesting");
  const [seconds, setSeconds] = useState(0);
  const [recorded, setRecorded] = useState<RecordedVideo | null>(null);
  const [error, setError] = useState<string | null>(null);

  const liveVideoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const stopTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const startedAtRef = useRef(0);
  const recordedUrlRef = useRef<string | null>(null);
  const mountedRef = useRef(true);
  const sessionRef = useRef(0);

  const clearTimers = useCallback(() => {
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
    if (stopTimeoutRef.current) {
      clearTimeout(stopTimeoutRef.current);
      stopTimeoutRef.current = null;
    }
  }, []);

  const releaseStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (liveVideoRef.current) {
      liveVideoRef.current.srcObject = null;
    }
  }, []);

  const releaseRecordedUrl = useCallback(() => {
    if (recordedUrlRef.current) {
      URL.revokeObjectURL(recordedUrlRef.current);
      recordedUrlRef.current = null;
    }
  }, []);

  const cleanup = useCallback(() => {
    sessionRef.current += 1;
    clearTimers();
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.onstop = null;
      recorder.ondataavailable = null;
      recorder.onerror = null;
      try {
        recorder.stop();
      } catch {
        // The recorder may already be stopping.
      }
    }
    recorderRef.current = null;
    chunksRef.current = [];
    releaseStream();
    releaseRecordedUrl();
  }, [clearTimers, releaseRecordedUrl, releaseStream]);

  const finalizeRecording = useCallback(() => {
    const recorder = recorderRef.current;
    const chunks = chunksRef.current;
    const elapsed = Math.min(
      MAX_DURATION_SECONDS,
      Math.max(0, (Date.now() - startedAtRef.current) / 1000),
    );

    clearTimers();
    releaseStream();
    recorderRef.current = null;
    chunksRef.current = [];
    setSeconds(0);

    if (!mountedRef.current) return;

    if (chunks.length === 0 || elapsed < 0.8) {
      setStatus("error");
      setError(t("videoTooShort") || "Video is too short");
      return;
    }

    const blobType = recorder?.mimeType || "video/webm";
    const blob = new Blob(chunks, { type: blobType });
    if (blob.size > MAX_VIDEO_BYTES) {
      setStatus("error");
      setError(t("videoTooLarge") || "Video is over 10 MB. Try a shorter recording.");
      return;
    }

    const extension = videoExtension(blobType);
    const file = new File([blob], `video_${Date.now()}.${extension}`, {
      type: blobType,
    });
    const url = URL.createObjectURL(blob);

    releaseRecordedUrl();
    recordedUrlRef.current = url;
    setRecorded({
      file,
      url,
      duration: Math.max(1, Math.round(elapsed)),
    });
    setStatus("preview");
    setError(null);
  }, [clearTimers, releaseRecordedUrl, releaseStream, t]);

  const startCamera = useCallback(async () => {
    cleanup();
    const session = sessionRef.current;
    setRecorded(null);
    setError(null);
    setSeconds(0);
    setStatus("requesting");

    if (
      typeof MediaRecorder === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      setStatus("error");
      setError(
        t("cameraUnsupported") || "Camera is not available in this environment",
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 640 },
          height: { ideal: 480 },
          frameRate: { ideal: 24, max: 30 },
          facingMode: "user",
        },
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      if (session !== sessionRef.current || !mountedRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      if (liveVideoRef.current) {
        liveVideoRef.current.srcObject = stream;
        liveVideoRef.current.muted = true;
        // Do not block recording on the preview's play() promise.
        void liveVideoRef.current.play().catch(() => {
          // The browser may require a user gesture before showing the feed.
        });
      }

      const mimeType = pickVideoMimeType();
      const recorder = new MediaRecorder(stream, {
        ...(mimeType ? { mimeType } : {}),
        videoBitsPerSecond: 1_000_000,
        audioBitsPerSecond: 64_000,
      });

      recorderRef.current = recorder;
      chunksRef.current = [];

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunksRef.current.push(event.data);
        // Keep the hard one-minute cap even if the tab is throttled and the
        // stop timeout fires late.
        if (
          Date.now() - startedAtRef.current >=
            MAX_DURATION_SECONDS * 1000 + 250 &&
          recorder.state !== "inactive"
        ) {
          recorder.stop();
        }
      };
      recorder.onerror = () => {
        if (!mountedRef.current) return;
        clearTimers();
        releaseStream();
        setStatus("error");
        setError(t("cameraError") || "Could not access the camera");
      };
      recorder.onstop = () => {
        finalizeRecording();
      };

      startedAtRef.current = Date.now();
      recorder.start(250);
      setStatus("recording");
      setSeconds(0);

      intervalRef.current = setInterval(() => {
        const elapsed = Math.min(
          MAX_DURATION_SECONDS,
          (Date.now() - startedAtRef.current) / 1000,
        );
        setSeconds(elapsed);
      }, 200);

      stopTimeoutRef.current = setTimeout(() => {
        const active = recorderRef.current;
        if (active && active.state !== "inactive") active.stop();
      }, MAX_DURATION_SECONDS * 1000);
    } catch (cameraError) {
      console.error("Camera access failed", cameraError);
      if (!mountedRef.current || session !== sessionRef.current) return;
      cleanup();
      setStatus("error");
      setError(t("cameraError") || "Could not access the camera");
    }
  }, [cleanup, clearTimers, finalizeRecording, releaseStream, t]);

  const stopRecording = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.stop();
    }
  }, []);

  const handleClose = useCallback(() => {
    cleanup();
    onClose();
  }, [cleanup, onClose]);

  const handleSend = useCallback(async () => {
    if (!recorded || status === "sending") return;
    setStatus("sending");
    setError(null);
    const sent = await onSend(recorded.file, recorded.duration);
    if (!mountedRef.current) return;
    if (sent) {
      handleClose();
    } else {
      setStatus("preview");
      setError(t("videoSendFailed") || "Could not send the video");
    }
  }, [handleClose, onSend, recorded, status, t]);

  useEffect(() => {
    mountedRef.current = true;
    void startCamera();
    return () => {
      mountedRef.current = false;
      cleanup();
    };
    // The recorder should only start when the overlay is mounted.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (status !== "sending") handleClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [handleClose, status]);

  const progress = Math.min(1, seconds / MAX_DURATION_SECONDS);
  const isPreview = Boolean(recorded) && (status === "preview" || status === "sending");
  const content = (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/80 p-4 backdrop-blur-xl"
      role="dialog"
      aria-modal="true"
      aria-label={t("videoMessage") || "Video message"}
    >
      <div className="relative max-h-[calc(100vh-2rem)] w-full max-w-lg overflow-y-auto rounded-[2rem] border border-white/10 bg-[#0b0d16] shadow-[0_40px_120px_-30px_rgba(0,0,0,0.9)]">
        <div className="flex items-center justify-between gap-3 px-5 pt-4">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-500/15 text-violet-300">
              <Video className="h-4 w-4" />
            </span>
            <div>
              <p className="text-sm font-semibold text-white">
                {t("videoMessage") || "Видеосообщение"}
              </p>
              <p className="text-[11px] text-white/50">
                {t("maxVideoDuration") || "До 1 минуты"}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            disabled={status === "sending"}
            className="flex h-8 w-8 items-center justify-center rounded-xl text-white/60 transition hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
            aria-label={t("close") || "Close"}
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div
          className="relative mx-4 mt-4 overflow-hidden rounded-2xl bg-black"
          style={{ aspectRatio: "4 / 3" }}
        >
          {isPreview && recorded ? (
            <video
              src={recorded.url}
              controls
              playsInline
              preload="metadata"
              className="h-full w-full object-contain"
            />
          ) : (
            <>
              <video
                ref={liveVideoRef}
                autoPlay
                muted
                playsInline
                className={cn(
                  "h-full w-full object-cover [transform:scaleX(-1)]",
                  status === "error" && "opacity-30",
                )}
              />
              {status === "requesting" && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/50 text-white/80">
                  <Loader2 className="h-7 w-7 animate-spin text-violet-300" />
                  <p className="text-sm">
                    {t("cameraStarting") || "Включаем камеру…"}
                  </p>
                </div>
              )}
              {status === "recording" && (
                <>
                  <div className="absolute left-3 top-3 flex items-center gap-2 rounded-full bg-black/55 px-2.5 py-1 backdrop-blur">
                    <span className="relative flex h-2 w-2">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
                      <span className="relative inline-flex h-2 w-2 rounded-full bg-red-500" />
                    </span>
                    <span className="text-[11px] font-semibold tabular-nums text-white">
                      {formatDuration(Math.floor(seconds))}
                    </span>
                  </div>
                  <div className="absolute right-3 top-3 rounded-full bg-black/55 px-2.5 py-1 text-[11px] font-medium tabular-nums text-white/70 backdrop-blur">
                    до {formatDuration(MAX_DURATION_SECONDS - Math.floor(seconds))}
                  </div>
                  <div className="absolute inset-x-3 bottom-3">
                    <div className="h-1 overflow-hidden rounded-full bg-white/15">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-violet-400 to-red-400 transition-[width] duration-200"
                        style={{ width: `${progress * 100}%` }}
                      />
                    </div>
                  </div>
                </>
              )}
              {status === "error" && (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/60 px-6 text-center">
                  <span className="flex h-12 w-12 items-center justify-center rounded-full bg-red-500/15 text-red-300">
                    <VideoOff className="h-6 w-6" />
                  </span>
                  <p className="text-sm text-white/80">
                    {error || t("cameraError") || "Could not access the camera"}
                  </p>
                </div>
              )}
            </>
          )}
          {status === "sending" && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/70 text-white">
              <Loader2 className="h-8 w-8 animate-spin text-violet-300" />
              <p className="text-sm">{t("loading") || "Загрузка..."}</p>
            </div>
          )}
        </div>

        <div className="px-4 pb-4 pt-3">
          {status === "recording" ? (
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={handleClose}
                className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-white/70 transition hover:bg-white/10 hover:text-white"
                aria-label={t("deleteVideo") || "Delete video"}
              >
                <Trash2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={stopRecording}
                className="flex h-14 w-14 items-center justify-center rounded-full bg-red-500 text-white shadow-[0_0_32px_-6px_rgba(239,68,68,0.9)] transition hover:scale-105 hover:bg-red-400"
                aria-label={t("stopVideo") || "Stop recording"}
              >
                <Square className="h-5 w-5 fill-white" />
              </button>
              <div className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-[11px] font-semibold tabular-nums text-white/60">
                {formatDuration(MAX_DURATION_SECONDS)}
              </div>
            </div>
          ) : isPreview && recorded ? (
            <>
              <div className="mb-3 flex items-center justify-between gap-3 text-[11px] text-white/55">
                <span>
                  {t("videoReady") || "Видео готово"} ·{" "}
                  {formatDuration(recorded.duration)} ·{" "}
                  {formatSize(recorded.file.size)}
                </span>
              </div>
              {error && (
                <p className="mb-3 rounded-xl bg-red-500/10 px-3 py-2 text-[11px] text-red-300">
                  {error}
                </p>
              )}
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleClose}
                  disabled={status === "sending"}
                  className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-white/70 transition hover:bg-white/10 hover:text-white disabled:opacity-40"
                  aria-label={t("deleteVideo") || "Delete video"}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => void startCamera()}
                  disabled={status === "sending"}
                  className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-white/10 bg-white/5 text-sm font-medium text-white/80 transition hover:bg-white/10 hover:text-white disabled:opacity-40"
                >
                  <RotateCcw className="h-4 w-4" />
                  {t("reRecord") || "Переснять"}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSend()}
                  disabled={status === "sending"}
                  className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 to-cyan-400 text-sm font-semibold text-white shadow-glow-sm transition hover:-translate-y-0.5 hover:shadow-glow disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {status === "sending" ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="h-4 w-4" />
                  )}
                  {t("sendVideo") || "Отправить видео"}
                </button>
              </div>
            </>
          ) : status === "error" ? (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleClose}
                className="flex h-11 flex-1 items-center justify-center rounded-xl border border-white/10 bg-white/5 text-sm font-medium text-white/70 transition hover:bg-white/10 hover:text-white"
              >
                {t("close") || "Закрыть"}
              </button>
              <button
                type="button"
                onClick={() => void startCamera()}
                className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-500 to-cyan-400 text-sm font-semibold text-white shadow-glow-sm transition hover:-translate-y-0.5 hover:shadow-glow"
              >
                <RotateCcw className="h-4 w-4" />
                {t("reRecord") || "Повторить"}
              </button>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3">
              <p className="text-[11px] leading-relaxed text-white/45">
                {t("videoHint") ||
                  "Камера и микрофон используются только во время записи."}
              </p>
              <button
                type="button"
                onClick={handleClose}
                className="shrink-0 rounded-xl border border-white/10 bg-white/5 px-4 py-2.5 text-sm font-medium text-white/70 transition hover:bg-white/10 hover:text-white"
              >
                {t("close") || "Закрыть"}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );

  return createPortal(content, document.body);
}
