"use client";

/**
 * Sign-in for the shop's private data. One account per shop (the owner's
 * e-mail, see firebase/firestore.rules); every device — website, Android app,
 * desktop program — signs in once and stays signed in, even offline.
 * Cashiers then switch with their PIN as before.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  createUserWithEmailAndPassword, onAuthStateChanged, sendEmailVerification, sendPasswordResetEmail,
  signInWithEmailAndPassword, signOut as fbSignOut, type User,
} from "firebase/auth";
import { ADMIN_URL, fb } from "@/lib/firebase";
import { useI18n } from "@/lib/i18n";

/**
 * `verified` = the owner proved the inbox is theirs. The Firestore rules accept
 * only confirmed e-mails, so nobody can take the shop by signing up first with
 * the owner's address.
 */
export type AuthUser = { uid: string; email: string | null; verified: boolean };

const asUser = (u: User): AuthUser => ({ uid: u.uid, email: u.email, verified: u.emailVerified });

async function sendConfirmation(u: User) {
  try {
    await sendEmailVerification(u, { url: `${ADMIN_URL}/` });
  } catch (e) {
    // a continue link the project does not allow must not block the e-mail itself
    if (typeof e === "object" && e && "code" in e && String((e as { code: unknown }).code).includes("continue-uri")) {
      await sendEmailVerification(u);
    } else {
      throw e;
    }
  }
}

export type AuthApi = {
  ready: boolean;
  user: AuthUser | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  /** Sends the confirmation e-mail again. */
  resendConfirmation: () => Promise<void>;
  /** Re-reads the account after the link was tapped; true once the e-mail is confirmed. */
  refresh: () => Promise<boolean>;
  signOut: () => Promise<void>;
};

export const AuthContext = createContext<AuthApi | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const { lang } = useI18n();

  // confirmation and password e-mails in the language chosen in the app
  useEffect(() => {
    fb().auth.languageCode = lang;
  }, [lang]);

  useEffect(() => {
    const { auth } = fb();
    return onAuthStateChanged(auth, (u) => {
      setUser(u ? asUser(u) : null);
      setReady(true);
    });
  }, []);

  const signIn = useCallback(async (email: string, password: string) => {
    await signInWithEmailAndPassword(fb().auth, email.trim(), password);
  }, []);
  const signUp = useCallback(async (email: string, password: string) => {
    const cred = await createUserWithEmailAndPassword(fb().auth, email.trim(), password);
    try {
      await sendConfirmation(cred.user);
    } catch {
      /* the confirmation screen offers "send again" */
    }
  }, []);
  const resetPassword = useCallback(async (email: string) => {
    await sendPasswordResetEmail(fb().auth, email.trim());
  }, []);
  const resendConfirmation = useCallback(async () => {
    const u = fb().auth.currentUser;
    if (u) await sendConfirmation(u);
  }, []);
  const refresh = useCallback(async () => {
    const u = fb().auth.currentUser;
    if (!u) return false;
    await u.reload();
    if (u.emailVerified) await u.getIdToken(true); // the rules read email_verified from the token
    setUser(asUser(u));
    return u.emailVerified;
  }, []);
  const signOut = useCallback(async () => {
    await fbSignOut(fb().auth);
  }, []);

  const value = useMemo<AuthApi>(
    () => ({ ready, user, signIn, signUp, resetPassword, resendConfirmation, refresh, signOut }),
    [ready, user, signIn, signUp, resetPassword, resendConfirmation, refresh, signOut],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthApi {
  const v = useContext(AuthContext);
  if (!v) throw new Error("useAuth must be used inside AuthProvider");
  return v;
}

/** Firebase error code → dictionary key (see dict-cloud.ts). */
export function authErrorKey(e: unknown): string {
  const code = typeof e === "object" && e && "code" in e ? String((e as { code: unknown }).code) : "";
  switch (code) {
    case "auth/invalid-credential":
    case "auth/wrong-password":
    case "auth/user-not-found":
    case "auth/invalid-login-credentials":
      return "auth.err.credentials";
    case "auth/email-already-in-use":
      return "auth.err.exists";
    case "auth/weak-password":
      return "auth.err.weak";
    case "auth/invalid-email":
    case "auth/missing-email":
      return "auth.err.email";
    case "auth/network-request-failed":
      return "auth.err.network";
    case "auth/too-many-requests":
      return "auth.err.tooMany";
    case "auth/operation-not-allowed":
    case "auth/admin-restricted-operation":
      return "auth.err.disabled";
    default:
      return "auth.err.generic";
  }
}
