import test from "node:test";
import assert from "node:assert/strict";
import {
  applyReaction,
  createReplySnapshot,
  encodeDeleteMessageAction,
  encodeEditAction,
  encodeMessageEnvelope,
  encodeReactionAction,
  encodeTtlAction,
  extractMessageId,
  formatReplyText,
  getLastMessagePreview,
  getMessagePreview,
  messageMatchesIds,
  parseDeleteMessageAction,
  parseEditAction,
  parseMessageEnvelope,
  parseReactionAction,
  parseReplyText,
  parseTtlAction,
} from "../src/lib/message-actions.ts";

test("metadata envelope round-trips text, reply, forwarded label and explicit TTL 0", () => {
  const reply = {
    id: "m1",
    senderId: "contact-1",
    senderName: "Alice",
    preview: "Original message",
    kind: "text" as const,
  };
  const encoded = encodeMessageEnvelope({
    text: "Forwarded text",
    replyTo: reply,
    ttlSeconds: 0,
    forwardedFrom: "  Bob  ",
  });
  assert.ok(encoded.startsWith("\u2063invisible:v1:"));

  const parsed = parseMessageEnvelope(encoded);
  assert.equal(parsed.hasMetadata, true);
  assert.equal(parsed.text, "Forwarded text");
  assert.equal(parsed.ttlSeconds, 0);
  assert.equal(parsed.forwardedFrom, "Bob");
  assert.equal(parsed.replyTo?.id, "m1");
  assert.equal(parsed.replyTo?.senderName, "Alice");
  assert.equal(parsed.replyTo?.preview, "Original message");
  assert.equal(parsed.replyTo?.kind, "text");
});

test("metadata envelope keeps undefined TTL distinct from explicit zero", () => {
  const parsed = parseMessageEnvelope(encodeMessageEnvelope({ text: "No timer field" }));
  assert.equal(parsed.hasMetadata, true);
  assert.equal(parsed.ttlSeconds, undefined);

  const parsedZero = parseMessageEnvelope(
    encodeMessageEnvelope({ text: "Timer disabled", ttlSeconds: 0 }),
  );
  assert.equal(parsedZero.ttlSeconds, 0);
});

test("legacy reply payload still parses with hasMetadata false", () => {
  const legacy = formatReplyText(
    {
      id: "",
      senderId: "",
      senderName: "Alice",
      preview: "Old  message",
      kind: "text",
    },
    "Answer",
  );
  const direct = parseReplyText(legacy);
  assert.equal(direct.text, "Answer");
  assert.equal(direct.replyTo?.senderName, "Alice");
  assert.equal(direct.replyTo?.preview, "Old message");

  const parsed = parseMessageEnvelope(legacy);
  assert.equal(parsed.hasMetadata, false);
  assert.equal(parsed.text, "Answer");
  assert.equal(parsed.replyTo?.senderName, "Alice");
});

test("malformed envelopes fall back to plain text", () => {
  const parsed = parseMessageEnvelope("\u2063invisible:v1:{not-json");
  assert.equal(parsed.hasMetadata, false);
  assert.equal(parsed.text, "\u2063invisible:v1:{not-json");
});

test("reaction operations add, deduplicate, toggle and clean up empty reactions", () => {
  const initial = applyReaction(undefined, "👍", "user-1", "add");
  assert.deepEqual(initial, [{ emoji: "👍", userIds: ["user-1"] }]);

  const duplicate = applyReaction(initial, "👍", "user-1", "add");
  assert.deepEqual(duplicate, [{ emoji: "👍", userIds: ["user-1"] }]);

  const both = applyReaction(duplicate, "👍", "user-2", "add");
  assert.deepEqual(both, [{ emoji: "👍", userIds: ["user-1", "user-2"] }]);

  const removed = applyReaction(both, "👍", "user-1", "remove");
  assert.deepEqual(removed, [{ emoji: "👍", userIds: ["user-2"] }]);

  const empty = applyReaction(removed, "👍", "user-2", "remove");
  assert.deepEqual(empty, []);

  assert.deepEqual(applyReaction(initial, "  ", "user-1", "add"), initial);
});

test("control actions encode and parse delete, reaction, edit and TTL packages", () => {
  const deleteAction = encodeDeleteMessageAction(["a", "b", "a", ""]);
  assert.deepEqual(parseDeleteMessageAction(deleteAction), ["a", "b"]);

  const reactionAction = encodeReactionAction({
    ids: ["a", "b"],
    emoji: "🔥",
    op: "add",
  });
  assert.deepEqual(parseReactionAction(reactionAction), {
    ids: ["a", "b"],
    emoji: "🔥",
    op: "add",
  });

  const encrypted = {
    ephemeralPublicKey: { kty: "EC", crv: "P-256" },
    iv: [1, 2, 3],
    ciphertext: "ciphertext",
  };
  const editAction = encodeEditAction({ ids: ["a"], encrypted });
  assert.deepEqual(parseEditAction(editAction), { ids: ["a"], encrypted });

  const ttlAction = encodeTtlAction({ ids: ["a", "b"], ttlSeconds: 0 });
  assert.deepEqual(parseTtlAction(ttlAction), { ids: ["a", "b"], ttlSeconds: 0 });
  assert.deepEqual(parseTtlAction(encodeTtlAction({ ids: ["a"], ttlSeconds: 30.9 })), {
    ids: ["a"],
    ttlSeconds: 30,
  });

  assert.equal(parseDeleteMessageAction("typing"), null);
  assert.equal(parseReactionAction("invisible:reaction:%broken"), null);
  assert.equal(parseReactionAction(encodeReactionAction({ ids: [], emoji: "👍", op: "add" })), null);
  assert.equal(parseEditAction("invisible:edit:%broken"), null);
  assert.equal(parseEditAction(encodeEditAction({ ids: ["a"], encrypted: {} as never })), null);
  assert.equal(parseTtlAction(encodeTtlAction({ ids: [], ttlSeconds: 10 })), null);
});

test("message id helpers match both server ids and optimistic client ids", () => {
  const message = { id: "server-1", clientId: "msg-local-1" };
  assert.equal(messageMatchesIds(message, ["server-1"]), true);
  assert.equal(messageMatchesIds(message, ["msg-local-1"]), true);
  assert.equal(messageMatchesIds(message, ["other"]), false);
  assert.equal(extractMessageId({ message: { id: "nested-id" } }), "nested-id");
  assert.equal(extractMessageId({ message_id: "snake-id" }), "snake-id");
  assert.equal(extractMessageId({ nope: true }), undefined);
});

test("preview and reply snapshots cover text and file messages", () => {
  const fileMessage = {
    id: "f1",
    senderId: "u1",
    type: "file" as const,
    fileData: {
      metadata: { name: "song.mp3", type: "audio/mpeg" },
    },
  };
  assert.equal(getMessagePreview(fileMessage), "🎤 Голосовое сообщение");
  assert.equal(
    getLastMessagePreview([
      { type: "text", content: "First" },
      { type: "text", content: "Second" },
    ]),
    "Second",
  );
  const snapshot = createReplySnapshot(
    { id: "m1", senderId: "u1", type: "text", content: "A long message" },
    "  Alice  ",
  );
  assert.deepEqual(snapshot, {
    id: "m1",
    senderId: "u1",
    senderName: "Alice",
    preview: "A long message",
    kind: "text",
  });
});
