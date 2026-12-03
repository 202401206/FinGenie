import { it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Routes, Route, useLocation } from "react-router-dom";
import { AuthEntry } from "./AuthBoundary.jsx";
vi.mock("./authAdapter.js", () => ({
  authContract: null,
  useAppAuth: () => ({ status: "authenticated", user: { id: "synthetic" } }),
}));
vi.mock("../features/auth/LoginPage.jsx", () => ({
  LoginPage: ({ onLoginSuccess }) => (
    <button onClick={onLoginSuccess}>Complete synthetic sign-in</button>
  ),
}));
function Destination() {
  const location = useLocation();
  return (
    <p>
      Returned to {location.pathname}
      {location.search}
    </p>
  );
}
function mount(returnTo, reauth = true) {
  render(
    <MemoryRouter
      initialEntries={[
        {
          pathname: "/login",
          search: reauth ? "?reauth=1" : "",
          state: { returnTo },
        },
      ]}
    >
      <Routes>
        <Route path="/login" element={<AuthEntry />} />
        <Route path="*" element={<Destination />} />
      </Routes>
    </MemoryRouter>,
  );
}
it.each(["/settings", "/upload", "/workspaces/w/dashboard?documentId=d"])(
  "allows explicit reauthentication and returns to %s",
  async (returnTo) => {
    mount(returnTo);
    expect(
      await screen.findByRole("button", { name: "Complete synthetic sign-in" }),
    ).toBeInTheDocument();
    await userEvent.click(
      await screen.findByRole("button", { name: "Complete synthetic sign-in" }),
    );
    expect(
      await screen.findByText(`Returned to ${returnTo}`),
    ).toBeInTheDocument();
  },
);
it.each([
  "//example.test",
  "/\\example.test",
  "/login?reauth=1",
  "/auth/callback",
  "/\nexample.test",
])("rejects unsafe or looping return destination %j", async (returnTo) => {
  mount(returnTo);
  await userEvent.click(
    screen.getByRole("button", { name: "Complete synthetic sign-in" }),
  );
  expect(await screen.findByText("Returned to /documents")).toBeInTheDocument();
});
it("redirects an existing authenticated session when reauthentication was not requested", async () => {
  mount("/settings", false);
  expect(await screen.findByText("Returned to /settings")).toBeInTheDocument();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});
