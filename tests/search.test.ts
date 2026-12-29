import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_SEARCH_LIMIT,
  messageMatchesQuery,
  normalizeSearchQuery,
  searchMessagesInHistory,
} from "../src/lib/chat-search.ts";

const contacts = [
  { id: "c1", name: "Alice", avatar: "", lastMessage: "", timestamp: "", online: false },
  { id: "c2", name: "Bob", avatar: "", lastMessage: "", timestamp: "", online: false },
];

const messagesByContact = {
  c1: [
    {
      id: "1",
      senderId: "c1",
      type: "text" as const,
      content: "Hello from the first chat",
      time: "10:00",
      date: "Today",
    },
    {
      id: "2",
      senderId: "c1",
      type: "file" as const,
      fileData: {
        metadata: { name: "Quarterly Report.pdf", type: "application/pdf", size: 42 },
      },
      time: "10:01",
      date: "Today",
    },
  ],
  c2: [
    {
      id: "3",
      senderId: "me",
      type: "text" as const,
      content: "A greeting for another chat",
      forwardedFrom: "Bob Forwarder",
      time: "11:00",
      date: "Today",
    },
    {
      id: "4",
      senderId: "c2",
      type: "text" as const,
      content: "Nothing relevant here",
      time: "11:01",
      date: "Today",
    },
  ],
  deleted: [
    {
      id: "5",
      senderId: "deleted",
      type: "text" as const,
      content: "Hello secret history",
      time: "12:00",
      date: "Today",
    },
  ],
};

test("search normalizes queries and requires non-empty matches", () => {
  assert.equal(normalizeSearchQuery("  HeLLo  "), "hello");
  assert.equal(messageMatchesQuery(messagesByContact.c1[0], "  "), false);
  assert.equal(messageMatchesQuery(messagesByContact.c1[0], "HELLO"), true);
  assert.equal(messageMatchesQuery(messagesByContact.c1[0], "missing"), false);
});

test("full-history search spans all known conversations and skips removed contacts", () => {
  const results = searchMessagesInHistory(contacts, messagesByContact, "hello");
  assert.deepEqual(
    results.map((result) => [result.contact.id, result.message.id]),
    [["c1", "1"]],
  );

  const greeting = searchMessagesInHistory(contacts, messagesByContact, "GREETING");
  assert.deepEqual(
    greeting.map((result) => [result.contact.id, result.message.id]),
    [["c2", "3"]],
  );
  assert.equal(greeting[0].preview, "A greeting for another chat");
});

test("search matches file names, previews and forwarded author labels", () => {
  const fileResults = searchMessagesInHistory(contacts, messagesByContact, "report.pdf");
  assert.equal(fileResults.length, 1);
  assert.equal(fileResults[0].contact.id, "c1");
  assert.equal(fileResults[0].message.id, "2");

  const forwardedResults = searchMessagesInHistory(contacts, messagesByContact, "forwarder");
  assert.equal(forwardedResults.length, 1);
  assert.equal(forwardedResults[0].message.id, "3");
});

test("search applies result limits and returns nothing for empty queries", () => {
  const allGreetingMessages = messagesByContact.c2.map((message) => message);
  const duplicated = {
    c1: [
      ...messagesByContact.c1,
      ...allGreetingMessages.map((message) => ({ ...message, id: `dup-${message.id}` })),
    ],
  };
  const limited = searchMessagesInHistory(contacts, duplicated, "chat", 2);
  assert.equal(limited.length, 2);
  assert.equal(searchMessagesInHistory(contacts, messagesByContact, "chat", 0).length, 0);
  assert.equal(searchMessagesInHistory(contacts, messagesByContact, "   ").length, 0);
  assert.ok(DEFAULT_SEARCH_LIMIT >= 40);
  const all = searchMessagesInHistory(
    contacts,
    {
      ...messagesByContact,
      c1: Array.from({ length: DEFAULT_SEARCH_LIMIT + 20 }, (_, index) => ({
        id: `many-${index}`,
        senderId: "c1",
        type: "text" as const,
        content: `bulk message ${index}`,
        time: "10:00",
        date: "Today",
      })),
    },
    "bulk",
  );
  assert.equal(all.length, DEFAULT_SEARCH_LIMIT);
});
