import { useState, useEffect, useRef, useCallback } from 'react';
import { useTheme } from 'next-themes';
import { useLanguage } from '../contexts/LanguageContext';
import { STORAGE_KEYS } from '../lib/constants';
import { MyServerApi } from '../lib/apiClient';
import { createDefaultProfile, loadProfile, saveProfile, type UserProfile } from '../lib/profile';
import { loadMutedContactIds, saveMutedContactIds } from '../lib/contact-preferences';
import {
    createClientId,
    encodeDeleteMessageAction,
    extractMessageId,
    formatReplyText,
    getLastMessagePreview,
    parseDeleteMessageAction,
    parseReplyText,
    type MessageDeleteResult,
    type MessageDeleteScope,
    type MessageReply,
} from '../lib/message-actions';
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
        };
        file_url?: string;
    };
    localPreviewUrl?: string;
    time: string;
    date: string;
}

export function useMyServerChat(onSwitchMode: () => void) {
    const { theme, setTheme } = useTheme();
    const { t, toggleLanguage, language } = useLanguage();

    const [myDeviceId, setMyDeviceId] = useState<string | null>(null);
    const [myNickname, setMyNickname] = useState<string>('');
    const [myAvatar, setMyAvatar] = useState<string | null>(null);
    const [myProfile, setMyProfile] = useState<UserProfile>(() => createDefaultProfile('', null));
    const [recipientId, setRecipientId] = useState<string | null>(null);
    const [messages, setMessages] = useState<Message[]>([]);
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
    const messagesRef = useRef<Message[]>(messages);
    const mutedContactIdsRef = useRef<string[]>([]);

    useEffect(() => {
        recipientIdRef.current = recipientId;
    }, [recipientId]);

    useEffect(() => {
        contactsRef.current = contacts;
    }, [contacts]);

    useEffect(() => {
        messagesRef.current = messages;
    }, [messages]);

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

    const removeMessagesFromState = useCallback((ids: string[]) => {
        if (ids.length === 0) return false;
        const keys = new Set(ids);
        const current = messagesRef.current;
        const next = current.filter((message) =>
            !keys.has(message.id) && (!message.clientId || !keys.has(message.clientId)),
        );
        if (next.length === current.length) return false;
        messagesRef.current = next;
        setMessages(next);
        if (recipientIdRef.current) {
            const activeId = recipientIdRef.current;
            setContacts((prev) => prev.map((contact) =>
                contact.id === activeId
                    ? { ...contact, lastMessage: getLastMessagePreview(next) }
                    : contact,
            ));
        }
        return true;
    }, []);

    const handleAction = useCallback((from: string, action: string) => {
        const deleteIds = parseDeleteMessageAction(action);
        if (deleteIds && deleteIds.length > 0) {
            removeMessagesFromState(deleteIds);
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
    }, [removeMessagesFromState]);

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
                    if (type === "text") {
                        if (!keyPair) return;
                        const plaintext = await decryptMessage(encrypted, keyPair.privateKey);
                        const parsed = parseReplyText(plaintext);
                        const newMsg: Message = {
                            id: data.messageId,
                            senderId: from,
                            type: "text" as const,
                            content: parsed.text,
                            replyTo: parsed.replyTo,
                            time: timeStr,
                            date: dateStr,
                        };
                        if (isActive) setMessages(prev => [...prev, newMsg]);
                        setContacts(prev => prev.map((c: Contact) => c.id === from
                            ? {
                                ...c,
                                lastMessage: parsed.text,
                                timestamp: timeStr,
                                unread: isActive && focused ? 0 : Math.min(99, (c.unread || 0) + 1),
                            }
                            : c));
                        if (!isMuted && shouldNotifyIncoming(isActive)) {
                            notifyIncomingMessage({
                                title: contact?.name || `User ${from.slice(-4)}`,
                                body: parsed.text,
                                icon: contact?.avatar,
                                tag: from,
                            });
                        }
                    } else if (type === "file") {
                        const clientId = typeof metadata?.clientId === "string" ? metadata.clientId : undefined;
                        const newMsg: Message = { id: data.messageId, clientId, senderId: from, type: "file" as const, fileData: { encrypted, metadata: metadata || { name: 'unknown', type: 'application/octet-stream', size: 0 } }, time: timeStr, date: dateStr };
                        if (isActive) setMessages(prev => [...prev, newMsg]);
                        const preview = metadata?.type?.startsWith('audio/')
                            ? '🎤 Голосовое сообщение'
                            : metadata?.type?.startsWith('video/')
                                ? '🎥 Видеосообщение'
                                : `📎 ${metadata?.name || 'unknown'}`;
                        setContacts(prev => prev.map((c: Contact) => c.id === from
                            ? {
                                ...c,
                                lastMessage: preview,
                                timestamp: timeStr,
                                unread: isActive && focused ? 0 : Math.min(99, (c.unread || 0) + 1),
                            }
                            : c));
                        if (!isMuted && shouldNotifyIncoming(isActive)) {
                            notifyIncomingMessage({
                                title: contact?.name || `User ${from.slice(-4)}`,
                                body: preview,
                                icon: contact?.avatar,
                                tag: from,
                            });
                        }
                    }
                } else if (data.type === "action") {
                    handleAction(data.from, data.action);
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
    }, [myDeviceId, keyPair, handleAction]);

    const handleTyping = useCallback((_text: string) => {
        if (!recipientId) return;
        if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current);
        sendAction('typing', recipientId);
        typingTimeoutRef.current = setTimeout(() => {}, 2000);
    }, [recipientId, sendAction]);

    const sendTextMessage = useCallback(async (text: string, replyTo?: MessageReply) => {
        const trimmed = text.trim();
        if (!recipientId || !trimmed || !keyPair) return;
        if (!myDeviceId) return;
        if (isSendingText) return;
        void requestDesktopNotificationPermission();
        setIsSendingText(true);
        try {
            const { publicKey: recipientJwk } = await MyServerApi.getPublicKey(recipientId);
            const recipientPubKey = await importPublicKeyJwk(recipientJwk);
            const clientId = createClientId();
            const outgoingText = replyTo ? formatReplyText(replyTo, trimmed) : trimmed;
            const encrypted = await encryptMessage(recipientPubKey, outgoingText);
            const response = await MyServerApi.sendMessage(recipientId, encrypted, null, myDeviceId);
            const now = new Date();
            const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            const dateStr = now.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
            const newMsg: Message = {
                id: extractMessageId(response) || clientId,
                clientId,
                senderId: myDeviceId,
                type: "text" as const,
                content: trimmed,
                replyTo,
                time: timeStr,
                date: dateStr,
            };
            setMessages(prev => [...prev, newMsg]);
            setContacts(prev => prev.map((c: Contact) => c.id === recipientId ? { ...c, lastMessage: trimmed, timestamp: timeStr } : c));
        } catch (err) { console.error(err); alert("Send failed"); }
        finally {
            setIsSendingText(false);
        }
    }, [recipientId, keyPair, myDeviceId, isSendingText]);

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

    const sendFileMessage = useCallback(async (file: File, options?: { duration?: number; replyTo?: MessageReply }): Promise<boolean> => {
        if (!recipientId || !keyPair) return false;
        if (!myDeviceId) return false;
        if (isSendingFile) return false;
        void requestDesktopNotificationPermission();
        setIsSendingFile(true);
        sendAction('uploading', recipientId);
        const MAX_SIZE = 10 * 1024 * 1024;
        if (file.size > MAX_SIZE) {
            alert(
                file.type.startsWith('video/')
                    ? 'Видео слишком большое. Максимум 10 МБ. Запишите видео короче.'
                    : 'File too large. Maximum 10 MB.',
            );
            setIsSendingFile(false);
            return false;
        }
        try {
            const { publicKey: recipientJwk } = await MyServerApi.getPublicKey(recipientId);
            const recipientPubKey = await importPublicKeyJwk(recipientJwk);
            const fileBuffer = await file.arrayBuffer();
            const encrypted = await encryptFile(recipientPubKey, fileBuffer);
            const clientId = createClientId();
            const metadata = {
                name: file.name,
                type: file.type || 'application/octet-stream',
                size: file.size,
                duration: options?.duration,
                clientId,
            };
            const response = await MyServerApi.sendMessage(recipientId, encrypted, metadata, myDeviceId);
            const now = new Date();
            const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
            const dateStr = now.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
            const localPreviewUrl =
                file.type.startsWith('image/') ||
                file.type.startsWith('audio/') ||
                file.type.startsWith('video/')
                    ? URL.createObjectURL(file)
                    : undefined;
            const newMsg: Message = {
                id: extractMessageId(response) || clientId,
                clientId,
                senderId: myDeviceId,
                type: "file" as const,
                replyTo: options?.replyTo,
                fileData: { encrypted, metadata },
                localPreviewUrl,
                time: timeStr,
                date: dateStr,
            };
            setMessages(prev => [...prev, newMsg]);
            setContacts(prev => prev.map((c: Contact) => c.id === recipientId ? {
                ...c,
                lastMessage: file.type.startsWith('audio/')
                    ? '🎤 Голосовое сообщение'
                    : file.type.startsWith('video/')
                        ? '🎥 Видеосообщение'
                        : `📎 ${file.name}`,
                timestamp: timeStr,
            } : c));
            return true;
        } catch (err) {
            console.error(err);
            alert("Send failed");
            return false;
        }
        finally {
            setIsSendingFile(false);
        }
    }, [recipientId, keyPair, myDeviceId, isSendingFile, sendAction]);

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
        if (contacts.some((c: Contact) => c.id === id)) { setRecipientId(id); setContactInput(''); return; }
        try {
            const { nickname, avatar } = await MyServerApi.getNickname(id);
            const newContact = { id, name: nickname || `User ${id.slice(-4)}`, avatar: avatar || '', lastMessage: '', timestamp: '', online: false };
            setContacts(prev => [...prev, newContact]);
            setRecipientId(id);
            setContactInput('');
        } catch {
            const newContact = { id, name: `User ${id.slice(-4)}`, avatar: '', lastMessage: '', timestamp: '', online: false };
            setContacts(prev => [...prev, newContact]);
            setRecipientId(id);
            setContactInput('');
        }
    };

    const deleteContacts = useCallback((contactIds: string[]) => {
        const ids = new Set(contactIds);
        setContacts(prev => prev.filter((c: Contact) => !ids.has(c.id)));
        setRecipientId(prev => (prev && ids.has(prev) ? null : prev));
    }, []);

    const deleteContact = useCallback((contactId: string) => {
        deleteContacts([contactId]);
    }, [deleteContacts]);
    
    const handleSelectContact = (contactId: string) => {
        setRecipientId(contactId);
        setContacts(prev => prev.map((c: Contact) => c.id === contactId ? { ...c, unread: 0 } : c));
    };
    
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
        setMessages([]);
        setMyAvatar(null);
        setMyProfile(createDefaultProfile('', null));
        setBlockedList([]);
        mutedContactIdsRef.current = [];
        setMutedContactIds([]);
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
        setRecipientId(prev => (prev && ids.has(prev) ? null : prev));
    }, [myDeviceId]);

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
