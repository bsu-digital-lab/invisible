import test from "node:test";
import assert from "node:assert/strict";
import {
    AUTO_UPDATE_PREFERENCES_KEY,
    DEFAULT_AUTO_UPDATE_PREFERENCES,
    formatBytes,
    formatUpdateError,
    getUpdateProgressPercent,
    loadAutoUpdatePreferences,
    normalizeAutoUpdatePreferences,
    saveAutoUpdatePreferences,
} from "../src/lib/updater.ts";

function createStorage(initial: Record<string, string> = {}) {
    const data = new Map(Object.entries(initial));
    return {
        data,
        storage: {
            getItem: (key: string) => (data.has(key) ? data.get(key)! : null),
            setItem: (key: string, value: string) => {
                data.set(key, String(value));
            },
        },
    };
}

test("updater preferences fall back to safe defaults", () => {
    const { storage } = createStorage();
    assert.deepEqual(loadAutoUpdatePreferences(storage), DEFAULT_AUTO_UPDATE_PREFERENCES);

    const invalid = createStorage({ [AUTO_UPDATE_PREFERENCES_KEY]: "{not-json" });
    assert.deepEqual(loadAutoUpdatePreferences(invalid.storage), DEFAULT_AUTO_UPDATE_PREFERENCES);

    const partial = createStorage({
        [AUTO_UPDATE_PREFERENCES_KEY]: JSON.stringify({ autoCheck: false, autoDownload: "nope" }),
    });
    assert.deepEqual(loadAutoUpdatePreferences(partial.storage), {
        autoCheck: false,
        autoDownload: true,
    });

    assert.deepEqual(normalizeAutoUpdatePreferences(null), DEFAULT_AUTO_UPDATE_PREFERENCES);
    assert.deepEqual(normalizeAutoUpdatePreferences({ autoCheck: 1, autoDownload: null }), {
        autoCheck: true,
        autoDownload: true,
    });
});

test("updater preferences are saved normalized", () => {
    const { storage, data } = createStorage();
    const saved = saveAutoUpdatePreferences({ autoCheck: false, autoDownload: true }, storage);
    assert.deepEqual(saved, { autoCheck: false, autoDownload: true });
    assert.deepEqual(JSON.parse(data.get(AUTO_UPDATE_PREFERENCES_KEY)!), {
        autoCheck: false,
        autoDownload: true,
    });
    assert.deepEqual(loadAutoUpdatePreferences(storage), saved);
});

test("update progress percentage is clamped and handles unknown totals", () => {
    assert.equal(getUpdateProgressPercent({ downloaded: 0, total: null }), null);
    assert.equal(getUpdateProgressPercent({ downloaded: 50, total: 0 }), null);
    assert.equal(getUpdateProgressPercent({ downloaded: 50, total: 200 }), 25);
    assert.equal(getUpdateProgressPercent({ downloaded: 250, total: 200 }), 100);
    assert.equal(getUpdateProgressPercent({ downloaded: -10, total: 200 }), 0);
    assert.equal(getUpdateProgressPercent({ downloaded: Number.NaN, total: 200 }), null);
});

test("byte formatting is localized and readable", () => {
    assert.equal(formatBytes(0, "ru"), "0 Б");
    assert.equal(formatBytes(0, "en"), "0 B");
    assert.equal(formatBytes(512, "ru"), "512 Б");
    assert.equal(formatBytes(1536, "ru"), "1.5 КБ");
    assert.equal(formatBytes(5.5 * 1024 * 1024, "en"), "5.5 MB");
    assert.equal(formatBytes(10 * 1024 * 1024, "ru"), "10 МБ");
});

test("update errors are converted to displayable messages", () => {
    assert.equal(formatUpdateError(new Error("  network offline  ")), "network offline");
    assert.equal(formatUpdateError("signature mismatch"), "signature mismatch");
    assert.equal(formatUpdateError(null), "Unknown update error");
});
