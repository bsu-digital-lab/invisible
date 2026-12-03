/**
 * Notification helpers shared by the demo and the real chat.
 *
 * The sound is used for any incoming message, but only when it makes sense:
 * the active conversation is supposed to stay quiet while the user is looking
 * at it. Desktop notifications are sent when the app is minimized, hidden or
 * simply not focused.
 */

const SOUND_SRC = "/sounds/notification.mp3";
const SOUND_KEY = "invisible-notify-sound";
const DESKTOP_KEY = "invisible-notify-desktop";

export interface IncomingNotification {
  title: string;
  body: string;
  icon?: string | null;
  tag?: string;
  sound?: boolean;
}

let audioElement: HTMLAudioElement | null = null;
let audioPrimed = false;
let initialized = false;
let lastSoundAt = 0;
let fallbackContext: AudioContext | null = null;

function readSetting(key: string): boolean {
  try {
    return localStorage.getItem(key) !== "0";
  } catch {
    return true;
  }
}

function writeSetting(key: string, enabled: boolean): void {
  try {
    localStorage.setItem(key, enabled ? "1" : "0");
  } catch {
    // Settings are a convenience: the in-memory behaviour still works.
  }
}

export function areSoundNotificationsEnabled(): boolean {
  return readSetting(SOUND_KEY);
}

export function setSoundNotificationsEnabled(enabled: boolean): void {
  writeSetting(SOUND_KEY, enabled);
  if (enabled) primeNotificationAudio();
}

export function areDesktopNotificationsEnabled(): boolean {
  return readSetting(DESKTOP_KEY);
}

export function setDesktopNotificationsEnabled(enabled: boolean): void {
  writeSetting(DESKTOP_KEY, enabled);
}

function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** True only when the window is visible and focused. */
export function isAppFocused(): boolean {
  if (typeof document === "undefined") return true;
  if (document.visibilityState === "hidden") return false;
  return document.hasFocus();
}

/** Incoming messages are silent only for the chat you are looking at right now. */
export function shouldNotifyIncoming(isActiveChat: boolean): boolean {
  return !isActiveChat || !isAppFocused();
}

function createAudioElement(): HTMLAudioElement | null {
  if (typeof window === "undefined") return null;
  if (audioElement) return audioElement;
  try {
    const element = new Audio(SOUND_SRC);
    element.preload = "auto";
    element.volume = 0.7;
    audioElement = element;
    return element;
  } catch {
    return null;
  }
}

/**
 * Browsers block audio until the user interacts with the page. Call this from
 * the first click/keypress so the notification sound can play later on.
 */
export function primeNotificationAudio(): void {
  const element = createAudioElement();
  if (!element || audioPrimed) return;
  audioPrimed = true;
  try {
    element.muted = true;
    const attempt = element.play();
    if (attempt) {
      attempt
        .then(() => {
          element.pause();
          element.currentTime = 0;
          element.muted = false;
        })
        .catch(() => {
          element.muted = false;
        });
    } else {
      element.muted = false;
    }
  } catch {
    element.muted = false;
  }
}

function playFallbackChime(): void {
  if (typeof window === "undefined") return;
  try {
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    fallbackContext = fallbackContext || new Ctor();
    const context = fallbackContext;
    if (context.state === "suspended") void context.resume();
    const start = context.currentTime;
    [880, 1174.7].forEach((frequency, index) => {
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      const at = start + index * 0.12;
      oscillator.type = "sine";
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(0.16, at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.3);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.34);
    });
  } catch {
    // No audio support — nothing else we can do.
  }
}

export function playNotificationSound(): void {
  if (!areSoundNotificationsEnabled()) return;
  const now = Date.now();
  if (now - lastSoundAt < 450) return;
  lastSoundAt = now;

  const element = createAudioElement();
  if (!element) {
    playFallbackChime();
    return;
  }

  try {
    element.currentTime = 0;
    element.volume = 0.7;
    element.muted = false;
    const attempt = element.play();
    if (attempt) attempt.catch(() => playFallbackChime());
  } catch {
    playFallbackChime();
  }
}

export async function requestDesktopNotificationPermission(): Promise<boolean> {
  if (!areDesktopNotificationsEnabled()) return false;

  if (isTauriRuntime()) {
    try {
      const mod = await import("@tauri-apps/plugin-notification");
      if (await mod.isPermissionGranted()) return true;
      const state = await mod.requestPermission();
      return state === "granted";
    } catch (error) {
      console.warn("Could not request Tauri notification permission", error);
    }
  }

  try {
    if (typeof window === "undefined" || !("Notification" in window)) return false;
    if (window.Notification.permission === "granted") return true;
    if (window.Notification.permission === "denied") return false;
    const permission = await window.Notification.requestPermission();
    return permission === "granted";
  } catch {
    return false;
  }
}

async function showDesktopNotification(notification: IncomingNotification): Promise<void> {
  if (!areDesktopNotificationsEnabled()) return;

  if (isTauriRuntime()) {
    try {
      const mod = await import("@tauri-apps/plugin-notification");
      let granted = await mod.isPermissionGranted();
      if (!granted) {
        const state = await mod.requestPermission();
        granted = state === "granted";
      }
      if (granted) {
        await mod.sendNotification({
          title: notification.title,
          body: notification.body,
        });
        return;
      }
    } catch (error) {
      console.warn("Could not show Tauri notification", error);
    }
  }

  try {
    if (typeof window === "undefined" || !("Notification" in window)) return;
    if (window.Notification.permission !== "granted") return;
    const notice = new window.Notification(notification.title, {
      body: notification.body,
      icon: notification.icon || undefined,
      tag: notification.tag,
    });
    notice.onclick = () => {
      window.focus();
      notice.close();
    };
  } catch (error) {
    console.warn("Could not show desktop notification", error);
  }
}

/**
 * Plays the alert sound and shows a desktop notification.
 * Visibility/focus is decided by the caller via `shouldNotifyIncoming`.
 */
export function notifyIncomingMessage(notification: IncomingNotification): void {
  if (notification.sound !== false) playNotificationSound();
  void showDesktopNotification(notification);
}

let unreadBadge = 0;
let baseTitle = "";

export function setUnreadTitle(count: number): void {
  if (typeof document === "undefined") return;
  if (!baseTitle) {
    baseTitle = (document.title || "Invisible").replace(/^\(\d+\)\s*/, "");
  }
  unreadBadge = Math.max(0, count);
  document.title = unreadBadge > 0 ? `(${unreadBadge}) ${baseTitle}` : baseTitle;
}

/** Call once when the app starts. */
export function initializeNotifications(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;
  baseTitle = (document.title || "Invisible").replace(/^\(\d+\)\s*/, "");

  const unlock = () => primeNotificationAudio();
  window.addEventListener("pointerdown", unlock, { once: true, passive: true });
  window.addEventListener("keydown", unlock, { once: true });
}
