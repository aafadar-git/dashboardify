// The notice shown when a save fails and the page shows nothing itself:
// a mutation with no error handler would otherwise fail silently.

const NOTICE_ID = "app-failure-notice";
const VISIBLE_MS = 6_000;
const FALLBACK = "Something went wrong. Please try again.";

let hideTimer: ReturnType<typeof setTimeout> | undefined;

/** Shows `error`'s readable message at the bottom of the page for a few seconds. */
export function showFailureNotice(error: unknown): void {
  if (typeof document === "undefined" || document.body === null) return;
  const message =
    error !== null &&
    typeof error === "object" &&
    (error as { name?: unknown }).name === "ActionError" &&
    typeof (error as { message?: unknown }).message === "string" &&
    (error as { message: string }).message.length > 0
      ? (error as { message: string }).message
      : FALLBACK;

  let notice = document.getElementById(NOTICE_ID);
  if (notice === null) {
    notice = document.createElement("div");
    notice.id = NOTICE_ID;
    notice.setAttribute("role", "alert");
    Object.assign(notice.style, {
      position: "fixed",
      left: "16px",
      right: "16px",
      bottom:
        "calc(16px + var(--bottom-padding, 0px) + env(safe-area-inset-bottom, 0px))",
      width: "fit-content",
      maxWidth: "480px",
      marginInline: "auto",
      // Never blocks the controls under it, such as a bottom tab bar.
      pointerEvents: "none",
      padding: "12px 16px",
      borderRadius: "12px",
      background: "var(--text, #1c1c1e)",
      color: "var(--bg, #ffffff)",
      font: "500 15px/1.4 system-ui, -apple-system, sans-serif",
      whiteSpace: "pre-line",
      boxShadow: "0 6px 24px rgba(0, 0, 0, 0.2)",
      zIndex: "2147483647",
    });
    document.body.appendChild(notice);
  }
  notice.textContent = message;
  notice.hidden = false;
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => {
    if (notice !== null) notice.hidden = true;
  }, VISIBLE_MS);
}
