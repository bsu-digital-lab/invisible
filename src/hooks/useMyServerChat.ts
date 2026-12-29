import { useState, useEffect, useRef, useCallback } from 'react';
import { useTheme } from 'next-themes';
import { useLanguage } from '../contexts/LanguageContext';
import { STORAGE_KEYS } from '../lib/constants';
import { MyServerApi } from '../lib/apiClient';
import { createDefaultProfile, loadProfile, saveProfile, type UserProfile } from '../lib/profile';
import { loadMutedContactIds, saveMutedContactIds } from '../lib/contact-preferences';
import { getDisappearingSeconds, getExpiryForTtl, getMessageExpiry } from '../lib/privacy-preferences';
import {
    applyReaction,
    createClientId,
    encodeDeleteMessageAction,
    encodeEditAction,
    encodeMessageEnvelope,
    encodeReactionAction,
    encodeTtlAction,
    extractMessageId,
    getLastMessagePreview,
    getMessagePreview,
    messageMatchesIds,
    parseDeleteMessageAction,
    parseEditAction,
    parseMessageEnvelope,
    parseReactionAction,
    parseTtlAction,
    type MessageDeleteResult,
    type MessageDeleteScope,
    type MessageReaction,
    type MessageReply,
} from '../lib/message-actions';
import { loadHistoryCache, saveHistoryCache } from '../lib/history-cache';
import {
    isAppFocused,
    notifyIncomingMessage,
    requestDesktopNotificationPermission,
    shouldNotifyIncoming,
} from '../lib/notifications';
import { 
    generateKeyPair, 
    exportPublicKeyJwk, 
    importPublicKeyJwk, 
    exportPrivateKeyJwk, 
    importPrivateKeyJwk, 
    encryptMessage, 
    decryptMessage, 
    encryptFile, 
    base64ToArrayBuffer, 
    EncryptedPackage,
    encryptBackup,
    decryptBackup
} from '../lib/crypto';

export interface Contact {
    id: string;
    name: string;
    avatar: string;
    lastMessage: string;
    timestamp: string;
    online: boolean;
    unread?: number;
    action?: string | null;
    profile?: UserProfile;
}

export interface Message {
    id: string;
    /** Stable id shared by both sides when the server does not return one. */
    clientId?: string;
    senderId: string;
    type: 'text' | 'file';
    content?: string;
    replyTo?: MessageReply;
    fileData?: {
        encrypted?: EncryptedPackage;
        metadata: {
            name: string;
            type: string;
            size: number;
            unencrypted?: boolean;
            duration?: number;
            clientId?: string;
            ttlSeconds?: number;
            forwardedFrom?: string;
        };
        file_url?: string;
    };
    localPreviewUrl?: string;
    /** Reactions synced through WebSocket control actions. */
    reactions?: MessageReaction[];
    /** Timestamp of the last successful edit (epoch ms). */
    editedAt?: number;
    /** Original author label for forwarded messages. */
    forwardedFrom?: string;
    /** Local disappearing-message deadline (epoch ms). */
    expiresAt?: number;
    time: string;
    date: string;
}

interface OutgoingTextOptions {
    replyTo?: MessageReply;
    forwardedFrom?: string;
}

interface OutgoingFileInfo {
    name: string;
    type: string;
    size: number;
    duration?: number;
}

interface OutgoingFileOptions {
    replyTo?: MessageReply;
    forwardedFrom?: string;
    localPreviewUrl?: string;
}

const EMPTY_MESSAGES: Message[] = [];

export function useMyServerChat(onSwitchMode: () => void) {
    const { theme, setTheme } = useTheme();
    const { t, toggleLanguage, language } = useLanguage();

    const [myDeviceId, setMyDeviceId] = useState<string | null>(null);
    const [myNickname, setMyNickname] = useState<string>('');
    const [myAvatar, setMyAvatar] = useState<string | null>(null);
    const [myProfile, setMyProfile] = useState<UserProfile>(() => createDefaultProfile('', null));
    const [recipientId, setRecipientId] = useState<string | null>(null);
    const [messagesByContact, setMessagesByContact] = useState<Record<string, Message[]>>({});
    const [unreadAnchors, setUnreadAnchors] = useState<Record<string, string>>({});
    const [keyPair, setKeyPair] = useState<CryptoKeyPair | null>(null);
    const wsRef = useRef<WebSocket | null>(null);
    const [contacts, setContacts] = useState<Contact[]>([]);
    const [isSettingsOpen, setIsSettingsOpen] = useState(false);
    const [contactInput, setContactInput] = useState('');
    const [blockedList, setBlockedList] = useState<string[]>([]);
    const [mutedContactIds, setMutedContactIds] = useState<string[]>([]);
    const [isInitialized, setIsInitialized] = useState(false);
    const [contactActions, setContactActions] = useState<Record<string, string>>({});

    const [isSendingText, setIsSendingText] = useState(false);
    const [isSendingFile, setIsSendingFile] = useState(false);

    const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const recipientIdRef = useRef<string | null>(recipientId);
    const contactsRef = useRef<Contact[]>(contacts);
    const messagesByContactRef = useRef<Record<string, Message[]>>({});
    const historyLoadedRef = useRef(false);
    const pendingTtlRef = useRef<Record<string, number>>({});
    const mutedContactIdsRef = useRef<string[]>([]);

    const messages = recipientId ? messagesByContact[recipientId] || EMPTY_MESSAGES : EMPTY_MESSAGES;
    const unreadAnchorId = recipientId ? unreadAnchors[recipientId] || null : null;

    const replaceMessagesMap = useCallback((next: Record<string, Message[]>) => {
        messagesByContactRef.current = next;
        setMessagesByContact(next);
    }, []);

    const updateContactMessages = useCallback(
        (contactId: string, updater: (previous: Message[]) => Message[]): Message[] => {
            const previousMap = messagesByContactRef.current;
            const previousList = previousMap[contactId] || EMPTY_MESSAGES;
            const nextList = updater(previousList);
            if (nextList === previousList) return previousList;
            const nextMap = { ...previousMap, [contactId]: nextList };
            messagesByContactRef.current = nextMap;
            setMessagesByContact(nextMap);
            setContacts((prev) => prev.map((contact) =>
                contact.id === contactId
                    ? { ...contact, lastMessage: getLastMessagePreview(nextList) }
                    : contact,
            ));
            return nextList;
        },
        [],
    );

    useEffect(() => {
        recipientIdRef.current = recipientId;
    }, [recipientId]);

    useEffect(() => {
        contactsRef.current = contacts;
    }, [contacts]);

    // Persist the decrypted history in an encrypted local cache so full-history
    // search survives switching chats and reloading the app.
    useEffect(() => {
        if (!myDeviceId || !historyLoadedRef.current) return;
        const timer = setTimeout(() => {
            void saveHistoryCache(myDeviceId, messagesByContact);
        }, 600);
        return () => clearTimeout(timer);
    }, [myDeviceId, messagesByContact]);

    // Remove messages whose disappearing timer has elapsed across all chats and
    // refresh affected contact previews.
    useEffect(() => {
        const timer = setInterval(() => {
            const now = Date.now();
            const previous = messagesByContactRef.current;
            let changed = false;
            const next: Record<string, Message[]> = {};
            const previews: Record<string, string> = {};
            for (const [contactId, list] of Object.entries(previous)) {
                if (!list.some((message) => message.expiresAt && message.expiresAt <= now)) {
                    next[contactId] = list;
                    continue;
                }
                const filtered = list.filter((message) => !message.expiresAt || message.expiresAt > now);
                next[contactId] = filtered;
                previews[contactId] = getLastMessagePreview(filtered);
                changed = true;
            }
            if (!changed) return;
            messagesByContactRef.current = next;
            setMessagesByContact(next);
            setContacts((prev) => prev.map((contact) =>
                contact.id in previews ? { ...contact, lastMessage: previews[contact.id] } : contact,
            ));
        }, 1000);
        return () => clearInterval(timer);
    }, []);

    useEffect(() => {
        if (!myDeviceId) {
            mutedContactIdsRef.current = [];
            setMutedContactIds([]);
            return;
        }
        const stored = loadMutedContactIds(myDeviceId);
        mutedContactIdsRef.current = stored;
        setMutedContactIds(stored);
    }, [myDeviceId]);

    useEffect(() => {
        mutedContactIdsRef.current = mutedContactIds;
    }, [mutedContactIds]);

    useEffect(() => {
        const clearActiveUnread = () => {
            const active = recipientIdRef.current;
            if (!active || !isAppFocused()) return;
            setContacts(prev => prev.map((c: Contact) => c.id === active && c.unread ? { ...c, unread: 0 } : c));
        };
        window.addEventListener('focus', clearActiveUnread);
        document.addEventListener('visibilitychange', clearActiveUnread);
        return () => {
            window.removeEventListener('focus', clearActiveUnread);
            document.removeEventListener('visibilitychange', clearActiveUnread);
        };
    }, []);

    useEffect(() => {
        const stored = localStorage.getItem(STORAGE_KEYS.CONTACTS);
        if (stored) {
            const parsed = JSON.parse(stored);
            Promise.all(parsed.map(async (c: Contact) => {
                try {
                    const data = await MyServerApi.getNickname(c.id);
                    return { ...c, name: data.nickname, avatar: data.avatar };
                } catch {
                    return c;
                }
            })).then(updated => setContacts(updated));
        }

        const initFromStorage = async () => {
            const storedDeviceId = localStorage.getItem(STORAGE_KEYS.DEVICE_ID);
            const storedPrivateKey = localStorage.getItem(STORAGE_KEYS.PRIVATE_KEY);
            const storedPublicKey = localStorage.getItem(STORAGE_KEYS.PUBLIC_KEY);

            if (storedDeviceId && storedPrivateKey && storedPublicKey) {
                try {
                    const privateJwk = JSON.parse(storedPrivateKey);
                    const publicJwk = JSON.parse(storedPublicKey);
                    const privateKey = await importPrivateKeyJwk(privateJwk);
                    const publicKey = await importPublicKeyJwk(publicJwk);
                    setKeyPair({ privateKey, publicKey });
                    setMyDeviceId(storedDeviceId);

                    const profile = await MyServerApi.getNickname(storedDeviceId);
                    setMyNickname(profile.nickname);
                    setMyAvatar(profile.avatar);

                    const localProfile = loadProfile(
                        storedDeviceId,
                        createDefaultProfile(profile.nickname, profile.avatar),
                    );
                    const mergedProfile = {
                        ...localProfile,
                        nickname: profile.nickname,
                        avatar: profile.avatar,
                    };
                    setMyProfile(mergedProfile);
                    saveProfile(storedDeviceId, mergedProfile);

                    try {
                        const blockedData = await MyServerApi.getBlocked(storedDeviceId);
                        setBlockedList(blockedData.blocked);
                    } catch (err) { console.error(err); }

                    try {
                        const cachedHistory = await loadHistoryCache(storedDeviceId);
                        historyLoadedRef.current = true;
                        if (cachedHistory && Object.keys(cachedHistory).length > 0) {
                            messagesByContactRef.current = cachedHistory;
                            setMessagesByContact(cachedHistory);
                        }
                    } catch {
                        historyLoadedRef.current = true;
                    }

                    setIsInitialized(true);
                } catch (err) {
                    console.error("Failed to restore keys from storage", err);
                    localStorage.removeItem(STORAGE_KEYS.DEVICE_ID);
                    localStorage.removeItem(STORAGE_KEYS.PRIVATE_KEY);
                    localStorage.removeItem(STORAGE_KEYS.PUBLIC_KEY);
                }
            }
        };
        initFromStorage();
    }, []);

    useEffect(() => {
        if (contacts.length > 0) {
            localStorage.setItem(STORAGE_KEYS.CONTACTS, JSON.stringify(contacts.map(({ id, name, avatar, lastMessage, timestamp, online }) => ({ id, name, avatar, lastMessage, timestamp, online }))));
        }
    }, [contacts]);

    const startRegistration = async () => {
        try {
            const kp = await generateKeyPair();
            setKeyPair(kp);
            const publicJwk = await exportPublicKeyJwk(kp.publicKey);
            const privateJwk = await exportPrivateKeyJwk(kp.privateKey);
            
            const data = await MyServerApi.register(publicJwk);
            pendingTtlRef.current = {};
            historyLoadedRef.current = true;
            replaceMessagesMap({});
            setUnreadAnchors({});
            setMyDeviceId(data.deviceId);
            setMyNickname(data.nickname);
            
            localStorage.setItem(STORAGE_KEYS.DEVICE_ID, data.deviceId);
            localStorage.setItem(STORAGE_KEYS.PRIVATE_KEY, JSON.stringify(privateJwk));
            localStorage.setItem(STORAGE_KEYS.PUBLIC_KEY, JSON.stringify(publicJwk));

            const profile = await MyServerApi.getNickname(data.deviceId);
            setMyAvatar(profile.avatar);

            const localProfile = loadProfile(
                data.deviceId,
                createDefaultProfile(data.nickname, profile.avatar),
            );
            const mergedProfile = {
                ...localProfile,
                nickname: data.nickname,
                avatar: profile.avatar,
            };
            setMyProfile(mergedProfile);
            saveProfile(data.deviceId, mergedProfile);
            try {
                const blockedData = await MyServerApi.getBlocked(data.deviceId);
                setBlockedList(blockedData.blocked);
            } catch (err) { console.error(err); }
            setIsInitialized(true);
        } catch (err) {
            console.error("Registration failed", err);
            alert("Registration failed");
        }
    };

    const sendAction = useCallback((action: string, recipient: string) => {
        if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
            return false;
        }
        try {
            wsRef.current.send(JSON.stringify({
                type: 'action',
                recipientId: recipient,
                action: action
            }));
            return true;
        } catch (error) {
            console.error('Could not send WebSocket action', error);
            return false;
        }
    }, []);

    const removeMessagesForContact = useCallback((contactId: string, ids: string[]) => {
        if (ids.length === 0) return false;
        const keys = new Set(ids);
        const current = messagesByContactRef.current[contactId] || EMPTY_MESSAGES;
        const next = current.filter((message) =>
            !keys.has(message.id) && (!message.clientId || !keys.has(message.clientId)),
        );
        if (next.length === current.length) return false;
        updateContactMessages(contactId, () => next);
        return true;
    }, [updateContactMessages]);

    const removeMessagesFromState = useCallback((ids: string[]) => {
        const active = recipientIdRef.current;
        if (!active) return false;
        return removeMessagesForContact(active, ids);
    }, [removeMessagesForContact]);

    const handleAction = useCallback(async (from: string, action: string) => {
        const deleteIds = parseDeleteMessageAction(action);
        if (deleteIds && deleteIds.length > 0) {
            removeMessagesForContact(from, deleteIds);
            return;
        }

        const reaction = parseReactionAction(action);
        if (reaction) {
            updateContactMessages(from, (list) => {
                let changed = false;
                const next = list.map((message) => {
                    if (!messageMatchesIds(message, reaction.ids)) return message;
                    changed = true;
                    return {
                        ...message,
                        reactions: applyReaction(message.reactions, reaction.emoji, from, reaction.op),
                    };
                });
                return changed ? next : list;
            });
            return;
        }

        const edit = parseEditAction(action);
        if (edit) {
            if (!keyPair) return;
            try {
                const plaintext = await decryptMessage(edit.encrypted, keyPair.privateKey);
                const parsed = parseMessageEnvelope(plaintext);
                const editedAt = Date.now();
                updateContactMessages(from, (list) => {
                    let changed = false;
                    const next = list.map((message) => {
                        if (!messageMatchesIds(message, edit.ids)) return message;
                        changed = true;
                        return { ...message, content: parsed.text, editedAt };
                    });
                    return changed ? next : list;
                });
            } catch (error) {
                console.error("Could not apply message edit", error);
            }
            return;
        }

        const ttl = parseTtlAction(action);
        if (ttl) {
            const expiry = ttl.ttlSeconds > 0 ? Date.now() + ttl.ttlSeconds * 1000 : undefined;
            for (const id of ttl.ids) {
                if (expiry) pendingTtlRef.current[id] = expiry;
                else delete pendingTtlRef.current[id];
            }
            updateContactMessages(from, (list) => {
                let changed = false;
                const next = list.map((message) => {
                    if (!messageMatchesIds(message, ttl.ids)) return message;
                    changed = true;
                    return { ...message, expiresAt: expiry };
                });
                return changed ? next : list;
            });
            return;
        }

        if (contactsRef.current.some(c => c.id === from)) {
            setContactActions(prev => ({ ...prev, [from]: action }));
            setTimeout(() => {
                setContactActions(prev => {
                    if (prev[from] === action) {
                        const newState = { ...prev };
                        delete newState[from];
                        return newState;
                    }
                    return prev;
                });
            }, 3000);
        }
    }, [keyPair, removeMessagesForContact, updateContactMessages]);

    useEffect(() => {
        if (!myDeviceId || !keyPair) return;
        let retryCount = 0;
        let ws: WebSocket | null = null;
        const connect = () => {
            const WS_URL = import.meta.env.VITE_WS_URL || "ws://localhost:5001";
            ws = new WebSocket(`${WS_URL}/ws?deviceId=${myDeviceId}`);
            ws.onopen = () => {
                console.log("WebSocket connected");
                retryCount = 0;
            };
            ws.onmessage = async (event) => {
                try {
                    const data = JSON.parse(event.data);
                    if (data.type === "new_message") {
                        const messageData = await MyServerApi.getMessage(data.messageId);
                        const { encrypted, type, metadata, from } = messageData;
                        const now = new Date();
                        const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
                        const dateStr = now.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
                        const isActive = recipientIdRef.current === from;
                        const focused = isAppFocused();
                        const contact = contactsRef.current.find((c) => c.id === from);
                        const isMuted = mutedContactIdsRef.current.includes(from);

                        const readPendingExpiry = (ids: Array<string | undefined>): number | undefined => {
                            let found: number | undefined;
                            for (const id of ids) {
                                if (!id) continue;
                                const value = pendingTtlRef.current[id];
                                if (typeof value === "number") found = value;
                                delete pendingTtlRef.current[id];
                            }
                            return found;
                        };

                        const appendIncoming = (newMsg: Message, preview: string) => {
                            updateContactMessages(from, (prev) => [...prev, newMsg]);
                            setContacts(prev => prev.map((c: Contact) => c.id === from
                                ? {
                                    ...c,
                                    lastMessage: preview,
                                    timestamp: timeStr,
                                    unread: isActive && focused ? 0 : Math.min(99, (c.unread || 0) + 1),
                                }
                                : c));
                            if (!(isActive && focused)) {
                                setUnreadAnchors(prev => (prev[from] ? prev : { ...prev, [from]: newMsg.id }));
                            }
                            if (!isMuted && shouldNotifyIncoming(isActive)) {
                                notifyIncomingMessage({
                                    title: contact?.name || `User ${from.slice(-4)}`,
                                    body: preview,
                                    icon: contact?.avatar,
                                    tag: from,
                                });
                            }
                        };

                        if (type === "text") {
                            if (!keyPair) return;
                            const plaintext = await decryptMessage(encrypted, keyPair.privateKey);
                            const parsed = parseMessageEnvelope(plaintext);
                            const pendingExpiry = readPendingExpiry([data.messageId]);
                            const expiresAt = pendingExpiry ?? (
                                parsed.hasMetadata
                                    ? getExpiryForTtl(parsed.ttlSeconds ?? 0)
                                    : getMessageExpiry(myDeviceId)
                            );
                            const newMsg: Message = {
                                id: data.messageId,
                                senderId: from,
                                type: "text" as const,
                                content: parsed.text,
                                replyTo: parsed.replyTo,
                                forwardedFrom: parsed.forwardedFrom,
                                expiresAt,
                                time: timeStr,
                                date: dateStr,
                            };
                            appendIncoming(newMsg, parsed.text);
                        } else if (type === "file") {
                            const clientId = typeof metadata?.clientId === "string" ? metadata.clientId : undefined;
                            const normalizedMetadata = metadata || { name: 'unknown', type: 'application/octet-stream', size: 0 };
                            const pendingExpiry = readPendingExpiry([data.messageId, clientId]);
                            const hasExplicitTtl = typeof normalizedMetadata.ttlSeconds === "number" && Number.isFinite(normalizedMetadata.ttlSeconds);
                            const expiresAt = pendingExpiry ?? (
                                hasExplicitTtl
                                    ? getExpiryForTtl(normalizedMetadata.ttlSeconds ?? 0)
                                    : getMessageExpiry(myDeviceId)
                            );
                            const newMsg: Message = {
                                id: data.messageId,
                                clientId,
                                senderId: from,
                                type: "file" as const,
                                forwardedFrom: typeof normalizedMetadata.forwardedFrom === "string" && normalizedMetadata.forwardedFrom.trim()
                                    ? normalizedMetadata.forwardedFrom.trim()
                                    : undefined,
                                fileData: { encrypted, metadata: normalizedMetadata },
                                expiresAt,
                                time: timeStr,
                                date: dateStr,
                            };
                            appendIncoming(newMsg, getMessagePreview(newMsg));
                        }
                    } else if (data.type === "action") {
                        void handleAction(data.from, data.action);
                    }
                } catch (error) {
                    console.error("Could not process WebSocket event", error);
                }
            };
            ws.onclose = () => {
                console.log("WebSocket closed, reconnecting...");
                setTimeout(() => {
                    if (retryCount < 10) connect();
                    retryCount++;
                }, 5000);
            };
            wsRef.current = ws;
        };
        connect();
        return () => ws?.close();
    }, [myDeviceId, keyPair, handleAction, updateContactMessages]);

    const handleTyping = useCallback((_text: string) => {
        if (!recipientId) return;
        if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
        sendAction('typing', recipientId);
        typingTimeoutRef.current = setTimeout(() => {}, 2000);
    }, [recipientId, sendAction]);

    const sendTextTo = useCallback(async (
        targetId: string,
        text: string,
        options?: OutgoingTextOptions,
    ): Promise<Message | null> => {
        const trimmed = text.trim();
        if (!targetId || !trimmed || !keyPair || !myDeviceId) return null;

        const { publicKey: recipientJwk } = await MyServerApi.getPublicKey(targetId);
        const recipientPubKey = await importPublicKeyJwk(recipientJwk);
        const clientId = createClientId();
        const ttlSeconds = getDisappearingSeconds(myDeviceId);
        const outgoingText = encodeMessageEnvelope({
            text: trimmed,
            replyTo: options?.replyTo,
            ttlSeconds,
            forwardedFrom: options?.forwardedFrom,
        });
        const encrypted = await encryptMessage(recipientPubKey, outgoingText);
        const response = await MyServerApi.sendMessage(targetId, encrypted, null, myDeviceId);

        const now = new Date();
        const nowMs = Date.now();
        const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const dateStr = now.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
        const newMsg: Message = {
            id: extractMessageId(response) || clientId,
            clientId,
            senderId: myDeviceId,
            type: "text" as const,
            content: trimmed,
            replyTo: options?.replyTo,
            forwardedFrom: options?.forwardedFrom,
            expiresAt: getExpiryForTtl(ttlSeconds, nowMs),
            time: timeStr,
            date: dateStr,
        };
        updateContactMessages(targetId, (prev) => [...prev, newMsg]);
        setContacts(prev => prev.map((c: Contact) => c.id === targetId
            ? { ...c, lastMessage: trimmed, timestamp: timeStr }
            : c));
        if (recipientIdRef.current === targetId) {
            setUnreadAnchors(prev => {
                if (!(targetId in prev)) return prev;
                const next = { ...prev };
                delete next[targetId];
                return next;
            });
        }
        sendAction(encodeTtlAction({ ids: [newMsg.id, clientId], ttlSeconds }), targetId);
        return newMsg;
    }, [keyPair, myDeviceId, sendAction, updateContactMessages]);

    const sendTextMessage = useCallback(async (text: string, replyTo?: MessageReply) => {
        if (!recipientId || !text.trim() || !keyPair || !myDeviceId || isSendingText) return;
        void requestDesktopNotificationPermission();
        setIsSendingText(true);
        try {
            await sendTextTo(recipientId, text, { replyTo });
        } catch (err) {
            console.error(err);
            alert("Send failed");
        } finally {
            setIsSendingText(false);
        }
    }, [recipientId, keyPair, myDeviceId, isSendingText, sendTextTo]);

    const decryptFileData = useCallback(async (encryptedData: EncryptedPackage): Promise<ArrayBuffer> => {
        if (!keyPair) throw new Error("No key pair");
        if (encryptedData.unencrypted) {
            return typeof encryptedData.ciphertext === "string"
                ? base64ToArrayBuffer(encryptedData.ciphertext)
                : new Uint8Array(encryptedData.ciphertext as unknown as ArrayBuffer).buffer;
        }
        if (!encryptedData.ciphertext || encryptedData.ciphertext.length === 0) {
            throw new Error("Ciphertext is empty");
        }
        const ephemeralPublic = await importPublicKeyJwk(encryptedData.ephemeralPublicKey!);
        const sharedSecret = await window.crypto.subtle.deriveBits(
            { name: "ECDH", public: ephemeralPublic },
            keyPair.privateKey,
            256
        );
        const aesKey = await window.crypto.subtle.importKey(
            "raw", sharedSecret,
            { name: "AES-GCM" },
            false,
            ["decrypt"]
        );
        const iv = new Uint8Array(encryptedData.iv || []);
        const ciphertext = typeof encryptedData.ciphertext === "string" 
            ? base64ToArrayBuffer(encryptedData.ciphertext)
            : new Uint8Array(encryptedData.ciphertext as unknown as ArrayBuffer);
        const decrypted = await window.crypto.subtle.decrypt(
            { name: "AES-GCM", iv },
            aesKey,
            ciphertext
        );
        return decrypted;
    }, [keyPair]);

    const downloadDecryptedFile = useCallback(async (encryptedData: EncryptedPackage, metadata: { name: string, type: string, size: number, unencrypted?: boolean }) => {
        const decryptedBuffer = await decryptFileData(encryptedData);
        const blob = new Blob([decryptedBuffer], { type: metadata.type });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = metadata.name;
        a.click();
        URL.revokeObjectURL(url);
    }, [decryptFileData]);

    const sendFileBufferTo = useCallback(async (
        targetId: string,
        fileBuffer: ArrayBuffer,
        fileInfo: OutgoingFileInfo,
        options?: OutgoingFileOptions,
    ): Promise<Message | null> => {
        if (!targetId || !keyPair || !myDeviceId) return null;

        const { publicKey: recipientJwk } = await MyServerApi.getPublicKey(targetId);
        const recipientPubKey = await importPublicKeyJwk(recipientJwk);
        const encrypted = await encryptFile(recipientPubKey, fileBuffer);
        const clientId = createClientId();
        const ttlSeconds = getDisappearingSeconds(myDeviceId);
        const fileType = fileInfo.type || 'application/octet-stream';
        const metadata = {
            name: fileInfo.name,
            type: fileType,
            size: fileInfo.size,
            duration: fileInfo.duration,
            clientId,
            ttlSeconds,
            forwardedFrom: options?.forwardedFrom,
        };
        const response = await MyServerApi.sendMessage(targetId, encrypted, metadata, myDeviceId);
        const now = new Date();
        const nowMs = Date.now();
        const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        const dateStr = now.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
        const newMsg: Message = {
            id: extractMessageId(response) || clientId,
            clientId,
            senderId: myDeviceId,
            type: "file" as const,
            replyTo: options?.replyTo,
            forwardedFrom: options?.forwardedFrom,
            fileData: { encrypted, metadata },
            localPreviewUrl: options?.localPreviewUrl,
            expiresAt: getExpiryForTtl(ttlSeconds, nowMs),
            time: timeStr,
            date: dateStr,
        };
        updateContactMessages(targetId, (prev) => [...prev, newMsg]);
        setContacts(prev => prev.map((c: Contact) => c.id === targetId
            ? { ...c, lastMessage: getMessagePreview(newMsg), timestamp: timeStr }
            : c));
        if (recipientIdRef.current === targetId) {
            setUnreadAnchors(prev => {
                if (!(targetId in prev)) return prev;
                const next = { ...prev };
                delete next[targetId];
                return next;
            });
        }
        sendAction(encodeTtlAction({ ids: [newMsg.id, clientId], ttlSeconds }), targetId);
        return newMsg;
    }, [keyPair, myDeviceId, sendAction, updateContactMessages]);

    const sendFileMessage = useCallback(async (
        file: File,
        options?: { duration?: number; replyTo?: MessageReply },
    ): Promise<boolean> => {
        if (!recipientId || !keyPair || !myDeviceId || isSendingFile) return false;
        const MAX_SIZE = 10 * 1024 * 1024;
        if (file.size > MAX_SIZE) {
            alert(
                file.type.startsWith('video/')
                    ? 'Видео слишком большое. Максимум 10 МБ. Запишите видео короче.'
                    : 'File too large. Maximum 10 MB.',
            );
            return false;
        }
        void requestDesktopNotificationPermission();
        setIsSendingFile(true);
        sendAction('uploading', recipientId);
        let localPreviewUrl: string | undefined;
        try {
            const type = file.type || 'application/octet-stream';
            const isMedia = type.startsWith('image/') || type.startsWith('audio/') || type.startsWith('video/');
            localPreviewUrl = isMedia ? URL.createObjectURL(file) : undefined;
            const fileBuffer = await file.arrayBuffer();
            const sent = await sendFileBufferTo(
                recipientId,
                fileBuffer,
                { name: file.name, type, size: file.size, duration: options?.duration },
                { replyTo: options?.replyTo, localPreviewUrl },
            );
            if (!sent) {
                if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
                alert("Send failed");
                return false;
            }
            return true;
        } catch (err) {
            console.error(err);
            if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
            alert("Send failed");
            return false;
        } finally {
            setIsSendingFile(false);
        }
    }, [recipientId, keyPair, myDeviceId, isSendingFile, sendAction, sendFileBufferTo]);

    const getForwardableBuffer = useCallback(async (message: Message): Promise<ArrayBuffer | null> => {
        if (!message.fileData) return null;
        if (message.localPreviewUrl) {
            try {
                const response = await fetch(message.localPreviewUrl);
                if (response.ok) {
                    const buffer = await response.arrayBuffer();
                    if (buffer.byteLength > 0) return buffer;
                }
            } catch {
                // Fall back to decrypting the stored package below.
            }
        }
        if (message.fileData.encrypted) {
            try {
                const buffer = await decryptFileData(message.fileData.encrypted);
                if (buffer.byteLength > 0) return buffer;
            } catch (error) {
                console.error("Could not decrypt file for forwarding", error);
            }
        }
        if (message.fileData.file_url) {
            try {
                const response = await fetch(message.fileData.file_url);
                if (response.ok) {
                    const buffer = await response.arrayBuffer();
                    if (buffer.byteLength > 0) return buffer;
                }
            } catch (error) {
                console.error("Could not fetch file for forwarding", error);
            }
        }
        return null;
    }, [decryptFileData]);

    const forwardMessages = useCallback(async (ids: string[], targetContactId: string): Promise<number> => {
        const sourceId = recipientIdRef.current;
        if (!sourceId || !targetContactId || ids.length === 0) return 0;
        const requested = new Set(ids);
        const sourceMessages = (messagesByContactRef.current[sourceId] || EMPTY_MESSAGES)
            .filter((message) => requested.has(message.id));
        if (sourceMessages.length === 0) return 0;

        const sourceContact = contactsRef.current.find((contact) => contact.id === sourceId);
        let forwarded = 0;

        for (const message of sourceMessages) {
            const senderName = message.senderId === myDeviceId
                ? (myNickname || t("you"))
                : (message.senderId === sourceId
                    ? sourceContact?.name
                    : contactsRef.current.find((contact) => contact.id === message.senderId)?.name)
                    || message.senderId;
            const originalAuthor = message.forwardedFrom || senderName;

            try {
                if (message.type === "text") {
                    const sent = await sendTextTo(targetContactId, message.content || "", {
                        forwardedFrom: originalAuthor,
                    });
                    if (sent) forwarded += 1;
                } else if (message.type === "file" && message.fileData?.metadata) {
                    const buffer = await getForwardableBuffer(message);
                    if (!buffer) continue;
                    const metadata = message.fileData.metadata;
                    const mime = metadata.type || "application/octet-stream";
                    const previewUrl = mime.startsWith("image/") || mime.startsWith("audio/") || mime.startsWith("video/")
                        ? URL.createObjectURL(new Blob([buffer], { type: mime }))
                        : undefined;
                    let sent: Message | null = null;
                    try {
                        sent = await sendFileBufferTo(
                            targetContactId,
                            buffer,
                            {
                                name: metadata.name,
                                type: mime,
                                size: metadata.size,
                                duration: metadata.duration,
                            },
                            { forwardedFrom: originalAuthor, localPreviewUrl: previewUrl },
                        );
                    } catch (error) {
                        console.error("Could not forward file", error);
                    }
                    if (!sent && previewUrl) URL.revokeObjectURL(previewUrl);
                    if (sent) forwarded += 1;
                }
            } catch (error) {
                console.error("Could not forward message", error);
            }
        }
        return forwarded;
    }, [getForwardableBuffer, myDeviceId, myNickname, sendFileBufferTo, sendTextTo, t]);

    const toggleReaction = useCallback((messageId: string, emoji: string) => {
        const active = recipientIdRef.current;
        if (!active || !myDeviceId) return;
        const target = (messagesByContactRef.current[active] || EMPTY_MESSAGES)
            .find((message) => message.id === messageId || message.clientId === messageId);
        if (!target) return;

        const alreadyReacted = target.reactions?.some(
            (reaction) => reaction.emoji === emoji && reaction.userIds.includes(myDeviceId),
        );
        const op = alreadyReacted ? "remove" : "add";
        const ids = target.clientId ? [target.id, target.clientId] : [target.id];
        updateContactMessages(active, (prev) => prev.map((message) =>
            messageMatchesIds(message, ids)
                ? { ...message, reactions: applyReaction(message.reactions, emoji, myDeviceId, op) }
                : message,
        ));
        sendAction(encodeReactionAction({ ids, emoji, op }), active);
    }, [myDeviceId, sendAction, updateContactMessages]);

    const editMessage = useCallback(async (messageId: string, newText: string): Promise<boolean> => {
        const active = recipientIdRef.current;
        const trimmed = newText.trim();
        if (!active || !trimmed || !keyPair || !myDeviceId) return false;
        const target = (messagesByContactRef.current[active] || EMPTY_MESSAGES)
            .find((message) => message.id === messageId);
        if (!target || target.senderId !== myDeviceId || target.type !== "text") return false;
        if ((target.content || "") === trimmed) return true;

        try {
            const { publicKey: recipientJwk } = await MyServerApi.getPublicKey(active);
            const recipientPubKey = await importPublicKeyJwk(recipientJwk);
            const encrypted = await encryptMessage(recipientPubKey, encodeMessageEnvelope({ text: trimmed }));
            const ids = target.clientId ? [target.id, target.clientId] : [target.id];
            const editedAt = Date.now();
            updateContactMessages(active, (prev) => prev.map((message) =>
                messageMatchesIds(message, ids)
                    ? { ...message, content: trimmed, editedAt }
                    : message,
            ));
            sendAction(encodeEditAction({ ids, encrypted }), active);
            return true;
        } catch (error) {
            console.error("Could not edit message", error);
            return false;
        }
    }, [keyPair, myDeviceId, sendAction, updateContactMessages]);

    const deleteMessages = useCallback((ids: string[], scope: MessageDeleteScope): MessageDeleteResult => {
        if (!recipientId || ids.length === 0) {
            return { local: false, delivered: false };
        }

        let local = false;
        if (scope !== "contact") {
            local = removeMessagesFromState(ids);
        }

        const delivered = scope === "self"
            ? false
            : sendAction(encodeDeleteMessageAction(ids), recipientId);

        return { local, delivered };
    }, [recipientId, removeMessagesFromState, sendAction]);

    const addContact = async (id: string) => {
        if (!id.trim() || id === myDeviceId) return;
        if (contacts.some((c: Contact) => c.id === id)) {
            recipientIdRef.current = id;
            setRecipientId(id);
            setContactInput('');
            return;
        }
        try {
            const { nickname, avatar } = await MyServerApi.getNickname(id);
            const newContact = { id, name: nickname || `User ${id.slice(-4)}`, avatar: avatar || '', lastMessage: '', timestamp: '', online: false };
            setContacts(prev => [...prev, newContact]);
            recipientIdRef.current = id;
            setRecipientId(id);
            setContactInput('');
        } catch {
            const newContact = { id, name: `User ${id.slice(-4)}`, avatar: '', lastMessage: '', timestamp: '', online: false };
            setContacts(prev => [...prev, newContact]);
            recipientIdRef.current = id;
            setRecipientId(id);
            setContactInput('');
        }
    };

    const removeContactsData = useCallback((ids: Set<string>) => {
        if (ids.size === 0) return;
        const currentMap = messagesByContactRef.current;
        let mapChanged = false;
        const nextMap = { ...currentMap };
        for (const id of ids) {
            if (id in nextMap) {
                delete nextMap[id];
                mapChanged = true;
            }
        }
        if (mapChanged) replaceMessagesMap(nextMap);
        setUnreadAnchors(prev => {
            let changed = false;
            const next = { ...prev };
            for (const id of ids) {
                if (id in next) {
                    delete next[id];
                    changed = true;
                }
            }
            return changed ? next : prev;
        });
    }, [replaceMessagesMap]);

    const deleteContacts = useCallback((contactIds: string[]) => {
        const ids = new Set(contactIds);
        if (ids.size === 0) return;
        setContacts(prev => prev.filter((c: Contact) => !ids.has(c.id)));
        setRecipientId(prev => {
            if (prev && ids.has(prev)) {
                recipientIdRef.current = null;
                return null;
            }
            return prev;
        });
        removeContactsData(ids);
    }, [removeContactsData]);

    const deleteContact = useCallback((contactId: string) => {
        deleteContacts([contactId]);
    }, [deleteContacts]);
    
    const handleSelectContact = useCallback((contactId: string) => {
        const previous = recipientIdRef.current;
        if (previous && previous !== contactId) {
            setUnreadAnchors(prev => {
                if (!(previous in prev)) return prev;
                const next = { ...prev };
                delete next[previous];
                return next;
            });
        }
        recipientIdRef.current = contactId;
        setRecipientId(contactId);
        setContacts(prev => prev.map((c: Contact) => c.id === contactId ? { ...c, unread: 0 } : c));
    }, []);
    
    const updateNickname = async (newNickname: string) => {
        if (!myDeviceId || !newNickname.trim()) return;
        const trimmed = newNickname.trim();
        try {
            await MyServerApi.updateNickname(myDeviceId, trimmed);
            setMyNickname(trimmed);
            setMyProfile(prev => {
                const next = { ...prev, nickname: trimmed };
                saveProfile(myDeviceId, next);
                return next;
            });
        } catch (err) { console.error(err); }
    };
    
    const updateAvatar = async (newAvatar: string) => {
        if (!myDeviceId) return;
        try {
            await MyServerApi.updateAvatar(myDeviceId, newAvatar);
            setMyAvatar(newAvatar);
            setMyProfile(prev => {
                const next = { ...prev, avatar: newAvatar };
                saveProfile(myDeviceId, next);
                return next;
            });
        } catch (err) { console.error(err); }
    };

    const updateProfile = (patch: Partial<Omit<UserProfile, 'nickname' | 'avatar'>>) => {
        if (!myDeviceId) return;
        setMyProfile(prev => {
            const next = { ...prev, ...patch };
            saveProfile(myDeviceId, next);
            return next;
        });
    };
    
    const handleLogout = () => {
        localStorage.clear();
        setMyDeviceId(null);
        setKeyPair(null);
        setContacts([]);
        replaceMessagesMap({});
        setUnreadAnchors({});
        pendingTtlRef.current = {};
        historyLoadedRef.current = false;
        setMyAvatar(null);
        setMyProfile(createDefaultProfile('', null));
        setBlockedList([]);
        mutedContactIdsRef.current = [];
        setMutedContactIds([]);
        recipientIdRef.current = null;
        setRecipientId(null);
        setIsInitialized(false);
        onSwitchMode();
    };
    
    const blockContacts = useCallback(async (contactIds: string[]) => {
        if (!myDeviceId || contactIds.length === 0) return;
        const results = await Promise.allSettled(
            contactIds.map((contactId) => MyServerApi.block(myDeviceId, contactId)),
        );
        const succeeded = contactIds.filter((_, index) => results[index].status === "fulfilled");
        results.forEach((result, index) => {
            if (result.status === "rejected") {
                console.error("Could not block contact", contactIds[index], result.reason);
            }
        });
        if (succeeded.length === 0) return;
        const ids = new Set(succeeded);
        setBlockedList(prev => Array.from(new Set([...prev, ...succeeded])));
        setContacts(prev => prev.filter((c: Contact) => !ids.has(c.id)));
        setRecipientId(prev => {
            if (prev && ids.has(prev)) {
                recipientIdRef.current = null;
                return null;
            }
            return prev;
        });
        removeContactsData(ids);
    }, [myDeviceId, removeContactsData]);

    const blockContact = useCallback(async (contactId: string) => {
        await blockContacts([contactId]);
    }, [blockContacts]);

    const setContactsMuted = useCallback((contactIds: string[], muted: boolean) => {
        const next = new Set(mutedContactIdsRef.current);
        contactIds.forEach((contactId) => {
            if (muted) next.add(contactId);
            else next.delete(contactId);
        });
        const values = [...next];
        mutedContactIdsRef.current = values;
        setMutedContactIds(values);
        if (myDeviceId) saveMutedContactIds(myDeviceId, values);
    }, [myDeviceId]);
    
    const unblockContact = async (contactId: string) => {
        try {
            await MyServerApi.unblock(myDeviceId!, contactId);
            setBlockedList(prev => prev.filter(id => id !== contactId));
        } catch (err) { console.error(err); }
    };

    const currentContact = recipientId ? contacts.find((c: Contact) => c.id === recipientId) || null : null;
    const currentAction = recipientId ? contactActions[recipientId] : null;

    const handleExportKeys = async (password: string) => {
        const storedDeviceId = localStorage.getItem(STORAGE_KEYS.DEVICE_ID);
        const storedPrivateKey = localStorage.getItem(STORAGE_KEYS.PRIVATE_KEY);
        const storedPublicKey = localStorage.getItem(STORAGE_KEYS.PUBLIC_KEY);
        
        if (!storedDeviceId || !storedPrivateKey || !storedPublicKey) {
            alert(t("keysNotFound") || "Keys not found for export.");
            return;
        }
        
        if (!password) {
            alert("Backup cancelled. Password is required.");
            return;
        }
        
        try {
            const backupData = {
                deviceId: storedDeviceId,
                privateKey: JSON.parse(storedPrivateKey),
                publicKey: JSON.parse(storedPublicKey)
            };
            
            const encryptedBackup = await encryptBackup(backupData, password);
            
            const blob = new Blob([JSON.stringify(encryptedBackup, null, 2)], { type: "application/json" });
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = "invisible-keys-backup.json";
            a.click();
            URL.revokeObjectURL(url);
        } catch (err) {
            console.error("Encryption failed", err);
            alert("Failed to encrypt backup.");
        }
    };

    const handleImportKeys = async (file: File, password: string) => {
        try {
            const text = await file.text();
            const encryptedData = JSON.parse(text);
            
            if (!encryptedData.ciphertext || !encryptedData.iv || !encryptedData.salt) {
                throw new Error("Invalid encrypted backup file format.");
            }
            
            if (!password) {
                alert("Import cancelled. Password is required.");
                return;
            }
            
            const decryptedData = await decryptBackup(encryptedData, password) as any;
            
            if (!decryptedData.deviceId || !decryptedData.privateKey || !decryptedData.publicKey) {
                throw new Error("Decrypted data is invalid or missing required keys.");
            }
            
            localStorage.setItem(STORAGE_KEYS.DEVICE_ID, decryptedData.deviceId);
            localStorage.setItem(STORAGE_KEYS.PRIVATE_KEY, JSON.stringify(decryptedData.privateKey));
            localStorage.setItem(STORAGE_KEYS.PUBLIC_KEY, JSON.stringify(decryptedData.publicKey));
            
            alert(t("keysImported") || "Keys imported successfully. Reloading...");
            window.location.reload();
        } catch (err: any) {
            console.error("Failed to import keys", err);
            alert((t("keysImportFailed") || "Failed to import keys: ") + err.message);
        }
    };

    return {
        theme,
        setTheme,
        t,
        toggleLanguage,
        language,
        
        myDeviceId,
        myNickname,
        myAvatar,
        myProfile,
        recipientId,
        messages,
        messagesByContact,
        unreadAnchorId,
        contacts,
        isSettingsOpen,
        setIsSettingsOpen,
        contactInput,
        setContactInput,
        blockedList,
        mutedContactIds,
        isInitialized,
        
        isInputDisabled: !recipientId || isSendingText || isSendingFile,
        
        currentContact,
        currentAction,
        contactActions,
        
        startRegistration,
        sendTextMessage,
        sendFileMessage,
        toggleReaction,
        editMessage,
        forwardMessages,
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
        decryptFileData
    };
}
