import React, { useEffect, useState } from "react";
import {
  supabase,
  getEffectiveSupabaseClient,
} from "../../../services/supabase.js";
import { clearOAuthReturnTo } from "../utils/oauthRedirect.js";
import {
  getInFlightCallbackPromise,
  setInFlightCallbackPromise,
} from "./callbackCoordinator.js";
import { completeAuthCallback } from "./callbackFlow.js";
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
  const [notice, setNotice] = useState(null);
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

      // Query variants of the same PKCE code still share one in-flight exchange.
      const code = params.get("code");
      const callbackKey = code
        ? `pkce:${code}`
        : url.search + url.hash || "default";

      let activePromise = getInFlightCallbackPromise(callbackKey);
      if (!activePromise) {
        activePromise = completeAuthCallback(client, url);
        setInFlightCallbackPromise(activePromise, callbackKey);
      }

      try {
        const result = await activePromise;
        if (!active) return;

        if (result.error) {
          clearOAuthReturnTo();
          setError(result.error);
          setProcessing(false);
        } else if (result.notice) {
          setNotice(result.notice);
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
        ) : notice ? (
          <div role="status">
            <div className="fg-auth-header">
              <h2>{notice.title}</h2>
              <p>{notice.message}</p>
            </div>
            <a
              href={notice.actionHref}
              className="fg-auth-button fg-auth-button-primary"
              style={{ display: "inline-block", textDecoration: "none" }}
            >
              {notice.actionLabel}
            </a>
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
