import test from "node:test";
import assert from "node:assert/strict";
import React, { StrictMode } from "react";
import {
  render,
  act,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { createClient } from "@supabase/supabase-js";
import { MemoryRouter } from "react-router-dom";
import { App } from "../src/App.jsx";
import { setSupabaseClientForTesting } from "../src/services/supabase.js";
import { signInWithGoogle } from "../src/services/auth.js";
import { AuthProvider } from "../src/features/auth/context/AuthContext.jsx";
import { useAuth } from "../src/features/auth/hooks/useAuth.js";
import { RequireAuth } from "../src/features/auth/components/RequireAuth.jsx";
import { LoginPage } from "../src/features/auth/pages/LoginPage.jsx";
import { SignupPage } from "../src/features/auth/pages/SignupPage.jsx";
import { AuthCallbackPage } from "../src/features/auth/pages/AuthCallbackPage.jsx";
import { resetCallbackPromiseForTesting } from "../src/features/auth/pages/callbackCoordinator.js";
import {
  rememberOAuthReturnTo,
  consumeOAuthReturnTo,
  clearOAuthReturnTo,
} from "../src/features/auth/utils/oauthRedirect.js";

const authorizationUrl =
  "https://oauth-test.supabase.co/auth/v1/authorize?provider=google";
const session = {
  access_token: "synthetic-google-token",
  user: { id: "google-user", email: "oauth@example.test" },
};
let currentAuth;
let fetchBeforeTest;
let navigations;

function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function Probe() {
  currentAuth = useAuth();
  return <div data-testid="auth-status">{currentAuth.status}</div>;
}

function makeClient(overrides = {}) {
  return {
    auth: {
      getSession: async () => ({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({
        data: { subscription: { unsubscribe() {} } },
      }),
      signOut: async () => ({ error: null }),
      signInWithOAuth: async () => ({
        data: { provider: "google", url: authorizationUrl },
        error: null,
      }),
      ...overrides,
    },
  };
}

async function renderEntry(Page = LoginPage, props = {}) {
  const view = render(
    <AuthProvider>
      <Probe />
      {React.createElement(Page, props)}
    </AuthProvider>,
  );
  await waitFor(() => assert.equal(currentAuth.status, "unauthenticated"));
  return view;
}

test.beforeEach(() => {
  fetchBeforeTest = global.fetch;
  currentAuth = null;
  navigations = [];
  globalThis.__mockLocationAssign = (url) => navigations.push(url);
  window.history.replaceState({}, "", "/login");
  window.sessionStorage.clear();
  resetCallbackPromiseForTesting();
});

test.afterEach(() => {
  cleanup();
  setSupabaseClientForTesting(null);
  clearOAuthReturnTo();
  global.fetch = fetchBeforeTest;
  delete globalThis.__mockLocationAssign;
});

test("Google OAuth uses the real SDK PKCE URL, exact callback and account chooser without auto-navigation", async () => {
  const client = createClient(
    "https://oauth-test.supabase.co",
    "sb_publishable_synthetic",
    {
      auth: {
        flowType: "pkce",
        persistSession: false,
        autoRefreshToken: false,
        detectSessionInUrl: false,
      },
    },
  );
  setSupabaseClientForTesting(client);
  const result = await signInWithGoogle();
  const url = new URL(result.url);
  assert.equal(url.origin, "https://oauth-test.supabase.co");
  assert.equal(url.pathname, "/auth/v1/authorize");
  assert.equal(url.searchParams.get("provider"), "google");
  assert.equal(
    url.searchParams.get("redirect_to"),
    window.location.origin + "/auth/callback",
  );
  assert.equal(url.searchParams.get("prompt"), "select_account");
  assert.equal(url.searchParams.get("code_challenge_method"), "s256");
  assert.ok(url.searchParams.get("code_challenge"));
  assert.deepEqual(navigations, []);
  await client.auth.stopAutoRefresh();
});

test("Google OAuth rejects missing configuration, provider errors, missing URLs and unsafe URLs", async () => {
  setSupabaseClientForTesting(null);
  await assert.rejects(signInWithGoogle(), /not configured/i);
  setSupabaseClientForTesting(
    makeClient({
      signInWithOAuth: async () => ({
        data: {},
        error: new Error("Google provider is disabled"),
      }),
    }),
  );
  await assert.rejects(signInWithGoogle(), /provider is disabled/);
  for (const url of [
    null,
    "javascript:alert(1)",
    "https://name:password@example.test",
  ]) {
    setSupabaseClientForTesting(
      makeClient({
        signInWithOAuth: async () => ({ data: { url }, error: null }),
      }),
    );
    await assert.rejects(signInWithGoogle(), /authorization URL/);
  }
});

test("OAuth return paths are same-origin, single-use and expire", () => {
  rememberOAuthReturnTo("/workspaces/owned/dashboard?tab=chart");
  assert.equal(consumeOAuthReturnTo(), "/workspaces/owned/dashboard?tab=chart");
  assert.equal(consumeOAuthReturnTo(), null);
  for (const path of [
    "https://outside.test",
    "//outside.test",
    "/login",
    "/documents/../auth/callback",
  ]) {
    rememberOAuthReturnTo(path);
    assert.equal(consumeOAuthReturnTo(), "/documents");
  }
  window.sessionStorage.setItem(
    "fingenie.oauth.returnTo",
    JSON.stringify({
      path: "/settings",
      createdAt: Date.now() - 16 * 60 * 1000,
    }),
  );
  assert.equal(consumeOAuthReturnTo(), null);
  window.sessionStorage.setItem("fingenie.oauth.returnTo", "{broken");
  assert.equal(consumeOAuthReturnTo(), null);
});

for (const Page of [LoginPage, SignupPage]) {
  test(
    Page.name +
      " starts Google sign-in without requiring email fields and blocks duplicate requests",
    async () => {
      const pending = deferred();
      let attempts = 0;
      setSupabaseClientForTesting(
        makeClient({
          signInWithOAuth: async () => {
            attempts++;
            return pending.promise;
          },
        }),
      );
      const view = await renderEntry(Page, { defaultReturnTo: "/settings" });
      const button = view.getByRole("button", { name: "Continue with Google" });
      fireEvent.click(button);
      fireEvent.click(button);
      assert.equal(attempts, 1);
      assert.ok(button.disabled);
      assert.ok(view.getByLabelText("Email address").disabled);
      assert.ok(
        view.getByLabelText("Password", { selector: "input" }).disabled,
      );
      await act(async () =>
        pending.resolve({ data: { url: authorizationUrl }, error: null }),
      );
      assert.deepEqual(navigations, [authorizationUrl]);
      assert.equal(
        consumeOAuthReturnTo(),
        Page === LoginPage ? "/settings" : "/documents",
      );
    },
  );
}

test("Google signup preserves the protected workspace return path through the real Login and Signup routes", async () => {
  const destination = "/workspaces/owned/chat?tab=previous";
  setSupabaseClientForTesting(makeClient());
  const view = render(
    <MemoryRouter initialEntries={[destination]}>
      <AuthProvider>
        <App />
      </AuthProvider>
    </MemoryRouter>,
  );

  const login = await view.findByRole("heading", { name: "Welcome back" });
  assert.ok(login.closest(".fg-auth"));
  fireEvent.click(view.getByRole("button", { name: "Create an account" }));
  const signup = await view.findByRole("heading", {
    name: "Create your account",
  });
  assert.ok(signup.closest(".fg-auth"));
  fireEvent.click(view.getByRole("button", { name: "Continue with Google" }));

  await waitFor(() => assert.deepEqual(navigations, [authorizationUrl]));
  assert.equal(consumeOAuthReturnTo(), destination);
});

test("Google provider errors are visible and allow retry", async () => {
  let attempts = 0;
  setSupabaseClientForTesting(
    makeClient({
      signInWithOAuth: async () => {
        attempts++;
        return { data: {}, error: new Error("Google provider is not enabled") };
      },
    }),
  );
  const view = await renderEntry();
  const button = view.getByRole("button", { name: "Continue with Google" });
  fireEvent.click(button);
  await waitFor(() =>
    assert.match(view.getByRole("alert").textContent, /not enabled/),
  );
  assert.equal(button.disabled, false);
  fireEvent.click(button);
  await waitFor(() => assert.equal(attempts, 2));
  assert.deepEqual(navigations, []);
});

test("Leaving the login page cancels a pending Google redirect", async () => {
  const pending = deferred();
  setSupabaseClientForTesting(
    makeClient({ signInWithOAuth: () => pending.promise }),
  );
  const view = await renderEntry();
  fireEvent.click(view.getByRole("button", { name: "Continue with Google" }));
  view.unmount();
  await act(async () =>
    pending.resolve({ data: { url: authorizationUrl }, error: null }),
  );
  assert.deepEqual(navigations, []);
  assert.equal(consumeOAuthReturnTo(), null);
});

test("Sign-out cancels pending Google authorization even when the login page remains mounted", async () => {
  const pending = deferred();
  setSupabaseClientForTesting(
    makeClient({ signInWithOAuth: () => pending.promise }),
  );
  const view = await renderEntry();
  fireEvent.click(view.getByRole("button", { name: "Continue with Google" }));
  await act(async () => currentAuth.signOut());
  await act(async () =>
    pending.resolve({ data: { url: authorizationUrl }, error: null }),
  );
  assert.equal(currentAuth.status, "unauthenticated");
  assert.deepEqual(navigations, []);
  assert.equal(consumeOAuthReturnTo(), null);
});

test("A later email sign-in supersedes pending Google authorization", async () => {
  const pending = deferred();
  setSupabaseClientForTesting(
    makeClient({
      signInWithOAuth: () => pending.promise,
      signInWithPassword: async () => ({
        data: { session, user: session.user },
        error: null,
      }),
    }),
  );
  global.fetch = async () => ({
    ok: true,
    status: 200,
    headers: new Headers(),
    json: async () => ({ id: session.user.id }),
  });
  const view = await renderEntry();
  fireEvent.click(view.getByRole("button", { name: "Continue with Google" }));
  await act(async () =>
    currentAuth.signIn({ email: session.user.email, password: "synthetic" }),
  );
  await act(async () =>
    pending.resolve({ data: { url: authorizationUrl }, error: null }),
  );
  assert.equal(currentAuth.status, "authenticated");
  assert.deepEqual(navigations, []);
});

function autoExchangedSession() {
  const url = new URL(window.location.href);
  url.searchParams.delete("code");
  window.history.replaceState({}, "", url.pathname + url.search + url.hash);
  return { data: { session }, error: null };
}

test("Google callback restores the saved path under StrictMode and never manually exchanges the PKCE code", async () => {
  window.history.replaceState({}, "", "/auth/callback?code=synthetic-code");
  rememberOAuthReturnTo("/workspaces/owned/summary");
  let exchanges = 0;
  setSupabaseClientForTesting(
    makeClient({
      initializePromise: Promise.resolve({ error: null }),
      getSession: async () => autoExchangedSession(),
      exchangeCodeForSession: async () => {
        exchanges++;
        throw new Error("SDK owns exchange");
      },
    }),
  );
  render(
    <StrictMode>
      <AuthCallbackPage />
    </StrictMode>,
  );
  await waitFor(() => assert.ok(navigations.length));
  assert.ok(navigations.every((path) => path === "/workspaces/owned/summary"));
  assert.equal(exchanges, 0);
  assert.equal(window.location.search, "");
  assert.equal(consumeOAuthReturnTo(), null);
});

test("Google session cannot reveal private UI until the backend verifies its identity", async () => {
  const backend = deferred();
  const requestTokens = [];
  window.history.replaceState({}, "", "/auth/callback?code=synthetic-code");
  rememberOAuthReturnTo("/documents");
  setSupabaseClientForTesting(
    makeClient({
      initializePromise: Promise.resolve({ error: null }),
      getSession: async () => autoExchangedSession(),
    }),
  );
  global.fetch = async (_url, options) => {
    requestTokens.push(options.headers.Authorization);
    return backend.promise;
  };
  const view = render(
    <AuthProvider>
      <Probe />
      <AuthCallbackPage />
      <RequireAuth>
        <div>Private financial workspace</div>
      </RequireAuth>
    </AuthProvider>,
  );
  await waitFor(() => assert.equal(requestTokens.length, 1));
  assert.equal(view.queryByText("Private financial workspace"), null);
  await act(async () =>
    backend.resolve({
      ok: true,
      status: 200,
      headers: new Headers(),
      json: async () => ({ id: session.user.id }),
    }),
  );
  await waitFor(() => assert.ok(view.getByText("Private financial workspace")));
  assert.deepEqual(requestTokens, ["Bearer " + session.access_token]);
});

test("Google callback errors clear saved navigation and never redirect", async () => {
  window.history.replaceState(
    {},
    "",
    "/auth/callback?error=access_denied&error_description=Google+sign-in+was+cancelled",
  );
  rememberOAuthReturnTo("/settings");
  setSupabaseClientForTesting(makeClient());
  const view = render(<AuthCallbackPage />);
  await waitFor(() =>
    assert.ok(view.getByText("Google sign-in was cancelled")),
  );
  assert.deepEqual(navigations, []);
  assert.equal(consumeOAuthReturnTo(), null);
});

test("Password recovery takes priority over a saved Google return path", async () => {
  window.history.replaceState(
    {},
    "",
    "/auth/callback?code=recovery-code&type=recovery",
  );
  rememberOAuthReturnTo("/settings");
  setSupabaseClientForTesting(
    makeClient({
      initializePromise: Promise.resolve({ error: null }),
      getSession: async () => autoExchangedSession(),
    }),
  );
  render(<AuthCallbackPage />);
  await waitFor(() => assert.deepEqual(navigations, ["/reset-password"]));
  assert.equal(consumeOAuthReturnTo(), null);
});
