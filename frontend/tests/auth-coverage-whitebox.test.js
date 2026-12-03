/**
 * auth-coverage-whitebox.test.js — White-box, boundary, and component-coverage tests
 * for Shlok Patel's frontend ownership:
 * - context/AuthContext.jsx & context/authContextDefinition.js
 * - hooks/useAuth.js & features/auth/hooks/useAuth.js
 * - features/auth/components/RequireAuth.jsx
 * - features/auth/pages/{LoginPage,SignupPage,ForgotPasswordPage,ResetPasswordPage,AuthCallbackPage}.jsx
 * - features/auth/pages/callbackCoordinator.js
 * - features/auth/services/authClient.js & features/auth/utils/urlSecurity.js
 * - services/{auth.js,supabase.js,api.js}
 */
import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import React, { StrictMode } from "react";
import { createClient } from "@supabase/supabase-js";
import {
  render,
  act,
  waitFor,
  fireEvent,
  cleanup,
} from "@testing-library/react";

import { AuthProvider, AuthContext } from "../src/context/AuthContext.jsx";
import { useAuth } from "../src/hooks/useAuth.js";
import { RequireAuth } from "../src/features/auth/components/RequireAuth.jsx";
import { ForgotPasswordPage } from "../src/features/auth/pages/ForgotPasswordPage.jsx";
import { ResetPasswordPage } from "../src/features/auth/pages/ResetPasswordPage.jsx";
import { LoginPage } from "../src/features/auth/pages/LoginPage.jsx";
import { SignupPage } from "../src/features/auth/pages/SignupPage.jsx";
import { AuthCallbackPage } from "../src/features/auth/pages/AuthCallbackPage.jsx";
import {
  resetCallbackPromiseForTesting,
  clearInFlightCallbackPromise,
  recordRecoveryIntent,
  getRecoveryIntent,
  isRecoveryIntentForSession,
  consumeRecoveryIntent,
} from "../src/features/auth/pages/callbackCoordinator.js";
import {
  signInWithPassword,
  signUpWithPassword,
  resendConfirmationEmail,
  signOutClient,
  sendPasswordResetEmail,
  updateUserPassword,
  updateUserProfile,
  updateUserEmail,
} from "../src/features/auth/services/authClient.js";
import { sanitizeReturnPath } from "../src/features/auth/utils/urlSecurity.js";
import {
  supabase,
  setSupabaseClientForTesting,
  getAccessToken,
  getAuthSession,
} from "../src/services/supabase.js";
import { signInWithGoogle } from "../src/services/auth.js";
import {
  ApiError,
  normalizeError,
  parseRetryAfter,
  apiRequest,
  checkHealth,
  getWorkspaces,
  getWorkspaceDetail,
  getWorkspaceTransactions,
} from "../src/services/api.js";

test.afterEach(() => {
  cleanup();
  setSupabaseClientForTesting(null);
  resetCallbackPromiseForTesting();
  delete globalThis.__mockLocationAssign;
});

function setTestLocation(urlStr) {
  if (typeof window !== "undefined") {
    const url = new URL(urlStr);
    window.history.pushState({}, "", url.pathname + url.search + url.hash);
  }
}

function mockLocationAssign(fn) {
  globalThis.__mockLocationAssign = fn;
}

// ── 1. useAuth boundary & compatibility context exports ──────────────────────

test("White-box: useAuth outside AuthProvider throws explicit provider error", () => {
  function BadConsumer() {
    useAuth();
    return null;
  }
  const origErr = console.error;
  console.error = () => {};
  try {
    assert.throws(() => render(<BadConsumer />), /within an AuthProvider/);
  } finally {
    console.error = origErr;
  }
  assert.ok(AuthContext);
});

// ── 2. RequireAuth route guard states ────────────────────────────────────────

test("White-box: RequireAuth renders initializing, unavailable+retry, unauthenticated, and authenticated states", async () => {
  setTestLocation("http://localhost:3000/workspaces/ws-guard/dashboard?tab=1");

  let resolveMe;
  let meCall = 0;
  const firstMe = new Promise((resolve) => {
    resolveMe = resolve;
  });

  setSupabaseClientForTesting({
    auth: {
      getSession: async () => ({
        data: {
          session: { access_token: "guard-tok", user: { id: "guard-u1" } },
        },
        error: null,
      }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  });

  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    if (String(url).includes("/me")) {
      meCall += 1;
      if (meCall === 1) {
        return firstMe;
      }
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({ id: "guard-u1", email: "guard@fingenie.app" }),
      };
    }
    throw new Error(`Unexpected fetch: ${url}`);
  };

  try {
    const view = render(
      <AuthProvider>
        <RequireAuth>
          <div data-testid="protected-child">Secret Workspace Content</div>
        </RequireAuth>
      </AuthProvider>,
    );

    // 1. initializing state
    assert.ok(view.getByText(/Verifying your financial workspace session/i));

    // 2. /me 503 -> unavailable state + click Retry Connection
    await act(async () => {
      resolveMe({
        ok: false,
        status: 503,
        headers: new Headers(),
        json: async () => ({ detail: "Outage" }),
      });
    });

    await waitFor(() => {
      assert.ok(view.getByText(/Authentication Service Unavailable/i));
    });

    await act(async () => {
      view.getByRole("button", { name: /Retry Connection/i }).click();
    });

    // 3. After retry succeeds -> renders protected child
    await waitFor(() => {
      assert.ok(view.getByTestId("protected-child"));
    });

    cleanup();

    // 4. unauthenticated with default Sign In Required card + custom onRedirectToLogin
    setSupabaseClientForTesting({
      auth: {
        getSession: async () => ({ data: { session: null }, error: null }),
        onAuthStateChange: () => ({
          data: { subscription: { unsubscribe: () => {} } },
        }),
      },
    });

    const unauthView = render(
      <AuthProvider>
        <RequireAuth>
          <div>Private</div>
        </RequireAuth>
      </AuthProvider>,
    );

    await waitFor(() => {
      assert.ok(unauthView.getByText(/Sign In Required/i));
      const link = unauthView.getByRole("link", { name: /Go to Sign In/i });
      assert.ok(link.getAttribute("href").includes("returnTo="));
    });

    cleanup();

    let redirected = false;
    const redirectView = render(
      <AuthProvider>
        <RequireAuth
          fallback={<div data-testid="redirect-fallback">Redirecting</div>}
          onRedirectToLogin={() => {
            redirected = true;
          }}
        >
          <div>Private</div>
        </RequireAuth>
      </AuthProvider>,
    );

    await waitFor(() => {
      assert.equal(redirected, true);
      assert.ok(redirectView.getByTestId("redirect-fallback"));
    });
  } finally {
    global.fetch = originalFetch;
    setSupabaseClientForTesting(null);
  }
});

// ── 3. ForgotPasswordPage component tests ────────────────────────────────────

test("White-box: ForgotPasswordPage covers unavailable state, error handling, and neutral submission", async () => {
  // 1. Unconfigured / unavailable
  setSupabaseClientForTesting(null);
  const unavailView = render(
    <AuthProvider>
      <ForgotPasswordPage />
    </AuthProvider>,
  );

  fireEvent.change(unavailView.container.querySelector("#forgot-email"), {
    target: { value: "reset@fingenie.app" },
  });
  fireEvent.submit(unavailView.container.querySelector("form"));
  await waitFor(() => {
    assert.ok(
      unavailView
        .getByRole("alert")
        .textContent.includes("currently unavailable"),
    );
  });
  cleanup();

  // 2. Error from resetPasswordForEmail, then success
  let shouldFail = true;
  setSupabaseClientForTesting({
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
      resetPasswordForEmail: async () => {
        if (shouldFail) {
          return { error: new Error("Rate limit reached") };
        }
        return { data: {}, error: null };
      },
    },
  });

  const view = render(
    <AuthProvider>
      <ForgotPasswordPage />
    </AuthProvider>,
  );

  await waitFor(() => {
    assert.ok(view.container.querySelector("#forgot-email"));
  });

  // Blank email guard on form submit
  fireEvent.submit(view.container.querySelector("form"));
  await waitFor(() => {
    assert.ok(view.getByRole("alert").textContent.includes("email address"));
  });

  // Error from backend
  fireEvent.change(view.container.querySelector("#forgot-email"), {
    target: { value: "reset@fingenie.app" },
  });
  await act(async () => {
    fireEvent.submit(view.container.querySelector("form"));
  });
  await waitFor(() => {
    assert.ok(
      view.getByRole("alert").textContent.includes("Rate limit reached"),
    );
  });

  // Neutral success notice
  shouldFail = false;
  await act(async () => {
    fireEvent.submit(view.container.querySelector("form"));
  });
  await waitFor(() => {
    assert.ok(
      view.getByRole("status").textContent.includes("If an account exists for"),
    );
    assert.ok(view.getByRole("link", { name: /Back to Sign In/i }));
  });
});

// ── 4. ResetPasswordPage component tests ─────────────────────────────────────

test("White-box: ResetPasswordPage covers invalid link, validation errors, toggle, error, and completion", async () => {
  // 1. Invalid / missing session
  setSupabaseClientForTesting({
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  });

  const noSessView = render(
    <AuthProvider>
      <ResetPasswordPage />
    </AuthProvider>,
  );

  await waitFor(() => {
    assert.ok(noSessView.getByText(/Invalid or Expired Link/i));
    assert.ok(
      noSessView.getByRole("link", { name: /Request New Reset Link/i }),
    );
  });
  cleanup();

  // 2. getSession throws
  setSupabaseClientForTesting({
    auth: {
      getSession: async () => {
        throw new Error("Storage read failed");
      },
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  });
  const errSessView = render(
    <AuthProvider>
      <ResetPasswordPage />
    </AuthProvider>,
  );
  await waitFor(() => {
    assert.ok(errSessView.getByText(/Invalid or Expired Link/i));
  });
  cleanup();

  // 3. Valid recovery session -> validation -> failure -> success
  let failUpdate = true;
  setSupabaseClientForTesting({
    auth: {
      getSession: async () => ({
        data: {
          session: {
            access_token: "rec-tok",
            user: { id: "rec-u1", email: "rec@fingenie.app" },
          },
        },
        error: null,
      }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
      updateUser: async ({ password }) => {
        if (failUpdate) {
          return { error: new Error("Session expired during reset") };
        }
        return {
          data: { user: { id: "rec-u1", passwordLen: password.length } },
          error: null,
        };
      },
    },
  });

  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    if (String(url).includes("/me")) {
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({ id: "rec-u1" }),
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };

  try {
    const view = render(
      <AuthProvider>
        <ResetPasswordPage />
      </AuthProvider>,
    );

    await waitFor(() => {
      assert.ok(view.container.querySelector("#reset-password"));
    });

    // Short password submit
    fireEvent.change(view.container.querySelector("#reset-password"), {
      target: { value: "short" },
    });
    fireEvent.submit(view.container.querySelector("form"));
    await waitFor(() => {
      assert.ok(
        view.getByRole("alert").textContent.includes("at least 8 characters"),
      );
    });

    // Mismatch password submit
    fireEvent.change(view.container.querySelector("#reset-password"), {
      target: { value: "StrongPass123" },
    });
    fireEvent.change(view.container.querySelector("#reset-password-confirm"), {
      target: { value: "DifferentPass123" },
    });
    fireEvent.submit(view.container.querySelector("form"));
    await waitFor(() => {
      assert.ok(
        view.getByRole("alert").textContent.includes("Passwords do not match"),
      );
    });

    // Toggle visibility
    const toggleBtn = view.getByRole("button", { name: /Show password/i });
    fireEvent.click(toggleBtn);
    assert.equal(
      view.container.querySelector("#reset-password").getAttribute("type"),
      "text",
    );

    // Matching valid password -> backend error
    fireEvent.change(view.container.querySelector("#reset-password-confirm"), {
      target: { value: "StrongPass123" },
    });
    await act(async () => {
      fireEvent.submit(view.container.querySelector("form"));
    });
    await waitFor(() => {
      assert.ok(
        view
          .getByRole("alert")
          .textContent.includes("Session expired during reset"),
      );
    });

    // Retry -> success
    failUpdate = false;
    await act(async () => {
      fireEvent.submit(view.container.querySelector("form"));
    });
    await waitFor(() => {
      assert.ok(
        view
          .getByRole("status")
          .textContent.includes("password has been successfully updated"),
      );
      assert.ok(view.getByRole("link", { name: /Sign In with New Password/i }));
    });
  } finally {
    global.fetch = originalFetch;
  }
});

// ── 5. SignupPage & LoginPage full UI interactions ───────────────────────────

test("White-box: SignupPage covers validation, confirmation notice, resend flow, and fallback navigation", async () => {
  let assignedUrls = [];
  mockLocationAssign((u) => assignedUrls.push(u));

  let failResend = true;
  setSupabaseClientForTesting({
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
      signUp: async () => ({
        data: { user: { id: "confirm-u1" }, session: null },
        error: null,
      }),
      resend: async () => {
        if (failResend) {
          return { error: new Error("SMTP throttled") };
        }
        return { data: {}, error: null };
      },
    },
  });

  const view = render(
    <AuthProvider>
      <SignupPage />
    </AuthProvider>,
  );

  await waitFor(() => {
    assert.ok(view.container.querySelector("#signup-name"));
  });

  // Missing required fields
  fireEvent.submit(view.container.querySelector("form"));
  await waitFor(() => {
    assert.ok(view.getByRole("alert").textContent.includes("required fields"));
  });

  // Bad email
  fireEvent.change(view.container.querySelector("#signup-name"), {
    target: { value: "Shlok Patel" },
  });
  fireEvent.change(view.container.querySelector("#signup-email"), {
    target: { value: "not-an-email" },
  });
  fireEvent.change(view.container.querySelector("#signup-password"), {
    target: { value: "Pass1234" },
  });
  fireEvent.submit(view.container.querySelector("form"));
  await waitFor(() => {
    assert.ok(
      view.getByRole("alert").textContent.includes("valid email address"),
    );
  });

  // Short password + toggle show password
  fireEvent.change(view.container.querySelector("#signup-email"), {
    target: { value: "shlok@fingenie.app" },
  });
  fireEvent.change(view.container.querySelector("#signup-password"), {
    target: { value: "short" },
  });
  assert.ok(view.getByText(/3 more characters needed/i));
  fireEvent.click(view.getByRole("button", { name: /Show password/i }));
  fireEvent.submit(view.container.querySelector("form"));
  await waitFor(() => {
    assert.ok(
      view.getByRole("alert").textContent.includes("at least 8 characters"),
    );
  });

  // Navigate Sign In link (fallback window.location.assign)
  fireEvent.click(view.getByRole("link", { name: /Sign in/i }));
  assert.equal(assignedUrls[0], "/login");

  // Valid confirmation-required signup
  fireEvent.change(view.container.querySelector("#signup-password"), {
    target: { value: "ValidPassword123" },
  });
  await act(async () => {
    fireEvent.submit(view.container.querySelector("form"));
  });

  await waitFor(() => {
    assert.ok(view.getByText(/Check your inbox/i));
  });

  // Resend failure -> then resend success + cooldown
  await act(async () => {
    view.getByRole("button", { name: /Resend confirmation email/i }).click();
  });
  await waitFor(() => {
    assert.ok(view.getByRole("alert").textContent.includes("SMTP throttled"));
  });

  failResend = false;
  await act(async () => {
    view.getByRole("button", { name: /Resend confirmation email/i }).click();
  });
  await waitFor(() => {
    assert.ok(
      view
        .getByRole("status")
        .textContent.includes("new confirmation email has been dispatched"),
    );
  });
});

test("White-box: LoginPage covers password toggle, nav fallbacks, error banner, and window.location.assign fallback", async () => {
  setTestLocation("http://localhost:3000/login");
  let assignedUrls = [];
  mockLocationAssign((u) => assignedUrls.push(u));
  let demoClicked = false;

  setSupabaseClientForTesting({
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
      signInWithPassword: async ({ password }) => {
        if (password === "WrongPass!") {
          return { error: new Error("Invalid login credentials") };
        }
        return {
          data: {
            session: { access_token: "ok-tok", user: { id: "u-ok" } },
            user: { id: "u-ok" },
          },
          error: null,
        };
      },
    },
  });

  const originalFetch = global.fetch;
  global.fetch = async (url) => {
    if (String(url).includes("/me")) {
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({ id: "u-ok" }),
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };

  try {
    const view = render(
      <AuthProvider>
        <LoginPage onEnableDemoMode={() => (demoClicked = true)} />
      </AuthProvider>,
    );

    await waitFor(() => {
      assert.ok(view.container.querySelector("#login-email"));
    });

    // Toggle password visibility
    fireEvent.click(view.getByRole("button", { name: /Show password/i }));
    assert.equal(
      view.container.querySelector("#login-password").getAttribute("type"),
      "text",
    );

    // Fallback nav links without callbacks
    fireEvent.click(view.getByRole("link", { name: /Forgot password\?/i }));
    fireEvent.click(view.getByRole("link", { name: /Create one/i }));
    assert.deepEqual(assignedUrls.slice(0, 2), ["/forgot-password", "/signup"]);

    // Demo mode button
    fireEvent.click(
      view.getByRole("button", { name: /Explore in UI Demo Mode/i }),
    );
    assert.equal(demoClicked, true);

    // Wrong credentials -> alert
    fireEvent.change(view.container.querySelector("#login-email"), {
      target: { value: "u@fingenie.app" },
    });
    fireEvent.change(view.container.querySelector("#login-password"), {
      target: { value: "WrongPass!" },
    });
    await act(async () => {
      fireEvent.submit(view.container.querySelector("form"));
    });
    await waitFor(() => {
      assert.ok(
        view
          .getByRole("alert")
          .textContent.includes("Invalid login credentials"),
      );
    });

    // Valid credentials with no onLoginSuccess -> assigns /documents
    fireEvent.change(view.container.querySelector("#login-password"), {
      target: { value: "RightPass123" },
    });
    await act(async () => {
      fireEvent.submit(view.container.querySelector("form"));
    });
    await waitFor(() => {
      assert.equal(assignedUrls[2], "/documents");
    });
  } finally {
    global.fetch = originalFetch;
  }
});

// ── 6. AuthCallbackPage + callbackCoordinator + StrictMode boundaries ────────

test("White-box: AuthCallbackPage handles provider errors, malformed error text, missing client, missing session, and StrictMode", async () => {
  // 1. Provider error parameter with malformed % encoding (after 1st URLSearchParams decode)
  setTestLocation(
    "http://localhost:3000/auth/callback?error_description=%25E0%25A4%25A",
  );
  const errView = render(<AuthCallbackPage />);
  await waitFor(() => {
    assert.ok(errView.getByText(/Authentication Failed/i));
    assert.ok(errView.getByText(/%E0%A4%A/));
  });
  cleanup();

  // 2. Unconfigured client
  setTestLocation("http://localhost:3000/auth/callback?code=abc");
  setSupabaseClientForTesting(null);
  const unconfView = render(<AuthCallbackPage />);
  await waitFor(() => {
    assert.ok(unconfView.getByText(/Authentication client is not configured/i));
  });
  cleanup();

  // 3. No active session without code vs with code
  setTestLocation("http://localhost:3000/auth/callback");
  setSupabaseClientForTesting({
    auth: {
      initializePromise: Promise.resolve({ error: null }),
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  });
  const noSessView = render(<AuthCallbackPage />);
  await waitFor(() => {
    assert.ok(noSessView.getByText(/No active authentication session found/i));
  });
  cleanup();

  setTestLocation("http://localhost:3000/auth/callback?code=used-code");
  const usedCodeView = render(<AuthCallbackPage />);
  await waitFor(() => {
    assert.ok(usedCodeView.getByText(/may have expired or been used already/i));
  });
  cleanup();

  // 4. StrictMode double-mount deduplication
  let assignedUrls = [];
  mockLocationAssign((u) => assignedUrls.push(u));
  let getSessionCalls = 0;
  setTestLocation(
    "http://localhost:3000/auth/callback?code=strict-code&returnTo=%2Fsettings",
  );
  setSupabaseClientForTesting({
    auth: {
      initializePromise: Promise.resolve({ error: null }),
      getSession: async () => {
        getSessionCalls += 1;
        return {
          data: {
            session: {
              access_token: "strict-tok",
              user: { id: "strict-user" },
            },
          },
          error: null,
        };
      },
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe: () => {} } },
      }),
    },
  });

  render(
    <StrictMode>
      <AuthCallbackPage />
    </StrictMode>,
  );

  await waitFor(() => {
    assert.ok(assignedUrls.includes("/settings"));
  });
  assert.equal(
    getSessionCalls,
    1,
    "StrictMode remount must share the in-flight keyed callback promise",
  );

  // 5. callbackCoordinator helpers
  clearInFlightCallbackPromise("missing-key");
  clearInFlightCallbackPromise();
  recordRecoveryIntent(null);
  assert.equal(getRecoveryIntent(), null);
  assert.equal(isRecoveryIntentForSession({ user: { id: "u1" } }), false);
  recordRecoveryIntent({ user: { id: "u1" }, access_token: "t1" });
  assert.equal(isRecoveryIntentForSession(null), true);
  assert.equal(isRecoveryIntentForSession({ user: { id: "u1" } }), true);
  assert.equal(isRecoveryIntentForSession({ user: { id: "u2" } }), false);
  recordRecoveryIntent({ access_token: "t-only" });
  assert.equal(isRecoveryIntentForSession({ access_token: "t-only" }), true);
  consumeRecoveryIntent();
  assert.equal(getRecoveryIntent(), null);
});

// ── 7. AuthContext full lifecycle events & actions ───────────────────────────

test("White-box: AuthContext covers initial errors, USER_UPDATED, token-bound 401, retry, and account methods", async () => {
  let authCb = null;
  let initFail = true;
  let currentSess = null;

  setSupabaseClientForTesting({
    auth: {
      getSession: async () => {
        if (initFail) {
          throw new Error("IndexedDB unavailable");
        }
        return { data: { session: currentSess }, error: null };
      },
      onAuthStateChange: (cb) => {
        authCb = cb;
        return { data: { subscription: { unsubscribe: () => {} } } };
      },
      updateUser: async (attrs) => ({
        data: {
          user: {
            id: "ctx-user",
            email: attrs.email || "ctx@fingenie.app",
            new_email: attrs.email || null,
            user_metadata: attrs.data || {},
          },
        },
        error: null,
      }),
    },
  });

  const originalFetch = global.fetch;
  let meMode = "ok";
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes("/me")) {
      if (meMode === "401") {
        return {
          ok: false,
          status: 401,
          headers: new Headers(),
          json: async () => ({ detail: "Expired" }),
        };
      }
      if (meMode === "mismatch") {
        return {
          ok: true,
          status: 200,
          headers: new Headers(),
          json: async () => ({ id: "wrong-user-id" }),
        };
      }
      if (meMode === "network") {
        throw new Error("Network disconnected");
      }
      return {
        ok: true,
        status: 200,
        headers: new Headers(),
        json: async () => ({ id: "ctx-user" }),
      };
    }
    if (u.includes("/workspaces")) {
      return {
        ok: false,
        status: 401,
        headers: new Headers(),
        json: async () => ({ detail: "Expired workspace call" }),
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };

  let authVal = null;
  function Consumer() {
    authVal = useAuth();
    return (
      <div>
        <div data-testid="status">{authVal.status}</div>
        <div data-testid="email">{authVal.user?.email || ""}</div>
      </div>
    );
  }

  try {
    const view = render(
      <AuthProvider>
        <Consumer />
      </AuthProvider>,
    );

    // 1. Initial getSession rejection -> unavailable
    await waitFor(() => {
      assert.equal(view.getByTestId("status").textContent, "unavailable");
    });

    // 2. retrySessionVerification with null session -> unauthenticated
    initFail = false;
    await act(async () => {
      await authVal.retrySessionVerification();
    });
    assert.equal(view.getByTestId("status").textContent, "unauthenticated");

    // 3. SIGNED_IN with /me 401 -> unauthenticated
    meMode = "401";
    await act(async () => {
      await authCb("SIGNED_IN", {
        access_token: "tok-ctx-1",
        user: { id: "ctx-user", email: "ctx@fingenie.app" },
      });
    });
    await waitFor(() => {
      assert.equal(view.getByTestId("status").textContent, "unauthenticated");
    });

    // 4. SIGNED_IN with UUID mismatch -> unauthenticated
    meMode = "mismatch";
    await act(async () => {
      await authCb("SIGNED_IN", {
        access_token: "tok-ctx-2",
        user: { id: "ctx-user", email: "ctx@fingenie.app" },
      });
    });
    await waitFor(() => {
      assert.equal(view.getByTestId("status").textContent, "unauthenticated");
    });

    // 5. SIGNED_IN with network error -> unavailable
    meMode = "network";
    await act(async () => {
      await authCb("SIGNED_IN", {
        access_token: "tok-ctx-3",
        user: { id: "ctx-user", email: "ctx@fingenie.app" },
      });
    });
    await waitFor(() => {
      assert.equal(view.getByTestId("status").textContent, "unavailable");
    });

    // 6. Recover via valid session -> USER_UPDATED -> updateProfile/Email/Password -> 401 clears session
    meMode = "ok";
    currentSess = {
      access_token: "tok-ctx-valid",
      user: { id: "ctx-user", email: "ctx@fingenie.app" },
    };
    await act(async () => {
      await authVal.retrySessionVerification();
    });
    await waitFor(() => {
      assert.equal(view.getByTestId("status").textContent, "authenticated");
    });

    await act(async () => {
      authCb("USER_UPDATED", {
        access_token: "tok-ctx-valid",
        user: { id: "ctx-user", email: "updated@fingenie.app" },
      });
    });
    assert.equal(view.getByTestId("email").textContent, "updated@fingenie.app");

    await act(async () => {
      await authVal.updateProfile({ fullName: "Shlok Patel" });
      const emailRes = await authVal.updateEmail({ email: "new@fingenie.app" });
      assert.equal(emailRes.pendingConfirmation, true);
      await authVal.updatePassword({ password: "NewPassword123" });
    });

    // 401 matching active token expires session via unauthorizedHandler
    await assert.rejects(
      () => apiRequest("/workspaces", { method: "GET" }, "tok-ctx-valid"),
      (err) => err.status === 401,
    );
    await waitFor(() => {
      assert.equal(view.getByTestId("status").textContent, "unauthenticated");
    });
  } finally {
    global.fetch = originalFetch;
  }
});

// ── 8. authClient, services/auth, supabase.js & urlSecurity edge cases ───────

test("White-box: authClient, services/auth, urlSecurity, and supabase client edge boundaries", async () => {
  setSupabaseClientForTesting({ auth: {} });
  await assert.rejects(
    () => signInWithPassword({ email: "", password: "" }),
    /both your email/i,
  );
  await assert.rejects(
    () => signUpWithPassword({ email: "", password: "" }),
    /enter an email/i,
  );
  await assert.rejects(
    () => resendConfirmationEmail({ email: "" }),
    /resend confirmation/i,
  );
  await assert.rejects(
    () => sendPasswordResetEmail({ email: "" }),
    /reset your password/i,
  );
  await assert.rejects(
    () => updateUserPassword({ password: "123" }),
    /at least 8 characters/i,
  );
  await assert.rejects(
    () => updateUserEmail({ email: "" }),
    /valid email address/i,
  );

  // Local cleanup failure + global error
  setSupabaseClientForTesting({
    auth: {
      signOut: async () => {
        throw new Error("Network dead");
      },
      getSession: async () => {
        throw new Error("Storage dead");
      },
      signInWithOAuth: async () => ({
        data: { url: "https://oauth.invalid" },
        error: null,
      }),
    },
  });

  const failedOut = await signOutClient();
  assert.equal(failedOut.success, false);
  assert.equal(failedOut.localCleared, false);
  assert.equal(failedOut.remoteRevoked, false);

  const oauthRes = await signInWithGoogle();
  assert.equal(oauthRes.url, "https://oauth.invalid");
  assert.equal(await getAccessToken(), null);
  assert.equal(await getAuthSession(), null);
  assert.equal(typeof supabase.auth.signOut, "function");

  // Unconfigured updateUserProfile + signInWithGoogle
  setSupabaseClientForTesting(null);
  await assert.rejects(
    () => updateUserProfile({ fullName: "Shlok" }),
    (err) => err.code === "auth_unconfigured",
  );
  await assert.rejects(() => signInWithGoogle(), /configured Supabase/i);

  // Additional urlSecurity boundaries (whitespace-only & embedded credentials)
  assert.equal(sanitizeReturnPath("   "), "/documents");
  assert.equal(sanitizeReturnPath("/\\evil"), "/documents");
  assert.equal(
    sanitizeReturnPath("https://user:pass@localhost:3000/documents"),
    "/documents",
  );
});

test("White-box: supabase.js validates URLs on fresh import without crashing startup", () => {
  const cases = [
    {
      env: { VITE_SUPABASE_URL: "", VITE_SUPABASE_ANON_KEY: "" },
      live: false,
      match: /Missing Supabase/i,
    },
    {
      env: {
        VITE_SUPABASE_URL: "https://YOUR_PROJECT_REF.supabase.co",
        VITE_SUPABASE_ANON_KEY: "pub-key",
      },
      live: false,
      match: /placeholder/i,
    },
    {
      env: {
        VITE_SUPABASE_URL: "ftp://files.example.com",
        VITE_SUPABASE_ANON_KEY: "pub-key",
      },
      live: false,
      match: /http or https/i,
    },
    {
      env: {
        VITE_SUPABASE_URL: "not-a-url",
        VITE_SUPABASE_ANON_KEY: "pub-key",
      },
      live: false,
      match: /malformed/i,
    },
    {
      env: {
        VITE_SUPABASE_URL: "  http://127.0.0.1:54321  ",
        VITE_SUPABASE_ANON_KEY: "  pub-key  ",
      },
      live: true,
      match: null,
    },
    {
      env: {
        VITE_SUPABASE_URL: "https://auth.custom.example",
        VITE_SUPABASE_PUBLISHABLE_KEY: "sb_publishable_custom",
      },
      live: true,
      match: null,
    },
  ];

  for (const tc of cases) {
    const res = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        "import * as s from './src/services/supabase.js'; console.log(JSON.stringify({ live: s.isLiveSupabase, err: s.supabaseConfigError }));",
      ],
      {
        cwd: process.cwd(),
        env: { ...process.env, ...tc.env },
        encoding: "utf8",
      },
    );
    assert.equal(res.status, 0, res.stderr);
    const parsed = JSON.parse(res.stdout.trim());
    assert.equal(parsed.live, tc.live);
    if (tc.match) {
      assert.match(parsed.err, tc.match);
    } else {
      assert.equal(parsed.err, null);
    }
  }
});

// ── 9. api.js remaining branches & wrappers ──────────────────────────────────

test("White-box: api.js covers HTTP-date Retry-After, Headers/array headers, network errors, fallbacks, and wrappers", async () => {
  const futureUtc = new Date(Date.now() + 25_000).toUTCString();
  const parsedSec = parseRetryAfter(futureUtc);
  assert.ok(
    typeof parsedSec === "number" && parsedSec >= 20 && parsedSec <= 30,
  );

  for (const status of [409, 415, 422, 500]) {
    const err = normalizeError(status, {});
    assert.equal(err.status, status);
    assert.ok(err.message.length > 0);
  }

  const originalFetch = global.fetch;
  const calledUrls = [];
  global.fetch = async (url, options = {}) => {
    calledUrls.push({ url: String(url), headers: options.headers });
    if (String(url).includes("/health")) {
      return { ok: true, status: 200, json: async () => ({ status: "ok" }) };
    }
    if (String(url).includes("/fail-net")) {
      throw new Error("ECONNREFUSED");
    }
    if (String(url).includes("/bad-json")) {
      return {
        ok: false,
        status: 502,
        headers: new Headers(),
        json: async () => {
          throw new Error("bad json");
        },
      };
    }
    return { ok: true, status: 200, json: async () => ({ items: [] }) };
  };

  try {
    // Missing token -> 401
    setSupabaseClientForTesting(null);
    await assert.rejects(
      () => apiRequest("/workspaces", { method: "GET" }),
      (err) => err instanceof ApiError && err.status === 401,
    );

    // Headers instance + array headers
    const hdrObj = new Headers({ "X-Trace": "trace-1" });
    await apiRequest("workspaces", { method: "GET", headers: hdrObj }, "tok-1");
    await apiRequest(
      "/workspaces",
      { method: "GET", headers: [["X-Arr", "val-2"]] },
      "tok-1",
    );
    assert.equal(
      calledUrls[0].headers["x-trace"] || calledUrls[0].headers["X-Trace"],
      "trace-1",
    );
    assert.equal(calledUrls[1].headers["X-Arr"], "val-2");

    // Network error & invalid error JSON
    await assert.rejects(
      () => apiRequest("/fail-net", { method: "GET" }, "tok-1"),
      (err) => err.code === "network_error",
    );
    await assert.rejects(
      () => apiRequest("/bad-json", { method: "GET" }, "tok-1"),
      (err) => err.status === 502,
    );

    // Wrapper helpers
    await checkHealth();
    await getWorkspaces(10, 5, "tok-1");
    await getWorkspaceDetail("ws/1", "tok-1");
    await getWorkspaceTransactions("ws/1", 20, 40, "tok-1");
    assert.ok(calledUrls.some((c) => c.url.endsWith("/health")));
    assert.ok(
      calledUrls.some((c) => c.url.includes("/workspaces?limit=10&offset=5")),
    );
    assert.ok(
      calledUrls.some((c) => c.url.includes("/workspaces/ws%2F1/transactions")),
    );
  } finally {
    global.fetch = originalFetch;
  }
});

test("White-box: real locked @supabase/supabase-js PKCE callback exchanges code exactly once", async () => {
  const mem = new Map();
  const storage = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem: (k, v) => mem.set(k, String(v)),
    removeItem: (k) => mem.delete(k),
  };

  let tokenExchangeCount = 0;
  const header = btoa(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const payload = btoa(
    JSON.stringify({
      sub: "pkce-real-user",
      aud: "authenticated",
      role: "authenticated",
      exp: Math.floor(Date.now() / 1000) + 3600,
    }),
  );
  const fakeJwt = `${header}.${payload}.sig`;

  const fakeFetch = async (url) => {
    const u = String(url);
    if (u.includes("/token?grant_type=pkce")) {
      tokenExchangeCount += 1;
      return new Response(
        JSON.stringify({
          access_token: fakeJwt,
          token_type: "bearer",
          expires_in: 3600,
          refresh_token: "pkce-refresh",
          user: { id: "pkce-real-user", email: "pkce@fingenie.app" },
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    }
    throw new Error(`Unexpected SDK HTTP call: ${u}`);
  };

  // Step 1: Initiate PKCE flow using real SDK to seed genuine PKCE verifier in synthetic storage
  const starterClient = createClient(
    "https://synthetic-pkce.supabase.co",
    "synthetic-anon-key",
    {
      auth: {
        storage,
        storageKey: "sb-synthetic-pkce-auth-token",
        persistSession: true,
        autoRefreshToken: false,
        detectSessionInUrl: false,
        flowType: "pkce",
      },
      global: { fetch: fakeFetch },
    },
  );
  await starterClient.auth.signInWithOAuth({
    provider: "google",
    options: {
      skipBrowserRedirect: true,
      redirectTo: "http://localhost:3000/auth/callback",
    },
  });
  await starterClient.auth.dispose();

  // Step 2: Simulate redirect to /auth/callback?code=...&returnTo=... and mount real AuthCallbackPage
  let assignedUrl = null;
  mockLocationAssign((u) => {
    assignedUrl = u;
  });
  setTestLocation(
    "http://localhost:3000/auth/callback?code=real-pkce-code&returnTo=%2Fworkspaces%2Fws-pkce%2Fdashboard",
  );

  const callbackClient = createClient(
    "https://synthetic-pkce.supabase.co",
    "synthetic-anon-key",
    {
      auth: {
        storage,
        storageKey: "sb-synthetic-pkce-auth-token",
        persistSession: true,
        autoRefreshToken: false,
        detectSessionInUrl: true,
        flowType: "pkce",
      },
      global: { fetch: fakeFetch },
    },
  );
  setSupabaseClientForTesting(callbackClient);

  try {
    render(<AuthCallbackPage />);
    await waitFor(() => {
      assert.equal(assignedUrl, "/workspaces/ws-pkce/dashboard");
    });
    assert.equal(
      tokenExchangeCount,
      1,
      "Locked SDK auto-initialization must exchange PKCE code exactly once",
    );
    const { data } = await callbackClient.auth.getSession();
    assert.equal(data?.session?.user?.id, "pkce-real-user");
  } finally {
    await callbackClient.auth.dispose();
  }
});
