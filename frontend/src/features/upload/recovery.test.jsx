import { StrictMode } from "react";
import { it, expect, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AuthContext } from "../../context/authContextDefinition.js";
import { FinancialContext, WorkspaceContext } from "../../state/contexts.js";
import { apiRequest, apiRequestWithResponse } from "../../services/api.js";
import RecoveryPanel from "./RecoveryPanel.jsx";
import {
  listAttempts,
  readAttempt,
  recoverAttempt,
  validateAttempt,
} from "./recoveryService.js";
vi.mock("../../services/api.js", () => ({
  apiRequest: vi.fn(),
  apiRequestWithResponse: vi.fn(),
}));
const pending = { attempt_id: "original", status: "pending", receipt: null };
function Harness({ id = "a", epoch = 0, knownAttemptId }) {
  return (
    <MemoryRouter>
      <AuthContext.Provider value={{ user: { id }, status: "authenticated" }}>
        <FinancialContext.Provider
          value={{ financialEpoch: epoch, deletionPending: false }}
        >
          <WorkspaceContext.Provider value={{ refreshWorkspaces: vi.fn() }}>
            <RecoveryPanel knownAttemptId={knownAttemptId} />
          </WorkspaceContext.Provider>
        </FinancialContext.Provider>
      </AuthContext.Provider>
    </MemoryRouter>
  );
}
function mount(props) {
  return render(<Harness {...props} />);
}
it("discovers a wholly lost response before an explicit same-ID recovery", async () => {
  apiRequest
    .mockReset()
    .mockImplementation((path) =>
      Promise.resolve(
        path.includes("?")
          ? { items: [pending], limit: 50, offset: 0, total: 1 }
          : pending,
      ),
    );
  apiRequestWithResponse.mockReset().mockResolvedValue({
    status: 200,
    data: {
      attempt_id: "original",
      status: "completed",
      receipt: {
        workspace_id: "old-w",
        document_id: "old-d",
        status: "parsed",
        transaction_count: 0,
      },
    },
  });
  mount();
  expect(apiRequest).not.toHaveBeenCalled();
  const user = userEvent.setup();
  await user.click(screen.getByText("Find recent attempts"));
  await user.click(
    await screen.findByRole("button", { name: /original · pending/ }),
  );
  const recover = await screen.findByRole("button", {
    name: "Recover this attempt",
  });
  expect(apiRequestWithResponse).not.toHaveBeenCalled();
  await user.click(recover);
  expect(
    await screen.findByRole("link", { name: "Open original workspace" }),
  ).toHaveAttribute("href", "/workspaces/old-w/dashboard?documentId=old-d");
  expect(apiRequestWithResponse.mock.calls[0]).toEqual([
    "/upload-attempts/original/recover",
    expect.objectContaining({ method: "POST", body: "{}" }),
  ]);
});
it("does not interpret cleaned as a successful import", async () => {
  apiRequestWithResponse.mockReset().mockResolvedValue({
    status: 200,
    data: { attempt_id: "original", status: "cleaned", receipt: null },
  });
  const result = await recoverAttempt("original");
  expect(result.receipt).toBeNull();
  expect(result.status).toBe("cleaned");
  expect(() =>
    validateAttempt({
      ...pending,
      status: "cleaned",
      receipt: { workspace_id: "invented" },
    }),
  ).toThrow();
});
it.each([
  [401, "auth_required"],
  [404, "upload_attempt_not_found"],
  [409, "state_conflict"],
  [503, "reconciliation_required"],
  [503, "cleanup_required"],
])("keeps %s recovery errors pending without replay", async (status, code) => {
  apiRequest
    .mockReset()
    .mockImplementation((path) =>
      Promise.resolve(
        path.includes("?")
          ? { items: [pending], limit: 50, offset: 0, total: 1 }
          : pending,
      ),
    );
  apiRequestWithResponse
    .mockReset()
    .mockRejectedValue(
      Object.assign(new Error("Not confirmed"), { status, code }),
    );
  mount();
  const user = userEvent.setup();
  await user.click(screen.getByText("Find recent attempts"));
  await user.click(
    await screen.findByRole("button", { name: /original · pending/ }),
  );
  await user.click(
    await screen.findByRole("button", { name: "Recover this attempt" }),
  );
  await screen.findByText("Recovery not confirmed");
  if (status === 401)
    expect(
      screen.getByRole("link", { name: "Reauthenticate" }),
    ).toHaveAttribute("href", "/login?reauth=1");
  if ([401, 404, 409].includes(status))
    expect(
      screen.getByRole("button", { name: "Recover this attempt" }),
    ).toBeDisabled();
  if (status === 404)
    expect(screen.getByRole("alert")).toHaveTextContent(
      "This upload attempt is unavailable.",
    );
  if (status === 503)
    expect(
      screen.getByText(/This attempt remains pending/),
    ).toBeInTheDocument();
  await waitFor(() => expect(apiRequestWithResponse).toHaveBeenCalledTimes(1));
  expect(
    screen.queryByRole("link", { name: "Open original workspace" }),
  ).not.toBeInTheDocument();
});

it("paginates discovery without fetching unselected details", async () => {
  apiRequest.mockReset().mockImplementation((path) =>
    Promise.resolve({
      items: path.includes("offset=0") ? [pending] : [],
      limit: 50,
      offset: path.includes("offset=0") ? 0 : 50,
      total: 51,
    }),
  );
  apiRequestWithResponse.mockReset();
  mount();
  const user = userEvent.setup();
  await user.click(screen.getByText("Find recent attempts"));
  await screen.findByRole("button", { name: /original · pending/ });
  await user.click(screen.getByRole("button", { name: "Next attempts" }));
  expect(
    await screen.findByText("No recent attempts on this page."),
  ).toBeInTheDocument();
  expect(apiRequest.mock.calls.map(([path]) => path)).toEqual([
    "/upload-attempts?limit=50&offset=0",
    "/upload-attempts?limit=50&offset=50",
  ]);
  expect(apiRequestWithResponse).not.toHaveBeenCalled();
});
it("displays cleaned recovery without a success link or another mutation", async () => {
  apiRequest.mockReset().mockResolvedValue(pending);
  apiRequestWithResponse.mockReset().mockResolvedValue({
    status: 200,
    data: { ...pending, status: "cleaned" },
  });
  mount({ knownAttemptId: "original" });
  await userEvent.click(
    await screen.findByRole("button", { name: "Recover this attempt" }),
  );
  expect(
    await screen.findByText(/No document was imported/),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("link", { name: "Open original workspace" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Recover this attempt" }),
  ).not.toBeInTheDocument();
  expect(apiRequestWithResponse).toHaveBeenCalledTimes(1);
});
it("keeps recovery functional during Strict Mode remounts and prevents duplicate posts", async () => {
  let finish;
  apiRequest.mockReset().mockResolvedValue(pending);
  apiRequestWithResponse.mockReset().mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  render(
    <StrictMode>
      <Harness knownAttemptId="original" />
    </StrictMode>,
  );
  await userEvent.dblClick(
    await screen.findByRole("button", { name: "Recover this attempt" }),
  );
  expect(apiRequestWithResponse).toHaveBeenCalledTimes(1);
  await act(async () =>
    finish({ status: 200, data: { ...pending, status: "cleaned" } }),
  );
  expect(
    await screen.findByText(/No document was imported/),
  ).toBeInTheDocument();
});
it("clears selected attempts on account change and ignores the old recovery reply", async () => {
  let finish;
  apiRequest
    .mockReset()
    .mockImplementation((path) =>
      Promise.resolve(
        path.includes("?")
          ? { items: [pending], limit: 50, offset: 0, total: 1 }
          : pending,
      ),
    );
  apiRequestWithResponse.mockReset().mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const view = mount();
  const user = userEvent.setup();
  await user.click(screen.getByText("Find recent attempts"));
  await user.click(
    await screen.findByRole("button", { name: /original · pending/ }),
  );
  await user.click(
    await screen.findByRole("button", { name: "Recover this attempt" }),
  );
  const signal = apiRequestWithResponse.mock.calls[0][1].signal;
  apiRequest.mockClear();
  view.rerender(<Harness id="a" />);
  expect(signal.aborted).toBe(false);
  expect(screen.getByText("Attempt original")).toBeInTheDocument();
  expect(apiRequestWithResponse).toHaveBeenCalledTimes(1);
  view.rerender(<Harness id="b" />);
  expect(signal.aborted).toBe(true);
  expect(screen.queryByText("Attempt original")).not.toBeInTheDocument();
  expect(apiRequest).not.toHaveBeenCalled();
  await act(async () =>
    finish({
      status: 200,
      data: {
        ...pending,
        status: "completed",
        receipt: {
          workspace_id: "old-w",
          document_id: "old-d",
          status: "parsed",
        },
      },
    }),
  );
  expect(
    screen.queryByRole("link", { name: "Open original workspace" }),
  ).not.toBeInTheDocument();
});
it.each(["completed", "needs_review"])(
  "never offers recovery for a %s attempt",
  async (status) => {
    const attempt =
      status === "completed"
        ? {
            ...pending,
            status,
            receipt: { workspace_id: "w", document_id: "d", status: "parsed" },
          }
        : { ...pending, status };
    apiRequest.mockReset().mockResolvedValue(attempt);
    apiRequestWithResponse.mockReset();
    mount({ knownAttemptId: "original" });
    await screen.findByText(`Status: ${status}`);
    expect(
      screen.queryByRole("button", { name: "Recover this attempt" }),
    ).not.toBeInTheDocument();
    expect(apiRequestWithResponse).not.toHaveBeenCalled();
  },
);
it("rejects malformed or mismatched receipts and nonterminal recovery responses", async () => {
  expect(() =>
    validateAttempt({
      ...pending,
      status: "completed",
      receipt: { workspace_id: {}, document_id: "d", status: "parsed" },
    }),
  ).toThrow();
  expect(() =>
    validateAttempt({
      ...pending,
      workspace_id: "original-w",
      status: "completed",
      receipt: {
        workspace_id: "different",
        document_id: "d",
        status: "parsed",
      },
    }),
  ).toThrow();
  apiRequestWithResponse
    .mockReset()
    .mockResolvedValue({ status: 200, data: pending });
  await expect(recoverAttempt("original")).rejects.toThrow(
    "completion could not be verified",
  );
  apiRequestWithResponse.mockResolvedValue({
    status: 200,
    data: { ...pending, attempt_id: "other", status: "cleaned" },
  });
  await expect(recoverAttempt("original")).rejects.toThrow(
    "identity could not be verified",
  );
  apiRequest.mockReset().mockResolvedValue({ ...pending, attempt_id: "other" });
  await expect(readAttempt("original")).rejects.toThrow(
    "identity could not be verified",
  );
  apiRequest.mockClear();
  await expect(listAttempts(-1)).rejects.toThrow("Invalid attempt page offset");
  expect(apiRequest).not.toHaveBeenCalled();
});

it("rejects a recovery receipt that changes the original workspace or document IDs", async () => {
  apiRequestWithResponse.mockReset().mockResolvedValue({
    status: 200,
    data: {
      ...pending,
      status: "completed",
      receipt: {
        workspace_id: "different-w",
        document_id: "d",
        status: "parsed",
      },
    },
  });
  await expect(
    recoverAttempt("original", undefined, {
      ...pending,
      workspace_id: "original-w",
      document_id: "d",
    }),
  ).rejects.toThrow("does not match the original document");
  expect(apiRequestWithResponse).toHaveBeenCalledTimes(1);
});
