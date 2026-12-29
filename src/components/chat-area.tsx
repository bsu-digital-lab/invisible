"use client";

import {
  Fragment,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  ArrowLeft,
  Check,
  CheckCheck,
  CornerUpLeft,
  Forward,
  Images,
  LockKeyhole,
  MoreHorizontal,
  MousePointer2,
  Pencil,
  Pin,
  PinOff,
  SmilePlus,
  Star,
  Timer,
  Trash2,
  X,
} from "lucide-react";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuLabel,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { avatarDataUri } from "../lib/avatar";
import { cn } from "@/lib/utils";
import type { Contact } from "./contacts-sidebar";
import { BadgeStack } from "./profile-badges";
import { FileMessage } from "./FileMessage";
import { ForwardDialog } from "./ForwardDialog";
import { PinnedMessagesDialog } from "./PinnedMessagesDialog";
import { MediaGalleryDialog } from "./MediaGalleryDialog";
import { EncryptedPackage } from "../lib/crypto";
import { addMessageFavorite } from "../lib/favorites";
import {
  getMessagePreview,
  QUICK_REACTIONS,
  type MessageDeleteResult,
  type MessageDeleteScope,
} from "../lib/message-actions";
import { formatTimeRemaining } from "../lib/privacy-preferences";
import type { Contact as HookContact, Message } from "../hooks/useMyServerChat";

export type { Message } from "../hooks/useMyServerChat";

interface ChatAreaProps {
  contact: (Contact & { action?: string }) | null;
  messages: Message[];
  currentUserId: string;
  onDecryptAndDownloadFile: (
    encryptedData: EncryptedPackage,
    metadata: { name: string; type: string; size: number; unencrypted?: boolean },
  ) => Promise<void>;
  onDecryptAndGetFileData: (encryptedData: EncryptedPackage) => Promise<ArrayBuffer>;
  onOpenProfile?: () => void;
  onReply?: (message: Message) => void;
  onDeleteMessages?: (
    ids: string[],
    scope: MessageDeleteScope,
  ) => MessageDeleteResult | Promise<MessageDeleteResult>;
  onForwardMessages?: (ids: string[], targetContactId: string) => Promise<number>;
  onToggleReaction?: (messageId: string, emoji: string) => void;
  onEditMessage?: (message: Message) => void;
  onPinMessages?: (ids: string[], pinned: boolean) => void;
  pinnedMessageIds?: string[];
  unreadAnchorId?: string | null;
  contacts?: HookContact[];
  onOpenSidebar?: () => void;
  focusMessageRequest?: { messageId: string; nonce: number } | null;
  language?: "ru" | "en";
  t: (key: string) => string;
}

interface ConfirmDelete {
  ids: string[];
  scope: MessageDeleteScope;
  count: number;
}

const LONG_PRESS_MS = 360;
const LONG_PRESS_MOVE_TOLERANCE = 6;
const CLICK_SUPPRESS_MS = 350;
const AUTO_SCROLL_EDGE = 36;
const AUTO_SCROLL_MAX_STEP = 18;

function groupMessagesByDate(messages: Message[]): { date: string; messages: Message[] }[] {
  const groups: { date: string; messages: Message[] }[] = [];
  for (const message of messages) {
    const lastGroup = groups[groups.length - 1];
    if (lastGroup && lastGroup.date === message.date) {
      lastGroup.messages.push(message);
    } else {
      groups.push({ date: message.date, messages: [message] });
    }
  }
  return groups;
}

function getActionText(action: string, t: (key: string) => string): string {
  switch (action) {
    case "typing":
      return t("typing");
    case "uploading":
      return t("uploadingStatus");
    case "recording":
      return t("recordingStatus");
    default:
      return "";
  }
}

export function ChatArea({
  contact,
  messages,
  currentUserId,
  onDecryptAndDownloadFile,
  onDecryptAndGetFileData,
  onOpenProfile,
  onReply,
  onDeleteMessages,
  onForwardMessages,
  onToggleReaction,
  onEditMessage,
  onPinMessages,
  pinnedMessageIds = [],
  unreadAnchorId = null,
  contacts = [],
  onOpenSidebar,
  focusMessageRequest,
  language = "ru",
  t,
}: ChatAreaProps) {
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressRef = useRef<{
    pointerId: number;
    messageId: string;
    index: number;
    startX: number;
    startY: number;
    active: boolean;
  } | null>(null);
  const anchorIndexRef = useRef(0);
  const rangeEndRef = useRef(0);
  const suppressClickUntilRef = useRef(0);
  const autoScrollFrameRef = useRef<number | null>(null);
  const pointerPositionRef = useRef({ x: 0, y: 0 });
  const removePointerListenersRef = useRef<(() => void) | null>(null);
  const noticeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState<ConfirmDelete | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [highlightedMessageId, setHighlightedMessageId] = useState<string | null>(null);
  const [countdownNow, setCountdownNow] = useState(() => Date.now());
  const [reactionPickerId, setReactionPickerId] = useState<string | null>(null);
  const [forwardIds, setForwardIds] = useState<string[]>([]);
  const [forwardOpen, setForwardOpen] = useState(false);
  const [pinnedOpen, setPinnedOpen] = useState(false);
  const [galleryOpen, setGalleryOpen] = useState(false);

  const selectedIdsRef = useRef(selectedIds);
  const messagesRef = useRef(messages);
  const selectionModeRef = useRef(selectionMode);
  const menuOpenRef = useRef(menuOpen);

  selectedIdsRef.current = selectedIds;
  messagesRef.current = messages;
  selectionModeRef.current = selectionMode;

  const handleMenuOpenChange = useCallback((open: boolean) => {
    menuOpenRef.current = open;
    setMenuOpen(open);
  }, []);

  const closeContextMenu = useCallback(() => {
    if (!menuOpenRef.current) return;
    menuOpenRef.current = false;
    setMenuOpen(false);
    if (document.querySelector('[data-slot="context-menu-content"]')) {
      document.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          bubbles: true,
          cancelable: true,
        }),
      );
    }
  }, []);

  const clearSelection = useCallback(() => {
    const empty = new Set<string>();
    selectedIdsRef.current = empty;
    setSelectedIds(empty);
    selectionModeRef.current = false;
    setSelectionMode(false);
    closeContextMenu();
  }, [closeContextMenu]);

  const showNotice = useCallback((message: string) => {
    setNotice(message);
    if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
    noticeTimerRef.current = setTimeout(() => setNotice(null), 3200);
  }, []);

  const cancelLongPress = useCallback(() => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
  }, []);

  const removePointerListeners = useCallback(() => {
    removePointerListenersRef.current?.();
    removePointerListenersRef.current = null;
  }, []);

  const stopAutoScroll = useCallback(() => {
    if (autoScrollFrameRef.current !== null) {
      cancelAnimationFrame(autoScrollFrameRef.current);
      autoScrollFrameRef.current = null;
    }
  }, []);

  const cancelActiveDrag = useCallback(() => {
    cancelLongPress();
    removePointerListeners();
    stopAutoScroll();
    pressRef.current = null;
  }, [cancelLongPress, removePointerListeners, stopAutoScroll]);

  const updateRangeFromPoint = useCallback((x: number, y: number) => {
    if (!pressRef.current?.active) return;
    const list = listRef.current;
    if (!list) return;

    const listMessages = messagesRef.current;
    if (listMessages.length === 0) return;

    const listRect = list.getBoundingClientRect();
    const element = document.elementFromPoint(x, y);
    const row = element?.closest<HTMLElement>("[data-message-id]");
    let index = -1;

    if (row && list.contains(row)) {
      const parsed = Number(row.dataset.messageIndex);
      if (Number.isFinite(parsed)) index = parsed;
    } else if (y < listRect.top) {
      index = 0;
    } else if (y > listRect.bottom) {
      index = listMessages.length - 1;
    } else {
      const rows = Array.from(
        list.querySelectorAll<HTMLElement>("[data-message-id]"),
      );
      let nearest = Number.POSITIVE_INFINITY;
      rows.forEach((candidate) => {
        const rowRect = candidate.getBoundingClientRect();
        const distance =
          y < rowRect.top
            ? rowRect.top - y
            : y > rowRect.bottom
              ? y - rowRect.bottom
              : 0;
        if (distance < nearest) {
          nearest = distance;
          const parsed = Number(candidate.dataset.messageIndex);
          if (Number.isFinite(parsed)) index = parsed;
        }
      });
    }

    if (index < 0) return;
    index = Math.max(0, Math.min(listMessages.length - 1, index));
    if (index === rangeEndRef.current) return;

    rangeEndRef.current = index;
    const start = Math.min(anchorIndexRef.current, index);
    const end = Math.max(anchorIndexRef.current, index);
    const next = new Set(
      listMessages.slice(start, end + 1).map((message) => message.id),
    );
    selectedIdsRef.current = next;
    setSelectedIds(next);
  }, []);

  const maybeAutoScroll = useCallback(
    (y: number) => {
      const list = listRef.current;
      if (!list) return;
      const listRect = list.getBoundingClientRect();
      const nearEdge =
        y < listRect.top + AUTO_SCROLL_EDGE ||
        y > listRect.bottom - AUTO_SCROLL_EDGE;
      if (!nearEdge) {
        stopAutoScroll();
        return;
      }
      if (autoScrollFrameRef.current !== null) return;

      const step = () => {
        const currentList = listRef.current;
        if (!currentList || !pressRef.current?.active) {
          stopAutoScroll();
          return;
        }
        const currentRect = currentList.getBoundingClientRect();
        const pointerY = pointerPositionRef.current.y;
        let delta = 0;
        if (pointerY < currentRect.top + AUTO_SCROLL_EDGE) {
          delta = -Math.ceil(
            (currentRect.top + AUTO_SCROLL_EDGE - pointerY) / 4,
          );
        } else if (pointerY > currentRect.bottom - AUTO_SCROLL_EDGE) {
          delta = Math.ceil(
            (pointerY - (currentRect.bottom - AUTO_SCROLL_EDGE)) / 4,
          );
        }
        delta = Math.max(
          -AUTO_SCROLL_MAX_STEP,
          Math.min(AUTO_SCROLL_MAX_STEP, delta),
        );
        if (delta === 0) {
          stopAutoScroll();
          return;
        }
        const before = currentList.scrollTop;
        currentList.scrollTop = before + delta;
        if (currentList.scrollTop === before) {
          stopAutoScroll();
          return;
        }
        updateRangeFromPoint(pointerPositionRef.current.x, pointerY);
        autoScrollFrameRef.current = requestAnimationFrame(step);
      };

      autoScrollFrameRef.current = requestAnimationFrame(step);
    },
    [stopAutoScroll, updateRangeFromPoint],
  );

  const handlePointerDown = useCallback(
    (
      event: ReactPointerEvent<HTMLDivElement>,
      messageId: string,
      index: number,
    ) => {
      if (event.button !== 0) return;
      if (event.pointerType === "touch") return;

      const target = event.target as HTMLElement | null;
      if (target?.closest("button, a, input, textarea, [data-no-message-select]")) {
        return;
      }

      cancelActiveDrag();

      const press = {
        pointerId: event.pointerId,
        messageId,
        index,
        startX: event.clientX,
        startY: event.clientY,
        active: false,
      };
      pressRef.current = press;
      pointerPositionRef.current = { x: event.clientX, y: event.clientY };

      const onPointerMove = (nativeEvent: PointerEvent) => {
        if (nativeEvent.pointerId !== press.pointerId) return;
        pointerPositionRef.current = {
          x: nativeEvent.clientX,
          y: nativeEvent.clientY,
        };

        if (!press.active) {
          const dx = nativeEvent.clientX - press.startX;
          const dy = nativeEvent.clientY - press.startY;
          if (Math.hypot(dx, dy) > LONG_PRESS_MOVE_TOLERANCE) {
            cancelLongPress();
          }
          return;
        }

        updateRangeFromPoint(nativeEvent.clientX, nativeEvent.clientY);
        maybeAutoScroll(nativeEvent.clientY);
      };

      const finishPress = (nativeEvent: PointerEvent) => {
        if (nativeEvent.pointerId !== press.pointerId) return;
        const wasActive = press.active;
        cancelLongPress();
        removePointerListeners();
        stopAutoScroll();
        pressRef.current = null;
        if (wasActive) {
          suppressClickUntilRef.current = Date.now() + CLICK_SUPPRESS_MS;
        }
      };

      window.addEventListener("pointermove", onPointerMove);
      window.addEventListener("pointerup", finishPress);
      window.addEventListener("pointercancel", finishPress);
      removePointerListenersRef.current = () => {
        window.removeEventListener("pointermove", onPointerMove);
        window.removeEventListener("pointerup", finishPress);
        window.removeEventListener("pointercancel", finishPress);
      };

      longPressTimerRef.current = setTimeout(() => {
        longPressTimerRef.current = null;
        if (!pressRef.current || pressRef.current.pointerId !== press.pointerId) {
          return;
        }
        press.active = true;
        anchorIndexRef.current = index;
        rangeEndRef.current = index;
        const next = new Set([messageId]);
        selectedIdsRef.current = next;
        setSelectedIds(next);
        selectionModeRef.current = true;
        setSelectionMode(true);
      }, LONG_PRESS_MS);
    },
    [
      cancelActiveDrag,
      cancelLongPress,
      maybeAutoScroll,
      removePointerListeners,
      stopAutoScroll,
      updateRangeFromPoint,
    ],
  );

  const handleRowClick = useCallback(
    (
      event: ReactMouseEvent<HTMLDivElement>,
      messageId: string,
      index: number,
    ) => {
      if (Date.now() < suppressClickUntilRef.current) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("button, a, input, textarea")) return;

      const additive = event.ctrlKey || event.metaKey;
      if (additive) {
        const next = new Set(selectedIdsRef.current);
        if (next.has(messageId)) next.delete(messageId);
        else next.add(messageId);
        selectedIdsRef.current = next;
        setSelectedIds(next);
        if (next.size > 0) {
          selectionModeRef.current = true;
          setSelectionMode(true);
        }
        anchorIndexRef.current = index;
        rangeEndRef.current = index;
        return;
      }

      if (
        event.shiftKey &&
        selectionModeRef.current &&
        selectedIdsRef.current.size > 0
      ) {
        const start = Math.min(anchorIndexRef.current, index);
        const end = Math.max(anchorIndexRef.current, index);
        const next = new Set(
          messagesRef.current.slice(start, end + 1).map((message) => message.id),
        );
        selectedIdsRef.current = next;
        setSelectedIds(next);
        rangeEndRef.current = index;
        return;
      }

      if (selectionModeRef.current) {
        const next = new Set(selectedIdsRef.current);
        if (next.has(messageId)) next.delete(messageId);
        else next.add(messageId);
        selectedIdsRef.current = next;
        setSelectedIds(next);
        return;
      }
    },
    [],
  );

  const handleListContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      const target = event.target as HTMLElement;
      const row = target.closest<HTMLElement>("[data-message-id]");
      if (!row) return;

      const messageId = row.dataset.messageId;
      if (!messageId) return;
      const parsedIndex = Number(row.dataset.messageIndex);
      const index = Number.isFinite(parsedIndex) ? parsedIndex : 0;

      if (!selectedIdsRef.current.has(messageId)) {
        const next = new Set([messageId]);
        selectedIdsRef.current = next;
        setSelectedIds(next);
        anchorIndexRef.current = index;
        rangeEndRef.current = index;
      }
      if (!selectionModeRef.current) {
        selectionModeRef.current = true;
        setSelectionMode(true);
      }
    },
    [],
  );

  const handleSelectAll = useCallback(() => {
    const all = messagesRef.current;
    if (all.length === 0) return;
    const next = new Set(all.map((message) => message.id));
    selectedIdsRef.current = next;
    setSelectedIds(next);
    selectionModeRef.current = true;
    setSelectionMode(true);
    anchorIndexRef.current = 0;
    rangeEndRef.current = Math.max(0, all.length - 1);
  }, []);

  const scrollToMessage = useCallback((id: string) => {
    if (!id) return;
    const list = listRef.current;
    if (!list) return;
    const target = Array.from(
      list.querySelectorAll<HTMLElement>("[data-message-id]"),
    ).find(
      (element) =>
        element.dataset.messageId === id ||
        element.dataset.messageClientId === id,
    );
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    setHighlightedMessageId(target.dataset.messageId || id);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => setHighlightedMessageId(null), 2800);
  }, []);

  const runDelete = useCallback(
    async (ids: string[], scope: MessageDeleteScope) => {
      if (!onDeleteMessages || ids.length === 0) return;
      const result = await onDeleteMessages(ids, scope);

      if (scope === "self") {
        showNotice(t("messageDeleteSelfNotice"));
      } else if (scope === "everyone") {
        showNotice(
          result?.delivered === false
            ? t("messageDeleteEveryoneLocalOnly")
            : t("messageDeleteEveryoneNotice"),
        );
      } else {
        showNotice(
          result?.delivered === false
            ? t("messageDeleteRemoteUnavailable")
            : t("messageDeleteContactNotice"),
        );
      }

      const current = selectedIdsRef.current;
      if (current.size > 0) clearSelection();
    },
    [clearSelection, onDeleteMessages, showNotice, t],
  );

  const requestDelete = useCallback((scope: MessageDeleteScope) => {
    const selected = messagesRef.current.filter((message) =>
      selectedIdsRef.current.has(message.id),
    );
    if (selected.length === 0) return;
    const ids = selected.flatMap((message) =>
      message.clientId ? [message.id, message.clientId] : [message.id],
    );
    setConfirmDelete({ ids, scope, count: selected.length });
    closeContextMenu();
  }, [closeContextMenu]);

  const handleConfirmDelete = useCallback(async () => {
    if (!confirmDelete) return;
    const { ids, scope } = confirmDelete;
    setConfirmDelete(null);
    await runDelete(ids, scope);
  }, [confirmDelete, runDelete]);

  const handleReplySelected = useCallback(() => {
    const selected = messagesRef.current.filter((message) =>
      selectedIdsRef.current.has(message.id),
    );
    if (selected.length !== 1 || !onReply) return;
    onReply(selected[0]);
    clearSelection();
  }, [clearSelection, onReply]);

  const handleEditSelected = useCallback(() => {
    const selected = messagesRef.current.filter((message) =>
      selectedIdsRef.current.has(message.id),
    );
    if (selected.length !== 1 || !onEditMessage) return;
    const target = selected[0];
    if (target.senderId !== currentUserId || target.type !== "text") return;
    onEditMessage(target);
    clearSelection();
  }, [clearSelection, currentUserId, onEditMessage]);

  const handleForwardSelected = useCallback(() => {
    const selected = messagesRef.current.filter((message) =>
      selectedIdsRef.current.has(message.id),
    );
    if (selected.length === 0 || !onForwardMessages) return;
    setForwardIds(selected.map((message) => message.id));
    setForwardOpen(true);
    closeContextMenu();
  }, [closeContextMenu, onForwardMessages]);

  const handleForwardToContact = useCallback(async (contactId: string): Promise<boolean> => {
    if (!onForwardMessages || forwardIds.length === 0) return false;
    const target = contacts.find((item) => item.id === contactId);
    try {
      const count = await onForwardMessages(forwardIds, contactId);
      if (count > 0) {
        showNotice(`${t("forwardedTo")} ${target?.name || contactId} (${count})`);
        setForwardOpen(false);
        setForwardIds([]);
        clearSelection();
        return true;
      }
    } catch (error) {
      console.error("Could not forward messages", error);
    }
    showNotice(t("forwardFailed"));
    return false;
  }, [clearSelection, contacts, forwardIds, onForwardMessages, showNotice, t]);

  const handleCloseForward = useCallback(() => {
    setForwardOpen(false);
    setForwardIds([]);
  }, []);

  const handlePinSelected = useCallback(() => {
    const selected = messagesRef.current.filter((message) =>
      selectedIdsRef.current.has(message.id),
    );
    if (selected.length === 0 || !onPinMessages) return;
    const allPinned = selected.every((message) => pinnedMessageIds.includes(message.id));
    const pinned = !allPinned;
    onPinMessages(selected.map((message) => message.id), pinned);
    showNotice(pinned ? t("pinNotice") : t("unpinNotice"));
    clearSelection();
  }, [clearSelection, onPinMessages, pinnedMessageIds, showNotice, t]);

  const handleUnpinMessage = useCallback((messageId: string) => {
    if (!onPinMessages) return;
    onPinMessages([messageId], false);
    showNotice(t("unpinNotice"));
  }, [onPinMessages, showNotice, t]);

  const handleToggleReaction = useCallback((messageId: string, emoji: string) => {
    if (!onToggleReaction) return;
    onToggleReaction(messageId, emoji);
    setReactionPickerId(null);
  }, [onToggleReaction]);

  const handleFavoriteSelected = useCallback(() => {
    const selected = messagesRef.current.filter((message) =>
      selectedIdsRef.current.has(message.id),
    );
    const textMessages = selected.filter(
      (message) => message.type === "text" && message.content?.trim(),
    );
    if (textMessages.length === 0) {
      showNotice(t("favoriteOnlyText"));
      return;
    }

    let added = 0;
    textMessages.forEach((message) => {
      const senderName =
        message.senderId === currentUserId ? t("you") : contact?.name || "";
      const label = `${senderName}: ${getMessagePreview(message)}`.slice(0, 140);
      if (addMessageFavorite(currentUserId || "local", label, message.content!.trim())) {
        added += 1;
      }
    });

    if (added > 0) {
      showNotice(`${t("addedToFavorites")}: ${added}`);
      clearSelection();
    } else {
      showNotice(t("favoriteSaveFailed"));
    }
  }, [clearSelection, contact?.name, currentUserId, showNotice, t]);

  const selectedMessages = useMemo(
    () => messages.filter((message) => selectedIds.has(message.id)),
    [messages, selectedIds],
  );
  const allSelectedOwn =
    selectedMessages.length > 0 &&
    selectedMessages.every((message) => message.senderId === currentUserId);
  const canReply = selectedMessages.length === 1 && Boolean(onReply);
  const canEdit =
    selectedMessages.length === 1 &&
    selectedMessages[0].senderId === currentUserId &&
    selectedMessages[0].type === "text" &&
    Boolean(onEditMessage);
  const canForward =
    selectedMessages.length > 0 && Boolean(onForwardMessages) && contacts.length > 0;
  const canPin = selectedMessages.length > 0 && Boolean(onPinMessages);
  const allSelectedPinned =
    selectedMessages.length > 0 &&
    selectedMessages.every((message) => pinnedMessageIds.includes(message.id));
  const canFavorite = selectedMessages.some(
    (message) => message.type === "text" && Boolean(message.content?.trim()),
  );
  const selectedCount = selectedIds.size;
  const pinnedMessages = useMemo(
    () => messages.filter((message) => pinnedMessageIds.includes(message.id)),
    [messages, pinnedMessageIds],
  );

  useEffect(() => {
    if (!selectionModeRef.current) {
      messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, contact?.action]);

  useEffect(() => {
    const request = focusMessageRequest;
    if (!request?.messageId) return;
    // Wait for the contact switch and initial bottom scroll to settle.
    const timer = setTimeout(() => scrollToMessage(request.messageId), 140);
    return () => clearTimeout(timer);
  }, [contact?.id, focusMessageRequest?.messageId, focusMessageRequest?.nonce, scrollToMessage]);

  const hasExpiringMessages = messages.some(
    (message) => typeof message.expiresAt === "number",
  );

  useEffect(() => {
    if (!hasExpiringMessages) return;
    setCountdownNow(Date.now());
    const timer = setInterval(() => setCountdownNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [hasExpiringMessages]);

  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const available = new Set(messages.map((message) => message.id));
      let changed = false;
      const next = new Set<string>();
      prev.forEach((id) => {
        if (available.has(id)) next.add(id);
        else changed = true;
      });
      if (!changed) return prev;
      selectedIdsRef.current = next;
      return next;
    });
  }, [messages]);

  useEffect(() => {
    if (selectionMode && selectedIds.size === 0) {
      selectionModeRef.current = false;
      setSelectionMode(false);
    }
  }, [selectionMode, selectedIds.size]);

  useEffect(() => {
    if (selectedIds.size === 0 && menuOpen) closeContextMenu();
  }, [closeContextMenu, menuOpen, selectedIds.size]);

  useEffect(() => {
    clearSelection();
  }, [clearSelection, contact?.id]);

  useEffect(() => {
    setReactionPickerId(null);
  }, [contact?.id, selectionMode]);

  useEffect(() => {
    if (!reactionPickerId) return;
    const onOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (target?.closest("[data-reaction-picker]")) return;
      setReactionPickerId(null);
    };
    document.addEventListener("pointerdown", onOutsidePointerDown);
    return () => document.removeEventListener("pointerdown", onOutsidePointerDown);
  }, [reactionPickerId]);

  useEffect(() => {
    if (!selectionMode) return;
    const onOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (rootRef.current?.contains(target)) return;
      if (target.closest('[data-slot="context-menu-content"]')) return;
      if (target.closest('[data-slot="alert-dialog-content"]')) return;
      if (target.closest('[data-slot="alert-dialog-overlay"]')) return;
      if (target.closest('[data-slot="dropdown-menu-content"]')) return;
      if (target.closest('[data-slot="dialog-content"]')) return;
      if (target.closest('[data-slot="dialog-overlay"]')) return;
      clearSelection();
    };
    document.addEventListener("pointerdown", onOutsidePointerDown, true);
    return () =>
      document.removeEventListener("pointerdown", onOutsidePointerDown, true);
  }, [clearSelection, selectionMode]);

  useEffect(() => {
    if (!selectionMode) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (menuOpen || confirmDelete) return;
      event.preventDefault();
      cancelActiveDrag();
      clearSelection();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    cancelActiveDrag,
    clearSelection,
    confirmDelete,
    menuOpen,
    selectionMode,
  ]);

  useEffect(
    () => () => {
      cancelActiveDrag();
      if (noticeTimerRef.current) clearTimeout(noticeTimerRef.current);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    },
    [cancelActiveDrag],
  );

  if (!contact) {
    return (
      <div className="flex flex-1 items-center justify-center p-8">
        <div className="glass rounded-[2rem] p-8 text-center">
          <div className="mb-2 text-5xl opacity-30">💬</div>
          <p className="text-sm text-muted-foreground">{t("selectChat")}</p>
        </div>
      </div>
    );
  }

  const grouped = groupMessagesByDate(messages);
  const indexById = new Map(messages.map((message, index) => [message.id, index]));

  const deleteDescription =
    confirmDelete?.scope === "everyone"
      ? t("deleteMessagesDescriptionEveryone")
      : confirmDelete?.scope === "contact"
        ? t("deleteMessagesDescriptionContact")
        : t("deleteMessagesDescriptionSelf");

  return (
    <>
      <div ref={rootRef} className="relative flex min-h-0 flex-1 flex-col">
        <div className="flex items-center gap-2 border-b border-foreground/5 bg-background/40 px-3 py-3 backdrop-blur-xl sm:gap-3 sm:px-6 sm:py-4">
          {onOpenSidebar && (
            <button
              type="button"
              onClick={onOpenSidebar}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-foreground/5 bg-foreground/[0.03] text-muted-foreground transition hover:border-foreground/10 hover:bg-foreground/[0.06] hover:text-foreground md:hidden"
              aria-label={t("backToChats")}
              title={t("backToChats")}
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          )}
          <button
            type="button"
            onClick={onOpenProfile}
            className="group flex min-w-0 flex-1 items-center gap-2 rounded-2xl text-left sm:gap-3"
            title={contact.profile ? t("profile") : t("viewProfile")}
          >
            <Avatar className="h-9 w-9 ring-2 ring-foreground/10 transition group-hover:ring-violet-400/40 sm:h-11 sm:w-11">
              <AvatarImage
                src={contact.avatar || avatarDataUri(contact.name)}
                alt={contact.name}
              />
              <AvatarFallback className="bg-gradient-to-br from-violet-500 to-cyan-400 text-sm font-semibold text-white">
                {contact.name.slice(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>

            <div className="min-w-0 flex-1">
              <div className="flex min-w-0 items-center gap-1.5">
                <h3 className="truncate text-sm font-semibold text-foreground transition group-hover:text-violet-700 dark:group-hover:text-violet-200">
                  {contact.name}
                </h3>
                <BadgeStack profile={contact.profile} language={language} limit={2} />
              </div>
              <div className="mt-0.5 flex min-w-0 items-center gap-2 text-xs">
                <span className="relative flex h-1.5 w-1.5 shrink-0">
                  {contact.online && (
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                  )}
                  <span
                    className={cn(
                      "relative inline-flex h-1.5 w-1.5 rounded-full",
                      contact.online ? "bg-emerald-400" : "bg-muted-foreground/40",
                    )}
                  />
                </span>
                <span
                  className={cn(
                    "shrink-0",
                    contact.online ? "text-emerald-600 dark:text-emerald-400" : "text-muted-foreground/60",
                  )}
                >
                  {contact.online ? t("online") : t("offline")}
                </span>
                {contact.profile?.statusText && (
                  <>
                    <span className="hidden text-muted-foreground/25 sm:inline">·</span>
                    <span className="hidden min-w-0 truncate text-muted-foreground/60 sm:inline">
                      {contact.profile.statusText}
                    </span>
                  </>
                )}
                {contact.action && (
                  <span className="animate-fade-in min-w-0 truncate text-violet-600 dark:text-violet-300">{getActionText(contact.action, t)}</span>
                )}
              </div>
            </div>
          </button>

          <div className="flex shrink-0 items-center gap-1 sm:gap-2">
            <div className="hidden items-center gap-1.5 rounded-full border border-emerald-400/15 bg-emerald-400/5 px-3 py-1.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 lg:flex">
              <LockKeyhole className="h-3.5 w-3.5" />
              E2EE
            </div>
            <button
              type="button"
              onClick={() => setPinnedOpen(true)}
              className="relative flex h-9 w-9 items-center justify-center rounded-xl border border-foreground/5 bg-foreground/[0.03] text-muted-foreground transition hover:border-foreground/10 hover:bg-foreground/[0.06] hover:text-foreground"
              aria-label={t("pinnedMessages")}
              title={t("pinnedMessages")}
            >
              <Pin className="h-4 w-4" />
              {pinnedMessages.length > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-500 px-1 text-[9px] font-bold leading-none text-white">
                  {pinnedMessages.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setGalleryOpen(true)}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-foreground/5 bg-foreground/[0.03] text-muted-foreground transition hover:border-foreground/10 hover:bg-foreground/[0.06] hover:text-foreground"
              aria-label={t("mediaGallery")}
              title={t("mediaGallery")}
            >
              <Images className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onOpenProfile}
              className="flex h-9 w-9 items-center justify-center rounded-xl border border-foreground/5 bg-foreground/[0.03] text-muted-foreground transition hover:border-foreground/10 hover:bg-foreground/[0.06] hover:text-foreground"
              aria-label={t("profile")}
              title={t("profile")}
            >
              <MoreHorizontal className="h-4 w-4" />
            </button>
          </div>
        </div>

        {selectionMode && (
          <div
            className="flex flex-wrap items-center gap-2 border-b border-violet-400/20 bg-violet-500/[0.07] px-4 py-2 backdrop-blur-xl sm:px-6"
            onContextMenu={(event) => event.preventDefault()}
          >
            <div className="flex min-w-0 flex-1 items-center gap-2">
              <span className="whitespace-nowrap text-xs font-semibold text-violet-700 dark:text-violet-200">
                {t("selectedMessages")}: {selectedCount}
              </span>
              <span className="hidden min-w-0 items-center gap-1 truncate text-[10px] text-violet-700/60 dark:text-violet-200/60 md:flex">
                <MousePointer2 className="h-3 w-3 shrink-0" />
                {t("messageActionsHint")}
              </span>
            </div>
            <div className="flex max-w-full flex-wrap items-center justify-end gap-1">
              <button
                type="button"
                onClick={handleReplySelected}
                disabled={!canReply}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-foreground/5 bg-foreground/[0.03] px-2 text-[11px] font-medium text-muted-foreground transition hover:border-foreground/10 hover:bg-foreground/[0.06] hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                title={t("reply")}
              >
                <CornerUpLeft className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t("reply")}</span>
              </button>
              <button
                type="button"
                onClick={handleEditSelected}
                disabled={!canEdit}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-foreground/5 bg-foreground/[0.03] px-2 text-[11px] font-medium text-muted-foreground transition hover:border-foreground/10 hover:bg-foreground/[0.06] hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                title={t("editMessage")}
              >
                <Pencil className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t("editMessage")}</span>
              </button>
              <button
                type="button"
                onClick={handleForwardSelected}
                disabled={!canForward}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-foreground/5 bg-foreground/[0.03] px-2 text-[11px] font-medium text-muted-foreground transition hover:border-foreground/10 hover:bg-foreground/[0.06] hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                title={t("forward")}
              >
                <Forward className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t("forward")}</span>
              </button>
              <button
                type="button"
                onClick={handlePinSelected}
                disabled={!canPin}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-foreground/5 bg-foreground/[0.03] px-2 text-[11px] font-medium text-muted-foreground transition hover:border-foreground/10 hover:bg-foreground/[0.06] hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                title={allSelectedPinned ? t("unpinMessage") : t("pinMessage")}
              >
                {allSelectedPinned ? <PinOff className="h-3.5 w-3.5" /> : <Pin className="h-3.5 w-3.5" />}
                <span className="hidden sm:inline">{allSelectedPinned ? t("unpinMessage") : t("pinMessage")}</span>
              </button>
              <button
                type="button"
                onClick={handleFavoriteSelected}
                disabled={!canFavorite}
                className="flex h-8 items-center gap-1.5 rounded-lg border border-foreground/5 bg-foreground/[0.03] px-2 text-[11px] font-medium text-muted-foreground transition hover:border-foreground/10 hover:bg-foreground/[0.06] hover:text-foreground disabled:cursor-not-allowed disabled:opacity-40"
                title={t("addToFavorites")}
              >
                <Star className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{t("addToFavorites")}</span>
              </button>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="flex h-8 items-center gap-1.5 rounded-lg border border-red-400/20 bg-red-500/10 px-2 text-[11px] font-medium text-red-600 transition hover:bg-red-500/15 dark:text-red-300"
                    title={t("deleteSelected")}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">{t("deleteSelected")}</span>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  <DropdownMenuItem onSelect={() => requestDelete("self")}>
                    <Trash2 className="h-4 w-4" />
                    {t("deleteForMe")}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={!allSelectedOwn}
                    onSelect={() => requestDelete("everyone")}
                  >
                    <Trash2 className="h-4 w-4" />
                    {t("deleteForEveryone")}
                  </DropdownMenuItem>
                  <DropdownMenuItem
                    disabled={!allSelectedOwn}
                    onSelect={() => requestDelete("contact")}
                  >
                    <Trash2 className="h-4 w-4" />
                    {t("deleteForContact")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <button
                type="button"
                onClick={handleSelectAll}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-foreground/5 bg-foreground/[0.03] text-muted-foreground transition hover:border-foreground/10 hover:bg-foreground/[0.06] hover:text-foreground"
                aria-label={t("selectAllMessages")}
                title={t("selectAllMessages")}
              >
                <CheckCheck className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={clearSelection}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-foreground/5 bg-foreground/[0.03] text-muted-foreground transition hover:border-foreground/10 hover:bg-foreground/[0.06] hover:text-foreground"
                aria-label={t("clearSelection")}
                title={t("clearSelection")}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        )}

        <ContextMenu onOpenChange={handleMenuOpenChange}>
          <ContextMenuTrigger asChild>
            <div
              ref={listRef}
              className={cn(
                "no-scrollbar flex-1 overflow-y-auto px-3 py-4 sm:px-8 sm:py-5",
                selectionMode && "select-none",
              )}
              onContextMenuCapture={handleListContextMenu}
              onPointerDown={(event) => {
                if (!selectionModeRef.current) return;
                const target = event.target as HTMLElement;
                if (target.closest("[data-message-id]")) return;
                clearSelection();
              }}
            >
              <div className="mx-auto max-w-3xl space-y-5">
                {grouped.map((group, groupIndex) => (
                  <div key={`${group.date}-${groupIndex}`}>
                    <div className="my-4 flex items-center gap-3 sm:my-5">
                      <div className="h-px flex-1 bg-gradient-to-r from-transparent via-foreground/10 to-foreground/5" />
                      <span className="rounded-full border border-foreground/5 bg-foreground/[0.03] px-3 py-1 text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground/60">
                        {group.date}
                      </span>
                      <div className="h-px flex-1 bg-gradient-to-l from-transparent via-foreground/10 to-foreground/5" />
                    </div>

                    <div className="space-y-3">
                      {group.messages.map((message, index) => {
                        const isCurrentUser = message.senderId === currentUserId;
                        const messageIndex = indexById.get(message.id) ?? 0;
                        const isSelected = selectedIds.has(message.id);
                        const isPinned = pinnedMessageIds.includes(message.id);
                        const reactions = message.reactions || [];
                        const pickerOpen = reactionPickerId === message.id;
                        const showUnreadDivider = Boolean(unreadAnchorId && message.id === unreadAnchorId);
                        const quickReactionButton = !selectionMode && onToggleReaction ? (
                          <button
                            type="button"
                            data-reaction-picker
                            onClick={(event) => {
                              event.stopPropagation();
                              setReactionPickerId((prev) => (prev === message.id ? null : message.id));
                            }}
                            className="mb-1 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-foreground/10 bg-background/80 text-muted-foreground opacity-70 shadow-sm backdrop-blur transition hover:border-violet-400/30 hover:text-violet-600 focus-visible:opacity-100 sm:opacity-0 sm:group-hover/message:opacity-100 dark:hover:text-violet-200"
                            title={t("addReaction")}
                            aria-label={`${t("addReaction")}: ${message.id}`}
                          >
                            <SmilePlus className="h-3.5 w-3.5" />
                          </button>
                        ) : null;
                        return (
                          <Fragment key={message.id}>
                            {showUnreadDivider && (
                              <div className="my-2 flex items-center gap-3">
                                <div className="h-px flex-1 bg-gradient-to-r from-transparent via-red-400/50 to-red-400/60" />
                                <span className="rounded-full border border-red-400/25 bg-red-500/10 px-3 py-1 text-[10px] font-semibold uppercase tracking-[0.16em] text-red-600 dark:text-red-300">
                                  {t("unreadMessages")}
                                </span>
                                <div className="h-px flex-1 bg-gradient-to-l from-transparent via-red-400/50 to-red-400/60" />
                              </div>
                            )}
                            <div
                              data-message-id={message.id}
                              data-message-index={messageIndex}
                              data-message-client-id={message.clientId}
                              data-selected={isSelected || undefined}
                              onClick={(event) =>
                                handleRowClick(event, message.id, messageIndex)
                              }
                              onPointerDown={(event) =>
                                handlePointerDown(event, message.id, messageIndex)
                              }
                              onDragStart={(event) => event.preventDefault()}
                              className={cn(
                                "group/message relative flex animate-fade-up items-end gap-2 rounded-2xl transition-colors",
                                isCurrentUser ? "justify-end" : "justify-start",
                                selectionMode && isSelected && "bg-violet-500/[0.06]",
                              )}
                              style={{ animationDelay: `${Math.min(index * 25, 220)}ms` }}
                            >
                              {!isCurrentUser && (
                                <Avatar className="mb-1 h-7 w-7 shrink-0 ring-1 ring-foreground/10">
                                  <AvatarImage
                                    src={contact.avatar || avatarDataUri(contact.name)}
                                    alt={contact.name}
                                  />
                                  <AvatarFallback className="bg-gradient-to-br from-violet-500 to-cyan-400 text-[10px] font-semibold text-white">
                                    {contact.name.slice(0, 1).toUpperCase()}
                                  </AvatarFallback>
                                </Avatar>
                              )}

                              {isCurrentUser && quickReactionButton}

                              <div
                                className={cn(
                                  "flex min-w-0 max-w-[calc(100%-4.75rem)] flex-col sm:max-w-[70%]",
                                  isCurrentUser ? "items-end" : "items-start",
                                )}
                              >
                                <div
                                  className={cn(
                                    "relative max-w-full rounded-2xl px-4 py-2.5 text-sm leading-relaxed transition duration-300",
                                    isCurrentUser
                                      ? "rounded-tr-md bg-gradient-to-br from-violet-500 via-indigo-500 to-indigo-600 text-white shadow-glow-sm hover:-translate-y-0.5 hover:shadow-glow"
                                      : "rounded-tl-md border border-foreground/[0.08] bg-foreground/[0.055] text-foreground/90 backdrop-blur-xl hover:-translate-y-0.5 hover:border-violet-400/25 hover:bg-foreground/[0.075]",
                                    selectionMode && "ring-2 ring-violet-400/45",
                                    isSelected && "ring-2 ring-violet-300/80 shadow-glow-sm",
                                    highlightedMessageId === message.id &&
                                      "ring-2 ring-amber-300/80 shadow-[0_0_28px_rgba(251,191,36,0.35)]",
                                  )}
                                >
                                  {selectionMode && (
                                    <span
                                      aria-hidden="true"
                                      className={cn(
                                        "absolute -right-2 -top-2 z-10 flex h-5 w-5 items-center justify-center rounded-full border text-[10px] transition",
                                        isSelected
                                          ? "border-violet-300 bg-violet-500 text-white shadow-glow-sm"
                                          : "border-foreground/30 bg-foreground/10 text-transparent",
                                      )}
                                    >
                                      <Check className="h-3 w-3" strokeWidth={3} />
                                    </span>
                                  )}

                                  {message.forwardedFrom && (
                                    <div
                                      className={cn(
                                        "mb-1.5 flex min-w-0 items-center gap-1 text-[10px] font-semibold",
                                        isCurrentUser
                                          ? "text-white/80"
                                          : "text-violet-600 dark:text-violet-300",
                                      )}
                                    >
                                      <Forward className="h-3 w-3 shrink-0" />
                                      <span className="truncate">
                                        {t("forwardedFrom")} {message.forwardedFrom}
                                      </span>
                                    </div>
                                  )}

                                  {message.replyTo && (
                                    <button
                                      type="button"
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        scrollToMessage(message.replyTo!.id);
                                      }}
                                      onPointerDown={(event) => event.stopPropagation()}
                                      className={cn(
                                        "mb-1.5 flex w-full flex-col gap-0.5 rounded-lg border-l-2 px-2 py-1 text-left transition",
                                        isCurrentUser
                                          ? "border-white/50 bg-white/10 hover:bg-white/15"
                                          : "border-violet-400/60 bg-foreground/[0.06] hover:bg-foreground/[0.09]",
                                      )}
                                    >
                                      <span
                                        className={cn(
                                          "truncate text-[10px] font-semibold",
                                          isCurrentUser
                                            ? "text-white/85"
                                            : "text-violet-700 dark:text-violet-200",
                                        )}
                                      >
                                        {message.replyTo.senderName}
                                      </span>
                                      <span
                                        className={cn(
                                          "truncate text-[11px]",
                                          isCurrentUser
                                            ? "text-white/65"
                                            : "text-muted-foreground/80",
                                        )}
                                      >
                                        {message.replyTo.preview}
                                      </span>
                                    </button>
                                  )}

                                  {message.type === "text" ? (
                                    <p className="whitespace-pre-wrap break-words">{message.content}</p>
                                  ) : (
                                    <FileMessage
                                      fileName={message.fileData!.metadata.name}
                                      fileType={message.fileData!.metadata.type}
                                      fileSize={message.fileData!.metadata.size}
                                      encryptedData={message.fileData!.encrypted!}
                                      onDecryptAndDownload={onDecryptAndDownloadFile}
                                      onDecryptAndGetData={onDecryptAndGetFileData}
                                      localPreviewUrl={message.localPreviewUrl}
                                      metadata={message.fileData!.metadata}
                                      isOwn={isCurrentUser}
                                      duration={message.fileData!.metadata.duration}
                                    />
                                  )}

                                  <div
                                    className={cn(
                                      "mt-1 flex items-center justify-end gap-1.5 text-[10px]",
                                      isCurrentUser
                                        ? "text-white/65"
                                        : "text-muted-foreground/55",
                                    )}
                                  >
                                    {message.expiresAt && (
                                      <span
                                        className="inline-flex items-center gap-0.5 tabular-nums"
                                        title={t("disappearsIn")}
                                      >
                                        <Timer className="h-3 w-3" />
                                        {formatTimeRemaining(message.expiresAt, countdownNow)}
                                      </span>
                                    )}
                                    {message.editedAt && (
                                      <span className="italic" title={new Date(message.editedAt).toLocaleString()}>
                                        {t("edited")}
                                      </span>
                                    )}
                                    {isPinned && (
                                      <Pin className="h-3 w-3" aria-label={t("pinned")} />
                                    )}
                                    <span>{message.time}</span>
                                    {isCurrentUser && <CheckCheck className="h-3 w-3" />}
                                  </div>
                                </div>

                                {pickerOpen && onToggleReaction && (
                                  <div
                                    data-reaction-picker
                                    onClick={(event) => event.stopPropagation()}
                                    onPointerDown={(event) => event.stopPropagation()}
                                    className="relative z-20 mt-1.5 flex items-center gap-0.5 rounded-full border border-foreground/10 bg-popover/95 px-1.5 py-1 shadow-lg backdrop-blur-xl"
                                  >
                                    {QUICK_REACTIONS.map((emoji) => (
                                      <button
                                        key={emoji}
                                        type="button"
                                        onClick={(event) => {
                                          event.stopPropagation();
                                          handleToggleReaction(message.id, emoji);
                                        }}
                                        className="flex h-8 w-8 items-center justify-center rounded-full text-base transition hover:scale-110 hover:bg-foreground/[0.08]"
                                        aria-label={`${t("addReaction")} ${emoji}`}
                                      >
                                        {emoji}
                                      </button>
                                    ))}
                                  </div>
                                )}

                                {reactions.length > 0 && (
                                  <div
                                    className={cn(
                                      "mt-1 flex flex-wrap gap-1",
                                      isCurrentUser ? "justify-end" : "justify-start",
                                    )}
                                  >
                                    {reactions.map((reaction) => {
                                      const reactedByMe = reaction.userIds.includes(currentUserId);
                                      return (
                                        <button
                                          key={reaction.emoji}
                                          type="button"
                                          onClick={(event) => {
                                            event.stopPropagation();
                                            handleToggleReaction(message.id, reaction.emoji);
                                          }}
                                          onPointerDown={(event) => event.stopPropagation()}
                                          className={cn(
                                            "flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition",
                                            reactedByMe
                                              ? "border-violet-400/40 bg-violet-500/15 text-violet-700 dark:text-violet-200"
                                              : "border-foreground/10 bg-foreground/[0.04] text-muted-foreground hover:border-foreground/20 hover:bg-foreground/[0.07]",
                                          )}
                                          title={t("addReaction")}
                                        >
                                          <span>{reaction.emoji}</span>
                                          <span className="text-[10px] font-semibold tabular-nums">
                                            {reaction.userIds.length}
                                          </span>
                                        </button>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>

                              {!isCurrentUser && quickReactionButton}
                            </div>
                          </Fragment>
                        );
                      })}
                    </div>
                  </div>
                ))}

                {contact.action === "typing" && (
                  <div className="flex animate-fade-in items-end gap-2">
                    <Avatar className="mb-1 h-7 w-7 shrink-0 ring-1 ring-foreground/10">
                      <AvatarImage
                        src={contact.avatar || avatarDataUri(contact.name)}
                        alt={contact.name}
                      />
                      <AvatarFallback className="bg-gradient-to-br from-violet-500 to-cyan-400 text-[10px] font-semibold text-white">
                        {contact.name.slice(0, 1).toUpperCase()}
                      </AvatarFallback>
                    </Avatar>
                    <div className="rounded-2xl rounded-tl-md border border-foreground/[0.08] bg-foreground/[0.055] px-4 py-3 backdrop-blur-xl">
                      <div className="flex items-center gap-1">
                        <span className="h-1.5 w-1.5 animate-blink rounded-full bg-violet-500 dark:bg-violet-300" />
                        <span className="h-1.5 w-1.5 animate-blink rounded-full bg-violet-500 dark:bg-violet-300 [animation-delay:0.15s]" />
                        <span className="h-1.5 w-1.5 animate-blink rounded-full bg-violet-500 dark:bg-violet-300 [animation-delay:0.3s]" />
                      </div>
                    </div>
                  </div>
                )}

                <div ref={messagesEndRef} />
              </div>
            </div>
          </ContextMenuTrigger>

          <ContextMenuContent className="w-64 border-foreground/10 bg-popover/95 backdrop-blur-xl">
            <ContextMenuLabel className="px-2 py-1.5 text-[11px] font-medium text-muted-foreground">
              {t("selectedMessages")}: {selectedCount}
            </ContextMenuLabel>
            <ContextMenuSeparator />
            <ContextMenuItem disabled={!canReply} onSelect={handleReplySelected}>
              <CornerUpLeft className="h-4 w-4" />
              {t("reply")}
            </ContextMenuItem>
            <ContextMenuItem disabled={!canEdit} onSelect={handleEditSelected}>
              <Pencil className="h-4 w-4" />
              {t("editMessage")}
            </ContextMenuItem>
            <ContextMenuItem disabled={!canForward} onSelect={handleForwardSelected}>
              <Forward className="h-4 w-4" />
              {t("forward")} ({selectedCount})
            </ContextMenuItem>
            <ContextMenuItem disabled={!canPin} onSelect={handlePinSelected}>
              {allSelectedPinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />}
              {allSelectedPinned ? t("unpinMessage") : t("pinMessage")} ({selectedCount})
            </ContextMenuItem>
            <ContextMenuItem disabled={!canFavorite} onSelect={handleFavoriteSelected}>
              <Star className="h-4 w-4" />
              {t("addToFavorites")}
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem
              variant="destructive"
              onSelect={() => requestDelete("self")}
            >
              <Trash2 className="h-4 w-4" />
              {t("deleteForMe")} ({selectedCount})
            </ContextMenuItem>
            <ContextMenuItem
              variant="destructive"
              disabled={!allSelectedOwn}
              onSelect={() => requestDelete("everyone")}
            >
              <Trash2 className="h-4 w-4" />
              {t("deleteForEveryone")} ({selectedCount})
            </ContextMenuItem>
            <ContextMenuItem
              variant="destructive"
              disabled={!allSelectedOwn}
              onSelect={() => requestDelete("contact")}
            >
              <Trash2 className="h-4 w-4" />
              {t("deleteForContact")} ({selectedCount})
            </ContextMenuItem>
            <ContextMenuSeparator />
            <ContextMenuItem
              onSelect={(event) => {
                event.preventDefault();
                handleSelectAll();
              }}
            >
              <CheckCheck className="h-4 w-4" />
              {t("selectAllMessages")}
            </ContextMenuItem>
            <ContextMenuItem onSelect={clearSelection}>
              <X className="h-4 w-4" />
              {t("clearSelection")}
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>

        {notice && (
          <div className="pointer-events-none absolute bottom-4 left-1/2 z-30 -translate-x-1/2 animate-fade-in rounded-full border border-foreground/10 bg-background/95 px-4 py-2 text-xs font-medium text-foreground shadow-lg backdrop-blur-xl">
            {notice}
          </div>
        )}
      </div>

      <AlertDialog
        open={Boolean(confirmDelete)}
        onOpenChange={(open) => {
          if (!open) setConfirmDelete(null);
        }}
      >
        <AlertDialogContent className="rounded-2xl border-foreground/10 bg-background/95 backdrop-blur-2xl sm:max-w-md">
          <AlertDialogHeader>
            <div className="mb-1 flex h-10 w-10 items-center justify-center rounded-xl bg-red-500/10 text-red-500">
              <Trash2 className="h-5 w-5" />
            </div>
            <AlertDialogTitle>{t("deleteMessagesTitle")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("selectedMessages")}: {confirmDelete?.count ?? 0}. {deleteDescription}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("cancel")}</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              onClick={() => void handleConfirmDelete()}
            >
              {t("deleteSelected")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ForwardDialog
        open={forwardOpen}
        onClose={handleCloseForward}
        contacts={contacts}
        selectedCount={forwardIds.length}
        onForward={handleForwardToContact}
        t={t}
      />

      <PinnedMessagesDialog
        open={pinnedOpen}
        onClose={() => setPinnedOpen(false)}
        messages={messages}
        pinnedIds={pinnedMessageIds}
        currentUserId={currentUserId}
        contactName={contact.name}
        onJump={scrollToMessage}
        onUnpin={handleUnpinMessage}
        t={t}
      />

      <MediaGalleryDialog
        open={galleryOpen}
        onClose={() => setGalleryOpen(false)}
        messages={messages}
        currentUserId={currentUserId}
        contactName={contact.name}
        onDownloadFile={onDecryptAndDownloadFile}
        onGetFileData={onDecryptAndGetFileData}
        t={t}
      />
    </>
  );
}
