import { beforeEach, expect, it, vi } from "vitest";
import { fireEvent, render, screen, cleanup } from "@testing-library/react";
import SettingsPage from "./SettingsPage.jsx";

const mocks = vi.hoisted(() => ({
  preferences: null,
  status: "loading",
  error: null,
  saving: false,
  savePreferences: vi.fn(),
  refreshPreferences: vi.fn(),
  mutationAvailable: false,
}));

vi.mock("../../state/index.js", () => ({
  usePreferences: () => ({
    settings: mocks.preferences && {
      currency: mocks.preferences.default_currency,
      theme: mocks.preferences.theme,
    },
    theme: mocks.preferences?.theme,
    updateSetting: (key, value) =>
      mocks
        .savePreferences({
          [key === "currency" ? "default_currency" : key]: value,
        })
        .catch(() => {}),
    setAppearance: (value) =>
      mocks.savePreferences({ theme: value }).catch(() => {}),
    retryPreferences: mocks.refreshPreferences,
    status: mocks.status,
    error: mocks.error,
    saving: mocks.saving ? "currency" : "",
    savePreferences: mocks.savePreferences,
    refreshPreferences: mocks.refreshPreferences,
  }),
}));
vi.mock("../../app/confirmedRequest.js", () => ({
  mutationTransportAvailable: () => mocks.mutationAvailable,
}));
vi.mock("./AccountControls.jsx", () => ({
  default: () => <div>Account controls fixture</div>,
}));
vi.mock("./DeletionPanel.jsx", () => ({
  default: () => <div>Deletion panel fixture</div>,
}));

beforeEach(() => {
  mocks.preferences = null;
  mocks.status = "loading";
  mocks.error = null;
  mocks.saving = false;
  mocks.mutationAvailable = false;
  mocks.savePreferences.mockReset().mockResolvedValue({});
  mocks.refreshPreferences.mockReset();
});

it("shows loading and retries a failed preferences read", async () => {
  mocks.status = "loading";
  mocks.error = new Error("Settings service unavailable");
  render(<SettingsPage />);
  expect(screen.getByRole("status")).toHaveTextContent(
    "Loading saved preferences",
  );
  mocks.status = "error";
  cleanup();
  render(<SettingsPage />);
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Settings service unavailable",
  );
  fireEvent.click(
    screen.getByRole("button", { name: "Retry loading preferences" }),
  );
  expect(mocks.refreshPreferences).toHaveBeenCalledOnce();
  expect(screen.queryByLabelText("Default currency")).not.toBeInTheDocument();
});

it("disables saved controls until authenticated writes are available", () => {
  mocks.status = "ready";
  mocks.preferences = { default_currency: "INR", theme: "light" };
  render(<SettingsPage />);
  expect(screen.getByLabelText("Default currency")).toBeDisabled();
  expect(screen.getByRole("button", { name: "Dark mode" })).toBeDisabled();
  expect(
    screen.getByText(/await the authenticated response-confirmation/),
  ).toBeInTheDocument();
  expect(
    screen.getByText(/do not convert financial amounts/),
  ).toBeInTheDocument();
});

it("saves currency and theme changes and shows the pending state", () => {
  mocks.status = "ready";
  mocks.preferences = { default_currency: "INR", theme: "light" };
  mocks.mutationAvailable = true;
  mocks.saving = true;
  render(<SettingsPage />);
  expect(screen.getByRole("status")).toHaveTextContent(
    "Saving currency preference",
  );
  expect(screen.getByLabelText("Default currency")).toBeDisabled();
  expect(screen.getByRole("button", { name: "Dark mode" })).toBeDisabled();
});

it("sends only the selected preference and contains rejected saves", () => {
  mocks.status = "ready";
  mocks.preferences = { default_currency: "INR", theme: "light" };
  mocks.mutationAvailable = true;
  mocks.savePreferences.mockRejectedValue(new Error("not saved"));
  render(<SettingsPage />);
  fireEvent.change(screen.getByLabelText("Default currency"), {
    target: { value: "USD" },
  });
  expect(mocks.savePreferences).toHaveBeenCalledWith({
    default_currency: "USD",
  });
  fireEvent.click(screen.getByRole("button", { name: "Dark mode" }));
  expect(mocks.savePreferences).toHaveBeenCalledWith({ theme: "dark" });
});
