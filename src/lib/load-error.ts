/**
 * The app's own script files did not arrive (a new release replaced them while the page was open,
 * or the connection dropped while a page was opening). One reload fetches the current files.
 */
export function isLoadError(e: unknown): boolean {
  const err = e as { name?: unknown; message?: unknown } | null;
  const text = `${String(err?.name ?? "")} ${String(err?.message ?? "")}`;
  return /ChunkLoadError|Loading (CSS )?chunk|dynamically imported module|Importing a module script failed|error loading dynamically imported/i.test(text);
}

/** Reload by itself at most once a minute, so a page that keeps failing never reloads in a loop. */
export const AUTO_RELOAD_KEY = "tahiro.reloadedAfterError";
export const shouldAutoReload = (now: number, last: number): boolean => !(last > 0 && now - last < 60_000);

/** The reason in one short line, for the person to photograph and send. */
export function errorReason(e: unknown): string {
  const err = e as { name?: unknown; message?: unknown; digest?: unknown } | null;
  const name = typeof err?.name === "string" && err.name !== "Error" ? err.name : "";
  const message = typeof err?.message === "string" ? err.message : "";
  const digest = typeof err?.digest === "string" && err.digest ? `#${err.digest}` : "";
  return [name, message, digest].filter(Boolean).join(": ").replace(/\s+/g, " ").slice(0, 300);
}
