/**
 * Printing what a window shows (receipt, Z report, statement, labels): its `.print-area` is copied
 * to a plain container at the end of the page, and only that copy is printed. Printed in place it
 * came out blank: windows are hidden when printing, and their animation and scrolling would clip
 * the receipt anyway. The copy stays until the next print (the Android printer bridge lays the page
 * out after this call returns).
 */
/**
 * The printable part of the window on top (the receipt after a sale, a statement…), or else the page's
 * only printable part (the receipt preview in Settings → Invoice), if any.
 */
export function topPrintArea(): HTMLElement | null {
  if (typeof document === "undefined") return null;
  const dialogs = [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].reverse();
  const inDialog = dialogs.map((d) => d.querySelector<HTMLElement>(".print-area")).find(Boolean);
  if (inDialog) return inDialog;
  if (dialogs.length) return null;
  const onPage = [...document.querySelectorAll<HTMLElement>(".print-area")].filter((el) => !el.closest("#print-root"));
  return onPage.length === 1 ? onPage[0] : null;
}

export function preparePrint(): void {
  if (typeof document === "undefined") return;
  const area = topPrintArea();
  let root = document.getElementById("print-root");
  if (!area) {
    root?.remove();
    document.documentElement.classList.remove("print-copy");
    return;
  }
  if (!root) {
    root = document.createElement("div");
    root.id = "print-root";
    document.body.appendChild(root);
  }
  // the receipt width (58 / 80 mm) is set on a parent of the area
  root.className = area.closest(".receipt-58") ? "receipt-58" : area.closest(".receipt-80") ? "receipt-80" : "";
  root.dir = document.documentElement.dir || "rtl";
  root.replaceChildren(area.cloneNode(true));
  document.documentElement.classList.add("print-copy");
}

/** The browser's print dialog for what is on screen (the top window's printable part, if any). */
export function printNow(): void {
  preparePrint();
  if (typeof window !== "undefined") window.print();
}

/** Ctrl+P / the browser menu go through the same copy. */
export function watchPrinting(): () => void {
  if (typeof window === "undefined") return () => undefined;
  const before = () => preparePrint();
  window.addEventListener("beforeprint", before);
  return () => window.removeEventListener("beforeprint", before);
}
