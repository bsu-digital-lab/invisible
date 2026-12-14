import {
  memo,
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  Ban,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Loader2,
  MousePointer2,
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
import { avatarDataUri } from "../lib/avatar";
import type { UserProfile } from "../lib/profile";
import { cn } from "@/lib/utils";
import { BadgeStack } from "./profile-badges";

const LONG_PRESS_MS = 360;
const LONG_PRESS_MOVE_TOLERANCE = 6;
const CLICK_SUPPRESS_MS = 350;
const AUTO_SCROLL_EDGE = 36;
const AUTO_SCROLL_MAX_STEP = 18;

export interface Contact {
  id: string;
  name: string;
  avatar?: string;
  lastMessage: string;
  timestamp: string;
  unread?: number;
  online?: boolean;
  profile?: UserProfile;
}

interface ContactItemProps {
  contact: Contact;
  index: number;
  selectedContactId: string | null;
  action?: string;
  muted: boolean;
  selectionMode: boolean;
  isMultiSelected: boolean;
  onRowClick: (
    event: ReactMouseEvent<HTMLButtonElement>,
    contactId: string,
    index: number,
  ) => void;
  onPointerDown: (
    event: ReactPointerEvent<HTMLButtonElement>,
    contactId: string,
    index: number,
  ) => void;
  onDeleteContact: (contactId: string) => void;
  onBlockContact: (contactId: string) => void;
  language?: "ru" | "en";
  t: (key: string) => string;
}

const ContactItem = memo(
  ({
    contact,
    index,
    selectedContactId,
    action,
    muted,
    selectionMode,
    isMultiSelected,
    onRowClick,
    onPointerDown,
    onDeleteContact,
    onBlockContact,
    language = "ru",
    t,
  }: ContactItemProps) => {
    const getActionText = (value: string) => {
      switch (value) {
        case "typing":
          return t("typing");
        case "uploading":
          return t("uploadingStatus");
        case "recording":
          return t("recordingStatus");
        default:
          return "";
      }
    };

    const actionText = action ? getActionText(action) : "";
    const isActive = selectedContactId === contact.id;

    return (
      <div
        className="group relative select-none"
        data-contact-id={contact.id}
        data-contact-index={index}
        data-muted={muted || undefined}
        data-selected={isMultiSelected || undefined}
      >
        <button
          type="button"
          onClick={(event) => onRowClick(event, contact.id, index)}
          onPointerDown={(event) => onPointerDown(event, contact.id, index)}
          onDragStart={(event) => event.preventDefault()}
          aria-pressed={selectionMode ? isMultiSelected : undefined}
          className={cn(
            "relative flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition duration-200",
            selectionMode
              ? isMultiSelected
                ? "bg-violet-500/10 ring-1 ring-violet-400/30"
                : "hover:bg-foreground/[0.04]"
              : isActive
                ? "bg-gradient-to-r from-violet-500/15 via-indigo-500/10 to-transparent ring-1 ring-violet-400/20"
                : "hover:bg-foreground/[0.04]",
          )}
        >
          {isActive && !selectionMode && (
            <span className="absolute left-0 top-1/2 h-7 w-0.5 -translate-y-1/2 rounded-full bg-gradient-to-b from-violet-400 to-cyan-400" />
          )}

          {selectionMode && (
            <span
              aria-hidden="true"
              className={cn(
                "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition",
                isMultiSelected
                  ? "border-violet-400 bg-violet-500 text-white shadow-glow-sm"
                  : "border-foreground/20 bg-foreground/5 text-transparent",
              )}
            >
              <Check className="h-3 w-3" strokeWidth={3} />
            </span>
          )}

          <div className="relative shrink-0">
            <Avatar className="h-11 w-11 ring-2 ring-foreground/5">
              <AvatarImage
                src={contact.avatar || avatarDataUri(contact.name)}
                alt={contact.name}
                draggable={false}
              />
              <AvatarFallback className="bg-gradient-to-br from-violet-500 to-cyan-400 text-sm font-semibold text-white">
                {contact.name.slice(0, 2).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            {contact.online && (
              <span className="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full border-2 border-sidebar bg-emerald-400 shadow-[0_0_10px_rgba(52,211,153,0.8)]" />
            )}
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <span
                  className={cn(
                    "truncate text-sm font-medium",
                    isActive || isMultiSelected ? "text-foreground" : "text-foreground/90",
                  )}
                >
                  {contact.name}
                </span>
                <BadgeStack profile={contact.profile} language={language} limit={2} />
              </div>
              <span className="flex shrink-0 items-center gap-1 text-[11px] text-muted-foreground/60">
                {muted && (
                  <BellOff
                    className="h-3 w-3 text-muted-foreground/70"
                    aria-label={t("notificationsMuted")}
                  >
                    <title>{t("notificationsMuted")}</title>
                  </BellOff>
                )}
                {contact.timestamp}
              </span>
            </div>
            <div className="mt-0.5 flex items-center gap-2">
              <p
                className={cn(
                  "truncate text-xs",
                  actionText
                    ? "text-violet-600 dark:text-violet-300"
                    : "text-muted-foreground/70",
                )}
              >
                {actionText || contact.lastMessage}
              </p>
              {!!contact.unread && contact.unread > 0 && (
                <span className="ml-auto flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-cyan-400 px-1.5 text-[10px] font-bold text-white shadow-glow-sm">
                  {contact.unread}
                </span>
              )}
            </div>
          </div>
        </button>

        <div
          className={cn(
            "absolute right-2 top-1/2 flex -translate-y-1/2 gap-1 transition-opacity duration-200",
            selectionMode ? "hidden" : "opacity-0 group-hover:opacity-100",
          )}
        >
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onBlockContact(contact.id);
            }}
            className="rounded-lg bg-black/40 p-1.5 text-muted-foreground backdrop-blur-md transition hover:bg-red-500/20 hover:text-red-600 dark:hover:text-red-300"
            aria-label={t("block")}
            title={t("block")}
          >
            <Ban className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onDeleteContact(contact.id);
            }}
            className="rounded-lg bg-black/40 p-1.5 text-muted-foreground backdrop-blur-md transition hover:bg-foreground/10 hover:text-foreground"
            aria-label={t("deleteContact")}
            title={t("deleteContact")}
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    );
  },
);

ContactItem.displayName = "ContactItem";

interface ContactsSidebarProps {
  contacts: Contact[];
  selectedContactId: string | null;
  onSelectContact: (contactId: string) => void;
  onDeleteContact: (contactId: string) => void;
  onBlockContact: (contactId: string) => void;
  onDeleteContacts: (contactIds: string[]) => void | Promise<void>;
  onBlockContacts: (contactIds: string[]) => void | Promise<void>;
  onMuteContacts: (contactIds: string[], muted: boolean) => void;
  mutedContactIds: string[];
  contactActions?: Record<string, string>;
  language?: "ru" | "en";
  t: (key: string) => string;
}

interface ConfirmAction {
  type: "delete" | "block";
  ids: string[];
}

export function ContactsSidebar({
  contacts,
  selectedContactId,
  onSelectContact,
  onDeleteContact,
  onBlockContact,
  onDeleteContacts,
  onBlockContacts,
  onMuteContacts,
  mutedContactIds,
  contactActions = {},
  language = "ru",
  t,
}: ContactsSidebarProps) {
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmAction, setConfirmAction] = useState<ConfirmAction | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const rootRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const longPressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pressRef = useRef<{
    pointerId: number;
    contactId: string;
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
  const selectedIdsRef = useRef(selectedIds);
  const contactsRef = useRef(contacts);
  const mutedContactIdsRef = useRef(mutedContactIds);
  const selectionModeRef = useRef(selectionMode);

  selectedIdsRef.current = selectedIds;
  contactsRef.current = contacts;
  mutedContactIdsRef.current = mutedContactIds;
  selectionModeRef.current = selectionMode;

  const clearSelection = useCallback(() => {
    const empty = new Set<string>();
    selectedIdsRef.current = empty;
    setSelectedIds(empty);
    selectionModeRef.current = false;
    setSelectionMode(false);
    setMenuOpen(false);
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

  const updateRangeFromPoint = useCallback(
    (x: number, y: number) => {
      if (!pressRef.current?.active) return;
      const list = listRef.current;
      if (!list) return;

      const listContacts = contactsRef.current;
      if (listContacts.length === 0) return;

      const listRect = list.getBoundingClientRect();
      const element = document.elementFromPoint(x, y);
      const row = element?.closest<HTMLElement>("[data-contact-id]");
      let index = -1;

      if (row && list.contains(row)) {
        const parsed = Number(row.dataset.contactIndex);
        if (Number.isFinite(parsed)) index = parsed;
      } else if (y < listRect.top) {
        index = 0;
      } else if (y > listRect.bottom) {
        index = listContacts.length - 1;
      } else {
        const rows = Array.from(
          list.querySelectorAll<HTMLElement>("[data-contact-id]"),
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
            const parsed = Number(candidate.dataset.contactIndex);
            if (Number.isFinite(parsed)) index = parsed;
          }
        });
      }

      if (index < 0) return;
      index = Math.max(0, Math.min(listContacts.length - 1, index));
      if (index === rangeEndRef.current) return;

      rangeEndRef.current = index;
      const start = Math.min(anchorIndexRef.current, index);
      const end = Math.max(anchorIndexRef.current, index);
      const next = new Set(
        listContacts.slice(start, end + 1).map((contact) => contact.id),
      );
      selectedIdsRef.current = next;
      setSelectedIds(next);
    },
    [],
  );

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
      event: ReactPointerEvent<HTMLButtonElement>,
      contactId: string,
      index: number,
    ) => {
      if (event.button !== 0) return;
      if (event.pointerType === "touch") return;

      cancelActiveDrag();

      const press = {
        pointerId: event.pointerId,
        contactId,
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
        const next = new Set([contactId]);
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
      event: ReactMouseEvent<HTMLButtonElement>,
      contactId: string,
      index: number,
    ) => {
      if (Date.now() < suppressClickUntilRef.current) return;

      const additive = event.ctrlKey || event.metaKey;
      if (additive) {
        const next = new Set(selectedIdsRef.current);
        if (next.has(contactId)) next.delete(contactId);
        else next.add(contactId);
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
          contactsRef.current
            .slice(start, end + 1)
            .map((contact) => contact.id),
        );
        selectedIdsRef.current = next;
        setSelectedIds(next);
        rangeEndRef.current = index;
        return;
      }

      if (selectionModeRef.current) {
        const next = new Set(selectedIdsRef.current);
        if (next.has(contactId)) next.delete(contactId);
        else next.add(contactId);
        selectedIdsRef.current = next;
        setSelectedIds(next);
        return;
      }

      onSelectContact(contactId);
    },
    [onSelectContact],
  );

  const handleListContextMenu = useCallback(
    (event: ReactMouseEvent<HTMLDivElement>) => {
      const target = event.target as HTMLElement;
      const row = target.closest<HTMLElement>("[data-contact-id]");
      if (!row) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }

      const contactId = row.dataset.contactId;
      if (!contactId) return;
      const parsedIndex = Number(row.dataset.contactIndex);
      const index = Number.isFinite(parsedIndex) ? parsedIndex : 0;

      if (!selectedIdsRef.current.has(contactId)) {
        const next = new Set([contactId]);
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
    if (contactsRef.current.length === 0) return;
    const next = new Set(contactsRef.current.map((contact) => contact.id));
    selectedIdsRef.current = next;
    setSelectedIds(next);
    selectionModeRef.current = true;
    setSelectionMode(true);
    anchorIndexRef.current = 0;
    rangeEndRef.current = Math.max(0, contactsRef.current.length - 1);
  }, []);

  const handleToggleMute = useCallback(() => {
    const ids = [...selectedIdsRef.current];
    if (ids.length === 0) return;
    const allMuted = ids.every((id) => mutedContactIdsRef.current.includes(id));
    onMuteContacts(ids, !allMuted);
  }, [onMuteContacts]);

  const runDestructive = useCallback(
    async (type: "delete" | "block", ids: string[]) => {
      if (type === "delete") await onDeleteContacts(ids);
      else await onBlockContacts(ids);
      const current = selectedIdsRef.current;
      const stillSameSelection =
        current.size === ids.length && ids.every((id) => current.has(id));
      if (stillSameSelection) clearSelection();
    },
    [clearSelection, onBlockContacts, onDeleteContacts],
  );

  const requestDestructive = useCallback(
    (type: "delete" | "block") => {
      const ids = [...selectedIdsRef.current];
      if (ids.length === 0) return;
      if (ids.length === 1) {
        void runDestructive(type, ids);
        return;
      }
      setConfirmAction({ type, ids });
    },
    [runDestructive],
  );

  const handleConfirm = async () => {
    if (!confirmAction || actionBusy) return;
    setActionBusy(true);
    try {
      await runDestructive(confirmAction.type, confirmAction.ids);
      setConfirmAction(null);
    } finally {
      setActionBusy(false);
    }
  };

  useEffect(() => {
    setSelectedIds((prev) => {
      if (prev.size === 0) return prev;
      const available = new Set(contacts.map((contact) => contact.id));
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
  }, [contacts]);

  useEffect(() => {
    if (selectionMode && selectedIds.size === 0) {
      selectionModeRef.current = false;
      setSelectionMode(false);
    }
  }, [selectionMode, selectedIds.size]);

  useEffect(() => {
    if (selectedIds.size === 0 && menuOpen) setMenuOpen(false);
  }, [menuOpen, selectedIds.size]);

  useEffect(() => {
    if (!selectionMode) return;
    const onOutsidePointerDown = (event: PointerEvent) => {
      const target = event.target as HTMLElement | null;
      if (!target) return;
      if (rootRef.current?.contains(target)) return;
      if (target.closest('[data-slot="context-menu-content"]')) return;
      if (target.closest('[data-slot="alert-dialog-content"]')) return;
      if (target.closest('[data-slot="alert-dialog-overlay"]')) return;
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
      if (menuOpen || confirmAction) return;
      event.preventDefault();
      cancelActiveDrag();
      clearSelection();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    cancelActiveDrag,
    clearSelection,
    confirmAction,
    menuOpen,
    selectionMode,
  ]);

  useEffect(
    () => () => {
      cancelActiveDrag();
    },
    [cancelActiveDrag],
  );

  if (contacts.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center px-6 text-center">
        <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl border border-foreground/10 bg-foreground/5 text-2xl">
          👻
        </div>
        <p className="text-sm font-medium text-foreground">
          {t("noContactsTitle")}
        </p>
        <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
          {t("noContactsText")}
        </p>
      </div>
    );
  }

  const selectedContacts = contacts.filter((contact) =>
    selectedIds.has(contact.id),
  );
  const allSelectedMuted =
    selectedContacts.length > 0 &&
    selectedContacts.every((contact) => mutedContactIds.includes(contact.id));

  return (
    <div ref={rootRef} className="flex h-full min-h-0 flex-col">
      {selectionMode && (
        <div
          className="mb-2 rounded-xl border border-violet-400/20 bg-violet-500/10 px-3 py-2"
          onContextMenu={(event) => event.preventDefault()}
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-violet-700 dark:text-violet-200">
              {t("selectedChats")}: {selectedIds.size}
            </span>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={handleSelectAll}
                className="rounded-lg px-2 py-1 text-[11px] font-medium text-violet-700 transition hover:bg-violet-500/15 dark:text-violet-200"
              >
                {t("selectAllChats")}
              </button>
              <button
                type="button"
                onClick={clearSelection}
                className="flex h-6 w-6 items-center justify-center rounded-lg text-violet-700 transition hover:bg-violet-500/15 dark:text-violet-200"
                aria-label={t("clearSelection")}
                title={t("clearSelection")}
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
          <p className="mt-1 flex items-center gap-1 text-[10px] text-violet-700/60 dark:text-violet-200/60">
            <MousePointer2 className="h-3 w-3" />
            {t("bulkActionsHint")}
          </p>
        </div>
      )}

      <ContextMenu onOpenChange={setMenuOpen}>
        <ContextMenuTrigger asChild>
          <div
            ref={listRef}
            className="no-scrollbar min-h-0 flex-1 select-none overflow-y-auto"
            onContextMenuCapture={handleListContextMenu}
            onPointerDown={(event) => {
              if (!selectionModeRef.current) return;
              const target = event.target as HTMLElement;
              if (target.closest("[data-contact-id]")) return;
              clearSelection();
            }}
          >
            <div className="space-y-1">
              {contacts.map((contact, index) => (
                <ContactItem
                  key={contact.id}
                  contact={contact}
                  index={index}
                  selectedContactId={selectedContactId}
                  action={contactActions[contact.id]}
                  muted={mutedContactIds.includes(contact.id)}
                  selectionMode={selectionMode}
                  isMultiSelected={selectedIds.has(contact.id)}
                  onRowClick={handleRowClick}
                  onPointerDown={handlePointerDown}
                  onDeleteContact={onDeleteContact}
                  onBlockContact={onBlockContact}
                  language={language}
                  t={t}
                />
              ))}
            </div>
          </div>
        </ContextMenuTrigger>

        <ContextMenuContent className="w-60 border-foreground/10 bg-popover/95 backdrop-blur-xl">
          <ContextMenuLabel className="px-2 py-1.5 text-[11px] font-medium text-muted-foreground">
            {t("selectedChats")}: {selectedIds.size}
          </ContextMenuLabel>
          <ContextMenuSeparator />
          <ContextMenuItem
            variant="destructive"
            onSelect={() => requestDestructive("delete")}
          >
            <Trash2 className="h-4 w-4" />
            {t("deleteSelected")} ({selectedIds.size})
          </ContextMenuItem>
          <ContextMenuItem
            variant="destructive"
            onSelect={() => requestDestructive("block")}
          >
            <Ban className="h-4 w-4" />
            {t("block")} ({selectedIds.size})
          </ContextMenuItem>
          <ContextMenuItem onSelect={handleToggleMute}>
            {allSelectedMuted ? (
              <Bell className="h-4 w-4" />
            ) : (
              <BellOff className="h-4 w-4" />
            )}
            {allSelectedMuted
              ? t("unmuteNotifications")
              : t("muteNotifications")}
          </ContextMenuItem>
          <ContextMenuSeparator />
          <ContextMenuItem
            onSelect={(event) => {
              event.preventDefault();
              handleSelectAll();
            }}
          >
            <CheckCheck className="h-4 w-4" />
            {t("selectAllChats")}
          </ContextMenuItem>
          <ContextMenuItem onSelect={clearSelection}>
            <X className="h-4 w-4" />
            {t("clearSelection")}
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>

      <AlertDialog
        open={Boolean(confirmAction)}
        onOpenChange={(open) => {
          if (!open && !actionBusy) setConfirmAction(null);
        }}
      >
        <AlertDialogContent className="rounded-2xl border-foreground/10 bg-background/95 backdrop-blur-2xl sm:max-w-md">
          <AlertDialogHeader>
            <div
              className={cn(
                "mb-1 flex h-10 w-10 items-center justify-center rounded-xl",
                confirmAction?.type === "delete"
                  ? "bg-red-500/10 text-red-500"
                  : "bg-amber-500/10 text-amber-500",
              )}
            >
              {confirmAction?.type === "delete" ? (
                <Trash2 className="h-5 w-5" />
              ) : (
                <Ban className="h-5 w-5" />
              )}
            </div>
            <AlertDialogTitle>
              {confirmAction?.type === "delete"
                ? t("deleteChatsTitle")
                : t("blockChatsTitle")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("selectedChats")}: {confirmAction?.ids.length ?? 0}.{" "}
              {confirmAction?.type === "delete"
                ? t("deleteChatsDescription")
                : t("blockChatsDescription")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={actionBusy}>
              {t("cancel")}
            </AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={actionBusy}
              onClick={() => void handleConfirm()}
            >
              {actionBusy && (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              )}
              {confirmAction?.type === "delete"
                ? t("deleteSelected")
                : t("block")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
