export interface AutoUpdatePreferences {
    autoCheck: boolean;
    autoDownload: boolean;
}

export interface UpdateProgress {
    downloaded: number;
    total: number | null;
}

export type UpdateLanguage = "ru" | "en";

type PreferenceStorage = Pick<Storage, "getItem" | "setItem">;

export const AUTO_UPDATE_PREFERENCES_KEY = "invisible-updater-preferences";

export const DEFAULT_AUTO_UPDATE_PREFERENCES: AutoUpdatePreferences = {
    autoCheck: true,
    autoDownload: true,
};

export const FALLBACK_APP_VERSION = "0.3.2";

function getDefaultStorage(): PreferenceStorage | null {
    try {
        return typeof localStorage !== "undefined" ? localStorage : null;
    } catch {
        return null;
    }
}

export function normalizeAutoUpdatePreferences(value: unknown): AutoUpdatePreferences {
    if (!value || typeof value !== "object") {
        return { ...DEFAULT_AUTO_UPDATE_PREFERENCES };
    }
    const record = value as Record<string, unknown>;
    return {
        autoCheck:
            typeof record.autoCheck === "boolean"
                ? record.autoCheck
                : DEFAULT_AUTO_UPDATE_PREFERENCES.autoCheck,
        autoDownload:
            typeof record.autoDownload === "boolean"
                ? record.autoDownload
                : DEFAULT_AUTO_UPDATE_PREFERENCES.autoDownload,
    };
}

export function loadAutoUpdatePreferences(
    storage: PreferenceStorage | null = getDefaultStorage(),
): AutoUpdatePreferences {
    if (!storage) return { ...DEFAULT_AUTO_UPDATE_PREFERENCES };
    try {
        const raw = storage.getItem(AUTO_UPDATE_PREFERENCES_KEY);
        if (!raw) return { ...DEFAULT_AUTO_UPDATE_PREFERENCES };
        return normalizeAutoUpdatePreferences(JSON.parse(raw));
    } catch {
        return { ...DEFAULT_AUTO_UPDATE_PREFERENCES };
    }
}

export function saveAutoUpdatePreferences(
    preferences: AutoUpdatePreferences,
    storage: PreferenceStorage | null = getDefaultStorage(),
): AutoUpdatePreferences {
    const normalized = normalizeAutoUpdatePreferences(preferences);
    if (!storage) return normalized;
    try {
        storage.setItem(AUTO_UPDATE_PREFERENCES_KEY, JSON.stringify(normalized));
    } catch {
        // Preferences are optional; in-memory state still works when storage is unavailable.
    }
    return normalized;
}

export function getUpdateProgressPercent(progress: UpdateProgress): number | null {
    const { downloaded, total } = progress;
    if (!Number.isFinite(downloaded) || total === null || !Number.isFinite(total) || total <= 0) {
        return null;
    }
    return Math.min(100, Math.max(0, Math.floor((downloaded / total) * 100)));
}

export function formatBytes(bytes: number, language: UpdateLanguage = "ru"): string {
    const units = language === "en" ? ["B", "KB", "MB", "GB"] : ["Б", "КБ", "МБ", "ГБ"];
    if (!Number.isFinite(bytes) || bytes <= 0) return `0 ${units[0]}`;
    let value = bytes;
    let unitIndex = 0;
    while (value >= 1024 && unitIndex < units.length - 1) {
        value /= 1024;
        unitIndex += 1;
    }
    const precision = unitIndex === 0 || value >= 10 ? 0 : 1;
    return `${value.toFixed(precision)} ${units[unitIndex]}`;
}

export function formatUpdateError(error: unknown): string {
    if (error instanceof Error && error.message.trim()) return error.message.trim();
    if (typeof error === "string" && error.trim()) return error.trim();
    return "Unknown update error";
}

export function isTauriRuntime(): boolean {
    return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}
