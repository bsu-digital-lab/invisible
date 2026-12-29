import test from "node:test";
import assert from "node:assert/strict";
import {
  collectGalleryItems,
  extractLinks,
  filterGalleryItems,
  getFileCategory,
  getGalleryCounts,
  getLinkHostname,
} from "../src/lib/chat-media.ts";
import {
  loadDrafts,
  loadPinnedMessages,
  saveDrafts,
  savePinnedMessages,
  updatePinnedIds,
} from "../src/lib/chat-store.ts";

const storage = new Map<string, string>();
Object.defineProperty(globalThis, "localStorage", {
  value: {
    getItem: (key: string) => (storage.has(key) ? storage.get(key)! : null),
    setItem: (key: string, value: string) => {
      storage.set(key, String(value));
    },
    removeItem: (key: string) => {
      storage.delete(key);
    },
    clear: () => storage.clear(),
  },
  configurable: true,
  writable: true,
});

test("drafts are scoped by owner and blank values are removed", () => {
  storage.clear();
  saveDrafts("owner-a", { c1: "hello", c2: "   ", c3: "" });
  assert.deepEqual(loadDrafts("owner-a"), { c1: "hello", c2: "   " });
  assert.deepEqual(loadDrafts("owner-b"), {});

  saveDrafts("owner-a", { c1: "", c2: "updated" });
  assert.deepEqual(loadDrafts("owner-a"), { c2: "updated" });
});

test("pinned message ids are deduplicated, toggled and persisted per owner", () => {
  storage.clear();
  let pins = updatePinnedIds({}, "c1", ["m1", "m2", "m1"], true);
  assert.deepEqual(pins, { c1: ["m1", "m2"] });

  pins = updatePinnedIds(pins, "c2", ["m3"], true);
  pins = updatePinnedIds(pins, "c1", ["m1"], false);
  assert.deepEqual(pins, { c1: ["m2"], c2: ["m3"] });

  savePinnedMessages("owner-a", pins);
  assert.deepEqual(loadPinnedMessages("owner-a"), { c1: ["m2"], c2: ["m3"] });
  assert.deepEqual(loadPinnedMessages("owner-b"), {});

  const removed = updatePinnedIds(pins, "c2", ["m3"], false);
  assert.deepEqual(removed, { c1: ["m2"] });
});

test("gallery categorizes files, extracts unique links and returns newest items first", () => {
  assert.equal(getFileCategory("image/png", "photo.png"), "image");
  assert.equal(getFileCategory("", "clip.MP4"), "video");
  assert.equal(getFileCategory("", "voice.ogg"), "audio");
  assert.equal(getFileCategory("application/pdf", "doc.pdf"), "file");
  assert.equal(getFileCategory("application/octet-stream", "archive.zip"), "file");

  assert.deepEqual(
    extractLinks("See https://example.com/a, and http://test.dev/b). Also https://example.com/a"),
    ["https://example.com/a", "http://test.dev/b"],
  );
  assert.equal(getLinkHostname("https://www.example.com/path"), "example.com");
  assert.equal(getLinkHostname("not a url"), "not a url");

  const messages = [
    {
      id: "t1",
      senderId: "u1",
      type: "text" as const,
      content: "First https://first.example/x",
      time: "10:00",
      date: "Today",
    },
    {
      id: "f1",
      senderId: "u1",
      type: "file" as const,
      fileData: {
        metadata: { name: "photo.jpg", type: "image/jpeg", size: 100 },
      },
      time: "10:01",
      date: "Today",
    },
    {
      id: "f2",
      senderId: "u1",
      type: "file" as const,
      fileData: {
        metadata: { name: "voice.ogg", type: "audio/ogg", size: 200, duration: 4 },
      },
      time: "10:02",
      date: "Today",
    },
    {
      id: "t2",
      senderId: "u1",
      type: "text" as const,
      content: "Latest https://latest.example/y",
      time: "10:03",
      date: "Today",
    },
  ];

  const items = collectGalleryItems(messages);
  assert.deepEqual(
    items.map((item) => (item.kind === "link" ? item.url : item.name)),
    ["https://latest.example/y", "voice.ogg", "photo.jpg", "https://first.example/x"],
  );

  const counts = getGalleryCounts(items);
  assert.deepEqual(counts, { all: 4, image: 1, video: 0, audio: 1, file: 0, link: 2 });
  assert.equal(filterGalleryItems(items, "all").length, 4);
  assert.equal(filterGalleryItems(items, "link").length, 2);
  assert.equal(filterGalleryItems(items, "video").length, 0);
});
