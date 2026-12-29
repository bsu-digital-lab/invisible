import { useState, type FormEvent } from "react";
import { LockKeyhole } from "lucide-react";
import { avatarDataUri } from "../lib/avatar";
import type { AvatarDecorationId } from "../lib/profile";
import { cn } from "../lib/utils";
import { ProfileAvatar } from "./profile-decor";

interface PinLockScreenProps {
  nickname: string;
  avatar?: string | null;
  decoration?: AvatarDecorationId;
  onUnlock: (pin: string) => Promise<boolean>;
  onLogout: () => void;
  t: (key: string) => string;
}

export function PinLockScreen({
  nickname,
  avatar,
  decoration = "none",
  onUnlock,
  onLogout,
  t,
}: PinLockScreenProps) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (pin.length < 4 || busy) return;
    setBusy(true);
    setError(false);
    const valid = await onUnlock(pin);
    setBusy(false);
    if (!valid) {
      setError(true);
      setPin("");
    }
  };

  return (
    <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-background p-5 text-foreground sm:p-8">
      <div className="pointer-events-none absolute inset-0">
        <div className="absolute -left-24 top-[-10%] h-[26rem] w-[26rem] rounded-full bg-violet-600/25 blur-[120px]" />
        <div className="absolute -right-20 bottom-[-15%] h-[24rem] w-[24rem] rounded-full bg-cyan-400/15 blur-[120px]" />
        <div className="absolute inset-0 grid-overlay opacity-20" />
      </div>

      <div className="glass relative z-10 w-full max-w-sm rounded-[2rem] border border-foreground/10 p-7 text-center shadow-[0_30px_90px_-30px_rgba(0,0,0,0.8)] animate-scale-in">
        <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-violet-500/25 to-cyan-400/20 text-violet-700 ring-1 ring-foreground/10 dark:text-violet-200">
          <LockKeyhole className="h-5 w-5" />
        </div>

        <div className="mt-4 flex justify-center">
          <ProfileAvatar
            src={avatar || avatarDataUri(nickname)}
            alt={nickname}
            decoration={decoration}
            shape="circle"
            className="h-16 w-16"
            imageClassName="ring-2 ring-foreground/10"
          />
        </div>

        <h1 className="mt-4 text-lg font-semibold tracking-tight">{t("pinLockedTitle")}</h1>
        <p className="mt-1 truncate text-sm text-muted-foreground">{nickname}</p>
        <p className="mt-3 text-xs leading-relaxed text-muted-foreground/75">
          {t("pinLockedHint")}
        </p>

        <form onSubmit={(event) => void handleSubmit(event)} className="mt-5 space-y-3">
          <input
            type="password"
            inputMode="numeric"
            autoComplete="off"
            autoFocus
            maxLength={6}
            value={pin}
            onChange={(event) => {
              setPin(event.target.value.replace(/\D/g, "").slice(0, 6));
              setError(false);
            }}
            placeholder={t("pinPlaceholder")}
            aria-label={t("pinPlaceholder")}
            aria-invalid={error || undefined}
            className={cn(
              "w-full rounded-2xl border bg-foreground/[0.04] px-4 py-3 text-center text-xl font-semibold tracking-[0.45em] text-foreground outline-none transition placeholder:text-sm placeholder:font-normal placeholder:tracking-normal placeholder:text-muted-foreground/50 focus:border-violet-400/50 focus:shadow-glow-sm",
              error
                ? "border-red-400/60 focus:border-red-400/70"
                : "border-foreground/10",
            )}
          />
          {error && (
            <p className="text-xs text-red-600 dark:text-red-300" role="alert">
              {t("pinError")}
            </p>
          )}
          <button
            type="submit"
            disabled={pin.length < 4 || busy}
            className="w-full rounded-2xl bg-gradient-to-r from-violet-500 to-indigo-500 px-4 py-3 text-sm font-semibold text-white shadow-glow-sm transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-45"
          >
            {busy ? t("loading") : t("pinUnlock")}
          </button>
        </form>

        <div className="mt-5 border-t border-foreground/10 pt-4">
          {!confirmLogout ? (
            <button
              type="button"
              onClick={() => setConfirmLogout(true)}
              className="text-[11px] text-muted-foreground/70 transition hover:text-foreground"
            >
              {t("pinForgot")}
            </button>
          ) : (
            <div className="space-y-2 animate-fade-in">
              <p className="text-[11px] leading-relaxed text-muted-foreground">
                {t("pinLogoutWarning")}
              </p>
              <div className="flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setConfirmLogout(false)}
                  className="rounded-xl border border-foreground/10 bg-foreground/[0.04] px-3 py-1.5 text-[11px] font-medium text-muted-foreground transition hover:bg-foreground/[0.08] hover:text-foreground"
                >
                  {t("cancel")}
                </button>
                <button
                  type="button"
                  onClick={onLogout}
                  className="rounded-xl border border-red-400/20 bg-red-500/10 px-3 py-1.5 text-[11px] font-medium text-red-600 transition hover:bg-red-500/20 dark:text-red-300"
                >
                  {t("logout")}
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
