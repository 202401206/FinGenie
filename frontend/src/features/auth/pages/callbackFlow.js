import { sanitizeReturnPath } from "../utils/urlSecurity.js";
import {
  clearOAuthReturnTo,
  consumeOAuthReturnTo,
} from "../utils/oauthRedirect.js";
import {
  recordRecoveryIntent,
  isRecoveryIntentForSession,
} from "./callbackCoordinator.js";

function clearCallbackUrl(originalUrl) {
  try {
    const current = new URL(window.location.href);
    if (
      current.origin !== originalUrl.origin ||
      current.pathname !== originalUrl.pathname ||
      (current.searchParams.has("code") &&
        current.searchParams.get("code") !==
          originalUrl.searchParams.get("code"))
    ) {
      return;
    }
    window.history.replaceState({}, document.title, current.pathname);
  } catch {
    // History cleanup must not turn a successful authentication into a failure.
  }
}

function signInRequired(url, recovery) {
  clearCallbackUrl(url);
  if (recovery) {
    clearOAuthReturnTo();
    return {
      notice: {
        title: "Request a new reset link",
        message:
          "This browser no longer has the information needed to finish password recovery. Request a new password-reset email and open its latest link.",
        actionHref: "/forgot-password",
        actionLabel: "Request password reset",
      },
    };
  }
  const query = new URLSearchParams({
    reauth: "1",
    returnTo:
      consumeOAuthReturnTo() ||
      sanitizeReturnPath(url.searchParams.get("returnTo")),
  });
  return {
    notice: {
      title: "Continue to sign in",
      message:
        "This browser could not finish automatic sign-in. If you just confirmed your email, sign in with your email and password to continue. You do not need to create another account.",
      actionHref: `/login?${query}`,
      actionLabel: "Sign in to continue",
    },
  };
}

function missingVerifier(error) {
  return (
    error?.code === "pkce_code_verifier_not_found" ||
    error?.name === "AuthPKCECodeVerifierMissingError"
  );
}

/** Finish a callback once, after giving SDK startup URL detection first ownership. */
export async function completeAuthCallback(client, url) {
  const code = url.searchParams.get("code");
  const hash = new URLSearchParams(url.hash.replace(/^#/, ""));
  let recovery =
    (url.searchParams.get("type") || hash.get("type")) === "recovery";
  const subscription = client.auth.onAuthStateChange?.((event, session) => {
    if (event === "PASSWORD_RECOVERY" && session) {
      recovery = true;
      recordRecoveryIntent(session);
    }
  })?.data?.subscription;

  try {
    // initialize() waits for the existing initialization; it does not repeat it.
    // The promise fallback also supports existing injected/test clients.
    const initialization =
      typeof client.auth.initialize === "function"
        ? await client.auth.initialize()
        : await client.auth.initializePromise;
    if (initialization?.error) throw initialization.error;

    const result = await client.auth.getSession();
    let session = result.data?.session ?? null;
    const current = new URL(window.location.href);

    if (
      current.origin !== url.origin ||
      current.pathname !== url.pathname ||
      (code &&
        current.searchParams.has("code") &&
        current.searchParams.get("code") !== code)
    ) {
      return {
        error:
          "This authentication link was replaced. Open the latest link to continue.",
      };
    }

    if (code && current.searchParams.get("code") === code) {
      // Successful startup PKCE detection removes `code` from the URL. If it is
      // still here, this may be a new callback in an already initialized SPA.
      // Exchange that code explicitly, never a code already consumed at startup.
      const exchanged = await client.auth.exchangeCodeForSession(code);
      if (exchanged.error) throw exchanged.error;
      session = exchanged.data?.session ?? null;
    } else if (result.error) {
      throw result.error;
    }

    if (!session) {
      return code
        ? signInRequired(url, recovery)
        : { error: "No active authentication session found." };
    }

    // The SDK schedules startup PASSWORD_RECOVERY notifications on the next task.
    // Keep the listener until that notification has had a chance to run.
    await new Promise((resolve) => setTimeout(resolve, 0));
    recovery ||= isRecoveryIntentForSession(session);
    clearCallbackUrl(url);
    if (recovery) clearOAuthReturnTo();
    return {
      destination: recovery
        ? "/reset-password"
        : consumeOAuthReturnTo() ||
          sanitizeReturnPath(url.searchParams.get("returnTo")),
    };
  } catch (error) {
    if (code && missingVerifier(error)) return signInRequired(url, recovery);
    return {
      error: error?.message || "Unable to complete authentication. Try again.",
    };
  } finally {
    subscription?.unsubscribe();
  }
}
