import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  isLiveSupabase,
  supabaseConfigError,
} from "../../../services/supabase.js";
import { AuthContext } from "./authContextDefinition.js";
import {
  signInWithPassword,
  signUpWithPassword,
  resendConfirmationEmail as clientResendConfirmationEmail,
  signOutClient,
  sendPasswordResetEmail,
  updateUserPassword,
  updateUserProfile,
  updateUserEmail,
  getCurrentSession,
  onAuthStateChange,
} from "../services/authClient.js";
import { getMe, setUnauthorizedHandler } from "../../../services/api.js";

export function AuthProvider({ children }) {
  // Status: 'initializing' | 'authenticated' | 'unauthenticated' | 'unavailable'
  const [status, setStatus] = useState("initializing");
  const [session, setSession] = useState(null);
  const [user, setUser] = useState(null);
  const [error, setError] = useState(null);

  // Monotonic lifecycle generation counter. Advanced unconditionally on:
  // - Initial session restoration start
  // - Account changes (different user ID)
  // - Sign-out / null session events
  // - Component unmount
  const lifecycleGenRef = useRef(0);
  const activeTokenRef = useRef(null);
  const currentSessionRef = useRef(null);
  const currentUserIdRef = useRef(null);

  // Synchronously update refs whenever session or user transitions occur
  const syncRefs = useCallback((newSession, newUser) => {
    currentSessionRef.current = newSession || null;
    currentUserIdRef.current = newUser?.id || null;
    activeTokenRef.current = newSession?.access_token || null;
  }, []);

  // Register unauthorized (401) signal handler with the API transport.
  // Only invalidate the session if the failed token matches the current active token.
  // This prevents an in-flight request from an old/different account from clearing a newly established session.
  useEffect(() => {
    setUnauthorizedHandler((_err, failedToken) => {
      if (
        failedToken &&
        activeTokenRef.current &&
        failedToken === activeTokenRef.current
      ) {
        lifecycleGenRef.current += 1;
        syncRefs(null, null);
        setSession(null);
        setUser(null);
        setStatus("unauthenticated");
        setError("Your session has expired. Please sign in again.");
      }
    });

    return () => {
      setUnauthorizedHandler(null);
    };
  }, [syncRefs]);

  /**
   * Verifies the Supabase session with FastAPI GET /me.
   * Bound to a specific lifecycle generation to prevent stale responses
   * from ever committing state out of order.
   */
  const verifySessionWithBackend = useCallback(
    async (activeSession, boundLifecycleGen) => {
      if (!activeSession?.access_token || !activeSession?.user?.id) {
        lifecycleGenRef.current += 1;
        syncRefs(null, null);
        setSession(null);
        setUser(null);
        setStatus("unauthenticated");
        setError(null);
        return;
      }

      const targetUserId = activeSession.user.id;
      const targetToken = activeSession.access_token;

      try {
        const meData = await getMe(targetToken);

        // Discard response if a newer verification, account change, or logout occurred
        if (lifecycleGenRef.current !== boundLifecycleGen) return;

        if (!meData?.id || meData.id !== targetUserId) {
          syncRefs(null, null);
          setSession(null);
          setUser(null);
          setStatus("unauthenticated");
          setError("Session identity could not be verified by the backend.");
          return;
        }

        // Successfully verified with backend
        syncRefs(activeSession, activeSession.user);
        setSession(activeSession);
        setUser(activeSession.user);
        setStatus("authenticated");
        setError(null);
      } catch (err) {
        if (lifecycleGenRef.current !== boundLifecycleGen) return;

        if (err.status === 503) {
          // Backend auth service temporary outage: retain SDK session, mark unavailable for retry
          syncRefs(activeSession, activeSession.user);
          setSession(activeSession);
          setUser(activeSession.user);
          setStatus("unavailable");
          setError(
            "Authentication service is temporarily unavailable. Please retry.",
          );
        } else if (err.status === 401) {
          syncRefs(null, null);
          setSession(null);
          setUser(null);
          setStatus("unauthenticated");
          setError("Your session has expired. Please sign in again.");
        } else {
          syncRefs(activeSession, activeSession.user);
          setSession(activeSession);
          setUser(activeSession.user);
          setStatus("unavailable");
          setError(
            err.message ||
              "Unable to verify session with authentication server.",
          );
        }
      }
    },
    [syncRefs],
  );

  // Initialize session on mount and subscribe to auth changes
  useEffect(() => {
    if (!isLiveSupabase) {
      setStatus("unavailable");
      setError(
        supabaseConfigError ||
          "Supabase credentials are not configured. Check your frontend environment settings.",
      );
      return;
    }

    let isMounted = true;
    const initialLifecycleGen = ++lifecycleGenRef.current;

    // 1. Initial session restoration
    // Bound to initialLifecycleGen so that if signOut() or an event fires while
    // getCurrentSession() is in flight, the stale initial result is discarded immediately.
    getCurrentSession()
      .then((initialSession) => {
        if (!isMounted) return;
        if (lifecycleGenRef.current !== initialLifecycleGen) {
          // Lifecycle advanced while initial session was reading (e.g. user logged out)
          return;
        }

        if (initialSession) {
          verifySessionWithBackend(initialSession, initialLifecycleGen);
        } else {
          syncRefs(null, null);
          setSession(null);
          setUser(null);
          setStatus("unauthenticated");
          setError(null);
        }
      })
      .catch((err) => {
        if (!isMounted) return;
        if (lifecycleGenRef.current !== initialLifecycleGen) return;
        console.warn("Initial session check failed:", err);
        setStatus("unavailable");
        setError(err.message || "Failed to initialize authentication session.");
      });

    // 2. Auth state subscription (handles SIGNED_IN, SIGNED_OUT, TOKEN_REFRESHED, USER_UPDATED)
    const {
      data: { subscription },
    } = onAuthStateChange((event, newSession) => {
      if (!isMounted) return;

      if (event === "SIGNED_OUT" || !newSession) {
        // Invalidate any in-flight work immediately
        lifecycleGenRef.current += 1;
        syncRefs(null, null);
        setSession(null);
        setUser(null);
        setStatus("unauthenticated");
        setError(null);
        return;
      }

      if (event === "TOKEN_REFRESHED") {
        // Same-user token refresh: update credentials without resetting verified readiness
        if (newSession.user?.id === currentUserIdRef.current) {
          activeTokenRef.current = newSession.access_token;
          currentSessionRef.current = newSession;
          setSession(newSession);
          setUser(newSession.user);
          return;
        }
      }

      if (event === "USER_UPDATED") {
        if (newSession.user?.id === currentUserIdRef.current) {
          setUser(newSession.user);
          setSession(newSession);
          return;
        }
      }

      // Account transition (new account or SIGNED_IN):
      // CRITICAL: Block private content immediately!
      // Invalidate old account readiness so Account A's private view cannot remain visible
      // while Account B's verification is pending.
      const newLifecycleGen = ++lifecycleGenRef.current;
      syncRefs(null, null);
      setSession(null);
      setUser(null);
      setStatus("initializing");
      setError(null);

      verifySessionWithBackend(newSession, newLifecycleGen);
    });

    return () => {
      isMounted = false;
      lifecycleGenRef.current += 1;
      subscription?.unsubscribe();
    };
  }, [verifySessionWithBackend, syncRefs]);

  /**
   * Action methods
   */
  const signIn = useCallback(
    async ({ email, password }) => {
      setError(null);
      const data = await signInWithPassword({ email, password });
      if (data?.session) {
        const gen = ++lifecycleGenRef.current;
        syncRefs(null, null);
        setSession(null);
        setUser(null);
        setStatus("initializing");
        await verifySessionWithBackend(data.session, gen);
      }
      return data;
    },
    [verifySessionWithBackend, syncRefs],
  );

  const signUp = useCallback(
    async ({ email, password, fullName }) => {
      setError(null);
      const data = await signUpWithPassword({ email, password, fullName });
      if (data?.session) {
        const gen = ++lifecycleGenRef.current;
        syncRefs(null, null);
        setSession(null);
        setUser(null);
        setStatus("initializing");
        await verifySessionWithBackend(data.session, gen);
      }
      return data;
    },
    [verifySessionWithBackend, syncRefs],
  );

  const resendConfirmationEmail = useCallback(async ({ email, redirectTo }) => {
    setError(null);
    return clientResendConfirmationEmail({ email, redirectTo });
  }, []);

  const signOut = useCallback(async () => {
    // 1. Immediately advance lifecycle to invalidate any pending verification or in-flight restoration
    lifecycleGenRef.current += 1;

    // 2. Synchronously clear private identity refs and state
    syncRefs(null, null);
    setSession(null);
    setUser(null);
    setStatus("unauthenticated");
    setError(null);

    if (typeof localStorage !== "undefined") {
      localStorage.removeItem("fingenie_demo_session");
    }

    // 3. Perform reliable client logout
    const result = await signOutClient();
    return result;
  }, [syncRefs]);

  const sendPasswordReset = useCallback(async ({ email, redirectTo }) => {
    setError(null);
    return sendPasswordResetEmail({ email, redirectTo });
  }, []);

  const completePasswordReset = useCallback(async ({ password }) => {
    setError(null);
    const result = await updateUserPassword({ password });
    if (result?.user) {
      setUser(result.user);
    }
    return result;
  }, []);

  const updateProfile = useCallback(async ({ fullName }) => {
    setError(null);
    const result = await updateUserProfile({ fullName });
    if (result?.user) {
      setUser(result.user);
    }
    return result;
  }, []);

  const updateEmail = useCallback(async ({ email }) => {
    setError(null);
    const result = await updateUserEmail({ email });
    return {
      user: result?.user,
      pendingConfirmation: Boolean(result?.user?.new_email),
    };
  }, []);

  const updatePassword = useCallback(async ({ password }) => {
    setError(null);
    return updateUserPassword({ password });
  }, []);

  const retrySessionVerification = useCallback(async () => {
    const current = await getCurrentSession();
    if (current) {
      const gen = ++lifecycleGenRef.current;
      setStatus("initializing");
      setError(null);
      await verifySessionWithBackend(current, gen);
    } else {
      setStatus("unauthenticated");
      setError(null);
    }
  }, [verifySessionWithBackend]);

  const value = {
    // Identity fields
    user,
    session,
    status,
    error,
    // Backward compatibility for existing components expecting `loading`
    loading: status === "initializing",
    // Auth operations
    signIn,
    signUp,
    resendConfirmationEmail,
    signOut,
    sendPasswordReset,
    completePasswordReset,
    updateProfile,
    updateEmail,
    updatePassword,
    retrySessionVerification,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
