import { useEffect, useState } from "react";
import {
  Download,
  Ghost,
  MessageSquareLock,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  RefreshCw,
  Search,
  Settings,
  Sparkles,
} from "lucide-react";
import { ChatArea } from "./chat-area";
import { ChatBackdrop } from "./chat-backdrop";
import { ContactsSidebar } from "./contacts-sidebar";
import { DeviceIdHeader } from "./device-id-header";
import { GlobalSearchDialog } from "./GlobalSearchDialog";
import { MessageInput } from "./message-input";
import { PinLockScreen } from "./PinLockScreen";
import { ProfileModal } from "./profile-card";
import { ProfileAvatar } from "./profile-decor";
import { BadgeStack } from "./profile-badges";
import { SettingsModal } from "./SettingsModal";
import { avatarDataUri } from "../lib/avatar";
import { compressImage } from "../lib/image";
import { createDefaultProfile, type UserProfile } from "../lib/profile";
import { initializeNotifications, setUnreadTitle } from "../lib/notifications";
import {
  loadDrafts,
  loadPinnedMessages,
  saveDrafts,
  savePinnedMessages,
  updatePinnedIds,
  type DraftMap,
  type PinMap,
} from "../lib/chat-store";
import { createReplySnapshot, type MessageReply } from "../lib/message-actions";
import { cn } from "../lib/utils";
import { useDemoChat } from "../hooks/useDemoChat";
import { usePrivacyLock } from "../hooks/usePrivacyLock";
import type { AutoUpdaterController } from "../hooks/useAutoUpdater";
import type { Message, useMyServerChat } from "../hooks/useMyServerChat";
import { getUpdateProgressPercent } from "../lib/updater";

type ChatController = ReturnType<typeof useMyServerChat> | ReturnType<typeof useDemoChat>;

const EMPTY_PINNED_IDS: string[] = [];

interface ProfileTarget {
  profile: UserProfile;
  deviceId: string;
  isOwn: boolean;
  online?: boolean;
}

interface ChatWorkspaceProps {
  chat: ChatController;
  onSwitchMode: () => void;
  demo?: boolean;
  updater: AutoUpdaterController;
}

function EmptyChat({ t }: { t: (key: string) => string }) {
  return (
    <div className="flex flex-1 items-center justify-center p-8">
      <div className="glass relative max-w-sm overflow-hidden rounded-[2rem] p-8 text-center">
        <div className="pointer-events-none absolute -right-16 -top-16 h-40 w-40 rounded-full bg-violet-500/20 blur-3xl" />
        <div className="mx-auto mb-5 flex h-16 w-16 animate-float items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500/25 to-cyan-400/20 text-violet-700 ring-1 ring-foreground/10 dark:text-violet-200">
          <MessageSquareLock className="h-7 w-7" />
        </div>
        <h2 className="text-lg font-semibold text-foreground">{t("emptyChatTitle")}</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          {t("selectChat")}
        </p>
        <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-foreground/10 bg-foreground/5 px-3 py-1.5 text-[11px] text-muted-foreground">
          <Sparkles className="h-3.5 w-3.5 text-violet-600 dark:text-violet-300" />
          {t("e2eeEnabled")}
        </div>
      </div>
    </div>
  );
}

export function ChatWorkspace({ chat, onSwitchMode, demo = false, updater }: ChatWorkspaceProps) {
  const [profileTarget, setProfileTarget] = useState<ProfileTarget | null>(null);
  const [replyTarget, setReplyTarget] = useState<Message | null>(null);
  const [editTarget, setEditTarget] = useState<Message | null>(null);
  const [editValue, setEditValue] = useState("");
  const [drafts, setDrafts] = useState<DraftMap>({});
  const [pins, setPins] = useState<PinMap>({});
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(() => !chat.recipientId);
  const [actionNotice, setActionNotice] = useState<string | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [focusRequest, setFocusRequest] = useState<{
    contactId: string;
    messageId: string;
    nonce: number;
  } | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("invisible-sidebar-collapsed") === "1";
    } catch {
      return false;
    }
  });
  const privacy = usePrivacyLock(chat.myDeviceId || "local");
  const ownerId = chat.myDeviceId || "local";
  const updateVersion = updater.state.update?.version || "";
  const updatePercent = getUpdateProgressPercent(updater.state.progress);
  const showUpdateBanner =
    updater.state.isDesktop &&
    (updater.state.phase === "available" ||
      updater.state.phase === "downloading" ||
      updater.state.phase === "ready" ||
      updater.state.phase === "restart-required");
  const myProfile = chat.myProfile || createDefaultProfile(chat.myNickname, chat.myAvatar);
  const contact = chat.currentContact
    ? { ...chat.currentContact, action: chat.currentAction || undefined }
    : null;
  const activePinnedIds = chat.recipientId
    ? pins[chat.recipientId] || EMPTY_PINNED_IDS
    : EMPTY_PINNED_IDS;

  useEffect(() => {
    setDrafts(loadDrafts(ownerId));
    setPins(loadPinnedMessages(ownerId));
  }, [ownerId]);

  useEffect(() => {
    setReplyTarget(null);
    setEditTarget(null);
    setEditValue("");
    setMobileSidebarOpen(!chat.recipientId);
  }, [chat.recipientId]);

  useEffect(() => {
    if (!editTarget) return;
    if (!chat.messages.some((message) => message.id === editTarget.id)) {
      setEditTarget(null);
      setEditValue("");
    }
  }, [chat.messages, editTarget]);

  useEffect(() => {
    if (!actionNotice) return;
    const timer = setTimeout(() => setActionNotice(null), 2500);
    return () => clearTimeout(timer);
  }, [actionNotice]);

  useEffect(() => {
    try {
      localStorage.setItem("invisible-sidebar-collapsed", sidebarCollapsed ? "1" : "0");
    } catch {
      // Layout preference is optional; in-memory state still works.
    }
  }, [sidebarCollapsed]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (!privacy.isLocked) setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [privacy.isLocked]);

  useEffect(() => {
    if (privacy.isLocked) setSearchOpen(false);
  }, [privacy.isLocked]);

  useEffect(() => {
    if (!focusRequest) return;
    const timer = setTimeout(() => setFocusRequest(null), 1200);
    return () => clearTimeout(timer);
  }, [focusRequest]);

  const buildReply = (): MessageReply | undefined => {
    if (!replyTarget) return undefined;
    const senderName =
      replyTarget.senderId === chat.myDeviceId
        ? chat.myNickname || chat.t("you")
        : contact?.name || replyTarget.senderId;
    return createReplySnapshot(replyTarget, senderName);
  };

  const replyPreview = replyTarget ? buildReply() ?? null : null;
  const activeContactId = chat.recipientId;
  const draftValue = editTarget
    ? editValue
    : activeContactId
      ? drafts[activeContactId] || ""
      : "";

  const clearDraftFor = (contactId: string) => {
    setDrafts((prev) => {
      if (!(contactId in prev)) return prev;
      const next = { ...prev };
      delete next[contactId];
      saveDrafts(ownerId, next);
      return next;
    });
  };

  const handleDraftChange = (value: string) => {
    if (editTarget) {
      setEditValue(value);
      return;
    }
    if (!activeContactId) return;
    setDrafts((prev) => {
      const next = { ...prev };
      if (value) next[activeContactId] = value;
      else delete next[activeContactId];
      saveDrafts(ownerId, next);
      return next;
    });
  };

  const startEdit = (message: Message) => {
    if (message.type !== "text" || message.senderId !== chat.myDeviceId) return;
    setReplyTarget(null);
    setEditTarget(message);
    setEditValue(message.content || "");
  };

  const cancelEdit = () => {
    setEditTarget(null);
    setEditValue("");
  };

  const startReply = (message: Message) => {
    if (editTarget) cancelEdit();
    setReplyTarget(message);
  };

  const handlePinMessages = (ids: string[], pinned: boolean) => {
    if (!activeContactId) return;
    setPins((prev) => {
      const next = updatePinnedIds(prev, activeContactId, ids, pinned);
      savePinnedMessages(ownerId, next);
      return next;
    });
  };

  const handleSendMessage = (text: string) => {
    if (editTarget) {
      const targetId = editTarget.id;
      void (async () => {
        const saved = await chat.editMessage(targetId, text);
        if (saved) {
          setEditTarget(null);
          setEditValue("");
        } else {
          setActionNotice(chat.t("messageEditFailed"));
        }
      })();
      return;
    }
    const reply = buildReply();
    const contactId = chat.recipientId;
    void chat.sendTextMessage(text, reply);
    setReplyTarget(null);
    if (contactId) clearDraftFor(contactId);
  };

  const handleSendFile = async (
    file: File,
    options?: { duration?: number },
  ) => {
    const reply = buildReply();
    const sent = await chat.sendFileMessage(file, { ...options, replyTo: reply });
    if (sent !== false) setReplyTarget(null);
    return sent;
  };
  const openOwnProfile = () => {
    setProfileTarget({
      profile: { ...myProfile, nickname: chat.myNickname, avatar: chat.myAvatar },
      deviceId: chat.myDeviceId || "",
      isOwn: true,
      online: true,
    });
  };
  useEffect(() => {
    initializeNotifications();
    const totalUnread = chat.contacts.reduce((sum, item) => sum + (item.unread || 0), 0);
    setUnreadTitle(totalUnread);
  }, [chat.contacts]);

  const openContactProfile = () => {
    if (!contact) return;
    const profile = contact.profile
      ? {
          ...contact.profile,
          nickname: contact.name,
          avatar: contact.avatar || contact.profile.avatar,
        }
      : createDefaultProfile(contact.name, contact.avatar || null);
    setProfileTarget({
      profile,
      deviceId: contact.id,
      isOwn: false,
      online: contact.online,
    });
  };

  const handleSelectContact = (contactId: string) => {
    chat.handleSelectContact(contactId);
    setMobileSidebarOpen(false);
  };

  const handleAddContact = (id: string) => {
    if (!id.trim()) return;
    void chat.addContact(id);
    setMobileSidebarOpen(false);
  };

  const handleSearchSelectContact = (contactId: string) => {
    chat.handleSelectContact(contactId);
    cancelEdit();
    setMobileSidebarOpen(false);
    setSearchOpen(false);
  };

  const handleSearchSelectMessage = (contactId: string, message: Message) => {
    if (chat.recipientId !== contactId) chat.handleSelectContact(contactId);
    cancelEdit();
    setFocusRequest({ contactId, messageId: message.id, nonce: Date.now() });
    setMobileSidebarOpen(false);
    setSearchOpen(false);
  };

  if (privacy.isLocked && privacy.hasPin) {
    return (
      <PinLockScreen
        nickname={chat.myNickname}
        avatar={chat.myAvatar}
        decoration={myProfile.avatarDecoration}
        onUnlock={privacy.unlock}
        onLogout={() => {
          privacy.removePin();
          chat.handleLogout();
        }}
        t={chat.t}
      />
    );
  }

  return (
    <div className="relative flex h-screen overflow-hidden bg-background text-foreground">
      <ChatBackdrop />
      {mobileSidebarOpen && chat.recipientId && (
        <button
          type="button"
          onClick={() => setMobileSidebarOpen(false)}
          className="fixed inset-0 z-30 bg-black/40 backdrop-blur-sm md:hidden"
          aria-label={chat.t("close") || "Close"}
        />
      )}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex h-full shrink-0 flex-col border-r border-foreground/5 bg-sidebar/95 backdrop-blur-2xl transition-[width,transform] duration-200 ease-out md:inset-auto md:relative md:z-10 md:translate-x-0 md:bg-sidebar/70",
          sidebarCollapsed ? "w-[4.75rem]" : "w-[22rem] max-w-[86vw] md:max-w-none",
          mobileSidebarOpen ? "translate-x-0" : "-translate-x-full md:translate-x-0",
        )}
      >
        {sidebarCollapsed ? (
          <div className="flex h-full flex-col items-center gap-2.5 px-3 py-5">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              title={chat.t("expandSidebar")}
              aria-label={chat.t("expandSidebar")}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-foreground/5 bg-foreground/[0.03] text-muted-foreground transition hover:border-foreground/10 hover:bg-foreground/[0.06] hover:text-foreground"
            >
              <PanelLeftOpen className="h-4.5 w-4.5" />
            </button>
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              title={chat.t("globalSearch")}
              aria-label={chat.t("globalSearch")}
              className="flex h-10 w-10 items-center justify-center rounded-xl border border-foreground/5 bg-foreground/[0.03] text-muted-foreground transition hover:border-foreground/10 hover:bg-foreground/[0.06] hover:text-foreground"
            >
              <Search className="h-4 w-4" />
            </button>
            <div className="mt-1 flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-cyan-400 shadow-glow-sm">
              <Ghost className="h-5 w-5 text-white" />
            </div>
            <button
              type="button"
              onClick={() => chat.setIsSettingsOpen(true)}
              title={chat.t("settings")}
              aria-label={chat.t("settings")}
              className="mt-auto rounded-full transition hover:opacity-85"
            >
              <ProfileAvatar
                src={chat.myAvatar || avatarDataUri(chat.myNickname)}
                alt={chat.myNickname}
                decoration={myProfile.avatarDecoration}
                shape="circle"
                className="h-10 w-10"
                imageClassName="ring-2 ring-foreground/10"
              />
            </button>
          </div>
        ) : (
          <>
            <div className="px-5 pb-3 pt-5">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.28em] text-muted-foreground/60">
                    Invisible
                  </p>
                  <h1 className="mt-1 text-xl font-semibold tracking-tight">
                    {chat.t("chats")}
                  </h1>
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setSearchOpen(true)}
                    title={chat.t("globalSearch")}
                    aria-label={chat.t("globalSearch")}
                    className="flex h-9 w-9 items-center justify-center rounded-xl border border-foreground/5 bg-foreground/[0.03] text-muted-foreground transition hover:border-foreground/10 hover:bg-foreground/[0.06] hover:text-foreground"
                  >
                    <Search className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSidebarCollapsed(true)}
                    title={chat.t("collapseSidebar")}
                    aria-label={chat.t("collapseSidebar")}
                    className="flex h-9 w-9 items-center justify-center rounded-xl border border-foreground/5 bg-foreground/[0.03] text-muted-foreground transition hover:border-foreground/10 hover:bg-foreground/[0.06] hover:text-foreground"
                  >
                    <PanelLeftClose className="h-4 w-4" />
                  </button>
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-cyan-400 shadow-glow-sm">
                    <Ghost className="h-5 w-5 text-white" />
                  </div>
                </div>
              </div>

              <div className="mt-4 flex items-center gap-2 rounded-2xl border border-foreground/10 bg-foreground/[0.04] px-3 py-2.5 transition focus-within:border-violet-400/40 focus-within:bg-foreground/[0.07] focus-within:shadow-glow-sm">
                <Search className="h-4 w-4 shrink-0 text-muted-foreground" />
                <input
                  type="text"
                  value={chat.contactInput}
                  onChange={(event) => chat.setContactInput(event.target.value)}
                  placeholder={chat.t("enterDeviceIdPlaceholder")}
                  className="w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground/60"
                  onKeyDown={(event) => {
                    if (event.key === "Enter") handleAddContact(chat.contactInput);
                  }}
                />
                <button
                  type="button"
                  onClick={() => handleAddContact(chat.contactInput)}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-foreground/[0.08] text-muted-foreground transition hover:bg-violet-500/20 hover:text-violet-700 dark:hover:text-violet-200"
                  aria-label={chat.t("add")}
                >
                  <Plus className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-hidden px-2 pb-2">
              <ContactsSidebar
                contacts={chat.contacts}
                selectedContactId={chat.recipientId}
                onSelectContact={handleSelectContact}
                onDeleteContact={chat.deleteContact}
                onBlockContact={chat.blockContact}
                onDeleteContacts={chat.deleteContacts}
                onBlockContacts={chat.blockContacts}
                onMuteContacts={chat.setContactsMuted}
                mutedContactIds={chat.mutedContactIds}
                contactActions={chat.contactActions}
                language={chat.language === "en" ? "en" : "ru"}
                t={chat.t}
              />
            </div>

            <div className="border-t border-foreground/5 p-3">
              <button
                type="button"
                onClick={() => chat.setIsSettingsOpen(true)}
                className="flex w-full items-center gap-3 rounded-2xl border border-foreground/5 bg-foreground/[0.03] p-3 text-left transition hover:border-foreground/10 hover:bg-foreground/[0.06]"
              >
                <ProfileAvatar
                  src={chat.myAvatar || avatarDataUri(chat.myNickname)}
                  alt={chat.myNickname}
                  decoration={myProfile.avatarDecoration}
                  shape="circle"
                  className="h-10 w-10"
                  imageClassName="ring-2 ring-foreground/10"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex min-w-0 items-center gap-1.5">
                    <p className="truncate text-sm font-semibold text-foreground">
                      {chat.myNickname}
                    </p>
                    <BadgeStack
                      profile={myProfile}
                      language={chat.language === "en" ? "en" : "ru"}
                      limit={2}
                    />
                  </div>
                  <p className="truncate text-xs text-muted-foreground">
                    {chat.myDeviceId}
                  </p>
                </div>
                <Settings className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button>
            </div>
          </>
        )}
      </aside>

      <main className="relative z-10 flex min-w-0 flex-1 flex-col">
        <DeviceIdHeader
          deviceId={chat.myDeviceId!}
          nickname={chat.myNickname}
          avatar={chat.myAvatar}
          profile={myProfile}
          language={chat.language === "en" ? "en" : "ru"}
          onOpenSettings={() => chat.setIsSettingsOpen(true)}
          onOpenProfile={openOwnProfile}
          onLock={privacy.hasPin ? privacy.lock : undefined}
          t={chat.t}
        />

        {demo && (
          <div className="mx-3 mt-2 flex items-start gap-2 rounded-xl border border-violet-400/15 bg-violet-500/10 px-3 py-2 text-xs text-violet-700 dark:text-violet-200/90 sm:mx-5 sm:mt-3 sm:px-4">
            <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <div className="min-w-0">
              <p>{chat.t("demoBanner")}</p>
              <p className="mt-0.5 text-[10px] leading-relaxed text-violet-700/70 dark:text-violet-200/60">
                {chat.t("demoReplyInfo")}
              </p>
            </div>
          </div>
        )}

        {showUpdateBanner && (
          <div
            className={cn(
              "mx-3 mt-2 flex flex-wrap items-center gap-2 rounded-xl border px-3 py-2 text-xs sm:mx-5 sm:mt-3 sm:px-4",
              updater.state.phase === "ready" ||
                updater.state.phase === "restart-required"
                ? "border-emerald-400/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-200"
                : "border-violet-400/15 bg-violet-500/10 text-violet-700 dark:text-violet-200",
            )}
          >
            <Sparkles className="h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 flex-1">
              {updater.state.phase === "ready"
                ? chat.t("updateBannerReady").replace("{version}", updateVersion)
                : updater.state.phase === "restart-required"
                  ? chat.t("updateStatusRestartRequired")
                  : updater.state.phase === "downloading"
                    ? updatePercent !== null
                      ? chat
                          .t("updateBannerDownloading")
                          .replace("{version}", updateVersion)
                          .replace("{percent}", String(updatePercent))
                      : chat
                          .t("updateBannerDownloadingNoPercent")
                          .replace("{version}", updateVersion)
                    : chat.t("updateBannerAvailable").replace("{version}", updateVersion)}
            </span>
            {updater.state.phase === "downloading" && (
              <span className="shrink-0 text-[11px] font-semibold">
                {updatePercent !== null ? `${updatePercent}%` : "…"}
              </span>
            )}
            {updater.state.phase === "available" && (
              <button
                type="button"
                onClick={() => void updater.downloadUpdate()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-violet-600 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-violet-500"
              >
                <Download className="h-3 w-3" />
                {chat.t("updateBannerDownload")}
              </button>
            )}
            {updater.state.phase === "ready" && (
              <button
                type="button"
                onClick={() => void updater.installUpdate()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-500 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-emerald-600"
              >
                <RefreshCw className="h-3 w-3" />
                {chat.t("installAndRestart")}
              </button>
            )}
            {updater.state.phase === "restart-required" && (
              <button
                type="button"
                onClick={() => void updater.relaunchApp()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-emerald-500 px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-emerald-600"
              >
                <RefreshCw className="h-3 w-3" />
                {chat.t("restartApp")}
              </button>
            )}
          </div>
        )}

        {!chat.recipientId ? (
          <EmptyChat t={chat.t} />
        ) : (
          <>
            <ChatArea
              contact={contact}
              messages={chat.messages}
              currentUserId={chat.myDeviceId!}
              onDecryptAndDownloadFile={chat.downloadDecryptedFile}
              onDecryptAndGetFileData={chat.decryptFileData}
              onOpenProfile={openContactProfile}
              onReply={startReply}
              onDeleteMessages={chat.deleteMessages}
              contacts={chat.contacts}
              onForwardMessages={chat.forwardMessages}
              onToggleReaction={chat.toggleReaction}
              onEditMessage={startEdit}
              onPinMessages={handlePinMessages}
              pinnedMessageIds={activePinnedIds}
              unreadAnchorId={chat.unreadAnchorId}
              onOpenSidebar={() => setMobileSidebarOpen(true)}
              focusMessageRequest={
                focusRequest && focusRequest.contactId === chat.recipientId
                  ? focusRequest
                  : null
              }
              language={chat.language === "en" ? "en" : "ru"}
              t={chat.t}
            />
            <MessageInput
              onSendMessage={handleSendMessage}
              onSendFile={handleSendFile}
              onTyping={chat.handleTyping}
              disabled={chat.isInputDisabled}
              t={chat.t}
              favoritesOwnerId={chat.myDeviceId || "local"}
              language={chat.language === "en" ? "en" : "ru"}
              replyTo={replyPreview}
              onCancelReply={() => setReplyTarget(null)}
              draft={draftValue}
              onDraftChange={handleDraftChange}
              editing={editTarget ? { id: editTarget.id } : null}
              onCancelEdit={cancelEdit}
            />
          </>
        )}
      </main>

      <SettingsModal
        isOpen={chat.isSettingsOpen}
        onClose={() => chat.setIsSettingsOpen(false)}
        currentNickname={chat.myNickname}
        onUpdateNickname={chat.updateNickname}
        currentTheme={chat.theme}
        onToggleTheme={() => chat.setTheme(chat.theme === "dark" ? "light" : "dark")}
        onToggleLanguage={chat.toggleLanguage}
        currentLanguage={chat.language}
        onLogout={chat.handleLogout}
        avatar={chat.myAvatar}
        onAvatarChange={chat.updateAvatar}
        blockedList={chat.blockedList}
        onUnblock={chat.unblockContact}
        onSwitchMode={onSwitchMode}
        onExportKeys={chat.handleExportKeys}
        onImportKeys={chat.handleImportKeys}
        t={chat.t}
        compressImage={compressImage}
        deviceId={chat.myDeviceId || undefined}
        demo={demo}
        profile={myProfile}
        onUpdateProfile={chat.updateProfile}
        privacyPreferences={privacy.preferences}
        onUpdatePrivacyPreferences={privacy.updatePreferences}
        onSetPin={privacy.setPin}
        onRemovePin={privacy.removePin}
        onLockNow={privacy.lock}
        updater={updater}
      />

      <ProfileModal
        isOpen={Boolean(profileTarget)}
        onClose={() => setProfileTarget(null)}
        profile={profileTarget?.profile ?? null}
        deviceId={profileTarget?.deviceId}
        language={chat.language === "en" ? "en" : "ru"}
        t={chat.t}
        isOwn={profileTarget?.isOwn}
        online={profileTarget?.online}
        onEdit={
          profileTarget?.isOwn
            ? () => {
                setProfileTarget(null);
                chat.setIsSettingsOpen(true);
              }
            : undefined
        }
      />

      <GlobalSearchDialog
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        contacts={chat.contacts}
        messagesByContact={chat.messagesByContact}
        language={chat.language === "en" ? "en" : "ru"}
        t={chat.t}
        onSelectContact={handleSearchSelectContact}
        onSelectMessage={handleSearchSelectMessage}
      />

      {actionNotice && (
        <div className="pointer-events-none fixed bottom-24 left-1/2 z-[60] -translate-x-1/2 animate-fade-in rounded-full border border-foreground/10 bg-background/95 px-4 py-2 text-xs font-medium text-foreground shadow-lg backdrop-blur-xl">
          {actionNotice}
        </div>
      )}
    </div>
  );
}
