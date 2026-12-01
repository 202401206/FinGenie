import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AuthContext } from "./context/AuthContext.jsx";
import { App } from "./App.jsx";

function mockBackendFetch({ workspaces = [] } = {}) {
  return vi.spyOn(globalThis, "fetch").mockImplementation((url) => {
    const target = String(url);
    if (target.includes("/me/preferences")) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ default_currency: "INR", theme: "light" }),
      });
    }
    if (target.includes("/workspaces")) {
      return Promise.resolve({
        ok: true,
        status: 200,
        json: async () => ({ items: workspaces }),
      });
    }
    return Promise.resolve({
      ok: true,
      status: 200,
      json: async () => ({}),
    });
  });
}

function renderWithAuth(initialEntry = "/upload", authValue = null) {
  const value = authValue ?? {
    session: { access_token: "test-token" },
    user: {
      id: "user-1",
      email: "shlok@example.test",
      user_metadata: { full_name: "Shlok Thakkar" },
    },
    loading: false,
  };

  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AuthContext.Provider value={value}>
        <App />
      </AuthContext.Provider>
    </MemoryRouter>,
  );
}

describe("FinGenie frontend (Upload, Settings, Navigation)", () => {
  it("navigates between Home, Settings, and placeholder pages via Sidebar links", async () => {
    const user = userEvent.setup();
    mockBackendFetch();

    renderWithAuth("/upload");

    expect(
      screen.getByRole("heading", { name: "Upload a bank statement" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Home" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    await user.click(screen.getByRole("link", { name: "Settings" }));
    expect(
      await screen.findByRole("heading", { name: "Account information" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute(
      "aria-current",
      "page",
    );

    await user.click(screen.getByRole("link", { name: "Transactions" }));
    expect(
      screen.getByRole("heading", { level: 2, name: "Transactions" }),
    ).toBeInTheDocument();
  });

  it("toggles the responsive mobile sidebar menu state", async () => {
    const user = userEvent.setup();
    mockBackendFetch();

    const { container } = renderWithAuth("/upload");

    const menuButton = screen.getByRole("button", { name: "Menu" });
    const sidebar = container.querySelector(".fg-sidebar");

    expect(menuButton).toHaveAttribute("aria-expanded", "false");
    expect(sidebar).not.toHaveClass("open");

    await user.click(menuButton);
    expect(menuButton).toHaveAttribute("aria-expanded", "true");
    expect(sidebar).toHaveClass("open");
  });

  it("validates unsupported files and displays recent workspaces on UploadPage", async () => {
    const user = userEvent.setup();
    mockBackendFetch({
      workspaces: [
        {
          id: "ws-1",
          name: "HDFC Savings Oct",
          user_type: "personal",
          document_type: "bank_statement",
          created_at: "2026-10-15T10:00:00Z",
        },
      ],
    });

    renderWithAuth("/upload");

    expect(await screen.findByText("HDFC Savings Oct")).toBeInTheDocument();

    await user.selectOptions(
      screen.getByLabelText("Select your account type"),
      "personal",
    );

    const fileInput = screen.getByLabelText("Your bank statement");
    const pdfFile = new File(["%PDF-1.4"], "statement.pdf", {
      type: "application/pdf",
    });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });

    await user.click(screen.getByRole("button", { name: /Continue/i }));
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Unsupported file type. Please choose a CSV or XLSX file.",
    );
  });

  it("renders SettingsPage account fields, saved preferences, and delete confirmation", async () => {
    const user = userEvent.setup();
    mockBackendFetch();

    renderWithAuth("/settings");

    expect(screen.getByLabelText("Full name")).toHaveValue("Shlok Thakkar");
    const emailInput = screen.getByLabelText("Email address");
    expect(emailInput).toHaveValue("shlok@example.test");
    expect(emailInput).toHaveAttribute("readonly");

    const currencySelect = await screen.findByLabelText("Default currency");
    expect(currencySelect).toHaveValue("INR");

    await user.click(screen.getByRole("button", { name: "Delete all data" }));
    expect(
      screen.getByRole("alertdialog", { name: "Are you sure?" }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(
      screen.queryByRole("alertdialog", { name: "Are you sure?" }),
    ).not.toBeInTheDocument();
  });
});
