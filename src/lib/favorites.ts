/**
 * "Избранное" — a local shelf of stickers, GIFs, links, images and files
 * that can be reused from the message composer.
 *
 * Everything is stored in localStorage next to the rest of the local profile
 * data, so it never leaves the device.
 */

export type FavoriteKind = "sticker" | "gif" | "link" | "image" | "file" | "message";

export interface FavoriteItem {
  id: string;
  kind: FavoriteKind;
  label: string;
  value: string;
  mimeType?: string;
  size?: number;
  createdAt: number;
}

export const FAVORITE_KINDS: FavoriteKind[] = ["sticker", "gif", "link", "image", "file", "message"];
export const FAVORITE_MAX_FILE_BYTES = 2.5 * 1024 * 1024;
export const FAVORITE_MAX_IMAGE_BYTES = 2.5 * 1024 * 1024;
export const FAVORITE_MAX_ITEMS = 80;
export const FAVORITE_GIF_MAX_BYTES = 4 * 1024 * 1024;

const STORAGE_PREFIX = "invisible-favorites:";
export const FAVORITES_CHANGED_EVENT = "invisible-favorites-changed";

function svgDataUri(markup: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(markup)}`;
}

const NEON_GIF = svgDataUri(`
<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200">
  <defs>
    <radialGradient id="bg" cx="50%" cy="45%" r="70%">
      <stop offset="0%" stop-color="#312e81"/>
      <stop offset="100%" stop-color="#050816"/>
    </radialGradient>
    <linearGradient id="orb" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#a78bfa"/>
      <stop offset="55%" stop-color="#6366f1"/>
      <stop offset="100%" stop-color="#22d3ee"/>
    </linearGradient>
  </defs>
  <rect width="320" height="200" fill="url(#bg)"/>
  <circle cx="160" cy="100" r="58" fill="url(#orb)" opacity="0.9">
    <animate attributeName="r" values="54;62;54" dur="3.2s" repeatCount="indefinite"/>
  </circle>
  <circle cx="160" cy="100" r="40" fill="none" stroke="#e0f2fe" stroke-opacity="0.55" stroke-width="2">
    <animate attributeName="r" values="34;58;34" dur="2.4s" repeatCount="indefinite"/>
    <animate attributeName="stroke-opacity" values="0.7;0.05;0.7" dur="2.4s" repeatCount="indefinite"/>
  </circle>
  <circle cx="160" cy="34" r="5" fill="#22d3ee">
    <animateMotion dur="4.2s" repeatCount="indefinite" path="M 0 66 A 66 66 0 1 1 0 2 A 66 66 0 1 1 0 66"/>
  </circle>
  <circle cx="160" cy="34" r="3" fill="#f0abfc">
    <animateMotion dur="6.4s" repeatCount="indefinite" path="M 0 66 A 66 66 0 1 0 0 2 A 66 66 0 1 0 0 66"/>
  </circle>
</svg>`);

const GHOST_GIF = svgDataUri(`
<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#1e1b4b"/>
      <stop offset="100%" stop-color="#020617"/>
    </linearGradient>
    <linearGradient id="ghost" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#f8fafc"/>
      <stop offset="100%" stop-color="#c7d2fe"/>
    </linearGradient>
  </defs>
  <rect width="320" height="200" fill="url(#sky)"/>
  <g opacity="0.8">
    <circle cx="48" cy="42" r="2" fill="#e0e7ff"><animate attributeName="opacity" values="0.2;1;0.2" dur="2.8s" repeatCount="indefinite"/></circle>
    <circle cx="268" cy="58" r="2" fill="#bae6fd"><animate attributeName="opacity" values="1;0.1;1" dur="3.6s" repeatCount="indefinite"/></circle>
    <circle cx="100" cy="30" r="1.5" fill="#f5d0fe"><animate attributeName="opacity" values="0.3;1;0.3" dur="2.2s" repeatCount="indefinite"/></circle>
  </g>
  <g>
    <animateTransform attributeName="transform" type="translate" values="0 0; 0 -10; 0 0" dur="2.8s" repeatCount="indefinite"/>
    <path d="M112 168 L112 104 C112 66 132 44 160 44 C188 44 208 66 208 104 L208 168 L192 154 L176 168 L160 154 L144 168 L128 154 Z" fill="url(#ghost)" opacity="0.94"/>
    <ellipse cx="144" cy="98" rx="6" ry="9" fill="#1e1b4b"/>
    <ellipse cx="176" cy="98" rx="6" ry="9" fill="#1e1b4b"/>
    <path d="M148 122 Q160 132 172 122" fill="none" stroke="#1e1b4b" stroke-width="4" stroke-linecap="round"/>
    <circle cx="134" cy="116" r="6" fill="#f9a8d4" opacity="0.55"/>
    <circle cx="186" cy="116" r="6" fill="#f9a8d4" opacity="0.55"/>
  </g>
</svg>`);

const STARS_GIF = svgDataUri(`
<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200">
  <defs>
    <radialGradient id="space" cx="50%" cy="60%" r="80%">
      <stop offset="0%" stop-color="#4c1d95"/>
      <stop offset="100%" stop-color="#020617"/>
    </radialGradient>
  </defs>
  <rect width="320" height="200" fill="url(#space)"/>
  ${[
    [40, 50, 2.4],
    [90, 120, 1.8],
    [140, 40, 2.2],
    [200, 82, 2.8],
    [248, 34, 2],
    [286, 120, 2.3],
    [170, 158, 1.7],
    [60, 168, 2.1],
    [230, 164, 1.9],
  ]
    .map(
      ([x, y, r], index) => `
    <circle cx="${x}" cy="${y}" r="${r}" fill="${index % 2 === 0 ? "#f0abfc" : "#7dd3fc"}">
      <animate attributeName="opacity" values="0.15;1;0.15" dur="${2 + (index % 4) * 0.7}s" begin="${index * 0.24}s" repeatCount="indefinite"/>
      <animate attributeName="r" values="${Number(r) * 0.7};${Number(r) * 1.4};${Number(r) * 0.7}" dur="${2.4 + (index % 3) * 0.8}s" repeatCount="indefinite"/>
    </circle>`,
    )
    .join("")}
  <path d="M20 180 Q90 130 160 168 Q230 206 300 150" fill="none" stroke="#8b5cf6" stroke-width="2" stroke-opacity="0.45">
    <animate attributeName="stroke-opacity" values="0.2;0.7;0.2" dur="5s" repeatCount="indefinite"/>
  </path>
</svg>`);

const PULSE_GIF = svgDataUri(`
<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" viewBox="0 0 320 200">
  <defs>
    <linearGradient id="pulseBg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#083344"/>
    </linearGradient>
    <linearGradient id="line" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#22d3ee"/>
      <stop offset="50%" stop-color="#a78bfa"/>
      <stop offset="100%" stop-color="#f472b6"/>
    </linearGradient>
  </defs>
  <rect width="320" height="200" fill="url(#pulseBg)"/>
  ${Array.from({ length: 22 })
    .map((_, index) => {
      const x = 26 + index * 13;
      const height = 18 + ((index * 37) % 76);
      return `<rect x="${x}" y="${100 - height / 2}" width="6" height="${height}" rx="3" fill="url(#line)"><animate attributeName="height" values="${height};${Math.max(10, height * 0.35)};${height}" dur="${0.9 + (index % 5) * 0.18}s" begin="${index * 0.05}s" repeatCount="indefinite"/><animate attributeName="y" values="${100 - height / 2};${100 - Math.max(10, height * 0.35) / 2};${100 - height / 2}" dur="${0.9 + (index % 5) * 0.18}s" begin="${index * 0.05}s" repeatCount="indefinite"/></rect>`;
    })
    .join("")}
</svg>`);

const STICKER_SEED: Array<{ emoji: string; ru: string; en: string }> = [
  { emoji: "👻", ru: "Призрак", en: "Ghost" },
  { emoji: "✨", ru: "Искры", en: "Sparkles" },
  { emoji: "💜", ru: "Фиолетовое сердце", en: "Purple heart" },
  { emoji: "🔥", ru: "Огонь", en: "Fire" },
  { emoji: "🌙", ru: "Луна", en: "Moon" },
  { emoji: "🎧", ru: "Наушники", en: "Headphones" },
  { emoji: "🧊", ru: "Лёд", en: "Ice" },
  { emoji: "⚡", ru: "Молния", en: "Bolt" },
  { emoji: "🫶", ru: "Сердечки", en: "Heart hands" },
  { emoji: "🚀", ru: "Ракета", en: "Rocket" },
  { emoji: "😼", ru: "Кот", en: "Cat" },
  { emoji: "💫", ru: "Комета", en: "Comet" },
];

const GIF_SEED: Array<{ label: { ru: string; en: string }; value: string }> = [
  { label: { ru: "Неоновая орбита", en: "Neon orbit" }, value: NEON_GIF },
  { label: { ru: "Призрак Invisible", en: "Invisible ghost" }, value: GHOST_GIF },
  { label: { ru: "Звёздная пыль", en: "Stardust" }, value: STARS_GIF },
  { label: { ru: "Пульс голоса", en: "Voice pulse" }, value: PULSE_GIF },
];

export function defaultFavorites(language: "ru" | "en" = "ru"): FavoriteItem[] {
  const now = Date.now();
  const stickers: FavoriteItem[] = STICKER_SEED.map((sticker, index) => ({
    id: `seed-sticker-${index}`,
    kind: "sticker",
    label: sticker[language],
    value: sticker.emoji,
    createdAt: now + index,
  }));
  const gifs: FavoriteItem[] = GIF_SEED.map((gif, index) => ({
    id: `seed-gif-${index}`,
    kind: "gif",
    label: gif.label[language],
    value: gif.value,
    mimeType: "image/svg+xml",
    createdAt: now + stickers.length + index,
  }));
  return [...stickers, ...gifs];
}

function isFavoriteKind(value: unknown): value is FavoriteKind {
  return typeof value === "string" && (FAVORITE_KINDS as string[]).includes(value);
}

function normalizeItems(raw: unknown): FavoriteItem[] {
  if (!Array.isArray(raw)) return [];
  const items: FavoriteItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const item = entry as Partial<FavoriteItem>;
    if (!isFavoriteKind(item.kind)) continue;
    if (typeof item.value !== "string" || !item.value) continue;
    items.push({
      id: typeof item.id === "string" && item.id ? item.id : `fav-${Math.random().toString(36).slice(2)}`,
      kind: item.kind,
      label: typeof item.label === "string" && item.label ? item.label : item.kind,
      value: item.value,
      mimeType: typeof item.mimeType === "string" ? item.mimeType : undefined,
      size: typeof item.size === "number" ? item.size : undefined,
      createdAt: typeof item.createdAt === "number" ? item.createdAt : Date.now(),
    });
  }
  return items;
}

function storageKey(ownerId: string): string {
  return `${STORAGE_PREFIX}${ownerId || "local"}`;
}

export function loadFavorites(ownerId: string, language: "ru" | "en" = "ru"): FavoriteItem[] {
  try {
    const raw = localStorage.getItem(storageKey(ownerId));
    if (!raw) return defaultFavorites(language);
    const parsed = JSON.parse(raw);
    return normalizeItems(parsed);
  } catch {
    return defaultFavorites(language);
  }
}

export function saveFavorites(ownerId: string, items: FavoriteItem[]): boolean {
  try {
    localStorage.setItem(storageKey(ownerId), JSON.stringify(items.slice(0, FAVORITE_MAX_ITEMS)));
    if (typeof window !== "undefined") {
      window.dispatchEvent(
        new CustomEvent(FAVORITES_CHANGED_EVENT, { detail: { ownerId } }),
      );
    }
    return true;
  } catch {
    return false;
  }
}

/** Saves one chat message to the local "messages" favorites tab. */
export function addMessageFavorite(
  ownerId: string,
  label: string,
  value: string,
): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  const items = loadFavorites(ownerId);
  if (items.length >= FAVORITE_MAX_ITEMS) return false;
  return saveFavorites(ownerId, [
    ...items,
    makeFavorite("message", label, trimmed),
  ]);
}

export function makeFavorite(
  kind: FavoriteKind,
  label: string,
  value: string,
  extra: { mimeType?: string; size?: number } = {},
): FavoriteItem {
  return {
    id: `fav-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    kind,
    label: label.trim() || kind,
    value,
    mimeType: extra.mimeType,
    size: extra.size,
    createdAt: Date.now(),
  };
}

export function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("Could not read file"));
    reader.readAsDataURL(file);
  });
}

function extensionFor(type: string, source: string, kind: FavoriteKind): string {
  const byMime: Record<string, string> = {
    "image/gif": "gif",
    "image/png": "png",
    "image/jpeg": "jpg",
    "image/webp": "webp",
    "image/svg+xml": "svg",
    "image/avif": "avif",
    "audio/mpeg": "mp3",
    "audio/ogg": "ogg",
    "audio/wav": "wav",
    "audio/webm": "webm",
    "video/mp4": "mp4",
    "application/pdf": "pdf",
    "text/plain": "txt",
    "application/zip": "zip",
  };
  if (byMime[type]) return byMime[type];
  if (type.startsWith("image/")) return type.slice("image/".length).split("+")[0] || "png";
  if (type.startsWith("audio/")) return type.slice("audio/".length).split(";")[0] || "mp3";
  const fromSource = source.match(/\.([a-z0-9]{2,5})(?:[?#]|$)/i);
  if (fromSource) return fromSource[1].toLowerCase();
  if (kind === "gif") return "gif";
  if (kind === "image") return "png";
  return "bin";
}

function stripExtension(label: string): string {
  return label.replace(/\.[a-z0-9]{1,6}$/i, "").trim();
}

/** Converts a stored favorite into a File that can be sent through the chat. */
export async function favoriteToFile(item: FavoriteItem): Promise<File> {
  const response = await fetch(item.value);
  if (!response.ok) throw new Error("Could not load favorite");
  const blob = await response.blob();
  const type = blob.type || item.mimeType || "application/octet-stream";
  const extension = extensionFor(type, item.value, item.kind);
  const name = `${stripExtension(item.label) || "favorite"}.${extension}`;
  return new File([blob], name, { type });
}

export function isSupportedFavoriteUrl(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return false;
  try {
    const url = new URL(trimmed);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
}

export function kindLabel(kind: FavoriteKind, language: "ru" | "en"): string {
  const labels: Record<FavoriteKind, { ru: string; en: string }> = {
    sticker: { ru: "Стикеры", en: "Stickers" },
    gif: { ru: "Гифки", en: "GIFs" },
    link: { ru: "Ссылки", en: "Links" },
    image: { ru: "Фото", en: "Images" },
    file: { ru: "Файлы", en: "Files" },
    message: { ru: "Сообщения", en: "Messages" },
  };
  return labels[kind][language];
}
