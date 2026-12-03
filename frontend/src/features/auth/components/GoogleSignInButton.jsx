import { useEffect, useRef, useState } from "react";
import { useAuth } from "../hooks/useAuth.js";

export function GoogleSignInButton({
  returnTo = "/documents",
  disabled = false,
  onBusyChange,
  onError,
}) {
  const { signInWithGoogle } = useAuth();
  const [pending, setPending] = useState(false);
  const requestRef = useRef(null);

  useEffect(() => () => requestRef.current?.abort(), []);

  async function handleClick() {
    if (disabled || requestRef.current) return;
    const controller = new AbortController();
    requestRef.current = controller;
    setPending(true);
    onBusyChange?.(true);
    onError?.("");
    let redirecting = false;
    try {
      const result = await signInWithGoogle({
        returnTo: typeof returnTo === "function" ? returnTo() : returnTo,
        signal: controller.signal,
      });
      redirecting = Boolean(result?.redirecting);
    } catch (err) {
      if (!controller.signal.aborted) {
        onError?.(
          err?.message || "Google sign-in could not be started. Please retry.",
        );
      }
    } finally {
      if (!controller.signal.aborted && !redirecting) {
        requestRef.current = null;
        setPending(false);
        onBusyChange?.(false);
      }
    }
  }

  return (
    <button
      type="button"
      className="fg-button fg-auth-wide fg-auth-google-btn"
      onClick={handleClick}
      disabled={disabled || pending}
      aria-busy={pending}
    >
      <svg
        aria-hidden="true"
        focusable="false"
        viewBox="0 0 48 48"
        width="20"
        height="20"
      >
        <path
          fill="#4285F4"
          d="M43.61 24.46c0-1.36-.12-2.67-.35-3.92H24v7.42h11a9.4 9.4 0 0 1-4.08 6.18v5.14h6.61c3.87-3.56 6.08-8.8 6.08-14.82Z"
        />
        <path
          fill="#34A853"
          d="M24 44c5.51 0 10.13-1.83 13.53-4.96l-6.61-5.14c-1.83 1.23-4.17 1.98-6.92 1.98-5.32 0-9.83-3.59-11.44-8.42H5.74v5.3A20 20 0 0 0 24 44Z"
        />
        <path
          fill="#FBBC05"
          d="M12.56 27.46a12 12 0 0 1 0-6.92v-5.3H5.74a20 20 0 0 0 0 17.52l6.82-5.3Z"
        />
        <path
          fill="#EA4335"
          d="M24 12.12c3 0 5.68 1.03 7.8 3.06l5.85-5.85C34.12 6.04 29.51 4 24 4A20 20 0 0 0 5.74 15.24l6.82 5.3C14.17 15.71 18.68 12.12 24 12.12Z"
        />
      </svg>
      {pending ? "Connecting to Google…" : "Continue with Google"}
    </button>
  );
}
