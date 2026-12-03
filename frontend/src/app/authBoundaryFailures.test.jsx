import { afterEach, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthContext, AuthProvider } from "../context/AuthContext.jsx";
import { setSupabaseClientForTesting } from "../services/supabase.js";
import { AuthEntry, Protected } from "./AuthBoundary.jsx";

const session = {
  access_token: "synthetic-auth-token",
  user: { id: "synthetic-user", email: "synthetic@example.test" },
};
const privateView = <p>Private workspace</p>;

function mount(path = "/login?reauth=1") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<AuthEntry />} />
          <Route
            path="/documents"
            element={<Protected>{privateView}</Protected>}
          />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

function installSessionReader(getSession) {
  setSupabaseClientForTesting({
    auth: {
      getSession,
      onAuthStateChange(listener) {
        listener("INITIAL_SESSION", null);
        return { data: { subscription: { unsubscribe() {} } } };
      },
    },
  });
}

afterEach(() => setSupabaseClientForTesting(null));

it("shows configuration errors on login with restart guidance and a demo link", () => {
  const retry = vi.fn();
  render(
    <MemoryRouter initialEntries={["/login?reauth=1"]}>
      <AuthContext.Provider
        value={{
          status: "unavailable",
          errorReason: "configuration",
          error:
            "Missing Supabase configuration values. Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY, then restart the frontend.",
          retrySessionVerification: retry,
        }}
      >
        <AuthEntry />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  expect(screen.getByRole("alert")).toHaveTextContent(
    /VITE_SUPABASE_PUBLISHABLE_KEY/,
  );
  expect(
    screen.queryByRole("button", { name: "Try again" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Explore demo" })).toHaveAttribute(
    "href",
    "/demo",
  );
});

it("tells an unreachable backend apart from a temporary auth outage and restores access only after verification", async () => {
  installSessionReader(async () => ({ data: { session }, error: null }));
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockRejectedValueOnce(new TypeError("Private connection details"))
    .mockResolvedValueOnce(
      Response.json({ detail: { code: "auth_unavailable" } }, { status: 503 }),
    )
    .mockResolvedValueOnce(Response.json({ id: session.user.id }));
  const user = userEvent.setup();
  mount("/documents");

  expect(await screen.findByRole("alert")).toHaveTextContent(
    /could not reach the backend.*VITE_API_BASE_URL.*CORS/,
  );
  expect(
    screen.queryByText("Private connection details"),
  ).not.toBeInTheDocument();
  expect(screen.queryByText("Private workspace")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /temporarily unavailable/,
  );
  expect(screen.queryByText("Private workspace")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByText("Private workspace")).toBeInTheDocument();
  expect(
    fetch.mock.calls.every(
      ([url, options]) =>
        String(url).endsWith("/api/me") &&
        options.headers.Authorization === "Bearer synthetic-auth-token",
    ),
  ).toBe(true);
});

it("keeps an SDK session read error visible through failed retries instead of showing a sign-in form", async () => {
  const getSession = vi
    .fn()
    .mockResolvedValueOnce({
      data: { session: null },
      error: new Error("Do not display provider response"),
    })
    .mockResolvedValueOnce({
      data: { session: null },
      error: new Error("Still unavailable"),
    })
    .mockResolvedValueOnce({ data: { session: null }, error: null });
  installSessionReader(getSession);
  const user = userEvent.setup();
  mount();
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /browser session could not be restored/,
  );
  expect(
    screen.queryByText("Do not display provider response"),
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Try again" }));
  await waitFor(() => expect(getSession).toHaveBeenCalledTimes(2));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /browser session could not be restored/,
  );
  expect(screen.queryByLabelText("Email address")).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Try again" }));
  expect(await screen.findByLabelText("Email address")).toBeInTheDocument();
});

it.each([401, 200])(
  "explains a refused session at login and keeps the workspace private (%s)",
  async (status) => {
    installSessionReader(async () => ({ data: { session }, error: null }));
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      Response.json({ id: "other-user" }, { status }),
    );
    mount("/documents");
    expect(await screen.findByRole("alert")).toHaveTextContent(
      status === 401
        ? /session has expired/
        : /session identity could not be verified/i,
    );
    expect(screen.queryByText("Private workspace")).not.toBeInTheDocument();
    expect(
      await screen.findByRole("button", { name: "Continue with Google" }),
    ).toBeInTheDocument();
  },
);

it("offers a fresh sign-in when Supabase reports an expired stored refresh token", async () => {
  installSessionReader(async () => ({
    data: { session: null },
    error: { code: "refresh_token_not_found" },
  }));
  const fetch = vi.spyOn(globalThis, "fetch");
  mount("/documents");
  expect(await screen.findByRole("alert")).toHaveTextContent(
    /session has expired/,
  );
  expect(await screen.findByLabelText("Email address")).toBeInTheDocument();
  expect(screen.queryByText("Private workspace")).not.toBeInTheDocument();
  expect(fetch).not.toHaveBeenCalled();
});
