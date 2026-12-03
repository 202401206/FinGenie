import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AuthContext } from "../context/authContextDefinition.js";
import { Protected } from "./AuthBoundary.jsx";
import AppLayout from "../components/layout/RoutedLayout.jsx";
import { FinancialContext, WorkspaceContext } from "../state/contexts.js";
import { Dialog } from "../components/ui/Dialog.jsx";
describe("foundation", () => {
  it("keeps private routes closed when auth cannot be verified", () => {
    render(
      <MemoryRouter>
        <AuthContext.Provider value={{ status: "unavailable" }}>
          <Protected>
            <p>Private data</p>
          </Protected>
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    expect(screen.queryByText("Private data")).not.toBeInTheDocument();
    expect(screen.getByText("Sign-in service unavailable")).toBeInTheDocument();
  });
  it("navigates using real links and exposes mobile menu state", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/documents"]}>
        <AuthContext.Provider
          value={{ user: { email: "synthetic@example.test" } }}
        >
          <Routes>
            <Route
              element={
                <FinancialContext.Provider value={{ deletionPending: false }}>
                  <WorkspaceContext.Provider value={{ workspaces: [] }}>
                    <AppLayout />
                  </WorkspaceContext.Provider>
                </FinancialContext.Provider>
              }
            >
              <Route path="documents" element={<h1>Library</h1>} />
              <Route path="upload" element={<h1>Import</h1>} />
            </Route>
          </Routes>
        </AuthContext.Provider>
      </MemoryRouter>,
    );
    await user.click(screen.getByRole("button", { name: "Open navigation" }));
    expect(
      screen.getByRole("button", { name: "Open navigation" }),
    ).toHaveAttribute("aria-expanded", "true");
    await user.click(
      within(screen.getByRole("dialog")).getByRole("link", { name: "Upload" }),
    );
    expect(screen.getByRole("heading", { name: "Import" })).toBeInTheDocument();
  });
  it("opens a native labelled modal", () => {
    render(
      <Dialog title="Confirm removal" onClose={() => {}}>
        Review
      </Dialog>,
    );
    expect(
      screen.getByRole("dialog", { name: "Confirm removal" }),
    ).toHaveAttribute("open");
  });
});
