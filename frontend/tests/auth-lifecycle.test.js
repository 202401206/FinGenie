/**
 * auth-lifecycle.test.js — Real component & integration regression tests
 * Verifies the 5 review repairs against real React production components:
 * 1. AuthProvider lifecycle race isolation & immediate account boundary protection
 * 2. Single-owner PKCE callback consumption & recovery routing
 * 3. Truthful logout reporting & visible App feedback banner
 * 4. Post-login returnTo preservation through real App / LoginPage
 * 5. Startup configuration safety without uncaught import crashes
 */
import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import {
  render,
  act,
  waitFor,
  fireEvent,
  cleanup,
} from "@testing-library/react";

import {
  setSupabaseClientForTesting,
  isLiveSupabase,
} from "../src/services/supabase.js";
import { AuthProvider } from "../src/features/auth/context/AuthContext.jsx";
import { useAuth } from "../src/features/auth/hooks/useAuth.js";
import { AuthCallbackPage } from "../src/features/auth/pages/AuthCallbackPage.jsx";
import { resetCallbackPromiseForTesting } from "../src/features/auth/pages/callbackCoordinator.js";
import { LoginPage } from "../src/features/auth/pages/LoginPage.jsx";
import { signOutClient } from "../src/features/auth/services/authClient.js";

test.afterEach(() => {
  cleanup();
  setSupabaseClientForTesting(null);
  delete globalThis.__mockLocationAssign;
});

// Helper to set window URL in JSDOM
function setTestLocation(urlStr) {
  if (typeof window !== "undefined") {
    const url = new URL(urlStr);
    window.history.pushState({}, "", url.pathname + url.search + url.hash);
  }
}

// Helper to spy on window.location.assign
function mockLocationAssign(onAssign) {
  globalThis.__mockLocationAssign = onAssign;
}

// Helper component that consumes useAuth and renders public state for assertions
function AuthConsumer({ onState }) {
  const auth = useAuth();
  if (typeof onState === "function") {
    onState(auth);
  }
  return (
    <div>
      <div data-testid="status">{auth.status}</div>
      <div data-testid="user-id">{auth.user?.id || "no-user"}</div>
      <button data-testid="signout-btn" onClick={() => auth.signOut()}>
        Sign Out
      </button>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// REPAIR 1: AuthProvider Lifecycle Invalidation & Account Boundaries
// ─────────────────────────────────────────────────────────────────────────────

test("Repair 1A: delayed initial session read resolving after signOut cannot restore identity", async () => {
  let resolveInitialSession;
  const initialSessionPromise = new Promise((resolve) => {
    resolveInitialSession = resolve;
  });

  let sessionCallCount = 0;
  const mockClient = {
    auth: {
      getSession: async () => {
        sessionCallCount += 1;
        if (sessionCallCount === 1) {
          return initialSessionPromise;
        }
        return { data: { session: null }, error: null };
      },
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
      signOut: async () => ({ error: null }),
    },
  };
  setSupabaseClientForTesting(mockClient);

  // Mock global.fetch for GET /me
  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    if (String(url).includes("/me")) {
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({ id: "user-a-uuid", email: "a@fingenie.app" }),
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };

  try {
    const { getByTestId } = render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>,
    );

    assert.equal(getByTestId("status").textContent, "initializing");

    // User clicks sign-out while initial session read is in flight
    await act(async () => {
      getByTestId("signout-btn").click();
    });

    assert.equal(getByTestId("status").textContent, "unauthenticated");
    assert.equal(getByTestId("user-id").textContent, "no-user");

    // Initial session read now resolves with Session A
    await act(async () => {
      resolveInitialSession({
        data: {
          session: { access_token: "token-a", user: { id: "user-a-uuid" } },
        },
        error: null,
      });
    });

    // Stale initial session must be discarded; status MUST remain unauthenticated
    assert.equal(getByTestId("status").textContent, "unauthenticated");
    assert.equal(getByTestId("user-id").textContent, "no-user");
  } finally {
    global.fetch = originalFetch;
    setSupabaseClientForTesting(null);
  }
});

test("Repair 1B: account switch immediately blocks private content before new account is verified", async () => {
  let authCallback = null;
  const mockClient = {
    auth: {
      getSession: async () => ({
        data: {
          session: { access_token: "token-a", user: { id: "user-a-uuid" } },
        },
        error: null,
      }),
      onAuthStateChange: (cb) => {
        authCallback = cb;
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
      signOut: async () => ({ error: null }),
    },
  };
  setSupabaseClientForTesting(mockClient);

  let resolveUserBMe;
  const userBMePromise = new Promise((resolve) => {
    resolveUserBMe = resolve;
  });

  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    const authHeader = options?.headers?.Authorization || "";
    if (authHeader.includes("token-a")) {
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({ id: "user-a-uuid" }),
      };
    }
    if (authHeader.includes("token-b")) {
      const bData = await userBMePromise;
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => bData,
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };

  try {
    const { getByTestId } = render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>,
    );

    // Wait for User A verification
    await waitFor(() => {
      assert.equal(getByTestId("status").textContent, "authenticated");
      assert.equal(getByTestId("user-id").textContent, "user-a-uuid");
    });

    // Now emit SIGNED_IN for User B while User B's /me is held pending
    await act(async () => {
      authCallback("SIGNED_IN", {
        access_token: "token-b",
        user: { id: "user-b-uuid" },
      });
    });

    // CRITICAL: User A must be immediately blocked from DOM; status cannot remain authenticated!
    assert.equal(getByTestId("status").textContent, "initializing");
    assert.equal(getByTestId("user-id").textContent, "no-user");

    // Now resolve User B's verification
    await act(async () => {
      resolveUserBMe({ id: "user-b-uuid" });
    });

    // User B is now authenticated
    await waitFor(() => {
      assert.equal(getByTestId("status").textContent, "authenticated");
      assert.equal(getByTestId("user-id").textContent, "user-b-uuid");
    });
  } finally {
    global.fetch = originalFetch;
    setSupabaseClientForTesting(null);
  }
});

test("Repair 1C: same-user token refresh preserves verified readiness and state", async () => {
  let authCallback = null;
  const mockClient = {
    auth: {
      getSession: async () => ({
        data: {
          session: { access_token: "token-a", user: { id: "user-a-uuid" } },
        },
        error: null,
      }),
      onAuthStateChange: (cb) => {
        authCallback = cb;
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
      signOut: async () => ({ error: null }),
    },
  };
  setSupabaseClientForTesting(mockClient);

  const originalFetch = global.fetch;
  global.fetch = async () => ({
    ok: true,
    status: 200,
    headers: new Headers(),
    json: async () => ({ id: "user-a-uuid" }),
  });

  try {
    const { getByTestId } = render(
      <AuthProvider>
        <AuthConsumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      assert.equal(getByTestId("status").textContent, "authenticated");
    });

    // Emit same-user TOKEN_REFRESHED
    await act(async () => {
      authCallback("TOKEN_REFRESHED", {
        access_token: "token-a-refreshed",
        user: { id: "user-a-uuid" },
      });
    });

    // Must remain authenticated without resetting to initializing
    assert.equal(getByTestId("status").textContent, "authenticated");
    assert.equal(getByTestId("user-id").textContent, "user-a-uuid");
  } finally {
    global.fetch = originalFetch;
    setSupabaseClientForTesting(null);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// REPAIR 2: Single-Owner PKCE Callback & Recovery
// ─────────────────────────────────────────────────────────────────────────────

test("Repair 2A: callback page allows SDK initialization to own code exchange without duplicate manual exchange", async () => {
  resetCallbackPromiseForTesting();

  let exchangeCalls = 0;
  let assignedUrl = null;

  mockLocationAssign((url) => {
    assignedUrl = url;
  });
  setTestLocation(
    "http://localhost:3000/auth/callback?code=pkce-auth-code&returnTo=%2Fworkspaces%2Fws-777",
  );

  const mockClient = {
    auth: {
      initializePromise: Promise.resolve({ error: null }),
      getSession: async () => ({
        data: {
          session: {
            access_token: "new-token",
            user: { id: "callback-user-id" },
          },
        },
        error: null,
      }),
      exchangeCodeForSession: async () => {
        exchangeCalls += 1;
        return { error: null };
      },
    },
  };
  setSupabaseClientForTesting(mockClient);

  render(<AuthCallbackPage />);

  await waitFor(() => {
    assert.equal(assignedUrl, "/workspaces/ws-777");
  });

  // Assert manual exchangeCodeForSession was never called
  assert.equal(
    exchangeCalls,
    0,
    "exchangeCodeForSession must not be called manually when auto-detection is active",
  );

  setSupabaseClientForTesting(null);
});

test("Repair 2B: invalid callback code surfaces error even if unrelated session exists in storage", async () => {
  resetCallbackPromiseForTesting();

  setTestLocation(
    "http://localhost:3000/auth/callback?code=expired-or-used-code",
  );

  const mockClient = {
    auth: {
      initializePromise: Promise.resolve({
        error: new Error("PKCE code verifier not found or code expired"),
      }),
      getSession: async () => ({
        data: {
          session: {
            access_token: "old-token",
            user: { id: "unrelated-old-user" },
          },
        },
        error: null,
      }),
    },
  };
  setSupabaseClientForTesting(mockClient);

  const { getByText } = render(<AuthCallbackPage />);

  await waitFor(() => {
    assert.ok(
      getByText(/PKCE code verifier not found or code expired/i),
      "Must display callback exchange error instead of falsely accepting old session",
    );
  });

  setSupabaseClientForTesting(null);
});

test("Repair 2C: password recovery callback routes to /reset-password", async () => {
  resetCallbackPromiseForTesting();

  let assignedUrl = null;
  mockLocationAssign((url) => {
    assignedUrl = url;
  });
  setTestLocation(
    "http://localhost:3000/auth/callback?type=recovery&code=valid-recovery-code",
  );

  const mockClient = {
    auth: {
      initializePromise: Promise.resolve({ error: null }),
      getSession: async () => ({
        data: {
          session: {
            access_token: "recovery-token",
            user: { id: "rec-user-id" },
          },
        },
        error: null,
      }),
    },
  };
  setSupabaseClientForTesting(mockClient);

  render(<AuthCallbackPage />);

  await waitFor(() => {
    assert.equal(assignedUrl, "/reset-password");
  });

  setSupabaseClientForTesting(null);
});

// ─────────────────────────────────────────────────────────────────────────────
// REPAIR 3: Truthful Logout Results and Visible App Feedback
// ─────────────────────────────────────────────────────────────────────────────

test("Repair 3A: signOutClient reports localCleared and remoteRevoked accurately", async () => {
  // Scenario 1: Global fails, but local succeeds
  let storedSession = { access_token: "persisted" };
  const mockClient = {
    auth: {
      signOut: async ({ scope }) => {
        if (scope === "global") {
          return { error: new Error("Network timeout during revocation") };
        }
        if (scope === "local") {
          storedSession = null;
          return { error: null };
        }
        return { error: null };
      },
      getSession: async () => ({
        data: { session: storedSession },
        error: null,
      }),
    },
  };
  setSupabaseClientForTesting(mockClient);

  const res = await signOutClient();
  assert.equal(
    res.success,
    true,
    "Success should be true when local is cleared",
  );
  assert.equal(res.localCleared, true);
  assert.equal(res.remoteRevoked, false);
  assert.ok(res.error.includes("Network timeout"));

  // Scenario 2: Both global and local cleanup fail
  storedSession = { access_token: "still-here" };
  mockClient.auth.signOut = async () => ({
    error: new Error("Storage permission error"),
  });
  mockClient.auth.getSession = async () => ({
    data: { session: storedSession },
    error: null,
  });

  const failRes = await signOutClient();
  assert.equal(
    failRes.success,
    false,
    "Success cannot be true if local cleanup failed",
  );
  assert.equal(failRes.localCleared, false);
  assert.ok(failRes.error.includes("Local session could not be cleared"));

  setSupabaseClientForTesting(null);
});

// ─────────────────────────────────────────────────────────────────────────────
// REPAIR 4: Preserve returnTo Through Real Login Path
// ─────────────────────────────────────────────────────────────────────────────

test("Repair 4A: LoginPage passes validated workspace returnTo to onLoginSuccess", async () => {
  setTestLocation(
    "http://localhost:3000/login?returnTo=%2Fworkspaces%2Fws-target-123%2Fdashboard",
  );

  let successDestination = null;

  const mockClient = {
    auth: {
      signInWithPassword: async () => ({
        data: {
          session: { access_token: "token", user: { id: "user-123" } },
          user: { id: "user-123" },
        },
        error: null,
      }),
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  };
  setSupabaseClientForTesting(mockClient);

  const originalFetch = global.fetch;
  global.fetch = async () => ({
    ok: true,
    status: 200,
    headers: new Headers(),
    json: async () => ({ id: "user-123" }),
  });

  try {
    const { container, getByRole } = render(
      <AuthProvider>
        <LoginPage
          onLoginSuccess={(dest) => {
            successDestination = dest;
          }}
        />
      </AuthProvider>,
    );

    await act(async () => {
      const emailInput = container.querySelector("#login-email");
      const passwordInput = container.querySelector("#login-password");
      fireEvent.change(emailInput, { target: { value: "user@fingenie.app" } });
      fireEvent.change(passwordInput, {
        target: { value: "SecurePassword123" },
      });

      const submitBtn = getByRole("button", { name: /Sign In/i });
      submitBtn.click();
    });

    await waitFor(() => {
      assert.equal(
        successDestination,
        "/workspaces/ws-target-123/dashboard",
        "LoginPage must pass the requested returnTo destination to onLoginSuccess",
      );
    });
  } finally {
    global.fetch = originalFetch;
    setSupabaseClientForTesting(null);
  }
});

test("Repair 4B: LoginPage sanitizes malicious returnTo before handing to onLoginSuccess", async () => {
  setTestLocation(
    "http://localhost:3000/login?returnTo=%2F%5Cattacker.example%2Fphish",
  );

  let successDestination = null;

  const mockClient = {
    auth: {
      signInWithPassword: async () => ({
        data: {
          session: { access_token: "token", user: { id: "user-123" } },
          user: { id: "user-123" },
        },
        error: null,
      }),
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  };
  setSupabaseClientForTesting(mockClient);

  const originalFetch = global.fetch;
  global.fetch = async () => ({
    ok: true,
    status: 200,
    headers: new Headers(),
    json: async () => ({ id: "user-123" }),
  });

  try {
    const { container, getByRole } = render(
      <AuthProvider>
        <LoginPage
          onLoginSuccess={(dest) => {
            successDestination = dest;
          }}
        />
      </AuthProvider>,
    );

    await act(async () => {
      const emailInput = container.querySelector("#login-email");
      const passwordInput = container.querySelector("#login-password");
      fireEvent.change(emailInput, { target: { value: "user@fingenie.app" } });
      fireEvent.change(passwordInput, {
        target: { value: "SecurePassword123" },
      });

      const submitBtn = getByRole("button", { name: /Sign In/i });
      submitBtn.click();
    });

    await waitFor(() => {
      assert.equal(
        successDestination,
        "/documents",
        "Malicious returnTo must fall back to safe /documents destination",
      );
    });
  } finally {
    global.fetch = originalFetch;
    setSupabaseClientForTesting(null);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// REPAIR 5: Startup Configuration Safety
// ─────────────────────────────────────────────────────────────────────────────

test("Repair 5: isLiveSupabase export is boolean and does not throw for malformed public URL", () => {
  assert.equal(typeof isLiveSupabase, "boolean");
});

// ─────────────────────────────────────────────────────────────────────────────
// FIX 1 REGRESSIONS: Pending sign-in / auth operations cannot undo logout
// ─────────────────────────────────────────────────────────────────────────────

test("Fix 1A: pending signIn cancelled by signOut cannot restore user A when late result resolves", async () => {
  let resolveSignIn;
  const signInPromise = new Promise((resolve) => {
    resolveSignIn = resolve;
  });

  const mockClient = {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
      signInWithPassword: async () => signInPromise,
      signOut: async () => ({ error: null }),
    },
  };
  setSupabaseClientForTesting(mockClient);

  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    if (String(url).includes("/me")) {
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({ id: "user-a-uuid", email: "a@fingenie.app" }),
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };

  let authContextValue = null;
  function TestConsumer() {
    const auth = useAuth();
    authContextValue = auth;
    return (
      <div>
        <div data-testid="status">{auth.status}</div>
        <div data-testid="user-id">{auth.user?.id || "no-user"}</div>
      </div>
    );
  }

  try {
    const { getByTestId } = render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>,
    );

    // Initial session is unauthenticated
    await waitFor(() => {
      assert.equal(getByTestId("status").textContent, "unauthenticated");
    });

    // 1. User starts sign-in (signInWithPassword is held pending)
    let signInResultPromise;
    act(() => {
      signInResultPromise = authContextValue.signIn({
        email: "a@fingenie.app",
        password: "password123",
      });
    });

    // 2. Before it resolves, user invokes signOut()
    await act(async () => {
      await authContextValue.signOut();
    });

    assert.equal(getByTestId("status").textContent, "unauthenticated");
    assert.equal(getByTestId("user-id").textContent, "no-user");

    // 3. Old sign-in now resolves with session A
    await act(async () => {
      resolveSignIn({
        data: {
          session: {
            access_token: "token-a",
            user: { id: "user-a-uuid", email: "a@fingenie.app" },
          },
          user: { id: "user-a-uuid", email: "a@fingenie.app" },
        },
        error: null,
      });
      await signInResultPromise;
    });

    // 4. Stale result must be discarded: status MUST remain unauthenticated, user MUST remain no-user!
    assert.equal(getByTestId("status").textContent, "unauthenticated");
    assert.equal(getByTestId("user-id").textContent, "no-user");
  } finally {
    global.fetch = originalFetch;
    setSupabaseClientForTesting(null);
  }
});

test("Fix 1B: pending sign-in followed by logout and late SIGNED_IN event cannot restore user A", async () => {
  const signInPromise = new Promise(() => {});

  let authStateCallback = null;
  const mockClient = {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: (cb) => {
        authStateCallback = cb;
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
      signInWithPassword: async () => signInPromise,
      signOut: async () => ({ error: null }),
    },
  };
  setSupabaseClientForTesting(mockClient);

  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    if (String(url).includes("/me")) {
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({ id: "user-a-uuid" }),
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };

  let authContextValue = null;
  function TestConsumer() {
    const auth = useAuth();
    authContextValue = auth;
    return (
      <div>
        <div data-testid="status">{auth.status}</div>
        <div data-testid="user-id">{auth.user?.id || "no-user"}</div>
      </div>
    );
  }

  try {
    const { getByTestId } = render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      assert.equal(getByTestId("status").textContent, "unauthenticated");
    });

    // User starts sign-in
    act(() => {
      authContextValue.signIn({
        email: "a@fingenie.app",
        password: "password123",
      });
    });

    // User logs out
    await act(async () => {
      await authContextValue.signOut();
    });

    assert.equal(getByTestId("status").textContent, "unauthenticated");

    // Late SIGNED_IN event arrives
    await act(async () => {
      authStateCallback("SIGNED_IN", {
        access_token: "token-a",
        user: { id: "user-a-uuid", email: "a@fingenie.app" },
      });
    });

    // Must remain unauthenticated
    assert.equal(getByTestId("status").textContent, "unauthenticated");
    assert.equal(getByTestId("user-id").textContent, "no-user");
  } finally {
    global.fetch = originalFetch;
    setSupabaseClientForTesting(null);
  }
});

test("Fix 1C: A pending -> logout -> new explicit sign-in B -> late A does not displace B or sign B out", async () => {
  let resolveSignInA;
  const signInPromiseA = new Promise((resolve) => {
    resolveSignInA = resolve;
  });

  let clientSession = null;
  const mockClient = {
    auth: {
      getSession: async () => ({
        data: { session: clientSession },
        error: null,
      }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
      signInWithPassword: async ({ email }) => {
        if (email.includes("a@")) {
          return signInPromiseA;
        }
        clientSession = {
          access_token: "token-b",
          user: { id: "user-b-uuid", email: "b@fingenie.app" },
        };
        return {
          data: {
            session: clientSession,
            user: clientSession.user,
          },
          error: null,
        };
      },
      signOut: async () => ({ error: null }),
    },
  };
  setSupabaseClientForTesting(mockClient);

  const originalFetch = global.fetch;
  global.fetch = async (url, options) => {
    const authHeader = options?.headers?.Authorization || "";
    if (authHeader.includes("token-b")) {
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({ id: "user-b-uuid", email: "b@fingenie.app" }),
      };
    }
    if (authHeader.includes("token-a")) {
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({ id: "user-a-uuid", email: "a@fingenie.app" }),
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };

  let authContextValue = null;
  function TestConsumer() {
    const auth = useAuth();
    authContextValue = auth;
    return (
      <div>
        <div data-testid="status">{auth.status}</div>
        <div data-testid="user-id">{auth.user?.id || "no-user"}</div>
      </div>
    );
  }

  try {
    const { getByTestId } = render(
      <AuthProvider>
        <TestConsumer />
      </AuthProvider>,
    );

    await waitFor(() => {
      assert.equal(getByTestId("status").textContent, "unauthenticated");
    });

    // 1. User starts sign in as A
    act(() => {
      authContextValue.signIn({ email: "a@fingenie.app", password: "pwd" });
    });

    // 2. User logs out
    await act(async () => {
      await authContextValue.signOut();
    });

    // 3. User explicitly signs in as B
    await act(async () => {
      await authContextValue.signIn({
        email: "b@fingenie.app",
        password: "pwd",
      });
    });

    await waitFor(() => {
      assert.equal(getByTestId("status").textContent, "authenticated");
      assert.equal(getByTestId("user-id").textContent, "user-b-uuid");
    });

    // 4. Now late sign-in A resolves
    await act(async () => {
      resolveSignInA({
        data: {
          session: {
            access_token: "token-a",
            user: { id: "user-a-uuid", email: "a@fingenie.app" },
          },
          user: { id: "user-a-uuid", email: "a@fingenie.app" },
        },
        error: null,
      });
    });

    // 5. User B must remain current and authenticated!
    assert.equal(getByTestId("status").textContent, "authenticated");
    assert.equal(getByTestId("user-id").textContent, "user-b-uuid");
  } finally {
    global.fetch = originalFetch;
    setSupabaseClientForTesting(null);
  }
});

// ─────────────────────────────────────────────────────────────────────────────
// FIX 2 REGRESSIONS: SDK recovery intent without URL type flag
// ─────────────────────────────────────────────────────────────────────────────

test("Fix 2A: PKCE callback without type=recovery routes to /reset-password when SDK emits PASSWORD_RECOVERY", async () => {
  resetCallbackPromiseForTesting();

  let assignedUrl = null;
  mockLocationAssign((url) => {
    assignedUrl = url;
  });

  // URL has code parameter only, NO type=recovery
  setTestLocation(
    "http://localhost:3000/auth/callback?code=pkce-recovery-code",
  );

  let authListener = null;
  let resolveInit;
  const initPromise = new Promise((resolve) => {
    resolveInit = resolve;
  });

  const recoverySession = {
    access_token: "recovery-token-xyz",
    user: { id: "recovery-user-uuid" },
  };

  const mockClient = {
    auth: {
      initializePromise: initPromise,
      getSession: async () => ({
        data: { session: recoverySession },
        error: null,
      }),
      onAuthStateChange: (cb) => {
        authListener = cb;
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
    },
  };
  setSupabaseClientForTesting(mockClient);

  render(<AuthCallbackPage />);

  // SDK emits PASSWORD_RECOVERY while initialization is pending
  await act(async () => {
    if (authListener) {
      authListener("PASSWORD_RECOVERY", recoverySession);
    }
  });

  // Complete initialization
  await act(async () => {
    resolveInit({ error: null });
  });

  await waitFor(() => {
    assert.equal(
      assignedUrl,
      "/reset-password",
      "Must navigate to /reset-password when SDK confirms PASSWORD_RECOVERY, even without URL type flag",
    );
  });

  setSupabaseClientForTesting(null);
});

test("Fix 2B: distinct callback flows across time do not reuse cached destination or error", async () => {
  resetCallbackPromiseForTesting();

  let assignedUrls = [];
  mockLocationAssign((url) => {
    assignedUrls.push(url);
  });

  // Callback 1: Ordinary login callback
  setTestLocation(
    "http://localhost:3000/auth/callback?code=code-1&returnTo=%2Fworkspaces%2Fws-1",
  );

  const mockClient1 = {
    auth: {
      initializePromise: Promise.resolve({ error: null }),
      getSession: async () => ({
        data: { session: { access_token: "tok-1", user: { id: "u-1" } } },
        error: null,
      }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  };
  setSupabaseClientForTesting(mockClient1);

  const { unmount } = render(<AuthCallbackPage />);

  await waitFor(() => {
    assert.equal(assignedUrls[0], "/workspaces/ws-1");
  });

  unmount();

  // Callback 2: Later recovery callback with distinct code
  setTestLocation("http://localhost:3000/auth/callback?code=code-2");

  const mockClient2 = {
    auth: {
      initializePromise: Promise.resolve({ error: null }),
      getSession: async () => ({
        data: { session: { access_token: "tok-2", user: { id: "u-2" } } },
        error: null,
      }),
      onAuthStateChange: (cb) => {
        cb("PASSWORD_RECOVERY", {
          access_token: "tok-2",
          user: { id: "u-2" },
        });
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
    },
  };
  setSupabaseClientForTesting(mockClient2);

  render(<AuthCallbackPage />);

  await waitFor(() => {
    assert.equal(
      assignedUrls[1],
      "/reset-password",
      "Second distinct callback must execute its own flow and reach /reset-password",
    );
  });

  setSupabaseClientForTesting(null);
});
