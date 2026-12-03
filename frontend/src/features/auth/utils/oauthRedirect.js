import { sanitizeReturnPath } from "./urlSecurity.js";

const STORAGE_KEY = "fingenie.oauth.returnTo";
const MAX_AGE_MS = 15 * 60 * 1000;

// Store only a same-origin application path. Supabase owns PKCE and tokens.
export function rememberOAuthReturnTo(returnTo) {
  try {
    window.sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        path: sanitizeReturnPath(returnTo),
        createdAt: Date.now(),
      }),
    );
  } catch {
    throw new Error(
      "Browser storage is unavailable. Allow site storage and try signing in again.",
    );
  }
}

export function clearOAuthReturnTo() {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Clearing navigation state must not prevent sign-out or error handling.
  }
}

export function consumeOAuthReturnTo() {
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    clearOAuthReturnTo();
    if (!raw) return null;
    const saved = JSON.parse(raw);
    const age = Date.now() - saved.createdAt;
    if (!Number.isFinite(age) || age < 0 || age > MAX_AGE_MS) return null;
    return sanitizeReturnPath(saved.path);
  } catch {
    return null;
  }
}
