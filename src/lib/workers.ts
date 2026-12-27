/**
 * Worker accounts (sales staff).
 *
 * The owner gives each worker a user name and a password. Behind it is an ordinary Firebase
 * e-mail/password account with an address the app builds from the user name
 * and the store's code (ali + k7q39p → ali.k7q39p@staff.<project>.firebaseapp.com; the platform
 * owner's store has the code "main"); no e-mail is ever sent to it.
 *
 * What the worker may do is decided by his member document, stores/{storeId}/members/{uid}, which
 * only the owner can write and which firebase/firestore.rules read on every request: which
 * shop, which permissions, and whether the account is still active.
 *
 * Creating the account must not sign the owner out, so it is done in a second, throw-away
 * Firebase app that keeps its session in memory only.
 */
import { deleteApp, initializeApp } from "firebase/app";
import {
  EmailAuthProvider, createUserWithEmailAndPassword, inMemoryPersistence, initializeAuth, reauthenticateWithCredential,
  signInWithEmailAndPassword, signOut, updatePassword, type Auth, type User,
} from "firebase/auth";
import { doc, onSnapshot, setDoc } from "firebase/firestore";
import type { Member } from "@/lib/types";
import { fb, firebaseConfig } from "@/lib/firebase";
import { MAIN_STORE, currentStoreCode, currentStoreId, isStoreCode, normalizeStoreCode } from "@/lib/tenancy";

/** Address domain of worker accounts (a sub-domain of the project's own auth domain). */
export const WORKER_DOMAIN = `staff.${firebaseConfig.authDomain}`;

export const isWorkerEmail = (email: string | null | undefined) => !!email && email.toLowerCase().endsWith(`@${WORKER_DOMAIN}`);

/** What the user types → the stored user name: trimmed, lower case, spaces become dots. */
export const normalizeUsername = (raw: string) => raw.trim().toLowerCase().replace(/\s+/g, ".");

const utf8Hex = (s: string) => Array.from(new TextEncoder().encode(s), (b) => b.toString(16).padStart(2, "0")).join("");

/** Empty string = acceptable; otherwise the dictionary key of the problem. */
export function usernameProblem(raw: string): string {
  const u = normalizeUsername(raw);
  if (u.length < 2) return "wk.err.userShort";
  if (u.includes("@")) return "wk.err.userAt";
  if (new TextEncoder().encode(u).length > 24) return "wk.err.userLong";
  return "";
}

/** Sign-in address of a user name in a store. Latin names stay readable; any other script is spelled in hex. */
export function workerEmail(username: string, code: string = currentStoreCode()): string {
  const u = normalizeUsername(username);
  const local = /^[a-z0-9](?:[a-z0-9_-]|\.(?!\.)){0,28}[a-z0-9]$|^[a-z0-9]$/.test(u) ? u : `u-${utf8Hex(u)}`;
  const c = normalizeStoreCode(code) || MAIN_STORE;
  return `${local}.${c}@${WORKER_DOMAIN}`;
}

/** The store code inside a worker's sign-in address (ali.k7q39p@staff… → k7q39p), or null. */
export function storeCodeOfWorker(email: string | null | undefined): string | null {
  if (!isWorkerEmail(email)) return null;
  const local = String(email).toLowerCase().split("@")[0];
  const code = local.slice(local.lastIndexOf(".") + 1);
  return isStoreCode(code) ? code : null;
}

async function withSecondApp<T>(fn: (auth: Auth) => Promise<T>): Promise<T> {
  const app = initializeApp(firebaseConfig, `worker-admin-${Date.now().toString(36)}`);
  try {
    const auth = initializeAuth(app, { persistence: inMemoryPersistence });
    return await fn(auth);
  } finally {
    await deleteApp(app).catch(() => undefined);
  }
}

/**
 * Checks an e-mail (an owner's, or a worker's built from his user name) and its password without
 * touching who is signed in on this device, and returns the account's uid. Switching accounts inside
 * the app checks first, so a wrong password leaves the current account signed in.
 */
export function verifyLogin(email: string, password: string): Promise<string> {
  return withSecondApp(async (auth) => {
    const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
    const uid = cred.user.uid;
    await signOut(auth);
    return uid;
  });
}

/** Creates the sign-in account of a worker and returns its uid (the owner stays signed in). */
export function createWorkerLogin(username: string, password: string, code: string = currentStoreCode()): Promise<string> {
  return withSecondApp(async (auth) => {
    const cred = await createUserWithEmailAndPassword(auth, workerEmail(username, code), password);
    const uid = cred.user.uid;
    await signOut(auth);
    return uid;
  });
}

/**
 * Sets a new password for a worker. Without a server, an account's password can only be
 * changed by someone who knows the current one, so the owner types it (he gave it).
 */
export function changeWorkerPassword(username: string, current: string, next: string, code: string = currentStoreCode()): Promise<void> {
  return withSecondApp(async (auth) => {
    const cred = await signInWithEmailAndPassword(auth, workerEmail(username, code), current);
    await updatePassword(cred.user, next);
    await signOut(auth);
  });
}

/** The signed-in worker changes his own password. */
export async function changeOwnPassword(user: User, current: string, next: string): Promise<void> {
  if (!user.email) throw Object.assign(new Error("no e-mail"), { code: "auth/invalid-credential" });
  await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, current));
  await updatePassword(user, next);
}

const memberDoc = (uid: string, storeId: string) => doc(fb().db, "stores", storeId, "members", uid);

/** Writes a worker's member document (owner only, online). */
export async function writeMember(m: Member, storeId: string = currentStoreId()): Promise<void> {
  await setDoc(memberDoc(m.uid, storeId), m, { merge: true });
}

/** Follows the signed-in worker's own member document. */
export function listenMember(uid: string, onData: (m: Member | null) => void, onError: (code: string) => void, storeId: string = currentStoreId()): () => void {
  return onSnapshot(
    memberDoc(uid, storeId),
    (s) => onData(s.exists() ? (s.data() as Member) : null),
    (e) => onError(typeof e === "object" && e && "code" in e ? String((e as { code: unknown }).code) : "unknown"),
  );
}
