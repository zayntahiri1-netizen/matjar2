"use client";

/**
 * The owner account's password, asked again before an action that replaces all data on every
 * device (wipe, demo data, restore from a file). The check is made by Firebase, so a seller who
 * uses the owner's signed-in phone or computer cannot do these actions: he does not know the
 * owner's password. Worker accounts never reach them (the store and the cloud rules refuse).
 */
import React, { useState } from "react";
import { Button, Field, Input, Modal } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { authErrorKey } from "@/lib/auth";

function errorKey(e: unknown): string {
  const code = typeof e === "object" && e && "code" in e ? String((e as { code: unknown }).code) : "";
  if (code === "auth/wrong-password" || code === "auth/invalid-credential" || code === "auth/invalid-login-credentials") return "own.wrong";
  if (code === "not-owner" || code === "auth/user-mismatch") return "own.notOwner";
  if (code === "offline") return "auth.err.network";
  return authErrorKey(e);
}

export function OwnerConfirm({ open, title, body, action, email, onConfirm, onClose }: {
  open: boolean;
  title: string;
  body: string;
  /** the button: what happens when the password is right */
  action: string;
  email: string | null;
  onConfirm: (password: string) => Promise<void>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const close = () => {
    if (busy) return;
    setPassword("");
    setError(null);
    onClose();
  };
  const run = async () => {
    if (!password || busy) return;
    setBusy(true);
    setError(null);
    try {
      await onConfirm(password);
      setPassword("");
      onClose();
    } catch (e) {
      setError(t(errorKey(e)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open={open} onClose={close} size="sm" icon="lock" title={title} sub={t("own.sub")}
      footer={
        <>
          <Button variant="outline" onClick={close} disabled={busy}>{t("common.cancel")}</Button>
          <Button variant="danger" icon="trash" loading={busy} disabled={!password} onClick={() => void run()}>{action}</Button>
        </>
      }>
      <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void run(); }}>
        <p className="text-[12.5px] font-bold leading-relaxed text-ink-700 dark:text-ink-200">{body}</p>
        <Field label={t("own.password")} hint={email ? t("own.account", { email }) : undefined}>
          <Input type="password" dir="ltr" autoComplete="current-password" autoFocus value={password}
            onChange={(e) => { setPassword(e.target.value); setError(null); }} />
        </Field>
        <p className="text-[11.5px] font-bold leading-relaxed text-ink-500 dark:text-ink-300">{t("own.why")}</p>
        {error ? <p role="alert" className="rounded-xl bg-rose-50 p-2.5 text-[12px] font-extrabold text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{error}</p> : null}
        <button type="submit" className="hidden" aria-hidden tabIndex={-1} />
      </form>
    </Modal>
  );
}
