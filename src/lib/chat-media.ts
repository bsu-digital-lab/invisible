import type { Message } from "../hooks/useMyServerChat";

export type MediaCategory = "all" | "image" | "video" | "audio" | "file" | "link";
export type GalleryFileCategory = Exclude<MediaCategory, "all" | "link">;

export interface GalleryFileItem {
  kind: "file";
  category: GalleryFileCategory;
  message: Message;
  name: string;
  mimeType: string;
  size: number;
  duration?: number;
}

export interface GalleryLinkItem {
  kind: "link";
  category: "link";
  message: Message;
  url: string;
}

export type GalleryItem = GalleryFileItem | GalleryLinkItem;

const IMAGE_EXT = /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i;
const VIDEO_EXT = /\.(mp4|mov|m4v|ogv|mkv|webm)$/i;
const AUDIO_EXT = /\.(mp3|m4a|ogg|wav|opus|flac|aac|webm)$/i;
const URL_REGEX = /https?:\/\/[^\s<>"']+/gi;
const TRAILING_PUNCTUATION = /[.,!?;:)\]}»”"']+$/;

export function getFileCategory(type: string, fileName: string): GalleryFileCategory {
  const mime = (type || "").toLowerCase();
  if (mime.startsWith("image/") || IMAGE_EXT.test(fileName)) return "image";
  if (mime.startsWith("video/") || VIDEO_EXT.test(fileName)) return "video";
  if (mime.startsWith("audio/") || AUDIO_EXT.test(fileName)) return "audio";
  return "file";
}

export function extractLinks(text: string | undefined): string[] {
  if (!text) return [];
  const seen = new Set<string>();
  const links: string[] = [];
  for (const match of text.matchAll(URL_REGEX)) {
    const cleaned = match[0].replace(TRAILING_PUNCTUATION, "");
    if (!cleaned || seen.has(cleaned)) continue;
    seen.add(cleaned);
    links.push(cleaned);
  }
  return links;
}

/**
 * Collect gallery entries from a chat, newest first. The result feeds the
 * per-chat media gallery with separate image/video/voice/file/link filters.
 */
export function collectGalleryItems(messages: Message[]): GalleryItem[] {
  const items: GalleryItem[] = [];
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message.type === "file" && message.fileData?.metadata) {
      const metadata = message.fileData.metadata;
      items.push({
        kind: "file",
        category: getFileCategory(metadata.type, metadata.name),
        message,
        name: metadata.name || "file",
        mimeType: metadata.type || "application/octet-stream",
        size: typeof metadata.size === "number" ? metadata.size : 0,
        duration: metadata.duration,
      });
      continue;
    }
    if (message.type === "text") {
      for (const url of extractLinks(message.content)) {
        items.push({ kind: "link", category: "link", message, url });
      }
    }
  }
  return items;
}

export function filterGalleryItems(items: GalleryItem[], category: MediaCategory): GalleryItem[] {
  if (category === "all") return items;
  return items.filter((item) => item.category === category);
}

export function getGalleryCounts(items: GalleryItem[]): Record<MediaCategory, number> {
  const counts: Record<MediaCategory, number> = {
    all: items.length,
    image: 0,
    video: 0,
    audio: 0,
    file: 0,
    link: 0,
  };
  for (const item of items) counts[item.category] += 1;
  return counts;
}

export function getLinkHostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}
