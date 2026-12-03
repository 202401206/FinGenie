import test from "node:test";
import assert from "node:assert/strict";
import React, { useEffect, useState } from "react";
import {
  render,
  act,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { AuthProvider } from "../src/features/auth/context/AuthContext.jsx";
import { useAuth } from "../src/features/auth/hooks/useAuth.js";
import { Protected } from "../src/app/AuthBoundary.jsx";
import { setSupabaseClientForTesting } from "../src/services/supabase.js";
import { apiRequest } from "../src/services/api.js";

const sessionA = { access_token: "synthetic-a", user: { id: "user-a" } };
let originalFetch;
let auth;
let listener;
let sdkSession;
let mounts;
let unmounts;

function Consumer() {
  auth = useAuth();
  return <div data-testid="status">{auth.status}</div>;
}

function DraftPage() {
  const [draft, setDraft] = useState("");
  useEffect(() => {
    mounts += 1;
    return () => {
      unmounts += 1;
    };
  }, []);
  return (
    <input
      aria-label="Chat draft"
      value={draft}
      onChange={(event) => setDraft(event.target.value)}
    />
  );
}

function renderApp() {
  return render(
    <MemoryRouter initialEntries={["/dashboard"]}>
      <AuthProvider>
        <Consumer />
        <Routes>
          <Route
            path="/dashboard"
            element={
              <Protected>
                <DraftPage />
              </Protected>
            }
          />
          <Route path="/login" element={<div>Sign in</div>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

test.beforeEach(() => {
  originalFetch = global.fetch;
  mounts = 0;
  unmounts = 0;
  sdkSession = sessionA;
  auth = null;
  setSupabaseClientForTesting({
    auth: {
      getSession: async () => ({ data: { session: sdkSession }, error: null }),
      onAuthStateChange: (callback) => {
        listener = callback;
        return { data: { subscription: { unsubscribe() {} } } };
      },
      signOut: async () => {
        sdkSession = null;
        return { error: null };
      },
    },
  });
});

test.afterEach(() => {
  cleanup();
  setSupabaseClientForTesting(null);
  global.fetch = originalFetch;
});

for (const token of ["synthetic-a", "synthetic-a-new"]) {
  test(`returning to the tab preserves the mounted page and draft (${token})`, async () => {
    let checks = 0;
    global.fetch = async () => {
      checks += 1;
      if (checks > 1) return new Promise(() => {});
      return new Response(JSON.stringify({ id: "user-a" }), { status: 200 });
    };
    const view = renderApp();
    await waitFor(() => assert.equal(auth.status, "authenticated"));
    fireEvent.change(view.getByLabelText("Chat draft"), {
      target: { value: "Unsaved question" },
    });
    const page = view.getByLabelText("Chat draft");
    sdkSession = { ...sessionA, access_token: token };
    await act(async () => {
      listener("SIGNED_IN", sdkSession);
      listener("SIGNED_IN", sdkSession);
    });
    assert.equal(auth.status, "authenticated");
    assert.equal(auth.session.access_token, token);
    assert.equal(view.getByLabelText("Chat draft"), page);
    assert.equal(page.value, "Unsaved question");
    assert.equal(mounts, 1);
    assert.equal(unmounts, 0);
    assert.equal(checks, 1);
  });
}

test("a same-user sign-in notification cannot bypass unavailable backend verification", async () => {
  let checks = 0;
  global.fetch = async () => {
    checks += 1;
    return new Response(
      JSON.stringify({ detail: { code: "auth_unavailable" } }),
      { status: 503 },
    );
  };
  renderApp();
  await waitFor(() => assert.equal(auth.status, "unavailable"));
  await act(async () => listener("SIGNED_IN", sessionA));
  await waitFor(() => assert.equal(checks, 2));
  assert.equal(auth.status, "unavailable");
  assert.equal(mounts, 0);
});

test("after a repeated sign-in, only a rejection of the current token expires the session", async () => {
  global.fetch = async () =>
    new Response(JSON.stringify({ id: "user-a" }), { status: 200 });
  renderApp();
  await waitFor(() => assert.equal(auth.status, "authenticated"));
  let rejectOld;
  global.fetch = async (url) =>
    String(url).endsWith("/me")
      ? new Response(JSON.stringify({ id: "user-a" }), { status: 200 })
      : new Promise((resolve) => {
          rejectOld = resolve;
        });
  const pending = apiRequest("/workspaces", {}, "synthetic-a").catch(
    (error) => error,
  );
  await waitFor(() => assert.ok(rejectOld));
  sdkSession = { ...sessionA, access_token: "synthetic-a-new" };
  await act(async () => {
    listener("SIGNED_IN", sdkSession);
    rejectOld(
      new Response(JSON.stringify({ detail: { code: "unauthorized" } }), {
        status: 401,
      }),
    );
    await pending;
  });
  assert.equal(auth.status, "authenticated");
  assert.equal(auth.session.access_token, "synthetic-a-new");
  global.fetch = async () =>
    new Response(JSON.stringify({ detail: { code: "unauthorized" } }), {
      status: 401,
    });
  await act(async () => {
    await assert.rejects(apiRequest("/workspaces", {}, "synthetic-a-new"));
  });
  assert.equal(auth.status, "unauthenticated");
  assert.equal(unmounts, 1);
});
