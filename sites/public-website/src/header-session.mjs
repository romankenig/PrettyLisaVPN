import { portalCopy } from "./portal-copy.mjs";

let t, accountPath, control;
let busy = false;
export function setHeaderSession(signedIn, logout) {
  if (!control) return;
  const next = document.createElement(signedIn ? "button" : "a");
  next.className = control.className;
  next.textContent = signedIn ? t.logout : t.signIn;
  if (signedIn) {
    next.type = "button";
    next.addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      next.disabled = true;
      try {
        await logout();
      } finally {
        busy = false;
        next.disabled = false;
      }
    });
  } else next.href = accountPath;
  control.replaceWith(next);
  control = next;
}
async function publicLogout() {
  try {
    const response = await fetch("/api/web/billing/logout", {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      headers: { "Content-Type": "application/json", "X-PrettyLisa-Web": "1" },
      body: "{}",
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok && response.status !== 401)
      throw new Error("LOGOUT_FAILED");
    location.assign(accountPath);
  } catch {
    let error = document.querySelector("[data-header-session-error]");
    if (!error) {
      error = document.createElement("p");
      error.dataset.headerSessionError = "";
      error.setAttribute("role", "alert");
      control.after(error);
    }
    error.textContent = t.error;
  }
}
export function initHeaderSession() {
  t = portalCopy[document.documentElement.lang] ?? portalCopy.en;
  control = document.querySelector(".header-login");
  accountPath = control?.getAttribute("href");
  if (control && !document.querySelector("[data-portal]")) {
    fetch("/api/web/billing/overview", {
      headers: { "X-PrettyLisa-Web": "1" },
      credentials: "same-origin",
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    })
      .then((response) => (response.ok ? response.json() : null))
      .then((value) => {
        if (value?.account_id) setHeaderSession(true, publicLogout);
      })
      .catch(() => {
        /* Keep the sign-in link when the session cannot be verified. */
      });
  }
}
