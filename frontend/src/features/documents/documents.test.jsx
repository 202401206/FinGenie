import { describe, it, expect, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { AuthContext } from "../../context/authContextDefinition.js";
import { FinancialContext, useWorkspace } from "../../state/contexts.js";
import { WorkspaceProvider } from "../../state/WorkspaceProvider.jsx";
import DocumentsPage from "./DocumentsPage.jsx";
import DocumentDetail from "./DocumentDetail.jsx";
import { apiRequest } from "../../services/api.js";
import { SourceReferences } from "../../components/evidence/SourceReferences.jsx";

vi.mock("../../services/api.js", () => ({ apiRequest: vi.fn() }));

const page = (items = [], total = items.length, offset = 0) => ({
  items,
  limit: 50,
  offset,
  total,
});

function wrapper(user = "a", route = "/documents", routePattern = null) {
  return function Wrapper({ children }) {
    const content = routePattern ? (
      <Routes>
        <Route path={routePattern} element={children} />
      </Routes>
    ) : (
      children
    );
    return (
      <MemoryRouter initialEntries={[route]}>
        <AuthContext.Provider
          value={{
            user: { id: user },
            session: { access_token: "test-token" },
            loading: false,
            status: "authenticated",
          }}
        >
          <FinancialContext.Provider
            value={{ financialEpoch: 0, deletionPending: false }}
          >
            <WorkspaceProvider>{content}</WorkspaceProvider>
          </FinancialContext.Provider>
        </AuthContext.Provider>
      </MemoryRouter>
    );
  };
}

describe("Milestone 02: Workspace documents library and details", () => {
  it("paginates in server order without reading every detail", async () => {
    apiRequest
      .mockReset()
      .mockResolvedValueOnce(page([{ id: "w", name: "First" }], 51))
      .mockResolvedValueOnce(page([], 51, 50));

    const user = userEvent.setup();
    render(<DocumentsPage />, { wrapper: wrapper() });

    expect(
      await screen.findByRole("link", { name: "First" }),
    ).toBeInTheDocument();
    expect(apiRequest).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole("button", { name: "Next page" }));
    await waitFor(() =>
      expect(apiRequest.mock.calls[1][0]).toBe(
        "/workspaces?limit=50&offset=50",
      ),
    );
    expect(
      await screen.findByText("No workspaces on this page"),
    ).toBeInTheDocument();
  });

  it("verifies a direct workspace URL and preserves null metadata", async () => {
    apiRequest.mockReset().mockImplementation((url) =>
      Promise.resolve(
        url.includes("?")
          ? page()
          : {
              workspace: {
                id: "w",
                name: "Owned workspace",
                user_type: "personal",
                document_type: "bank_statement",
              },
              documents: [
                {
                  id: "d",
                  original_filename: "<script>.csv",
                  status: "parsed",
                  currency: null,
                  period_start: null,
                  period_end: null,
                },
              ],
            },
      ),
    );

    render(<DocumentDetail />, {
      wrapper: wrapper("a", "/documents/w", "/documents/:workspaceId"),
    });

    expect(await screen.findByText("Owned workspace")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "<script>.csv" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Unknown")).toBeInTheDocument();
    expect(screen.getByText("Unknown to Unknown")).toBeInTheDocument();
  });

  it("does not publish an old account response even when transport ignores abort", async () => {
    let resolveOld;
    apiRequest.mockReset().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveOld = resolve;
        }),
    );

    function Probe() {
      const { workspaces } = useWorkspace();
      return <p>{workspaces.map((w) => w.name).join(",")}</p>;
    }

    function Harness({ id }) {
      return (
        <MemoryRouter>
          <AuthContext.Provider
            value={{
              user: { id },
              session: { access_token: "test-token" },
              loading: false,
              status: "authenticated",
            }}
          >
            <FinancialContext.Provider value={{ financialEpoch: 0 }}>
              <WorkspaceProvider>
                <Probe />
              </WorkspaceProvider>
            </FinancialContext.Provider>
          </AuthContext.Provider>
        </MemoryRouter>
      );
    }

    const view = render(<Harness id="old" />);
    await waitFor(() => expect(apiRequest).toHaveBeenCalledTimes(1));
    const old = resolveOld;
    view.rerender(<Harness id="new" />);
    await waitFor(() => expect(apiRequest).toHaveBeenCalledTimes(2));

    old(page([{ id: "secret", name: "Old account secret" }]));
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByText("Old account secret")).not.toBeInTheDocument();
  });

  it("ignores stale workspace detail response after switching to a different workspace", async () => {
    let resolveFirstDetail;
    apiRequest.mockReset().mockImplementation((url) => {
      if (url.includes("?")) return Promise.resolve(page());
      if (url === "/workspaces/first") {
        return new Promise((resolve) => {
          resolveFirstDetail = resolve;
        });
      }
      return Promise.resolve({
        workspace: { id: "second", name: "Second workspace" },
        documents: [],
      });
    });

    function Probe() {
      const { workspace, selectWorkspace } = useWorkspace();
      return (
        <>
          <button onClick={() => selectWorkspace("second")}>
            Switch to second
          </button>
          <p data-testid="ws-name">{workspace?.name ?? "loading"}</p>
        </>
      );
    }

    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/documents/first"]}>
        <AuthContext.Provider
          value={{
            user: { id: "a" },
            session: { access_token: "test-token" },
            loading: false,
            status: "authenticated",
          }}
        >
          <FinancialContext.Provider
            value={{ financialEpoch: 0, deletionPending: false }}
          >
            <WorkspaceProvider>
              <Routes>
                <Route path="*" element={<Probe />} />
              </Routes>
            </WorkspaceProvider>
          </FinancialContext.Provider>
        </AuthContext.Provider>
      </MemoryRouter>,
    );

    await waitFor(() =>
      expect(apiRequest).toHaveBeenCalledWith("/workspaces/first", {
        signal: expect.any(AbortSignal),
      }),
    );

    await user.click(screen.getByText("Switch to second"));
    await waitFor(() =>
      expect(screen.getByTestId("ws-name")).toHaveTextContent(
        "Second workspace",
      ),
    );

    resolveFirstDetail({
      workspace: { id: "first", name: "Stale first workspace" },
      documents: [],
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.getByTestId("ws-name")).toHaveTextContent("Second workspace");
  });

  it("reports a missing or foreign workspace identically", async () => {
    apiRequest
      .mockReset()
      .mockImplementation((url) =>
        url.includes("?")
          ? Promise.resolve(page())
          : Promise.reject(
              Object.assign(new Error("Missing"), { status: 404 }),
            ),
      );

    render(<DocumentDetail />, {
      wrapper: wrapper("a", "/documents/missing", "/documents/:workspaceId"),
    });

    expect(
      await screen.findByText("This workspace is unavailable."),
    ).toBeInTheDocument();
  });

  it("links source rows without rendering HTML", () => {
    render(
      <MemoryRouter>
        <SourceReferences
          workspaceId="w"
          sourceRefs={[
            {
              document_id: "d",
              document_name: "<img>",
              source_row: 7,
              sheet_name: "Sheet 1",
            },
          ]}
        />
      </MemoryRouter>,
    );

    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      "/workspaces/w/dashboard?documentId=d&sourceRow=7",
    );
    expect(screen.getByRole("link")).toHaveTextContent("<img>");
  });

  it("workspace selector preserves chat context", async () => {
    apiRequest
      .mockReset()
      .mockImplementation((url) =>
        Promise.resolve(
          url.includes("?")
            ? page([{ id: "next", name: "Next" }])
            : { workspace: { id: "w", name: "Current" }, documents: [] },
        ),
      );

    function Probe() {
      const { selectWorkspace } = useWorkspace();
      const location = useLocation();
      return (
        <>
          <button onClick={() => selectWorkspace("next")}>Switch</button>
          <p>{location.pathname}</p>
        </>
      );
    }

    render(<Probe />, {
      wrapper: wrapper(
        "a",
        "/workspaces/w/chat",
        "/workspaces/:workspaceId/:view",
      ),
    });

    await userEvent.click(screen.getByText("Switch"));
    expect(screen.getByText("/workspaces/next/chat")).toBeInTheDocument();
  });
});
