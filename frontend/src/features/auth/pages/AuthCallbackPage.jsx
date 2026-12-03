import React, { useEffect, useState } from "react";
import {
  supabase,
  getEffectiveSupabaseClient,
} from "../../../services/supabase.js";
import { sanitizeReturnPath } from "../utils/urlSecurity.js";
import {
  clearOAuthReturnTo,
  consumeOAuthReturnTo,
} from "../utils/oauthRedirect.js";
import {
  getInFlightCallbackPromise,
  setInFlightCallbackPromise,
  recordRecoveryIntent,
  isRecoveryIntentForSession,
} from "./callbackCoordinator.js";
import "./Auth.css";

function safeDecode(val) {
  if (!val) return "";
  try {
    return decodeURIComponent(val.replace(/\+/g, " "));
  } catch {
    return val;
  }
}

export function AuthCallbackPage() {
  const [error, setError] = useState("");
  const [processing, setProcessing] = useState(true);

  useEffect(() => {
    let active = true;

    async function processCallback() {
      if (typeof window === "undefined") return;

      const client =
        typeof getEffectiveSupabaseClient === "function"
          ? getEffectiveSupabaseClient()
          : supabase;

      const url = new URL(window.location.href);
      const params = new URLSearchParams(url.search);
      const hashParams = new URLSearchParams(url.hash.replace(/^#/, ""));

      // 1. Check for provider error parameters returned in query or hash
      const rawError =
        params.get("error_description") ||
        hashParams.get("error_description") ||
        params.get("error") ||
        hashParams.get("error");

      if (rawError) {
        clearOAuthReturnTo();
        if (active) {
          setError(safeDecode(rawError));
          setProcessing(false);
        }
        return;
      }

      if (!client || !client.auth) {
        clearOAuthReturnTo();
        if (active) {
          setError("Authentication client is not configured.");
          setProcessing(false);
        }
        return;
      }

      const hasCode = Boolean(params.get("code"));
      const isRecoveryFromUrl =
        (params.get("type") || hashParams.get("type")) === "recovery";
      const returnTo = sanitizeReturnPath(params.get("returnTo"));

      // Key the in-flight promise by the query and hash so distinct callbacks run fresh
      const callbackKey = url.search + url.hash || "default";

      let activePromise = getInFlightCallbackPromise(callbackKey);
      if (!activePromise) {
        activePromise = (async () => {
          let initErr = null;
          let recoveryDetected = false;

          // Register auth state listener to capture SDK PASSWORD_RECOVERY event
          let unsubscribeAuth = null;
          if (typeof client.auth?.onAuthStateChange === "function") {
            const { data } = client.auth.onAuthStateChange(
              (event, eventSession) => {
                if (event === "PASSWORD_RECOVERY" && eventSession) {
                  recoveryDetected = true;
                  recordRecoveryIntent(eventSession);
                }
              },
            );
            unsubscribeAuth = data?.subscription?.unsubscribe;
          }

          // Let SDK auto-initialization own URL code exchange (flowType: 'pkce' and detectSessionInUrl: true)
          if (client.auth.initializePromise) {
            try {
              const initResult = await client.auth.initializePromise;
              if (initResult?.error) {
                initErr = initResult.error;
              }
            } catch (err) {
              initErr = err;
            }
          }

          if (typeof unsubscribeAuth === "function") {
            unsubscribeAuth();
          }

          // If a callback code was present but initialization failed, surface the error
          // even if an unrelated pre-existing session exists in storage
          if (hasCode && initErr) {
            return {
              error:
                initErr.message ||
                "Failed to exchange authorization code for session.",
              destination: null,
            };
          }

          // Read session established by SDK auto-detection
          let session = null;
          try {
            const { data, error: sessionErr } = await client.auth.getSession();
            if (sessionErr) {
              return { error: sessionErr.message, destination: null };
            }
            session = data?.session || null;
          } catch (err) {
            return {
              error:
                err.message ||
                "Error occurred while verifying your authentication link.",
              destination: null,
            };
          }

          if (!session) {
            if (hasCode) {
              return {
                error:
                  "Unable to verify authentication link. It may have expired or been used already.",
                destination: null,
              };
            }
            return {
              error: "No active authentication session found.",
              destination: null,
            };
          }

          // Clean sensitive URL parameters from address bar after successful consumption
          try {
            const cleanUrl = `${window.location.origin}${window.location.pathname}`;
            window.history.replaceState({}, document.title, cleanUrl);
          } catch {
            // In non-browser environments or if history fails, continue
          }

          const isRecovery =
            recoveryDetected ||
            isRecoveryFromUrl ||
            isRecoveryIntentForSession(session);

          const destination = isRecovery
            ? "/reset-password"
            : consumeOAuthReturnTo() || returnTo || "/documents";
          if (isRecovery) clearOAuthReturnTo();
          return { error: null, destination };
        })();
        setInFlightCallbackPromise(activePromise, callbackKey);
      }

      try {
        const result = await activePromise;
        if (!active) return;

        if (result.error) {
          clearOAuthReturnTo();
          setError(result.error);
          setProcessing(false);
        } else if (result.destination) {
          window.location.assign(result.destination);
        }
      } catch (err) {
        if (!active) return;
        clearOAuthReturnTo();
        setError(err?.message || "Unexpected authentication callback error.");
        setProcessing(false);
      }
    }

    processCallback();

    return () => {
      active = false;
    };
  }, []);

  return (
    <div
      className="fg-auth-page"
      style={{ alignItems: "center", justifyContent: "center" }}
    >
      <div
        className="fg-auth-card"
        style={{ textAlign: "center", margin: "auto" }}
      >
        {processing ? (
          <div>
            <div className="fg-auth-header">
              <h2>Verifying authentication...</h2>
              <p>Please wait while we establish your secure session.</p>
            </div>
            <div
              style={{
                margin: "24px auto",
                width: "36px",
                height: "36px",
                border: "3px solid var(--fg-border)",
                borderTopColor: "var(--fg-text)",
                borderRadius: "50%",
                animation: "fg-spin 1s linear infinite",
              }}
            />
          </div>
        ) : error ? (
          <div>
            <div className="fg-auth-header">
              <h2 style={{ color: "var(--fg-negative-ink)" }}>
                Authentication Failed
              </h2>
              <p>{error}</p>
            </div>
            <div style={{ marginTop: "20px" }}>
              <a
                href="/login"
                className="fg-auth-button fg-auth-button-primary"
                style={{
                  display: "inline-block",
                  textDecoration: "none",
                  textAlign: "center",
                }}
              >
                Return to Sign In
              </a>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default AuthCallbackPage;
