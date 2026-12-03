import test from "node:test";
import assert from "node:assert/strict";
import React from "react";
import { render, waitFor, cleanup } from "@testing-library/react";
import { createClient } from "@supabase/supabase-js";
import { AuthCallbackPage } from "../src/features/auth/pages/AuthCallbackPage.jsx";
import { AuthProvider } from "../src/features/auth/context/AuthContext.jsx";
import { setSupabaseClientForTesting } from "../src/services/supabase.js";
import { resetCallbackPromiseForTesting } from "../src/features/auth/pages/callbackCoordinator.js";
import {
  clearOAuthReturnTo,
  consumeOAuthReturnTo,
  rememberOAuthReturnTo,
} from "../src/features/auth/utils/oauthRedirect.js";

const USER = {
  id: "11111111-1111-4111-8111-111111111111",
  email: "callback@example.invalid",
  aud: "authenticated",
  role: "authenticated",
  app_metadata: {},
  user_metadata: {},
  email_confirmed_at: "2026-01-01T00:00:00Z",
};
let client;
let sequence = 0;

function setLocation(path) {
  window.history.replaceState({}, "", path);
}

function sessionFor(user = USER) {
  const encode = (value) =>
    Buffer.from(JSON.stringify(value)).toString("base64url");
  return {
    access_token: `${encode({ alg: "HS256", typ: "JWT" })}.${encode({ sub: user.id, exp: Math.floor(Date.now() / 1000) + 3600 })}.synthetic`,
    refresh_token: "synthetic-refresh-token",
    expires_in: 3600,
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    token_type: "bearer",
    user,
  };
}

function makeClient({
  path = "/signup",
  verifier,
  session,
  exchangeError,
} = {}) {
  setLocation(path);
  const key = `callback-regression-${++sequence}`;
  const values = new Map();
  if (verifier) values.set(`${key}-code-verifier`, JSON.stringify(verifier));
  if (session) values.set(key, JSON.stringify(session));
  const requests = [];
  let manualExchanges = 0;
  client = createClient("https://callback-test.supabase.co", "synthetic-key", {
    auth: {
      storageKey: key,
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: true,
      flowType: "pkce",
      storage: {
        getItem: (name) => values.get(name) ?? null,
        setItem: (name, value) => values.set(name, value),
        removeItem: (name) => values.delete(name),
      },
    },
    global: {
      fetch: async (url, options) => {
        requests.push({ url: String(url), body: JSON.parse(options.body) });
        if (String(url).includes("/signup")) {
          return Response.json({ ...USER, email_confirmed_at: null });
        }
        if (String(url).includes("/recover")) return Response.json({});
        if (String(url).includes("/token?grant_type=pkce")) {
          return exchangeError
            ? Response.json(exchangeError, { status: 400 })
            : Response.json(sessionFor());
        }
        throw new Error(`Unexpected synthetic Auth request: ${url}`);
      },
    },
  });
  const exchange = client.auth.exchangeCodeForSession.bind(client.auth);
  client.auth.exchangeCodeForSession = (...args) => {
    manualExchanges += 1;
    return exchange(...args);
  };
  setSupabaseClientForTesting(client);
  return {
    requests,
    tokenRequests: () => requests.filter(({ url }) => url.includes("/token?")),
    manualExchanges: () => manualExchanges,
  };
}

test.beforeEach(() => {
  resetCallbackPromiseForTesting();
  clearOAuthReturnTo();
});

test.afterEach(async () => {
  cleanup();
  clearOAuthReturnTo();
  await client?.auth.dispose();
  client = null;
  setSupabaseClientForTesting(null);
  delete globalThis.__mockLocationAssign;
  setLocation("/");
});

test("a signup confirmation arriving after SDK startup is exchanged once under StrictMode", async (t) => {
  const sdk = makeClient();
  await client.auth.initializePromise;
  const signup = await client.auth.signUp({
    email: USER.email,
    password: "SyntheticPassword123!",
    options: { emailRedirectTo: "http://localhost:3000/auth/callback" },
  });
  assert.equal(signup.error, null);
  assert.equal(signup.data.session, null);
  assert.equal(sdk.tokenRequests().length, 0);
  setLocation("/auth/callback?code=synthetic-late-code");
  const destinations = [];
  globalThis.__mockLocationAssign = (url) => destinations.push(url);
  t.mock.method(globalThis, "fetch", async () =>
    Response.json({ id: USER.id }),
  );

  render(
    <React.StrictMode>
      <AuthProvider>
        <AuthCallbackPage />
      </AuthProvider>
    </React.StrictMode>,
  );

  await waitFor(() => assert.deepEqual(destinations, ["/documents"]));
  assert.equal(sdk.tokenRequests().length, 1);
  assert.equal(sdk.manualExchanges(), 1);
  assert.equal(sdk.tokenRequests()[0].body.auth_code, "synthetic-late-code");
  assert.ok(sdk.tokenRequests()[0].body.code_verifier);
  assert.equal(window.location.search, "");
});

test("startup-owned PKCE confirmation is not exchanged a second time", async () => {
  const sdk = makeClient({
    path: "/auth/callback?code=synthetic-startup-code&returnTo=%2Fupload",
    verifier: "synthetic-startup-verifier",
  });
  const destinations = [];
  globalThis.__mockLocationAssign = (url) => destinations.push(url);
  render(<AuthCallbackPage />);

  await waitFor(() => assert.deepEqual(destinations, ["/upload"]));
  assert.equal(sdk.tokenRequests().length, 1);
  assert.equal(sdk.manualExchanges(), 0);
});

test("a confirmed email without a browser verifier offers sign-in rather than declaring activation failed", async () => {
  const sdk = makeClient({ path: "/auth/callback?code=synthetic-no-verifier" });
  await client.auth.initializePromise;
  const destinations = [];
  globalThis.__mockLocationAssign = (url) => destinations.push(url);
  const view = render(<AuthCallbackPage />);

  await view.findByRole("heading", { name: "Continue to sign in" });
  assert.equal(view.queryByText("Authentication Failed"), null);
  assert.equal(sdk.tokenRequests().length, 0);
  assert.deepEqual(destinations, []);
  assert.equal(window.location.search, "");
  const target = new URL(
    view.getByRole("link", { name: "Sign in to continue" }).href,
  );
  assert.equal(target.pathname, "/login");
  assert.equal(target.searchParams.get("reauth"), "1");
});

test("an unrelated stored session is not proof that an unprocessed confirmation code succeeded", async () => {
  const sdk = makeClient({
    path: "/auth/callback?code=synthetic-other-account-code&returnTo=https%3A%2F%2Fevil.invalid",
    session: sessionFor({
      ...USER,
      id: "22222222-2222-4222-8222-222222222222",
    }),
  });
  await client.auth.initializePromise;
  const destinations = [];
  globalThis.__mockLocationAssign = (url) => destinations.push(url);
  const view = render(<AuthCallbackPage />);

  await view.findByRole("heading", { name: "Continue to sign in" });
  assert.deepEqual(destinations, []);
  assert.equal(sdk.tokenRequests().length, 0);
  const target = new URL(
    view.getByRole("link", { name: "Sign in to continue" }).href,
  );
  assert.equal(target.searchParams.get("returnTo"), "/documents");
});

test("expired startup PKCE codes retain the actual error without retrying or trusting an old session", async () => {
  rememberOAuthReturnTo("/settings");
  const sdk = makeClient({
    path: "/auth/callback?code=synthetic-expired-code",
    verifier: "synthetic-expired-verifier",
    session: sessionFor(),
    exchangeError: {
      code: "flow_state_expired",
      msg: "This confirmation link has expired.",
    },
  });
  const destinations = [];
  globalThis.__mockLocationAssign = (url) => destinations.push(url);
  const view = render(<AuthCallbackPage />);

  await view.findByText("This confirmation link has expired.");
  assert.deepEqual(destinations, []);
  assert.equal(sdk.tokenRequests().length, 1);
  assert.equal(sdk.manualExchanges(), 0);
  assert.equal(consumeOAuthReturnTo(), null);
});

test("late PKCE recovery uses its SDK recovery event even when the URL has no type flag", async () => {
  const sdk = makeClient({ path: "/forgot-password" });
  await client.auth.initializePromise;
  await client.auth.resetPasswordForEmail(USER.email, {
    redirectTo: "http://localhost:3000/auth/callback",
  });
  setLocation("/auth/callback?code=synthetic-late-recovery-code");
  const destinations = [];
  globalThis.__mockLocationAssign = (url) => destinations.push(url);
  render(<AuthCallbackPage />);

  await waitFor(() => assert.deepEqual(destinations, ["/reset-password"]));
  assert.equal(sdk.tokenRequests().length, 1);
  assert.equal(sdk.manualExchanges(), 1);
});

test("startup PKCE recovery waits for the SDK notification before choosing its destination", async () => {
  rememberOAuthReturnTo("/settings");
  const sdk = makeClient({
    path: "/auth/callback?code=synthetic-startup-recovery",
    verifier: "synthetic-startup-verifier/recovery",
  });
  const destinations = [];
  globalThis.__mockLocationAssign = (url) => destinations.push(url);
  render(<AuthCallbackPage />);

  await waitFor(() => assert.deepEqual(destinations, ["/reset-password"]));
  assert.equal(sdk.tokenRequests().length, 1);
  assert.equal(sdk.manualExchanges(), 0);
  assert.equal(consumeOAuthReturnTo(), null);
});

test("missing recovery state requires a new reset link rather than granting password-reset access", async () => {
  rememberOAuthReturnTo("/settings");
  const sdk = makeClient({
    path: "/auth/callback?type=recovery&code=synthetic-missing-recovery",
  });
  await client.auth.initializePromise;
  const destinations = [];
  globalThis.__mockLocationAssign = (url) => destinations.push(url);
  const view = render(<AuthCallbackPage />);

  await view.findByRole("heading", { name: "Request a new reset link" });
  assert.equal(
    new URL(view.getByRole("link", { name: "Request password reset" }).href)
      .pathname,
    "/forgot-password",
  );
  assert.deepEqual(destinations, []);
  assert.equal(sdk.tokenRequests().length, 0);
  assert.equal(consumeOAuthReturnTo(), null);
});

for (const late of [false, true]) {
  test(`Google callback ${late ? "after" : "during"} SDK startup restores its saved destination with one exchange`, async () => {
    const sdk = makeClient(
      late
        ? { path: "/login" }
        : {
            path: "/auth/callback?code=synthetic-google-code&returnTo=%2Fupload",
            verifier: "synthetic-google-verifier",
          },
    );
    if (late) {
      await client.auth.initializePromise;
      const started = await client.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: "http://localhost:3000/auth/callback",
          skipBrowserRedirect: true,
        },
      });
      assert.equal(started.error, null);
      assert.ok(new URL(started.data.url).searchParams.get("code_challenge"));
      setLocation(
        "/auth/callback?code=synthetic-google-code&returnTo=%2Fupload",
      );
    }
    rememberOAuthReturnTo("/workspaces/owned/summary");
    const destinations = [];
    globalThis.__mockLocationAssign = (url) => destinations.push(url);
    render(
      <React.StrictMode>
        <AuthCallbackPage />
      </React.StrictMode>,
    );

    await waitFor(() =>
      assert.deepEqual(destinations, ["/workspaces/owned/summary"]),
    );
    assert.equal(sdk.tokenRequests().length, 1);
    assert.equal(sdk.manualExchanges(), late ? 1 : 0);
    assert.equal(consumeOAuthReturnTo(), null);
    assert.equal(window.location.search, "");
  });
}

test("missing Google verifier preserves its destination in the explicit sign-in link and clears saved navigation", async () => {
  const sdk = makeClient({
    path: "/auth/callback?code=synthetic-google-without-verifier",
  });
  await client.auth.initializePromise;
  rememberOAuthReturnTo("/settings");
  const destinations = [];
  globalThis.__mockLocationAssign = (url) => destinations.push(url);
  const view = render(<AuthCallbackPage />);

  await view.findByRole("heading", { name: "Continue to sign in" });
  const target = new URL(
    view.getByRole("link", { name: "Sign in to continue" }).href,
  );
  assert.equal(target.pathname, "/login");
  assert.equal(target.searchParams.get("reauth"), "1");
  assert.equal(target.searchParams.get("returnTo"), "/settings");
  assert.equal(consumeOAuthReturnTo(), null);
  assert.equal(sdk.tokenRequests().length, 0);
  assert.deepEqual(destinations, []);
});

test("a rejected late code is exchanged only once and preserves its actual failure", async () => {
  const sdk = makeClient({
    exchangeError: {
      code: "flow_state_expired",
      msg: "This confirmation link has expired.",
    },
  });
  await client.auth.initializePromise;
  await client.auth.signUp({
    email: USER.email,
    password: "SyntheticPassword123!",
  });
  setLocation("/auth/callback?code=synthetic-expired-late-code");
  const destinations = [];
  globalThis.__mockLocationAssign = (url) => destinations.push(url);
  const view = render(
    <React.StrictMode>
      <AuthCallbackPage />
    </React.StrictMode>,
  );

  await view.findByText("This confirmation link has expired.");
  assert.deepEqual(destinations, []);
  assert.equal(sdk.tokenRequests().length, 1);
  assert.equal(sdk.manualExchanges(), 1);
});

test("unavailable history cleanup does not turn an established session into an authentication failure", async () => {
  makeClient({ path: "/auth/callback", session: sessionFor() });
  await client.auth.initializePromise;
  const replaceState = window.history.replaceState;
  const destinations = [];
  globalThis.__mockLocationAssign = (url) => destinations.push(url);
  window.history.replaceState = () => {
    throw new Error("Synthetic history restriction");
  };
  try {
    render(<AuthCallbackPage />);
    await waitFor(() => assert.deepEqual(destinations, ["/documents"]));
  } finally {
    window.history.replaceState = replaceState;
  }
});
