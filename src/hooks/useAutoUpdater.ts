import { useCallback, useEffect, useRef, useState } from "react";
import type { Update } from "@tauri-apps/plugin-updater";
import {
    FALLBACK_APP_VERSION,
    formatUpdateError,
    isTauriRuntime,
    loadAutoUpdatePreferences,
    saveAutoUpdatePreferences,
    type AutoUpdatePreferences,
    type UpdateProgress,
} from "../lib/updater";

export type AutoUpdatePhase =
    | "idle"
    | "unsupported"
    | "checking"
    | "up-to-date"
    | "available"
    | "downloading"
    | "ready"
    | "installing"
    | "restart-required"
    | "error";

export interface UpdateInfo {
    version: string;
    currentVersion: string;
    date: string | null;
    body: string | null;
}

export interface AutoUpdateState {
    phase: AutoUpdatePhase;
    currentVersion: string;
    isDesktop: boolean;
    update: UpdateInfo | null;
    progress: UpdateProgress;
    error: string | null;
    lastCheckedAt: number | null;
    autoCheck: boolean;
    autoDownload: boolean;
}

export interface AutoUpdaterController {
    state: AutoUpdateState;
    checkForUpdates: (options?: { manual?: boolean }) => Promise<void>;
    downloadUpdate: () => Promise<void>;
    installUpdate: () => Promise<void>;
    relaunchApp: () => Promise<void>;
    updatePreferences: (patch: Partial<AutoUpdatePreferences>) => void;
}

interface UpdaterBaseState {
    phase: AutoUpdatePhase;
    currentVersion: string;
    update: UpdateInfo | null;
    progress: UpdateProgress;
    error: string | null;
    lastCheckedAt: number | null;
}

const EMPTY_PROGRESS: UpdateProgress = { downloaded: 0, total: null };
const INITIAL_CHECK_DELAY_MS = 3000;
const UPDATE_CHECK_INTERVAL_MS = 6 * 60 * 60 * 1000;
const UPDATE_CHECK_TIMEOUT_MS = 15000;

export function useAutoUpdater(): AutoUpdaterController {
    const isDesktop = isTauriRuntime();
    const [preferences, setPreferences] = useState<AutoUpdatePreferences>(() =>
        loadAutoUpdatePreferences(),
    );
    const preferencesRef = useRef(preferences);
    const [state, setState] = useState<UpdaterBaseState>(() => ({
        phase: isDesktop ? "idle" : "unsupported",
        currentVersion: FALLBACK_APP_VERSION,
        update: null,
        progress: { ...EMPTY_PROGRESS },
        error: null,
        lastCheckedAt: null,
    }));

    const updateRef = useRef<Update | null>(null);
    const checkingRef = useRef(false);
    const downloadingRef = useRef(false);
    const installingRef = useRef(false);
    const downloadedRef = useRef(false);
    const mountedRef = useRef(true);

    useEffect(() => {
        preferencesRef.current = preferences;
    }, [preferences]);

    useEffect(() => {
        mountedRef.current = true;
        return () => {
            mountedRef.current = false;
            const update = updateRef.current;
            updateRef.current = null;
            if (update) {
                void update.close().catch(() => undefined);
            }
        };
    }, []);

    useEffect(() => {
        if (!isDesktop) return;
        let cancelled = false;
        void import("@tauri-apps/api/app")
            .then(({ getVersion }) => getVersion())
            .then((version) => {
                if (!cancelled && version) {
                    setState((prev) => ({ ...prev, currentVersion: version }));
                }
            })
            .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, [isDesktop]);

    const downloadUpdateInternal = useCallback(
        async (targetUpdate?: Update) => {
            const update = targetUpdate ?? updateRef.current;
            if (
                !isDesktop ||
                !update ||
                downloadingRef.current ||
                installingRef.current ||
                downloadedRef.current
            ) {
                return;
            }
            downloadingRef.current = true;
            setState((prev) => ({
                ...prev,
                phase: "downloading",
                error: null,
                progress: { ...EMPTY_PROGRESS },
            }));

            try {
                await update.download((event) => {
                    if (!mountedRef.current) return;
                    if (event.event === "Started") {
                        const contentLength = event.data.contentLength;
                        const total =
                            typeof contentLength === "number" && contentLength > 0
                                ? contentLength
                                : null;
                        setState((prev) => ({
                            ...prev,
                            progress: { downloaded: 0, total },
                        }));
                    } else if (event.event === "Progress") {
                        setState((prev) => ({
                            ...prev,
                            progress: {
                                downloaded: prev.progress.downloaded + event.data.chunkLength,
                                total: prev.progress.total,
                            },
                        }));
                    } else if (event.event === "Finished") {
                        setState((prev) => ({
                            ...prev,
                            progress: {
                                downloaded:
                                    prev.progress.total ?? prev.progress.downloaded,
                                total: prev.progress.total,
                            },
                        }));
                    }
                });
                downloadedRef.current = true;
                if (mountedRef.current) {
                    setState((prev) => ({
                        ...prev,
                        phase: "ready",
                        error: null,
                        progress:
                            prev.progress.total !== null
                                ? { ...prev.progress, downloaded: prev.progress.total }
                                : prev.progress,
                    }));
                }
            } catch (error) {
                console.error("Update download failed:", error);
                if (mountedRef.current) {
                    setState((prev) => ({
                        ...prev,
                        phase: "available",
                        error: formatUpdateError(error),
                        progress: { ...EMPTY_PROGRESS },
                    }));
                }
            } finally {
                downloadingRef.current = false;
            }
        },
        [isDesktop],
    );

    const relaunchApp = useCallback(async () => {
        if (!isDesktop) return;
        try {
            const { relaunch } = await import("@tauri-apps/plugin-process");
            await relaunch();
        } catch (error) {
            console.error("Could not relaunch the application:", error);
            if (mountedRef.current) {
                setState((prev) => ({ ...prev, error: formatUpdateError(error) }));
            }
        }
    }, [isDesktop]);

    const checkForUpdates = useCallback(
        async (options?: { manual?: boolean }) => {
            const manual = options?.manual ?? false;
            if (!isDesktop) {
                if (manual) {
                    setState((prev) => ({ ...prev, phase: "unsupported" }));
                }
                return;
            }
            if (
                checkingRef.current ||
                downloadingRef.current ||
                installingRef.current ||
                updateRef.current
            ) {
                return;
            }

            checkingRef.current = true;
            setState((prev) => ({ ...prev, phase: "checking", error: null }));

            try {
                const { check } = await import("@tauri-apps/plugin-updater");
                const update = await check({ timeout: UPDATE_CHECK_TIMEOUT_MS });

                if (!mountedRef.current) {
                    if (update) void update.close().catch(() => undefined);
                    return;
                }

                if (!update) {
                    setState((prev) => ({
                        ...prev,
                        phase: "up-to-date",
                        update: null,
                        progress: { ...EMPTY_PROGRESS },
                        error: null,
                        lastCheckedAt: Date.now(),
                    }));
                    return;
                }

                updateRef.current = update;
                downloadedRef.current = false;
                setState((prev) => ({
                    ...prev,
                    phase: "available",
                    update: {
                        version: update.version,
                        currentVersion: update.currentVersion,
                        date: update.date ?? null,
                        body: update.body ?? null,
                    },
                    progress: { ...EMPTY_PROGRESS },
                    error: null,
                    lastCheckedAt: Date.now(),
                }));

                if (preferencesRef.current.autoDownload) {
                    void downloadUpdateInternal(update);
                }
            } catch (error) {
                if (manual) console.error("Update check failed:", error);
                if (mountedRef.current) {
                    setState((prev) => ({
                        ...prev,
                        phase: "error",
                        error: formatUpdateError(error),
                        lastCheckedAt: Date.now(),
                    }));
                }
            } finally {
                checkingRef.current = false;
            }
        },
        [downloadUpdateInternal, isDesktop],
    );

    const downloadUpdate = useCallback(async () => {
        await downloadUpdateInternal();
    }, [downloadUpdateInternal]);

    const installUpdate = useCallback(async () => {
        if (!isDesktop || installingRef.current) return;
        const update = updateRef.current;
        if (!update) return;

        if (!downloadedRef.current) {
            await downloadUpdateInternal(update);
            if (!downloadedRef.current) return;
        }
        if (installingRef.current) return;

        installingRef.current = true;
        setState((prev) => ({ ...prev, phase: "installing", error: null }));

        let installed = false;
        try {
            // On Windows the installer exits the app automatically; on macOS/Linux we relaunch below.
            await update.install({ restartAfterInstall: true });
            installed = true;
            updateRef.current = null;
            downloadedRef.current = false;
            if (mountedRef.current) {
                setState((prev) => ({
                    ...prev,
                    phase: "restart-required",
                    update: null,
                    error: null,
                }));
            }
            await relaunchApp();
        } catch (error) {
            console.error("Update installation failed:", error);
            if (mountedRef.current) {
                setState((prev) => ({
                    ...prev,
                    phase: installed
                        ? "restart-required"
                        : downloadedRef.current
                          ? "ready"
                          : "available",
                    error: formatUpdateError(error),
                }));
            }
        } finally {
            installingRef.current = false;
        }
    }, [downloadUpdateInternal, isDesktop, relaunchApp]);

    const updatePreferences = useCallback(
        (patch: Partial<AutoUpdatePreferences>) => {
            const previous = preferencesRef.current;
            const next = saveAutoUpdatePreferences({ ...previous, ...patch });
            preferencesRef.current = next;
            setPreferences(next);
            if (
                !previous.autoDownload &&
                next.autoDownload &&
                updateRef.current &&
                !downloadedRef.current &&
                !downloadingRef.current &&
                !installingRef.current
            ) {
                void downloadUpdateInternal(updateRef.current);
            }
        },
        [downloadUpdateInternal],
    );

    useEffect(() => {
        if (!isDesktop || !preferences.autoCheck) return;
        // Automatic checks run in packaged builds; in dev use the manual settings button.
        if (import.meta.env.DEV) return;

        const initialTimer = setTimeout(() => {
            void checkForUpdates({ manual: false });
        }, INITIAL_CHECK_DELAY_MS);
        const interval = setInterval(() => {
            void checkForUpdates({ manual: false });
        }, UPDATE_CHECK_INTERVAL_MS);

        return () => {
            clearTimeout(initialTimer);
            clearInterval(interval);
        };
    }, [checkForUpdates, isDesktop, preferences.autoCheck]);

    return {
        state: {
            ...state,
            isDesktop,
            autoCheck: preferences.autoCheck,
            autoDownload: preferences.autoDownload,
        },
        checkForUpdates,
        downloadUpdate,
        installUpdate,
        relaunchApp,
        updatePreferences,
    };
}
