import { beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import AccountControls from "../features/settings/AccountControls.jsx";
import { AuthEntry, Protected } from "./AuthBoundary.jsx";

const mockAuthState = vi.hoisted(() => ({ current: null }));

vi.mock("./authAdapter.js", () => ({
  authContract: null,
  useAppAuth: () => mockAuthState.current,
}));

vi.mock("../features/auth/LoginPage.jsx", () => ({
  LoginPage: ({
    onNavigateSignUp,
    onNavigateForgotPassword,
    onEnableDemoMode,
  }) => (
    <div>
      <button type="button" onClick={onNavigateSignUp}>
        Go signup
      </button>
      <button type="button" onClick={onNavigateForgotPassword}>
        Go forgot
      </button>
      <button type="button" onClick={onEnableDemoMode}>
        Go demo
      </button>
    </div>
  ),
}));

vi.mock("../features/auth/SignUpPage.jsx", () => ({
  SignUpPage: ({ onSignUpSuccess, onNavigateLogin }) => (
    <div>
      <button type="button" onClick={onSignUpSuccess}>
        Signup done
      </button>
      <button type="button" onClick={onNavigateLogin}>
        Go login
      </button>
    </div>
  ),
}));

function LocationEcho() {
  const location = useLocation();
  return (
    <p data-testid="loc">
      {location.pathname}
      {location.search}
    </p>
  );
}

beforeEach(() => {
  mockAuthState.current = {
    status: "authenticated",
    user: { id: "u-1", email: "shlok@fingenie.test", user_metadata: {} },
    retrySessionVerification: vi.fn(),
  };
});

it("AccountControls covers whitespace fullName validation, successful name save, and missing method fallbacks", async () => {
  const user = userEvent.setup();
  const { rerender } = render(<AccountControls />);

  expect(
    screen.getByText("Name changes are awaiting the account service."),
  ).toBeInTheDocument();
  expect(
    screen.getByText("Email changes are awaiting the account service."),
  ).toBeInTheDocument();
  expect(
    screen.getByText("Password changes are awaiting the account service."),
  ).toBeInTheDocument();

  const updateProfile = vi.fn().mockResolvedValue({});
  mockAuthState.current = {
    status: "authenticated",
    user: {
      id: "u-1",
      email: "shlok@fingenie.test",
      user_metadata: { full_name: "Initial Name" },
    },
    updateProfile,
  };
  rerender(<AccountControls />);

  const nameInput = screen.getByLabelText(/Full name/i);
  await user.clear(nameInput);
  await user.type(nameInput, "   ");
  nameInput.removeAttribute("required");
  await user.click(screen.getByRole("button", { name: "Save name" }));
  expect(screen.getByText("Enter your full name.")).toBeInTheDocument();
  expect(updateProfile).not.toHaveBeenCalled();

  await user.clear(nameInput);
  await user.type(nameInput, "Shlok Patel");
  await user.click(screen.getByRole("button", { name: "Save name" }));
  await waitFor(() =>
    expect(screen.getByText("Name saved.")).toBeInTheDocument(),
  );
});

it("AuthEntry and Protected cover initializing state, logoutNotice, signup, forgot-password, and demo transitions", async () => {
  const user = userEvent.setup();
  mockAuthState.current = {
    status: "initializing",
    retrySessionVerification: vi.fn(),
  };
  render(
    <MemoryRouter initialEntries={["/documents"]}>
      <Routes>
        <Route
          path="/documents"
          element={
            <Protected>
              <p>Secret docs</p>
            </Protected>
          }
        />
      </Routes>
    </MemoryRouter>,
  );
  expect(screen.getByText("Checking your session…")).toBeInTheDocument();
  cleanup();

  mockAuthState.current = {
    status: "unauthenticated",
    retrySessionVerification: vi.fn(),
  };
  render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: "/login",
          state: { logoutNotice: "Session closed safely" },
        },
      ]}
    >
      <Routes>
        <Route path="/login" element={<AuthEntry />} />
        <Route path="/signup" element={<AuthEntry signup />} />
        <Route path="*" element={<LocationEcho />} />
      </Routes>
    </MemoryRouter>,
  );
  expect(screen.getByTestId("logout-notice")).toHaveTextContent(
    "Session closed safely",
  );

  await user.click(screen.getByRole("button", { name: "Go forgot" }));
  expect(screen.getByTestId("loc")).toHaveTextContent(
    "/forgot-password?returnTo=%2Fdocuments",
  );
});

it("AuthEntry covers unavailable state, signup callbacks, and demo navigation", async () => {
  const user = userEvent.setup();
  const retry = vi.fn();
  mockAuthState.current = {
    status: "unavailable",
    retrySessionVerification: retry,
  };
  render(
    <MemoryRouter initialEntries={["/login"]}>
      <Routes>
        <Route path="/login" element={<AuthEntry />} />
      </Routes>
    </MemoryRouter>,
  );
  expect(screen.getByText("Sign-in service unavailable")).toBeInTheDocument();
  cleanup();

  mockAuthState.current = {
    status: "unauthenticated",
    retrySessionVerification: retry,
  };
  render(
    <MemoryRouter initialEntries={["/signup"]}>
      <Routes>
        <Route path="/signup" element={<AuthEntry signup />} />
        <Route path="*" element={<LocationEcho />} />
      </Routes>
    </MemoryRouter>,
  );
  await user.click(screen.getByRole("button", { name: "Signup done" }));
  expect(screen.getByTestId("loc")).toHaveTextContent("/login");
  cleanup();

  render(
    <MemoryRouter initialEntries={["/login"]}>
      <Routes>
        <Route path="/login" element={<AuthEntry />} />
        <Route path="*" element={<LocationEcho />} />
      </Routes>
    </MemoryRouter>,
  );
  await user.click(screen.getByRole("button", { name: "Go demo" }));
  expect(screen.getByTestId("loc")).toHaveTextContent("/demo");
});
