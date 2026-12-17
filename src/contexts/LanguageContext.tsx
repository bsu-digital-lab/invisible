import { createContext, useContext, useState, useEffect, ReactNode } from 'react';

type Language = 'ru' | 'en';

interface Translations {
    [key: string]: { ru: string; en: string };
}

const translations: Translations = {
 settings: { ru: "Настройки", en: "Settings" },
 nickname: { ru: "Никнейм", en: "Nickname" },
 save: { ru: "Сохранить", en: "Save" },
 theme: { ru: "Тема", en: "Theme" },
 lightMode: { ru: "Светлая", en: "Light" },
 darkMode: { ru: "Тёмная", en: "Dark" },
 language: { ru: "Язык", en: "Language" },
 copy: { ru: "Копировать", en: "Copy" },
 copied: { ru: "Скопировано", en: "Copied" },
 deviceId: { ru: "Device ID", en: "Device ID" },
 online: { ru: "В сети", en: "Online" },
 offline: { ru: "Не в сети", en: "Offline" },
 enterDeviceId: { ru: "Введите ID собеседника", en: "Enter recipient ID" },
 typeMessage: { ru: "Сообщение...", en: "Message..." },
 send: { ru: "Отправить", en: "Send" },
 add: { ru: "Добавить", en: "Add" },
 chats: { ru: "Чаты", en: "Chats" },
 file: { ru: "Файл", en: "File" },
 download: { ru: "Скачать", en: "Download" },
 uploadingFile: { ru: "Отправка файла...", en: "Uploading..." },
 loading: { ru: "Загрузка...", en: "Loading..." },
 logout: { ru: "Выйти", en: "Logout" },
 avatar: { ru: "Аватар", en: "Avatar" },
 uploadAvatar: { ru: "Загрузить", en: "Upload" },
 blockedUsers: { ru: "Заблокированные пользователи", en: "Blocked users" },
 noBlockedUsers: { ru: "Нет заблокированных", en: "No blocked users" },
 unblock: { ru: "Разблокировать", en: "Unblock" },
 block: { ru: "Заблокировать", en: "Block" },
 welcomeSubtitle: { ru: "Ваш приватный мессенджер", en: "Your private messenger" },
 start: { ru: "Начать", en: "Start" },
 selectAuthMode: { ru: "Выберите способ входа", en: "Select login method" },
 myServer: { ru: "Cервер (Device ID)", en: "My server (Device ID)" },
 colleagueServer: { ru: "Сервер (логин/пароль)", en: "Colleague's server (login/password)" },
 switchMode: { ru: "Сменить способ подключения", en: "Switch connection method" },
 enterDeviceIdPlaceholder: { ru: "Введите ID устройства", en: "Enter device ID" },
 selectChat: { ru: "Выберите чат для начала общения", en: "Select a conversation to start messaging" },
 deleteContact: { ru: "Удалить контакт", en: "Delete contact" },
 selectedChats: { ru: "Выбрано", en: "Selected" },
 selectAllChats: { ru: "Выбрать все", en: "Select all" },
 clearSelection: { ru: "Снять выделение", en: "Clear selection" },
 bulkActionsHint: { ru: "ПКМ — действия", en: "Right-click for actions" },
 selectedMessages: { ru: "Выбрано сообщений", en: "Messages selected" },
 selectAllMessages: { ru: "Выбрать все сообщения", en: "Select all messages" },
 messageActionsHint: { ru: "Потяните после долгого нажатия; Ctrl/Shift — добавить", en: "Long-press and drag; Ctrl/Shift to add" },
 reply: { ru: "Ответить", en: "Reply" },
 replyTo: { ru: "Ответ на сообщение", en: "Reply to message" },
 cancelReply: { ru: "Отменить ответ", en: "Cancel reply" },
 addToFavorites: { ru: "В избранное", en: "Add to favorites" },
 addedToFavorites: { ru: "Добавлено в избранное", en: "Added to favorites" },
 favoriteOnlyText: { ru: "В избранное можно добавить только текстовые сообщения.", en: "Only text messages can be added to favorites." },
 favoriteSaveFailed: { ru: "Не удалось сохранить сообщение в избранное.", en: "Could not save the message to favorites." },
 you: { ru: "Вы", en: "You" },
 deleteForMe: { ru: "Удалить у себя", en: "Delete for me" },
 deleteForEveryone: { ru: "Удалить у всех", en: "Delete for everyone" },
 deleteForContact: { ru: "Удалить у собеседника", en: "Delete for contact" },
 deleteMessagesTitle: { ru: "Удалить сообщения?", en: "Delete messages?" },
 deleteMessagesDescriptionSelf: { ru: "Сообщения исчезнут только на этом устройстве.", en: "The messages will disappear only on this device." },
 deleteMessagesDescriptionEveryone: { ru: "Сообщения исчезнут у вас и у собеседника.", en: "The messages will disappear for you and the contact." },
 deleteMessagesDescriptionContact: { ru: "Сообщения исчезнут только у собеседника. У вас они останутся.", en: "The messages will disappear only for the contact. Yours will stay." },
 messageDeleteSelfNotice: { ru: "Сообщения удалены у вас", en: "Messages deleted for you" },
 messageDeleteEveryoneNotice: { ru: "Сообщения удалены у всех", en: "Messages deleted for everyone" },
 messageDeleteEveryoneLocalOnly: { ru: "Удалено у вас. Собеседник не в сети — удалённый запрос не отправлен.", en: "Deleted for you. The contact is offline — the remote request was not sent." },
 messageDeleteContactNotice: { ru: "Запрос на удаление отправлен собеседнику", en: "Delete request sent to the contact" },
 messageDeleteRemoteUnavailable: { ru: "Собеседник не в сети — удалённый запрос не отправлен.", en: "The contact is offline — the remote request was not sent." },
 deleteSelected: { ru: "Удалить", en: "Delete" },
 muteNotifications: { ru: "Выключить уведомления", en: "Mute notifications" },
 unmuteNotifications: { ru: "Включить уведомления", en: "Unmute notifications" },
 notificationsMuted: { ru: "Уведомления выключены", en: "Notifications muted" },
 deleteChatsTitle: { ru: "Удалить выбранные чаты?", en: "Delete selected chats?" },
 deleteChatsDescription: { ru: "Выбранные чаты будут удалены из списка. Это действие нельзя отменить.", en: "The selected chats will be removed from the list. This cannot be undone." },
 blockChatsTitle: { ru: "Заблокировать выбранные контакты?", en: "Block selected contacts?" },
 blockChatsDescription: { ru: "Выбранные контакты исчезнут из списка. Разблокировать их можно в настройках.", en: "The selected contacts will disappear from the list. You can unblock them in settings." },
 microphoneError: { ru: "Не удалось получить доступ к микрофону", en: "Could not access microphone" },
 profile: { ru: "Профиль", en: "Profile" },
 appearance: { ru: "Внешность", en: "Appearance" },
 privacy: { ru: "Приватность", en: "Privacy" },
 keys: { ru: "Ключи", en: "Keys" },
 backupKeys: { ru: "Резервная копия ключей", en: "Key backup" },
 exportKeys: { ru: "Экспортировать ключи", en: "Export keys" },
 importKeys: { ru: "Импортировать ключи", en: "Import keys" },
 enterExportPassword: { ru: "Пароль для экспорта", en: "Export password" },
 enterImportPassword: { ru: "Пароль для импорта", en: "Import password" },
 password: { ru: "Пароль", en: "Password" },
 cancel: { ru: "Отмена", en: "Cancel" },
 confirm: { ru: "Подтвердить", en: "Confirm" },
 saved: { ru: "Сохранено", en: "Saved" },
 changeAvatar: { ru: "Сменить аватар", en: "Change avatar" },
 avatarHint: { ru: "JPG, PNG или WebP. До 2 МБ.", en: "JPG, PNG or WebP. Up to 2 MB." },
 nicknameHint: { ru: "Так вас увидят собеседники.", en: "This is how others see you." },
 themeHint: { ru: "Тёмная тема создана для долгих разговоров.", en: "The dark theme is made for long conversations." },
 languageHint: { ru: "Интерфейс и системные подписи.", en: "Interface and system labels." },
 privacyHint: { ru: "Список людей, которым закрыт доступ к вам.", en: "People who cannot reach you." },
 keysHint: { ru: "Ключи создаются и хранятся только на этом устройстве.", en: "Keys are generated and stored only on this device." },
 keyWarning: { ru: "Никому не передавайте приватный ключ и пароль резервной копии.", en: "Never share your private key or backup password." },
 localOnly: { ru: "Только на устройстве", en: "Device only" },
 e2eeEnabled: { ru: "Сквозное шифрование включено", en: "End-to-end encryption is on" },
 emptyChatTitle: { ru: "Тишина — это тоже приватность", en: "Silence is privacy too" },
 demoBanner: { ru: "Демо-режим: сообщения не отправляются в сеть, ключи не создаются.", en: "Demo mode: messages are not sent, keys are not created." },
 noContactsTitle: { ru: "Пока никого нет", en: "No contacts yet" },
 noContactsText: { ru: "Добавь контакт по Device ID — и начни приватный разговор.", en: "Add a contact by Device ID to start a private conversation." },
 typing: { ru: "печатает...", en: "typing..." },
 uploadingStatus: { ru: "загружает файл...", en: "uploading file..." },
 recordingStatus: { ru: "записывает аудио...", en: "recording audio..." },
 voiceMessage: { ru: "Голосовое сообщение", en: "Voice message" },
 recording: { ru: "Идёт запись", en: "Recording" },
 sendVoice: { ru: "Отправить голосовое", en: "Send voice message" },
 deleteRecording: { ru: "Удалить запись", en: "Delete recording" },
 recordingTooShort: { ru: "Запись слишком короткая", en: "Recording is too short" },
 microphoneUnsupported: { ru: "Микрофон недоступен в этом окружении", en: "Microphone is not available here" },
 videoMessage: { ru: "Видеосообщение", en: "Video message" },
 recordVideo: { ru: "Записать видео", en: "Record video" },
 recordVoice: { ru: "Записать голосовое", en: "Record voice message" },
 sendVideo: { ru: "Отправить видео", en: "Send video" },
 deleteVideo: { ru: "Удалить видео", en: "Delete video" },
 stopVideo: { ru: "Остановить запись", en: "Stop recording" },
 cameraStarting: { ru: "Включаем камеру…", en: "Starting camera…" },
 cameraUnsupported: { ru: "Камера недоступна в этом окружении", en: "Camera is not available here" },
 cameraError: { ru: "Не удалось получить доступ к камере и микрофону", en: "Could not access the camera and microphone" },
 videoTooShort: { ru: "Видео слишком короткое", en: "Video is too short" },
 videoTooLarge: { ru: "Видео больше 10 МБ. Попробуйте записать короче.", en: "Video is over 10 MB. Try a shorter recording." },
 videoSendFailed: { ru: "Не удалось отправить видео", en: "Could not send the video" },
 videoReady: { ru: "Видео готово", en: "Video ready" },
 reRecord: { ru: "Переснять", en: "Re-record" },
 maxVideoDuration: { ru: "До 1 минуты", en: "Up to 1 minute" },
 videoHint: { ru: "Камера и микрофон используются только во время записи.", en: "Camera and microphone are only used while recording." },
 keysLocal: { ru: "Ключи локально", en: "Keys local" },
 backupFileHint: { ru: "JSON-файл резервной копии", en: "JSON backup file" },
 publicProfile: { ru: "Публичный профиль", en: "Public profile" },
 profilePreview: { ru: "Предпросмотр профиля", en: "Profile preview" },
 profilePreviewHint: { ru: "Так вас увидят собеседники в чатах и карточке профиля.", en: "This is how contacts see you in chats and on your profile card." },
 profileVisibility: { ru: "Профиль виден собеседникам", en: "Profile visible to contacts" },
 profileLocalOnly: { ru: "Профиль хранится на этом устройстве", en: "Profile stored on this device" },
 bio: { ru: "О себе", en: "About" },
 bioHint: { ru: "Коротко о вас. До 120 символов.", en: "A few words about you. Up to 120 characters." },
 bioPlaceholder: { ru: "Люблю тишину, неон и сквозное шифрование…", en: "Into silence, neon and end-to-end encryption…" },
 status: { ru: "Статус", en: "Status" },
 statusHint: { ru: "Эмодзи и короткая подпись рядом с именем.", en: "An emoji and a short line next to your name." },
 statusPlaceholder: { ru: "Например: в невидимости", en: "e.g. off the grid" },
 statusEmoji: { ru: "Эмодзи статуса", en: "Status emoji" },
 profileCustomization: { ru: "Кастомизация профиля", en: "Profile customization" },
 profileCustomizationHint: { ru: "Баннер, эффект и ободок аватара — как в Discord, но по-своему.", en: "Banner, effect and avatar frame — Discord-like, but ours." },
 livePreview: { ru: "Живой предпросмотр", en: "Live preview" },
 banner: { ru: "Баннер", en: "Banner" },
 bannerHint: { ru: "Фон и узор верхней части карточки.", en: "Background and pattern for the top of your card." },
 profileEffect: { ru: "Эффект профиля", en: "Profile effect" },
 profileEffectHint: { ru: "Анимация поверх всей карточки профиля.", en: "An animation across the whole profile card." },
 avatarDecoration: { ru: "Ободок аватара", en: "Avatar decoration" },
 avatarDecorationHint: { ru: "Рамка вокруг аватара — видна в профиле и настройках.", en: "A frame around your avatar, shown on the profile." },
 badges: { ru: "Значки", en: "Badges" },
 badgesHint: { ru: "Выберите до 3 значков для профиля.", en: "Pick up to 3 badges for your profile." },
 commonBadges: { ru: "Обычные", en: "Standard" },
 exclusiveBadges: { ru: "Эксклюзивные", en: "Exclusive" },
 badgeLimit: { ru: "Можно выбрать не больше 3 значков", en: "You can choose up to 3 badges" },
 saveProfile: { ru: "Сохранить профиль", en: "Save profile" },
 profileSaved: { ru: "Профиль обновлён", en: "Profile updated" },
 about: { ru: "О себе", en: "About" },
 noBio: { ru: "Пока без описания — но это легко исправить.", en: "No bio yet — easy to fix." },
 noBadges: { ru: "Значки пока не выбраны", en: "No badges selected yet" },
 myProfile: { ru: "Мой профиль", en: "My profile" },
 viewProfile: { ru: "Открыть профиль", en: "View profile" },
 editProfile: { ru: "Редактировать профиль", en: "Edit profile" },
 close: { ru: "Закрыть", en: "Close" },
 favorites: { ru: "Избранное", en: "Favorites" },
 favoritesHint: { ru: "Стикеры, гифки, ссылки, изображения, файлы и сообщения", en: "Stickers, GIFs, links, images, files and messages" },
 favoritesRemove: { ru: "Убрать из избранного", en: "Remove from favorites" },
 favoritesSend: { ru: "Отправить", en: "Send" },
 favoritesAdd: { ru: "Добавить", en: "Add" },
 favoritesAddSticker: { ru: "Эмодзи для стикера…", en: "Sticker emoji…" },
 favoritesGifUrl: { ru: "Ссылка на GIF…", en: "GIF URL…" },
 favoritesLinkUrl: { ru: "https://…", en: "https://…" },
 favoritesLinkLabel: { ru: "Название (необязательно)", en: "Title (optional)" },
 favoritesAddImage: { ru: "Изображение", en: "Image" },
 favoritesAddFile: { ru: "Файл", en: "File" },
 favoritesImageLimit: { ru: "PNG, JPG, WebP или GIF. До 2,5 МБ. Хранится только на этом устройстве.", en: "PNG, JPG, WebP or GIF. Up to 2.5 MB. Stored only on this device." },
 favoritesFileLimit: { ru: "Любой файл до {size}. Хранится только на этом устройстве.", en: "Any file up to {size}. Stored only on this device." },
 favoritesEmpty: { ru: "Пока пусто. Добавьте стикер или гифку ниже.", en: "Nothing here yet. Add a sticker or a GIF below." },
 favoritesEmptyImages: { ru: "Нет сохранённых изображений. Добавьте первое.", en: "No saved images yet. Add your first one." },
 favoritesEmptyLinks: { ru: "Нет сохранённых ссылок. Добавьте ссылку ниже.", en: "No saved links yet. Add one below." },
 favoritesEmptyFiles: { ru: "Нет сохранённых файлов. Добавьте файл ниже.", en: "No saved files yet. Add one below." },
 favoritesEmptyMessages: { ru: "Нет сохранённых сообщений. Выделите сообщение в чате и добавьте его в избранное.", en: "No saved messages yet. Select a message in a chat and add it to favorites." },
 favoritesMessageHint: { ru: "Выделите сообщение в чате и выберите «В избранное».", en: "Select a message in a chat and choose “Add to favorites”." },
 favoritesStorageFull: { ru: "Недостаточно места для сохранения. Удалите что-нибудь из избранного.", en: "Not enough storage. Remove something from favorites." },
 favoritesLimit: { ru: "Достигнут лимит избранного.", en: "Favorites limit reached." },
 favoriteInvalidUrl: { ru: "Нужна корректная ссылка http:// или https://.", en: "Enter a valid http:// or https:// link." },
 favoriteFileTooLarge: { ru: "Файл слишком большой для избранного.", en: "This file is too large for favorites." },
 favoriteReadFailed: { ru: "Не удалось прочитать файл.", en: "Could not read the file." },
 favoriteSendFailed: { ru: "Не удалось отправить из избранного.", en: "Could not send from favorites." },
 notifications: { ru: "Уведомления", en: "Notifications" },
 notificationsHint: { ru: "Звук и системные уведомления срабатывают, когда окно свёрнуто или не в фокусе.", en: "Sound and desktop notifications fire when the window is minimized or unfocused." },
 notificationSound: { ru: "Звук уведомлений", en: "Notification sound" },
 notificationDesktop: { ru: "Системные уведомления", en: "Desktop notifications" },
 notificationTest: { ru: "Проверить звук", en: "Test sound" },
 notificationTestDone: { ru: "Звук проигран", en: "Sound played" },
 notificationDesktopDenied: { ru: "Уведомления запрещены в системе или браузере.", en: "Notifications are blocked by the system or browser." },
 uploadBanner: { ru: "Загрузить баннер", en: "Upload banner" },
 removeBanner: { ru: "Убрать изображение", en: "Remove image" },
 bannerImageHint: { ru: "Своё изображение или GIF вместо готового градиента.", en: "Your own image or GIF instead of a preset gradient." },
 bannerImageLimit: { ru: "JPG, PNG, WebP или GIF. Статичные изображения сжимаются, GIF сохраняет анимацию.", en: "JPG, PNG, WebP or GIF. Static images are compressed, GIFs keep their animation." },
 bannerImageTooLarge: { ru: "Баннер слишком большой. Попробуйте файл поменьше.", en: "The banner is too large. Try a smaller file." },
 imageUnsupported: { ru: "Выберите изображение в формате JPG, PNG, WebP или GIF.", en: "Choose a JPG, PNG, WebP or GIF image." },
 avatarGifHint: { ru: "JPG, PNG, WebP или GIF. До 2 МБ (GIF — до 1,2 МБ).", en: "JPG, PNG, WebP or GIF. Up to 2 MB (GIF — up to 1.2 MB)." },
 demoReplyInfo: { ru: "Демо-собеседники отвечают сами — сверните окно, чтобы услышать уведомление.", en: "Demo contacts reply on their own — minimize the window to hear the notification." },
};

interface LanguageContextType {
    language: Language;
    t: (key: string) => string;
    toggleLanguage: () => void;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

export function LanguageProvider({ children }: { children: ReactNode }) {
    const [language, setLanguage] = useState<Language>(() => {
        const saved = localStorage.getItem("language");
        return saved === "en" ? "en" : "ru";
    });

    useEffect(() => {
        localStorage.setItem("language", language);
    }, [language]);

    const t = (key: string): string => {
        const entry = translations[key];
        if (!entry) return key;
        return entry[language];
    };

    const toggleLanguage = () => {
        setLanguage(prev => (prev === "ru" ? "en" : "ru"));
    };

    return (
        <LanguageContext.Provider value={{ language, t, toggleLanguage }}>
            {children}
        </LanguageContext.Provider>
    );
}

export function useLanguage() {
    const context = useContext(LanguageContext);
    if (!context) {
        throw new Error("useLanguage must be used within a LanguageProvider");
    }
    return context;
}