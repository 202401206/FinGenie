import { it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { AuthContext } from "../context/authContextDefinition.js";
import { FinancialContext, WorkspaceContext } from "../state/contexts.js";
import { apiRequest } from "../services/api.js";
import {
  confirmedRequest,
  mutationTransportAvailable,
} from "./confirmedRequest.js";
import UploadPage from "../features/upload/UploadPage.jsx";
import { SourceReferences } from "../components/evidence/SourceReferences.jsx";
import { WorkspaceFeature } from "./WorkspaceFeature.jsx";
vi.mock("../services/api.js", () => ({
  apiRequest: vi.fn(),
  apiRequestWithResponse: undefined,
}));
it("disables mutations before any request if the owner transport extension is absent", async () => {
  expect(mutationTransportAvailable()).toBe(false);
  await expect(
    confirmedRequest("/upload", { method: "POST" }, 201),
  ).rejects.toMatchObject({ code: "transport_unavailable" });
  expect(apiRequest).not.toHaveBeenCalled();
  render(
    <MemoryRouter>
      <AuthContext.Provider
        value={{ user: { id: "a" }, status: "authenticated" }}
      >
        <FinancialContext.Provider
          value={{ financialEpoch: 0, deletionPending: false }}
        >
          <WorkspaceContext.Provider value={{ refreshWorkspaces: vi.fn() }}>
            <UploadPage />
          </WorkspaceContext.Provider>
        </FinancialContext.Provider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  expect(
    screen.getByRole("button", { name: "Upload document" }),
  ).toBeDisabled();
  expect(screen.getByText("Uploads unavailable")).toBeInTheDocument();
});
it("shows balance field paths without an inappropriate bank-row link", () => {
  render(
    <MemoryRouter>
      <WorkspaceContext.Provider
        value={{ workspace: { document_type: "balance_sheet" } }}
      >
        <SourceReferences
          workspaceId="w"
          sourceRefs={[
            {
              document_id: "d",
              source_rows: [3, 6],
              field_paths: ["assets.total"],
              sheet_name: "Balance",
            },
          ]}
          calculationIds={["ratio.current"]}
        />
      </WorkspaceContext.Provider>
    </MemoryRouter>,
  );
  expect(screen.getByText(/Fields: assets.total/)).toBeInTheDocument();
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
  expect(screen.getByText(/ratio.current/)).toBeInTheDocument();
});
it("does not mount missing owner pages before workspace verification", () => {
  render(
    <MemoryRouter>
      <AuthContext.Provider value={{ user: { id: "a" } }}>
        <FinancialContext.Provider value={{ financialEpoch: 0 }}>
          <WorkspaceContext.Provider
            value={{ workspaceId: "w", status: "loading" }}
          >
            <WorkspaceFeature feature="dashboard" name="DashboardPage" />
          </WorkspaceContext.Provider>
        </FinancialContext.Provider>
      </AuthContext.Provider>
    </MemoryRouter>,
  );
  expect(screen.getByText("Verifying workspace…")).toBeInTheDocument();
  expect(screen.queryByText("Feature unavailable")).not.toBeInTheDocument();
});
