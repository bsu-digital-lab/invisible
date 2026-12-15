import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { useLanguage } from "../contexts/LanguageContext";
import type { Contact, Message } from "./useMyServerChat";
import { DEMO_DEVICE_ID, DEMO_MY_PROFILE, DEMO_NICKNAME, demoBlocked, demoContacts, demoMessages } from "../lib/demoData";
import { avatarDataUri } from "../lib/avatar";
import { createDefaultProfile, loadProfile, saveProfile, type UserProfile } from "../lib/profile";
import { loadMutedContactIds, saveMutedContactIds } from "../lib/contact-preferences";
import {
  getLastMessagePreview,
  type MessageDeleteResult,
  type MessageDeleteScope,
  type MessageReply,
} from "../lib/message-actions";
import { base64ToArrayBuffer, arrayBufferToBase64, type EncryptedPackage } from "../lib/crypto";
import {
  isAppFocused,
  notifyIncomingMessage,
  requestDesktopNotificationPermission,
  shouldNotifyIncoming,
} from "../lib/notifications";

function nowTime(): string {
  return new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function pickReply<T>(options: T[]): T {
  return options[Math.floor(Math.random() * options.length)];
}

interface DemoReplyContext {
  text?: string;
  file?: { name: string; type: string };
}

/** Small personality layer so demo contacts actually feel alive. */
function buildDemoReply(contactId: string, context: DemoReplyContext): string {
  if (context.file) {
    const type = context.file.type;
    if (type.startsWith("audio/")) {
      return pickReply([
        "Голосовое дошло! Сейчас послушаю 🎧",
        "Ого, голосовое. Уже включила 🎧",
        "Слышу тебя отлично! Красивый голос ✨",
        "Голосовые — мои любимые. Запиши ещё!",
      ]);
    }
    if (type.startsWith("video/")) {
      return pickReply([
        "Ого, видео! Сейчас посмотрю 🎥",
        "Класс! Видеосообщение — это круто ✨",
        "Уже смотрю. Ты отлично выглядишь!",
        "Видео дошло! Люблю такие сообщения 💜",
      ]);
    }
    if (type.startsWith("image/")) {
      return pickReply([
        "Ого, какая картинка! Сохранила в избранное 🔖",
        "Красиво! Отправь ещё 👀",
        "Это теперь мой новый фон, спасибо ✨",
        "Люблю, когда присылают картинки без слов 💜",
      ]);
    }
    return pickReply([
      `Файл «${context.file.name}» получила, спасибо!`,
      "Файл открылся, всё на месте 📎",
      "Скачала файл. Что с ним сделать?",
    ]);
  }

  const text = (context.text || "").toLowerCase();
  const signature = contactId === "team-invisible";

  if (/https?:\/\//.test(text)) {
    return pickReply([
      "Ссылку вижу, обязательно гляну 👀",
      "Открыла ссылку — интересно!",
      "Сохранила ссылку в избранное 🔖",
    ]);
  }
  if (/привет|здравств|\bhi\b|\bhello\b|\bку\b/.test(text)) {
    return pickReply(["Привет! Рада тебя видеть ✨", "Привет-привет! Как ты?", "Хэй! Ты как раз вовремя 👻"]);
  }
  if (/как дела|как ты|how are you/.test(text)) {
    return pickReply(["Всё отлично, шифруюсь потихоньку 😌", "Хорошо! А у тебя как?", "Лучше всех — в Invisible же ✨"]);
  }
  if (/спасибо|thanks|благодар/.test(text)) {
    return pickReply(["Всегда пожалуйста 💜", "Обращайся!", "Рада помочь ✨"]);
  }
  if (/голос|voice|аудио/.test(text)) {
    return pickReply(["Голосовые — мои любимые 🎧", "Запиши ещё, послушаю!", "Голосом рассказывать удобнее, согласна."]);
  }
  if (/профиль|profile|баннер|аватар/.test(text)) {
    return pickReply([
      "Профиль теперь выглядит как витрина ✨",
      "Баннер с гифкой — это сильно 👀",
      "Мне нравится, как ты собрал профиль!",
    ]);
  }
  if (signature) {
    return pickReply([
      "Команда Invisible на связи. Спасибо за сообщение!",
      "Принято! Передадим разработчикам ✨",
      "Отличная идея — добавили в план релиза.",
    ]);
  }
  if (text.trim().endsWith("?")) {
    return pickReply([
      "Хороший вопрос… давай разберёмся вместе.",
      "Думаю, да! Но давай проверим.",
      "Сейчас гляну и скажу точно ✨",
    ]);
  }
  return pickReply([
    "Интересно! Расскажи подробнее 👀",
    "Поняла тебя ✨",
    "Звучит как план! 💜",
    "А я как раз об этом думала.",
    "Согласна, давай так и сделаем.",
  ]);
}

export function useDemoChat(onSwitchMode: () => void) {
  const { theme, setTheme } = useTheme();
  const { t, toggleLanguage, language } = useLanguage();

  const [myProfile, setMyProfile] = useState<UserProfile>(() =>
    loadProfile(DEMO_DEVICE_ID, DEMO_MY_PROFILE),
  );
  const [myNickname, setMyNickname] = useState(() => myProfile.nickname || DEMO_NICKNAME);
  const [myAvatar, setMyAvatar] = useState<string | null>(() => myProfile.avatar);
  const [recipientId, setRecipientId] = useState<string | null>(demoContacts[0]?.id ?? null);
  const [contacts, setContacts] = useState<Contact[]>(demoContacts);
  const [messagesMap, setMessagesMap] = useState<Record<string, Message[]>>(demoMessages);
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [contactInput, setContactInput] = useState("");
  const [blockedList, setBlockedList] = useState<string[]>(demoBlocked);
  const [mutedContactIds, setMutedContactIds] = useState<string[]>(() =>
    loadMutedContactIds(DEMO_DEVICE_ID),
  );
  const [contactActions, setContactActions] = useState<Record<string, string>>({});
  const [isSending, setIsSending] = useState(false);

  const recipientIdRef = useRef<string | null>(recipientId);
  const contactsRef = useRef<Contact[]>(contacts);
  const mutedContactIdsRef = useRef<string[]>(mutedContactIds);
  const replyTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});

  useEffect(() => {
    recipientIdRef.current = recipientId;
  }, [recipientId]);

  useEffect(() => {
    contactsRef.current = contacts;
  }, [contacts]);

  useEffect(() => {
    mutedContactIdsRef.current = mutedContactIds;
  }, [mutedContactIds]);

  // The chat that is already open on start is not "unread" — otherwise the
  // demo opens with a badge and a (2) title for a conversation you can see.
  useEffect(() => {
    const active = recipientIdRef.current;
    if (!active) return;
    setContacts((prev) =>
      prev.map((contact) =>
        contact.id === active && contact.unread ? { ...contact, unread: 0 } : contact,
      ),
    );
  }, []);

  useEffect(() => {
    const timers = replyTimers.current;
    return () => {
      Object.values(timers).forEach((timer) => clearTimeout(timer));
    };
  }, []);

  // If the reply arrived while the window was unfocused, the badge should
  // disappear as soon as the user comes back to the open conversation.
  useEffect(() => {
    const clearActiveUnread = () => {
      const active = recipientIdRef.current;
      if (!active || !isAppFocused()) return;
      setContacts((prev) =>
        prev.map((contact) =>
          contact.id === active && contact.unread ? { ...contact, unread: 0 } : contact,
        ),
      );
    };
    window.addEventListener("focus", clearActiveUnread);
    document.addEventListener("visibilitychange", clearActiveUnread);
    return () => {
      window.removeEventListener("focus", clearActiveUnread);
      document.removeEventListener("visibilitychange", clearActiveUnread);
    };
  }, []);

  const appendMessage = useCallback((contactId: string, message: Message, preview: string) => {
    setMessagesMap((prev) => ({
      ...prev,
      [contactId]: [...(prev[contactId] || []), message],
    }));
    setContacts((prev) =>
      prev.map((contact) =>
        contact.id === contactId
          ? {
              ...contact,
              lastMessage: preview,
              timestamp: message.time,
              unread: 0,
            }
          : contact,
      ),
    );
  }, []);

  const appendIncomingMessage = useCallback(
    (contactId: string, message: Message, preview: string) => {
      const isActive = recipientIdRef.current === contactId;
      const focused = isAppFocused();
      setMessagesMap((prev) => ({
        ...prev,
        [contactId]: [...(prev[contactId] || []), message],
      }));
      setContacts((prev) =>
        prev.map((contact) =>
          contact.id === contactId
            ? {
                ...contact,
                lastMessage: preview,
                timestamp: message.time,
                unread: isActive && focused ? 0 : Math.min(99, (contact.unread || 0) + 1),
              }
            : contact,
        ),
      );
    },
    [],
  );

  const scheduleDemoReply = useCallback(
    (contactId: string, context: DemoReplyContext) => {
      const pending = replyTimers.current[contactId];
      if (pending) clearTimeout(pending);
      setContactActions((prev) => {
        if (!(contactId in prev)) return prev;
        const next = { ...prev };
        delete next[contactId];
        return next;
      });

      const replyDelay = 900 + Math.random() * 1100;
      replyTimers.current[contactId] = setTimeout(() => {
        if (!contactsRef.current.some((contact) => contact.id === contactId)) {
          delete replyTimers.current[contactId];
          return;
        }

        setContactActions((prev) => ({ ...prev, [contactId]: "typing" }));
        const typingDelay = 900 + Math.random() * 900;
        replyTimers.current[contactId] = setTimeout(() => {
          setContactActions((prev) => {
            const next = { ...prev };
            delete next[contactId];
            return next;
          });

          const contact = contactsRef.current.find((item) => item.id === contactId);
          if (!contact) {
            delete replyTimers.current[contactId];
            return;
          }

          const replyText = buildDemoReply(contactId, context);
          const reply: Message = {
            id: `demo-reply-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            senderId: contactId,
            type: "text",
            content: replyText,
            time: nowTime(),
            date: "Сегодня",
          };
          appendIncomingMessage(contactId, reply, replyText);

          if (
            !mutedContactIdsRef.current.includes(contactId) &&
            shouldNotifyIncoming(recipientIdRef.current === contactId)
          ) {
            notifyIncomingMessage({
              title: contact.name,
              body: replyText,
              icon: contact.avatar,
              tag: contactId,
            });
          }

          delete replyTimers.current[contactId];
        }, typingDelay);
      }, replyDelay);
    },
    [appendIncomingMessage],
  );

  const sendTextMessage = useCallback(
    async (text: string, replyTo?: MessageReply) => {
      if (!recipientId || !text.trim() || isSending) return;
      void requestDesktopNotificationPermission();
      const targetId = recipientId;
      const trimmed = text.trim();
      setIsSending(true);
      try {
        await new Promise((resolve) => setTimeout(resolve, 180));
        const message: Message = {
          id: `demo-${Date.now()}`,
          senderId: DEMO_DEVICE_ID,
          type: "text",
          content: trimmed,
          replyTo,
          time: nowTime(),
          date: "Сегодня",
        };
        appendMessage(targetId, message, trimmed);
        scheduleDemoReply(targetId, { text: trimmed });
      } finally {
        setIsSending(false);
      }
    },
    [appendMessage, isSending, recipientId, scheduleDemoReply],
  );

  const sendFileMessage = useCallback(
    async (file: File, options?: { duration?: number; replyTo?: MessageReply }): Promise<boolean> => {
      if (!recipientId || isSending) return false;
      void requestDesktopNotificationPermission();
      const targetId = recipientId;
      setIsSending(true);
      try {
        await new Promise((resolve) => setTimeout(resolve, 220));
        const isAudio = file.type.startsWith("audio/");
        const isVideo = file.type.startsWith("video/");
        const isMedia = isAudio || isVideo;
        const encrypted: EncryptedPackage = isMedia
          ? {
              ephemeralPublicKey: {},
              iv: [],
              ciphertext: arrayBufferToBase64(await file.arrayBuffer()),
              unencrypted: true,
            }
          : {
              ephemeralPublicKey: {},
              iv: [],
              ciphertext: "",
              unencrypted: true,
            };
        const localPreviewUrl =
          file.type.startsWith("image/") || isMedia
            ? URL.createObjectURL(file)
            : undefined;
        const message: Message = {
          id: `demo-file-${Date.now()}`,
          senderId: DEMO_DEVICE_ID,
          type: "file",
          replyTo: options?.replyTo,
          fileData: {
            encrypted,
            metadata: {
              name: file.name,
              type: file.type || "application/octet-stream",
              size: file.size,
              unencrypted: isMedia,
              duration: options?.duration,
            },
          },
          localPreviewUrl,
          time: nowTime(),
          date: "Сегодня",
        };
        appendMessage(
          targetId,
          message,
          isAudio
            ? "🎤 Голосовое сообщение"
            : isVideo
              ? "🎥 Видеосообщение"
              : `📎 ${file.name}`,
        );
        scheduleDemoReply(targetId, {
          file: { name: file.name, type: file.type || "application/octet-stream" },
        });
        return true;
      } finally {
        setIsSending(false);
      }
    },
    [appendMessage, isSending, recipientId, scheduleDemoReply],
  );

  // Typing is intentionally a no-op here: the old implementation marked the
  // *contact* as "typing" whenever the user typed, which looked like the demo
  // contact was writing at the same time as you.
  const handleTyping = useCallback((_text: string) => {}, []);

  const deleteMessages = useCallback(
    (ids: string[], scope: MessageDeleteScope): MessageDeleteResult => {
      if (!recipientId || ids.length === 0) {
        return { local: false, delivered: false };
      }

      if (scope !== "contact") {
        const current = messagesMap[recipientId] || [];
        const keys = new Set(ids);
        const next = current.filter((message) => !keys.has(message.id));
        setMessagesMap((prev) => ({ ...prev, [recipientId]: next }));
        setContacts((prev) =>
          prev.map((contact) =>
            contact.id === recipientId
              ? { ...contact, lastMessage: getLastMessagePreview(next) }
              : contact,
          ),
        );
      }

      // Demo contacts have no real device, so the remote step is simulated.
      return { local: scope !== "contact", delivered: scope !== "self" };
    },
    [messagesMap, recipientId],
  );

  const addContact = useCallback(
    async (id: string) => {
      const trimmed = id.trim();
      if (!trimmed || trimmed === DEMO_DEVICE_ID) return;
      if (contacts.some((contact) => contact.id === trimmed)) {
        setRecipientId(trimmed);
        setContactInput("");
        return;
      }

      const name = `Гость ${trimmed.slice(-4)}`;
      const avatar = avatarDataUri(name);
      const contact: Contact = {
        id: trimmed,
        name,
        avatar,
        lastMessage: "Новый контакт",
        timestamp: "сейчас",
        online: true,
        profile: createDefaultProfile(name, avatar, {
          bio: "Новый собеседник в Invisible.",
          statusEmoji: "✨",
          statusText: "только что добавился",
          banner: "ice",
          profileEffect: "none",
          avatarDecoration: "frost",
          badges: ["early"],
        }),
      };
      setContacts((prev) => [...prev, contact]);
      setRecipientId(trimmed);
      setContactInput("");
    },
    [contacts],
  );

  const deleteContacts = useCallback((contactIds: string[]) => {
    const ids = new Set(contactIds);
    setContacts((prev) => prev.filter((contact) => !ids.has(contact.id)));
    setRecipientId((prev) => (prev && ids.has(prev) ? null : prev));
  }, []);

  const deleteContact = useCallback(
    (contactId: string) => deleteContacts([contactId]),
    [deleteContacts],
  );

  const handleSelectContact = useCallback((contactId: string) => {
    setRecipientId(contactId);
    setContacts((prev) =>
      prev.map((contact) =>
        contact.id === contactId ? { ...contact, unread: 0 } : contact,
      ),
    );
  }, []);

  const updateNickname = useCallback(async (newNickname: string) => {
    const trimmed = newNickname.trim();
    if (!trimmed) return;
    setMyNickname(trimmed);
    setMyProfile((prev) => {
      const next = { ...prev, nickname: trimmed };
      saveProfile(DEMO_DEVICE_ID, next);
      return next;
    });
  }, []);

  const updateAvatar = useCallback(async (newAvatar: string) => {
    setMyAvatar(newAvatar);
    setMyProfile((prev) => {
      const next = { ...prev, avatar: newAvatar };
      saveProfile(DEMO_DEVICE_ID, next);
      return next;
    });
  }, []);

  const updateProfile = useCallback(
    (patch: Partial<Omit<UserProfile, "nickname" | "avatar">>) => {
      setMyProfile((prev) => {
        const next = { ...prev, ...patch };
        saveProfile(DEMO_DEVICE_ID, next);
        return next;
      });
    },
    [],
  );

  const handleLogout = useCallback(() => {
    onSwitchMode();
  }, [onSwitchMode]);

  const blockContacts = useCallback(async (contactIds: string[]) => {
    const ids = new Set(contactIds);
    setBlockedList((prev) => Array.from(new Set([...prev, ...contactIds])));
    setContacts((prev) => prev.filter((contact) => !ids.has(contact.id)));
    setRecipientId((prev) => (prev && ids.has(prev) ? null : prev));
  }, []);

  const blockContact = useCallback(
    async (contactId: string) => {
      await blockContacts([contactId]);
    },
    [blockContacts],
  );

  const unblockContact = useCallback(async (contactId: string) => {
    setBlockedList((prev) => prev.filter((id) => id !== contactId));
  }, []);

  const setContactsMuted = useCallback((contactIds: string[], muted: boolean) => {
    const next = new Set(mutedContactIdsRef.current);
    contactIds.forEach((id) => {
      if (muted) next.add(id);
      else next.delete(id);
    });
    const values = [...next];
    mutedContactIdsRef.current = values;
    setMutedContactIds(values);
    saveMutedContactIds(DEMO_DEVICE_ID, values);
  }, []);

  const handleExportKeys = useCallback(async (_password: string) => {
    alert("Это демо-режим: настоящие ключи здесь не создаются.");
  }, []);

  const handleImportKeys = useCallback(async (_file: File, _password: string) => {
    alert("Это демо-режим: импорт ключей отключён.");
  }, []);

  const downloadDecryptedFile = useCallback(
    async (encryptedData: EncryptedPackage, metadata: { name: string; type: string }) => {
      if (encryptedData.unencrypted && typeof encryptedData.ciphertext === "string" && encryptedData.ciphertext) {
        const blob = new Blob([base64ToArrayBuffer(encryptedData.ciphertext)], {
          type: metadata.type,
        });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement("a");
        anchor.href = url;
        anchor.download = metadata.name;
        anchor.click();
        URL.revokeObjectURL(url);
        return;
      }
      alert("В демо-режиме файл уже находится на устройстве.");
    },
    [],
  );

  const decryptFileData = useCallback(async (encryptedData: EncryptedPackage): Promise<ArrayBuffer> => {
    if (encryptedData.unencrypted && typeof encryptedData.ciphertext === "string") {
      return base64ToArrayBuffer(encryptedData.ciphertext);
    }
    return new ArrayBuffer(0);
  }, []);

  const messages = recipientId ? messagesMap[recipientId] || [] : [];
  const currentContact = useMemo(
    () => (recipientId ? contacts.find((contact) => contact.id === recipientId) || null : null),
    [contacts, recipientId],
  );
  const currentAction = recipientId ? contactActions[recipientId] : null;
  const isInitialized = true;
  const isInputDisabled = !recipientId || isSending;

  return {
    theme,
    setTheme,
    t,
    toggleLanguage,
    language,

    myDeviceId: DEMO_DEVICE_ID,
    myNickname,
    myAvatar,
    myProfile,
    recipientId,
    messages,
    contacts,
    isSettingsOpen,
    setIsSettingsOpen,
    contactInput,
    setContactInput,
    blockedList,
    mutedContactIds,
    isInitialized,
    isInputDisabled,

    currentContact,
    currentAction,
    contactActions,

    startRegistration: async () => {},
    sendTextMessage,
    sendFileMessage,
    deleteMessages,
    handleTyping,
    addContact,
    deleteContact,
    deleteContacts,
    handleSelectContact,
    updateNickname,
    updateAvatar,
    updateProfile,
    handleLogout,
    blockContact,
    blockContacts,
    unblockContact,
    setContactsMuted,
    handleExportKeys,
    handleImportKeys,
    downloadDecryptedFile,
    decryptFileData,
  };
}
