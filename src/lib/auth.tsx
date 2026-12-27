"use client";

/**
 * Sign-in for the shop's private data. The owner signs in with his e-mail (see
 * firebase/firestore.rules); each sales worker signs in with the user name and password
 * the owner gave him (lib/workers.ts). Every device — website, Android app, desktop
 * program — signs in once and stays signed in, even offline, until "Sign out".
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import {
  EmailAuthProvider, applyActionCode, checkActionCode, confirmPasswordReset, createUserWithEmailAndPassword, onAuthStateChanged,
  reauthenticateWithCredential, sendEmailVerification, sendPasswordResetEmail, signInWithEmailAndPassword, signOut as fbSignOut, type User,
} from "firebase/auth";
import { ADMIN_URL, fb } from "@/lib/firebase";
import { useI18n } from "@/lib/i18n";
import { changeOwnPassword, isWorkerEmail, verifyLogin, workerEmail } from "@/lib/workers";

/**
 * `verified` = the owner proved the inbox is theirs. The Firestore rules accept
 * only confirmed e-mails, so nobody can take the shop by signing up first with
 * the owner's address.
 */
export type AuthUser = {
  uid: string;
  email: string | null;
  verified: boolean;
  /** a sales worker's account (user name + password given by the owner): no e-mail to confirm */
  worker: boolean;
};

const asUser = (u: User): AuthUser => ({ uid: u.uid, email: u.email, verified: u.emailVerified, worker: isWorkerEmail(u.email) });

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

/**
 * A link from one of Firebase's e-mails (confirm the address, new password, undo an e-mail change).
 * The app finishes these links itself: Firebase's own page for them (…firebaseapp.com/__/auth/action)
 * can fail for a project ("The selected page mode is invalid"), and the link only needs its oobCode.
 */
export type EmailAction = { mode: string; oobCode: string };

const decodeOnce = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/**
 * Finds the code in whatever the owner pastes or opens: the link itself, the address of Firebase's error
 * page, the link as HTML (&amp;), or the link wrapped by a mail app (google.com/url?q=…).
 */
export function parseEmailAction(text: string): EmailAction | null {
  let s = (text || "").trim().replace(/&amp;/gi, "&");
  for (let i = 0; i < 4 && s; i++) {
    const code = /[?&#]oobCode=([A-Za-z0-9_-]+)/.exec(s);
    if (code) {
      const mode = /[?&#]mode=([A-Za-z]+)/.exec(s);
      return { mode: mode ? mode[1] : "", oobCode: code[1] };
    }
    const next = decodeOnce(s).replace(/&amp;/gi, "&");
    if (next === s) break;
    s = next;
  }
  return null;
}

export type EmailActionInfo = { operation: string; email: string | null };

export type AuthApi = {
  ready: boolean;
  user: AuthUser | null;
  signIn: (email: string, password: string) => Promise<void>;
  /** a worker signs in with the user name the owner gave him and his store's code */
  signInWorker: (username: string, password: string, storeCode: string) => Promise<void>;
  /**
   * Checks a sign-in (e-mail and password) without changing who is signed in here; returns its uid.
   * Throws the sign-in error (auth/invalid-credential, auth/network-request-failed…).
   */
  checkLogin: (email: string, password: string) => Promise<string>;
  /** the signed-in account changes its own password */
  changePassword: (current: string, next: string) => Promise<void>;
  /**
   * Proves that the person at the screen is the owner: the owner account's password is checked
   * again with Firebase. Asked before anything that replaces all data (wipe, demo, restore), so
   * a seller using the owner's signed-in device cannot do it. Throws auth/wrong-password,
   * auth/invalid-credential, auth/too-many-requests, auth/network-request-failed or not-owner.
   */
  confirmOwnerPassword: (password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  /** Sends the confirmation e-mail again. */
  resendConfirmation: () => Promise<void>;
  /** Re-reads the account after the link was tapped; true once the e-mail is confirmed. */
  refresh: () => Promise<boolean>;
  /** What an e-mail link does (VERIFY_EMAIL, PASSWORD_RESET, RECOVER_EMAIL…) and for which address. */
  inspectEmailCode: (oobCode: string) => Promise<EmailActionInfo>;
  /** Confirms the e-mail (or undoes an e-mail change) and refreshes the signed-in account. */
  applyEmailCode: (oobCode: string) => Promise<void>;
  /** Sets the new password of a password-reset link. */
  setNewPassword: (oobCode: string, password: string) => Promise<void>;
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
  const signInWorker = useCallback(async (username: string, password: string, storeCode: string) => {
    await signInWithEmailAndPassword(fb().auth, workerEmail(username, storeCode), password);
  }, []);
  const checkLogin = useCallback((email: string, password: string) => verifyLogin(email, password), []);
  const changePassword = useCallback(async (current: string, next: string) => {
    const u = fb().auth.currentUser;
    if (!u) throw Object.assign(new Error("signed out"), { code: "auth/user-not-found" });
    await changeOwnPassword(u, current, next);
  }, []);
  const confirmOwnerPassword = useCallback(async (password: string) => {
    const u = fb().auth.currentUser;
    if (!u || !u.email || isWorkerEmail(u.email)) throw Object.assign(new Error("not the owner"), { code: "not-owner" });
    await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, password));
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
  const inspectEmailCode = useCallback(async (oobCode: string) => {
    const info = await checkActionCode(fb().auth, oobCode);
    return { operation: info.operation, email: info.data.email ?? null };
  }, []);
  const applyEmailCode = useCallback(async (oobCode: string) => {
    const { auth } = fb();
    await applyActionCode(auth, oobCode);
    await auth.authStateReady(); // the account may still be loading when the app opens on the link
    const u = auth.currentUser;
    if (u) {
      await u.reload();
      if (u.emailVerified) await u.getIdToken(true); // the rules read email_verified from the token
      setUser(asUser(u));
    }
  }, []);
  const setNewPassword = useCallback(async (oobCode: string, password: string) => {
    await confirmPasswordReset(fb().auth, oobCode, password);
  }, []);
  const signOut = useCallback(async () => {
    await fbSignOut(fb().auth);
  }, []);

  const value = useMemo<AuthApi>(
    () => ({ ready, user, signIn, signInWorker, checkLogin, changePassword, confirmOwnerPassword, signUp, resetPassword, resendConfirmation, refresh, inspectEmailCode, applyEmailCode, setNewPassword, signOut }),
    [ready, user, signIn, signInWorker, checkLogin, changePassword, confirmOwnerPassword, signUp, resetPassword, resendConfirmation, refresh, inspectEmailCode, applyEmailCode, setNewPassword, signOut],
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
    case "auth/requires-recent-login":
      return "auth.err.credentials";
    case "auth/operation-not-allowed":
    case "auth/admin-restricted-operation":
      return "auth.err.disabled";
    case "auth/expired-action-code":
    case "auth/invalid-action-code":
      return "auth.err.link";
    default:
      return "auth.err.generic";
  }
}
