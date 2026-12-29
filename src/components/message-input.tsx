import { useCallback, useEffect, useRef, useState } from "react";
import {
  Check,
  CornerUpLeft,
  Loader2,
  Mic,
  Paperclip,
  Pause,
  Pencil,
  Play,
  Send,
  Square,
  Trash2,
  Video,
  X,
} from "lucide-react";
import { cn } from "../lib/utils";
import type { MessageReply } from "../lib/message-actions";
import { FavoritesPanel } from "./FavoritesPanel";
import { VideoRecorder } from "./video-recorder";

interface MessageInputProps {
  onSendMessage: (content: string) => void;
  onSendFile: (
    file: File,
    options?: { duration?: number },
  ) => Promise<boolean | void>;
  onTyping?: (text: string) => void;
  disabled?: boolean;
  t: (key: string) => string;
  favoritesOwnerId?: string;
  language?: "ru" | "en";
  replyTo?: MessageReply | null;
  onCancelReply?: () => void;
  /** Controlled draft value (persisted per chat by the workspace). */
  draft?: string;
  onDraftChange?: (value: string) => void;
  editing?: { id: string } | null;
  onCancelEdit?: () => void;
}

interface PendingVoice {
  file: File;
  url: string;
  duration: number;
}

const PREVIEW_BARS = [28, 52, 36, 74, 44, 62, 30, 84, 48, 66, 38, 58, 26, 72, 42, 60, 34, 50, 30, 64];
const RECORDING_BARS = [36, 62, 48, 78, 40, 70, 52, 88, 46, 60, 34, 74, 44, 82, 38, 58, 30, 68];

function formatDuration(seconds: number): string {
  const safe = Number.isFinite(seconds) ? Math.max(0, Math.round(seconds)) : 0;
  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, "0")}`;
}

function pickMimeType(): string {
  const candidates = [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/ogg;codecs=opus",
    "audio/mp4",
    "audio/wav",
  ];
  for (const candidate of candidates) {
    if (MediaRecorder.isTypeSupported(candidate)) return candidate;
  }
  return "";
}

function extensionFor(mimeType: string): string {
  if (mimeType.includes("mp4")) return "m4a";
  if (mimeType.includes("ogg")) return "ogg";
  if (mimeType.includes("wav")) return "wav";
  return "webm";
}

export function MessageInput({
  onSendMessage,
  onSendFile,
  onTyping,
  disabled,
  t,
  favoritesOwnerId,
  language = "ru",
  replyTo,
  onCancelReply,
  draft,
  onDraftChange,
  editing,
  onCancelEdit,
}: MessageInputProps) {
  const [internalMessage, setInternalMessage] = useState("");
  const message = draft !== undefined ? draft : internalMessage;
  const setMessage = useCallback((value: string) => {
    if (draft !== undefined) onDraftChange?.(value);
    else setInternalMessage(value);
  }, [draft, onDraftChange]);
  const isEditing = Boolean(editing);
  const [uploading, setUploading] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recordingTime, setRecordingTime] = useState(0);
  const [pendingVoice, setPendingVoice] = useState<PendingVoice | null>(null);
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [isVideoRecorderOpen, setIsVideoRecorderOpen] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const typingDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTypingSentRef = useRef<number>(0);
  const isSendingRef = useRef(false);
  const recordingStartedAtRef = useRef<number>(0);
  const pendingUrlRef = useRef<string | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    const nextHeight = Math.min(textarea.scrollHeight, 132);
    textarea.style.height = `${nextHeight}px`;
    // A single-line textarea can report a couple of extra pixels and show a
    // scrollbar even when empty. Only show it when the text really overflows.
    textarea.style.overflowY = textarea.scrollHeight > 132 ? "auto" : "hidden";
  }, [message]);

  useEffect(() => {
    if (!editing) return;
    const timer = setTimeout(() => {
      const textarea = textareaRef.current;
      if (!textarea) return;
      textarea.focus();
      const end = textarea.value.length;
      textarea.setSelectionRange(end, end);
    }, 0);
    return () => clearTimeout(timer);
  }, [editing?.id]);

  useEffect(() => {
    if (!pendingVoice) {
      previewAudioRef.current = null;
      setPreviewPlaying(false);
      return;
    }

    const audio = new Audio(pendingVoice.url);
    previewAudioRef.current = audio;
    const handleEnded = () => setPreviewPlaying(false);
    audio.addEventListener("ended", handleEnded);

    return () => {
      audio.pause();
      audio.removeEventListener("ended", handleEnded);
      if (previewAudioRef.current === audio) previewAudioRef.current = null;
    };
  }, [pendingVoice]);

  useEffect(() => {
    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      if (typingDebounceRef.current) clearTimeout(typingDebounceRef.current);

      mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
      const recorder = mediaRecorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = null;
        recorder.stop();
      }

      if (pendingUrlRef.current) {
        URL.revokeObjectURL(pendingUrlRef.current);
        pendingUrlRef.current = null;
      }
    };
  }, []);

  const clearPendingVoice = useCallback(() => {
    previewAudioRef.current?.pause();
    previewAudioRef.current = null;
    setPreviewPlaying(false);
    setPendingVoice(null);
    if (pendingUrlRef.current) {
      URL.revokeObjectURL(pendingUrlRef.current);
      pendingUrlRef.current = null;
    }
  }, []);

  const handleTyping = useCallback(
    (value: string) => {
      setMessage(value);
      if (!onTyping || isEditing) return;

      const now = Date.now();
      if (now - lastTypingSentRef.current > 1000) {
        if (typingDebounceRef.current) clearTimeout(typingDebounceRef.current);
        onTyping(value);
        lastTypingSentRef.current = now;
      } else {
        if (typingDebounceRef.current) clearTimeout(typingDebounceRef.current);
        typingDebounceRef.current = setTimeout(() => {
          onTyping(value);
          lastTypingSentRef.current = Date.now();
        }, 1000 - (now - lastTypingSentRef.current));
      }

      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      typingTimerRef.current = setTimeout(() => {}, 3000);
    },
    [isEditing, onTyping, setMessage],
  );

  const handleFile = useCallback(
    async (file: File, options?: { duration?: number }): Promise<boolean> => {
      if (disabled || isEditing || isSendingRef.current) return false;
      isSendingRef.current = true;
      setUploading(true);
      try {
        const result = await onSendFile(file, options);
        return result !== false;
      } catch (error) {
        console.error(error);
        return false;
      } finally {
        setUploading(false);
        isSendingRef.current = false;
      }
    },
    [disabled, isEditing, onSendFile],
  );

  const canAttach = !disabled && !isEditing && !isRecording && !pendingVoice;

  const handlePaste = useCallback(
    (event: React.ClipboardEvent) => {
      if (!canAttach) return;
      const items = event.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith("image/")) {
          const file = item.getAsFile();
          if (file) {
            event.preventDefault();
            handleFile(file);
            break;
          }
        }
      }
    },
    [canAttach, handleFile],
  );

  const handleDragOver = useCallback(
    (event: React.DragEvent) => {
      if (!canAttach) return;
      event.preventDefault();
      setIsDragOver(true);
    },
    [canAttach],
  );

  const handleDragLeave = useCallback((event: React.DragEvent) => {
    event.preventDefault();
    setIsDragOver(false);
  }, []);

  const handleDrop = useCallback(
    (event: React.DragEvent) => {
      if (!canAttach) return;
      event.preventDefault();
      setIsDragOver(false);
      const files = event.dataTransfer?.files;
      if (files && files.length) handleFile(files[0]);
    },
    [canAttach, handleFile],
  );

  const releaseMedia = useCallback(() => {
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
    mediaStreamRef.current?.getTracks().forEach((track) => track.stop());
    mediaStreamRef.current = null;
  }, []);

  const startRecording = useCallback(async () => {
    if (disabled || isEditing || isRecording || pendingVoice) return;
    if (
      typeof MediaRecorder === "undefined" ||
      !navigator.mediaDevices?.getUserMedia
    ) {
      alert(t("microphoneUnsupported") || "Microphone is not available here");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;

      const mimeType = pickMimeType();
      const recorder = new MediaRecorder(
        stream,
        mimeType ? { mimeType, audioBitsPerSecond: 128000 } : undefined,
      );

      mediaRecorderRef.current = recorder;
      audioChunksRef.current = [];
      recordingStartedAtRef.current = Date.now();

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) audioChunksRef.current.push(event.data);
      };

      recorder.onerror = (event) => {
        console.error("Voice recording failed", event);
        releaseMedia();
        setIsRecording(false);
        setRecordingTime(0);
        if (onTyping) onTyping("");
        alert(t("microphoneError") || "Could not access microphone");
      };

      recorder.onstop = () => {
        const chunks = audioChunksRef.current;
        const elapsedSeconds = Math.max(
          0,
          (Date.now() - recordingStartedAtRef.current) / 1000,
        );
        const duration = Math.max(1, Math.round(elapsedSeconds));
        releaseMedia();
        setIsRecording(false);
        setRecordingTime(0);
        if (onTyping) onTyping("");

        if (!chunks.length) return;
        if (elapsedSeconds < 0.8) {
          alert(t("recordingTooShort") || "Recording is too short");
          return;
        }

        const blobType =
          recorder.mimeType || mimeType || "audio/webm";
        const audioBlob = new Blob(chunks, { type: blobType });
        const extension = extensionFor(blobType);
        const file = new File([audioBlob], `voice_${Date.now()}.${extension}`, {
          type: blobType,
        });
        const url = URL.createObjectURL(audioBlob);

        if (pendingUrlRef.current) URL.revokeObjectURL(pendingUrlRef.current);
        pendingUrlRef.current = url;
        setPendingVoice({ file, url, duration });
      };

      recorder.start(250);
      setIsRecording(true);
      setRecordingTime(0);
      if (onTyping) onTyping("recording");

      timerRef.current = setInterval(() => {
        setRecordingTime((prev) => {
          if (prev + 1 >= 300) {
            const active = mediaRecorderRef.current;
            if (active && active.state !== "inactive") active.stop();
            return 300;
          }
          return prev + 1;
        });
      }, 1000);
    } catch (error) {
      console.error("Microphone access denied", error);
      releaseMedia();
      if (onTyping) onTyping("");
      alert(t("microphoneError") || "Could not access microphone");
    }
  }, [
    disabled,
    isEditing,
    isRecording,
    pendingVoice,
    onTyping,
    releaseMedia,
    t,
  ]);

  const stopRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") recorder.stop();
  }, []);

  const cancelRecording = useCallback(() => {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.onstop = null;
      recorder.stop();
    }
    releaseMedia();
    setIsRecording(false);
    setRecordingTime(0);
    if (onTyping) onTyping("");
  }, [onTyping, releaseMedia]);

  const togglePreview = useCallback(async () => {
    const audio = previewAudioRef.current;
    if (!audio) return;
    if (previewPlaying) {
      audio.pause();
      setPreviewPlaying(false);
      return;
    }
    try {
      await audio.play();
      setPreviewPlaying(true);
    } catch (error) {
      console.error("Voice preview failed", error);
    }
  }, [previewPlaying]);

  const sendPendingVoice = useCallback(async () => {
    if (!pendingVoice || disabled || uploading) return;
    previewAudioRef.current?.pause();
    setPreviewPlaying(false);
    const sent = await handleFile(pendingVoice.file, {
      duration: pendingVoice.duration,
    });
    if (sent) clearPendingVoice();
  }, [clearPendingVoice, disabled, handleFile, pendingVoice, uploading]);

  const handleSubmit = useCallback(() => {
    if (disabled) return;
    if (message.trim() && !uploading && !isRecording) {
      onSendMessage(message.trim());
      if (!isEditing) {
        setMessage("");
        if (onTyping) onTyping("");
      }
    }
  }, [disabled, isEditing, message, uploading, isRecording, onSendMessage, onTyping, setMessage]);

  const isBusy = uploading || isRecording || Boolean(pendingVoice) || disabled || isEditing;
  const controlsBusy = isBusy || uploading;

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={cn(
        "relative border-t border-foreground/5 bg-background/40 px-4 py-3 backdrop-blur-xl transition sm:px-6",
        isDragOver && "bg-violet-500/5 ring-1 ring-inset ring-violet-400/30",
      )}
    >
      <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-violet-400/25 to-transparent" />

      {isEditing && (
        <div className="relative mx-auto mb-2 flex max-w-3xl items-center gap-2 rounded-xl border border-cyan-400/25 bg-cyan-500/[0.07] px-3 py-2">
          <Pencil className="h-4 w-4 shrink-0 text-cyan-700 dark:text-cyan-200" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-semibold text-cyan-800 dark:text-cyan-100">
              {t("editingMessage")}
            </p>
            <p className="truncate text-xs text-muted-foreground/80">{t("editMessageHint")}</p>
          </div>
          <button
            type="button"
            onClick={onCancelEdit}
            className="shrink-0 rounded-lg p-1 text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground"
            aria-label={t("cancelEdit")}
            title={t("cancelEdit")}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {replyTo && !isEditing && (
        <div className="relative mx-auto mb-2 flex max-w-3xl items-start gap-2 rounded-xl border border-violet-400/20 bg-violet-500/[0.07] px-3 py-2">
          <CornerUpLeft className="mt-0.5 h-4 w-4 shrink-0 text-violet-600 dark:text-violet-300" />
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-semibold text-violet-700 dark:text-violet-200">
              {t("replyTo")}: {replyTo.senderName}
            </p>
            <p className="truncate text-xs text-muted-foreground/80">{replyTo.preview}</p>
          </div>
          <button
            type="button"
            onClick={onCancelReply}
            className="shrink-0 rounded-lg p-1 text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground"
            aria-label={t("cancelReply")}
            title={t("cancelReply")}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      <form
        onSubmit={(event) => {
          event.preventDefault();
          handleSubmit();
        }}
        className="relative mx-auto flex max-w-3xl items-end gap-2"
      >
        <input
          type="file"
          ref={fileInputRef}
          onChange={(event) => {
            if (event.target.files?.[0]) handleFile(event.target.files[0]);
            if (fileInputRef.current) fileInputRef.current.value = "";
          }}
          disabled={controlsBusy}
          className="hidden"
          id="file-input"
        />

        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={controlsBusy}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-foreground/5 bg-foreground/[0.03] text-muted-foreground transition hover:border-foreground/10 hover:bg-foreground/[0.06] hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
          aria-label="Attach file"
        >
          {uploading && !pendingVoice ? (
            <Loader2 className="h-5 w-5 animate-spin" />
          ) : (
            <Paperclip className="h-5 w-5" />
          )}
        </button>

        {isRecording ? (
          <div className="flex min-h-[44px] flex-1 items-center gap-3 rounded-2xl border border-red-400/25 bg-red-500/10 px-4 py-3">
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-400" />
            </span>
            <span className="shrink-0 text-xs font-semibold tabular-nums text-red-700 dark:text-red-200">
              {formatDuration(recordingTime)}
            </span>
            <div className="flex h-5 flex-1 items-center gap-[3px] overflow-hidden">
              {RECORDING_BARS.map((height, index) => (
                <span
                  key={index}
                  className="voice-rec-bar w-[3px] shrink-0 rounded-full bg-red-400/80"
                  style={{
                    height: `${Math.max(18, height * 0.42)}%`,
                    animationDelay: `${index * 60}ms`,
                    animationDuration: `${760 + (index % 4) * 120}ms`,
                  }}
                />
              ))}
            </div>
            <button
              type="button"
              onClick={cancelRecording}
              className="shrink-0 rounded-lg p-1.5 text-red-600/80 transition hover:bg-red-500/15 hover:text-red-500 dark:text-red-200/80 dark:hover:text-red-100"
              aria-label={t("deleteRecording")}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ) : pendingVoice ? (
          <div className="flex min-h-[44px] flex-1 items-center gap-3 rounded-2xl border border-violet-400/20 bg-violet-500/10 px-3 py-2">
            <button
              type="button"
              onClick={togglePreview}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-cyan-400 text-white shadow-glow-sm transition hover:scale-105"
              aria-label={previewPlaying ? "Pause" : "Play"}
            >
              {previewPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="ml-0.5 h-4 w-4 fill-current" />
              )}
            </button>
            <div className="flex h-7 flex-1 items-center gap-[2px] overflow-hidden">
              {PREVIEW_BARS.map((height, index) => (
                <span
                  key={index}
                  className={cn(
                    "w-[3px] shrink-0 rounded-full transition-colors",
                    previewPlaying
                      ? "bg-gradient-to-t from-violet-500 to-cyan-400"
                      : "bg-violet-400/55",
                  )}
                  style={{ height: `${height}%` }}
                />
              ))}
            </div>
            <span className="shrink-0 text-xs font-medium tabular-nums text-violet-700 dark:text-violet-200">
              {formatDuration(pendingVoice.duration)}
            </span>
            <button
              type="button"
              onClick={clearPendingVoice}
              className="shrink-0 rounded-lg p-1.5 text-muted-foreground transition hover:bg-foreground/[0.06] hover:text-foreground"
              aria-label={t("deleteRecording")}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          </div>
        ) : (
          <textarea
            ref={textareaRef}
            value={message}
            onChange={(event) => handleTyping(event.target.value)}
            onPaste={handlePaste}
            placeholder={
              uploading
                ? t("uploadingFile")
                : isEditing
                  ? t("editMessagePlaceholder")
                  : t("typeMessage") || "Сообщение..."
            }
            disabled={disabled || uploading}
            rows={1}
            className="max-h-[132px] min-h-[44px] min-w-0 flex-1 resize-none overflow-y-hidden rounded-2xl border border-foreground/[0.08] bg-foreground/[0.04] px-4 py-3 text-sm leading-relaxed text-foreground outline-none transition placeholder:text-muted-foreground/60 focus:border-violet-400/40 focus:bg-foreground/[0.06] focus:shadow-glow-sm disabled:opacity-50"
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.shiftKey) {
                event.preventDefault();
                handleSubmit();
              }
            }}
          />
        )}

        <FavoritesPanel
          ownerId={favoritesOwnerId || "local"}
          disabled={controlsBusy}
          language={language}
          onSendText={onSendMessage}
          onSendFile={onSendFile}
          t={t}
        />

        {isRecording ? (
          <button
            type="button"
            onClick={stopRecording}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-red-500 text-white shadow-[0_0_24px_-6px_rgba(239,68,68,0.8)] transition hover:bg-red-400"
            aria-label="Stop recording"
          >
            <Square className="h-4 w-4 fill-white" />
          </button>
        ) : pendingVoice ? (
          <button
            type="button"
            onClick={sendPendingVoice}
            disabled={disabled || uploading}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-cyan-400 text-white shadow-glow-sm transition hover:-translate-y-0.5 hover:shadow-glow disabled:cursor-not-allowed disabled:opacity-40"
            aria-label={t("sendVoice")}
          >
            {uploading ? (
              <Loader2 className="h-5 w-5 animate-spin" />
            ) : (
              <Send className="h-5 w-5" />
            )}
          </button>
        ) : isEditing ? (
          <button
            type="submit"
            disabled={disabled || uploading || !message.trim()}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-cyan-500 to-violet-500 text-white shadow-glow-sm transition hover:-translate-y-0.5 hover:shadow-glow disabled:cursor-not-allowed disabled:opacity-40"
            aria-label={t("saveEdit")}
            title={t("saveEdit")}
          >
            <Check className="h-5 w-5" />
          </button>
        ) : message.trim() ? (
          <button
            type="submit"
            disabled={disabled || uploading}
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-cyan-400 text-white shadow-glow-sm transition hover:-translate-y-0.5 hover:shadow-glow disabled:cursor-not-allowed disabled:opacity-40"
            aria-label={t("send")}
          >
            <Send className="h-5 w-5" />
          </button>
        ) : (
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setIsVideoRecorderOpen(true)}
              disabled={disabled || uploading}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-foreground/5 bg-foreground/[0.03] text-muted-foreground transition hover:border-foreground/10 hover:bg-foreground/[0.06] hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
              aria-label={t("recordVideo") || "Record video message"}
              title={t("recordVideo") || "Record video message"}
            >
              <Video className="h-5 w-5" />
            </button>
            <button
              type="button"
              onClick={startRecording}
              disabled={disabled || uploading}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-foreground/5 bg-foreground/[0.03] text-muted-foreground transition hover:border-foreground/10 hover:bg-foreground/[0.06] hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
              aria-label={t("recordVoice") || "Record voice message"}
              title={t("recordVoice") || "Record voice message"}
            >
              <Mic className="h-5 w-5" />
            </button>
          </div>
        )}
      </form>

      {isVideoRecorderOpen && (
        <VideoRecorder
          onClose={() => setIsVideoRecorderOpen(false)}
          onSend={async (file, duration) => {
            const sent = await handleFile(file, { duration });
            if (sent) setIsVideoRecorderOpen(false);
            return sent;
          }}
          t={t}
        />
      )}
    </div>
  );
}
