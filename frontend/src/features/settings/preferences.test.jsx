import { MemoryRouter } from "react-router-dom";
import { AppProviders } from "../../state/AppProviders.jsx";
import { useFinancialData } from "../../state/index.js";
import { StrictMode } from "react";
import { it, expect, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AuthContext } from "../../context/authContextDefinition.js";
import { PreferencesProvider } from "../../state/PreferencesProvider.jsx";
import { usePreferences } from "../../state/index.js";
import { apiRequest, apiRequestWithResponse } from "../../services/api.js";
import AccountControls from "./AccountControls.jsx";
import {
  CURRENCIES,
  normalizePreferences,
  patchPreferences,
  readPreferences,
} from "./settingsService.js";
vi.mock("../../services/api.js", () => ({
  apiRequest: vi.fn(),
  apiRequestWithResponse: vi.fn(),
}));
it("validates preference responses and uses the documented API contract", async () => {
  expect(CURRENCIES).toEqual([
    "INR",
    "USD",
    "EUR",
    "GBP",
    "AED",
    "AUD",
    "CAD",
    "JPY",
  ]);
  expect(
    normalizePreferences({
      default_currency: "USD",
      theme: "dark",
      extra: true,
    }),
  ).toEqual({
    default_currency: "USD",
    theme: "dark",
  });
  for (const invalid of [
    null,
    { default_currency: "BTC", theme: "light" },
    { default_currency: "INR", theme: "system" },
  ])
    expect(() => normalizePreferences(invalid)).toThrow("invalid preferences");

  const signal = new AbortController().signal;
  apiRequest.mockResolvedValue({ default_currency: "INR", theme: "light" });
  await expect(readPreferences(signal)).resolves.toEqual({
    default_currency: "INR",
    theme: "light",
  });
  expect(apiRequest).toHaveBeenCalledWith("/me/preferences", { signal });

  apiRequestWithResponse.mockResolvedValue({
    status: 200,
    data: { default_currency: "JPY", theme: "dark" },
  });
  await expect(patchPreferences({ theme: "dark" }, signal)).resolves.toEqual({
    default_currency: "JPY",
    theme: "dark",
  });
  expect(apiRequestWithResponse).toHaveBeenCalledWith(
    "/me/preferences",
    expect.objectContaining({
      method: "PATCH",
      body: '{"theme":"dark"}',
      signal,
    }),
  );
});
function Probe() {
  const { preferences, error, savePreferences, refreshPreferences } =
    usePreferences();
  return (
    <>
      <p>
        {preferences?.default_currency ?? "Not loaded"} {preferences?.theme}
      </p>
      <p>Source INR 0</p>
      <button onClick={refreshPreferences}>Refresh preferences</button>
      <button
        onClick={() =>
          savePreferences({ theme: "dark", default_currency: "INR" }).catch(
            () => {},
          )
        }
      >
        Dark
      </button>
      {error && <p role="alert">{error.message}</p>}
    </>
  );
}
function Harness({ id = "a", children = <Probe /> }) {
  return (
    <AuthContext.Provider value={{ user: { id }, status: "authenticated" }}>
      <PreferencesProvider>{children}</PreferencesProvider>
    </AuthContext.Provider>
  );
}
it("publishes only saved preferences and PATCHes only changed fields", async () => {
  apiRequest
    .mockReset()
    .mockResolvedValue({ default_currency: "INR", theme: "light" });
  apiRequestWithResponse.mockReset().mockResolvedValue({
    status: 200,
    data: { default_currency: "INR", theme: "dark" },
  });
  render(<Harness />);
  await screen.findByText("INR light");
  await userEvent.click(screen.getByText("Dark"));
  await screen.findByText("INR dark");
  expect(apiRequestWithResponse.mock.calls[0][1].body).toBe('{"theme":"dark"}');
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(screen.getByText("Source INR 0")).toBeInTheDocument();
});
it("preserves the saved theme on failed PATCH instead of claiming success", async () => {
  apiRequest
    .mockReset()
    .mockResolvedValue({ default_currency: "INR", theme: "light" });
  apiRequestWithResponse
    .mockReset()
    .mockRejectedValue(new Error("Save failed"));
  render(<Harness />);
  await screen.findByText("INR light");
  await userEvent.click(screen.getByText("Dark"));
  await screen.findByRole("alert");
  expect(screen.getByText("INR light")).toBeInTheDocument();
  expect(document.documentElement.dataset.theme).toBe("light");
});
it("discards an old account preference response", async () => {
  let old;
  apiRequest
    .mockReset()
    .mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          old = resolve;
        }),
    )
    .mockResolvedValue({ default_currency: "JPY", theme: "light" });
  const view = render(<Harness id="old" />);
  await waitFor(() => expect(apiRequest).toHaveBeenCalledTimes(1));
  view.rerender(<Harness id="new" />);
  await screen.findByText("JPY light");
  old({ default_currency: "USD", theme: "dark" });
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(screen.queryByText("USD dark")).not.toBeInTheDocument();
});
it("does not invent INR defaults on a preference outage", async () => {
  apiRequest.mockReset().mockRejectedValue(new Error("Unavailable"));
  render(<Harness />);
  await screen.findByRole("alert");
  expect(screen.getByText("Not loaded")).toBeInTheDocument();
});
it("shows pending confirmation for an email request and delegates to the auth owner", async () => {
  const updateEmail = vi.fn().mockResolvedValue({ confirmationRequired: true });
  render(
    <AuthContext.Provider
      value={{ user: { id: "a", email: "old@example.test" }, updateEmail }}
    >
      <AccountControls />
    </AuthContext.Provider>,
  );
  const user = userEvent.setup();
  await user.type(screen.getByLabelText("New email"), "new@example.test");
  await user.click(
    screen.getByRole("button", { name: "Request email change" }),
  );
  expect(await screen.findByText(/Email change requested/)).toBeInTheDocument();
  expect(updateEmail).toHaveBeenCalledWith({ email: "new@example.test" });
  expect(screen.getByText("Signed in as old@example.test")).toBeInTheDocument();
});
it("reports account save failures without a success notice", async () => {
  render(
    <AuthContext.Provider
      value={{
        user: { id: "a" },
        updateProfile: vi.fn().mockRejectedValue(new Error("Profile failed")),
      }}
    >
      <AccountControls />
    </AuthContext.Provider>,
  );
  await userEvent.type(screen.getByLabelText("Full name"), "Synthetic User");
  await userEvent.click(screen.getByRole("button", { name: "Save name" }));
  expect(await screen.findByText("Profile failed")).toBeInTheDocument();
  expect(screen.queryByText("Name saved.")).not.toBeInTheDocument();
});

it("does not publish optimistic changes and prevents concurrent saves", async () => {
  let finish;
  apiRequest
    .mockReset()
    .mockResolvedValue({ default_currency: "INR", theme: "light" });
  apiRequestWithResponse.mockReset().mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  render(<Harness />);
  await screen.findByText("INR light");
  await userEvent.dblClick(screen.getByText("Dark"));
  expect(apiRequestWithResponse).toHaveBeenCalledTimes(1);
  expect(screen.getByText("INR light")).toBeInTheDocument();
  expect(document.documentElement.dataset.theme).toBe("light");
  await act(async () =>
    finish({ status: 200, data: { default_currency: "INR", theme: "dark" } }),
  );
  expect(screen.getByText("INR dark")).toBeInTheDocument();
});
it("accepts confirmed saves under Strict Mode and restores theme after unmount", async () => {
  apiRequest
    .mockReset()
    .mockResolvedValue({ default_currency: "INR", theme: "light" });
  apiRequestWithResponse.mockReset().mockResolvedValue({
    status: 200,
    data: { default_currency: "INR", theme: "dark" },
  });
  const view = render(
    <StrictMode>
      <Harness />
    </StrictMode>,
  );
  await screen.findByText("INR light");
  await userEvent.click(screen.getByText("Dark"));
  await screen.findByText("INR dark");
  expect(document.documentElement.dataset.theme).toBe("dark");
  view.unmount();
  expect(document.documentElement.dataset.theme).toBe("light");
});
it("allows an explicit server refresh to replace a previously saved override", async () => {
  apiRequest
    .mockReset()
    .mockResolvedValue({ default_currency: "INR", theme: "light" });
  apiRequestWithResponse.mockReset().mockResolvedValue({
    status: 200,
    data: { default_currency: "INR", theme: "dark" },
  });
  render(<Harness />);
  await screen.findByText("INR light");
  await userEvent.click(screen.getByText("Dark"));
  await screen.findByText("INR dark");
  apiRequest.mockResolvedValue({ default_currency: "JPY", theme: "light" });
  await userEvent.click(screen.getByText("Refresh preferences"));
  await screen.findByText("JPY light");
  expect(document.documentElement.dataset.theme).toBe("light");
});
it("aborts old-account saves without leaking receipts or theme to the next account", async () => {
  let finish;
  apiRequest
    .mockReset()
    .mockResolvedValue({ default_currency: "INR", theme: "light" });
  apiRequestWithResponse.mockReset().mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const view = render(<Harness />);
  await screen.findByText("INR light");
  await userEvent.click(screen.getByText("Dark"));
  const signal = apiRequestWithResponse.mock.calls[0][1].signal;
  apiRequest.mockResolvedValue({ default_currency: "JPY", theme: "light" });
  view.rerender(<Harness id="b" />);
  await screen.findByText("JPY light");
  expect(signal.aborted).toBe(true);
  await act(async () =>
    finish({ status: 200, data: { default_currency: "USD", theme: "dark" } }),
  );
  expect(screen.getByText("JPY light")).toBeInTheDocument();
  expect(document.documentElement.dataset.theme).toBe("light");
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});
it("clears a confirmed password update and reports sign-out failures", async () => {
  const updatePassword = vi.fn().mockResolvedValue({});
  const signOut = vi.fn().mockRejectedValue(new Error("Sign-out failed"));
  render(
    <StrictMode>
      <AuthContext.Provider
        value={{ user: { id: "a" }, updatePassword, signOut }}
      >
        <AccountControls />
      </AuthContext.Provider>
    </StrictMode>,
  );
  await userEvent.type(
    screen.getByLabelText("New password"),
    "Synthetic-password",
  );
  await userEvent.click(
    screen.getByRole("button", { name: "Update password" }),
  );
  await screen.findByText("Password updated.");
  expect(screen.getByLabelText("New password")).toHaveValue("");
  expect(updatePassword).toHaveBeenCalledWith({
    password: "Synthetic-password",
  });
  await userEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect(await screen.findByText("Sign-out failed")).toBeInTheDocument();
});
it("does not report an old account profile update after switching accounts", async () => {
  let finish;
  const updateProfile = vi.fn().mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const view = render(
    <AuthContext.Provider value={{ user: { id: "a" }, updateProfile }}>
      <AccountControls />
    </AuthContext.Provider>,
  );
  await userEvent.type(screen.getByLabelText("Full name"), "Old account name");
  await userEvent.click(screen.getByRole("button", { name: "Save name" }));
  view.rerender(
    <AuthContext.Provider
      value={{
        user: { id: "b", user_metadata: { full_name: "New account" } },
        updateProfile,
      }}
    >
      <AccountControls />
    </AuthContext.Provider>,
  );
  await act(async () => finish({}));
  expect(screen.getByLabelText("Full name")).toHaveValue("New account");
  expect(screen.queryByText("Name saved.")).not.toBeInTheDocument();
});

it("shares confirmed preferences across consumers and financial-state resets", async () => {
  apiRequest
    .mockReset()
    .mockImplementation((path) =>
      Promise.resolve(
        path === "/me/preferences"
          ? { default_currency: "INR", theme: "light" }
          : { items: [], limit: 50, offset: 0, total: 0 },
      ),
    );
  apiRequestWithResponse.mockReset().mockResolvedValue({
    status: 200,
    data: { default_currency: "INR", theme: "dark" },
  });
  function OtherConsumer() {
    const { preferences } = usePreferences();
    const { invalidateFinancialData } = useFinancialData();
    return (
      <>
        <p>Other consumer: {preferences?.theme}</p>
        <button onClick={invalidateFinancialData}>Reset financial state</button>
      </>
    );
  }
  render(
    <MemoryRouter>
      <AuthContext.Provider
        value={{ user: { id: "a" }, status: "authenticated" }}
      >
        <AppProviders>
          <Probe />
          <OtherConsumer />
        </AppProviders>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  await screen.findByText("INR light");
  await userEvent.click(screen.getByText("Dark"));
  await screen.findByText("Other consumer: dark");
  await userEvent.click(screen.getByText("Reset financial state"));
  expect(screen.getByText("INR dark")).toBeInTheDocument();
  expect(screen.getByText("Other consumer: dark")).toBeInTheDocument();
  expect(
    apiRequest.mock.calls.filter(([path]) => path === "/me/preferences"),
  ).toHaveLength(1);
});

it("previews an explicit theme immediately and restores system appearance after a failed save", async () => {
  let rejectSave;
  apiRequest
    .mockReset()
    .mockResolvedValue({ theme: "light", default_currency: "INR" });
  apiRequestWithResponse.mockReset().mockImplementation(
    () =>
      new Promise((_, reject) => {
        rejectSave = reject;
      }),
  );
  function Appearance() {
    const prefs = usePreferences();
    return (
      <>
        <button onClick={() => prefs.setAppearance("system")}>System</button>
        <button
          disabled={prefs.status !== "ready"}
          onClick={() => prefs.setAppearance("dark")}
        >
          Dark preview
        </button>
        <p>
          {prefs.interface.followSystem
            ? "Following system"
            : "Explicit appearance"}
        </p>
        <span>{prefs.preferences?.theme}</span>
      </>
    );
  }
  render(
    <Harness>
      <Appearance />
    </Harness>,
  );
  await screen.findByText("light");
  const user = userEvent.setup();
  await user.click(screen.getByText("System"));
  expect(apiRequestWithResponse).not.toHaveBeenCalled();
  await user.click(screen.getByText("Dark preview"));
  expect(document.documentElement.dataset.theme).toBe("dark");
  expect(screen.getByText("light")).toBeInTheDocument();
  await act(async () => rejectSave(new Error("Temporary outage")));
  expect(screen.getByText("Following system")).toBeInTheDocument();
  expect(document.documentElement.dataset.theme).toBe("light");
});
