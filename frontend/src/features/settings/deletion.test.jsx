import { StrictMode } from "react";
import { it, expect, vi } from "vitest";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { AuthContext } from "../../context/authContextDefinition.js";
import { FinancialProvider } from "../../state/FinancialProvider.jsx";
import { useFinancialData } from "../../state/index.js";
import { apiRequestWithResponse } from "../../services/api.js";
import {
  clearDeletion,
  deletionStorageKey,
  loadDeletion,
  saveDeletion,
  validOperationId,
} from "./deletionStorage.js";
import DeletionPanel from "./DeletionPanel.jsx";
vi.mock("../../services/api.js", () => ({ apiRequestWithResponse: vi.fn() }));
function Probe() {
  const state = useFinancialData();
  return (
    <>
      <p data-testid="barrier">{state.deletionPending ? "Blocked" : "Open"}</p>
      <p data-testid="epoch">{state.financialEpoch}</p>
      <DeletionPanel />
    </>
  );
}
function Harness({ id = "a" }) {
  return (
    <MemoryRouter>
      <AuthContext.Provider value={{ user: { id }, status: "authenticated" }}>
        <FinancialProvider>
          <Probe />
        </FinancialProvider>
      </AuthContext.Provider>
    </MemoryRouter>
  );
}
function mount(id = "a") {
  return render(<Harness id={id} />);
}
it("validates, scopes, and clears only persisted deletion operation IDs", () => {
  const key = "00000000-0000-4000-8000-000000000007";
  expect(validOperationId(key)).toBe(true);
  expect(validOperationId("not-an-id")).toBe(false);
  expect(loadDeletion(null)).toBeNull();
  expect(() =>
    saveDeletion({ accountId: "a", key: "bad", phase: "pending" }),
  ).toThrow("identity could not be preserved");
  expect(() => saveDeletion({ accountId: "a", key, phase: "unknown" })).toThrow(
    "identity could not be preserved",
  );
  expect(() => loadDeletion("a")).not.toThrow();
  localStorage.setItem(
    deletionStorageKey("a"),
    JSON.stringify({ accountId: "other", key, phase: "pending" }),
  );
  expect(loadDeletion("a")).toMatchObject({
    accountId: "a",
    key: null,
    phase: "storage_unavailable",
  });
  saveDeletion({ accountId: "a", key, phase: "pending" });
  expect(loadDeletion("a")).toEqual({ accountId: "a", key, phase: "pending" });
  clearDeletion("a");
  expect(localStorage.getItem(deletionStorageKey("a"))).toBeNull();
});
async function confirmNew() {
  const user = userEvent.setup();
  await user.click(
    screen.getByRole("button", {
      name: /^(Delete all financial data|Review deletion of new data)$/,
    }),
  );
  await user.click(screen.getByRole("button", { name: "Confirm deletion" }));
}
it("requires cancellable confirmation before generating a key or sending DELETE", async () => {
  apiRequestWithResponse.mockReset();
  mount();
  await userEvent.click(screen.getByText("Delete all financial data"));
  expect(apiRequestWithResponse).not.toHaveBeenCalled();
  expect(localStorage.length).toBe(0);
  await userEvent.click(screen.getByText("Cancel"));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});
it("keeps timeout pending and reuses the key until confirmed 200 deleted", async () => {
  apiRequestWithResponse
    .mockReset()
    .mockRejectedValueOnce(new TypeError("Network lost"))
    .mockResolvedValue({ status: 200, data: { status: "deleted" } });
  mount();
  await confirmNew();
  await screen.findByText("Deletion not confirmed");
  const firstKey =
    apiRequestWithResponse.mock.calls[0][1].headers["Idempotency-Key"];
  expect(loadDeletion("a").key).toBe(firstKey);
  expect(screen.getByTestId("barrier")).toHaveTextContent("Blocked");
  await userEvent.click(screen.getByText("Resume deletion"));
  await screen.findByText(
    "Financial data deleted. Your account and preferences remain.",
  );
  expect(
    apiRequestWithResponse.mock.calls[1][1].headers["Idempotency-Key"],
  ).toBe(firstKey);
  expect(apiRequestWithResponse.mock.calls[1][1].body).toBeUndefined();
  expect(localStorage.getItem(deletionStorageKey("a"))).toBeNull();
  expect(screen.getByTestId("barrier")).toHaveTextContent("Open");
});
it("resumes with the supplied operation ID after pending 503", async () => {
  const operationId = "00000000-0000-4000-8000-000000000007";
  apiRequestWithResponse
    .mockReset()
    .mockRejectedValueOnce(
      Object.assign(new Error("Pending"), {
        status: 503,
        code: "data_deletion_pending",
        operationId,
      }),
    )
    .mockResolvedValue({ status: 200, data: { status: "deleted" } });
  mount();
  await confirmNew();
  await screen.findByText("Deletion not confirmed");
  await userEvent.click(screen.getByText("Resume deletion"));
  await waitFor(() => expect(apiRequestWithResponse).toHaveBeenCalledTimes(2));
  expect(
    apiRequestWithResponse.mock.calls[1][1].headers["Idempotency-Key"],
  ).toBe(operationId);
});
it("requires a fresh confirmation/key for outdated requests, never keyless fallback", async () => {
  apiRequestWithResponse
    .mockReset()
    .mockRejectedValueOnce(
      Object.assign(new Error("New data exists"), {
        status: 409,
        code: "deletion_request_outdated",
      }),
    )
    .mockResolvedValue({ status: 200, data: { status: "deleted" } });
  mount();
  await confirmNew();
  await screen.findByText("Previous deletion key is outdated");
  const oldKey =
    apiRequestWithResponse.mock.calls[0][1].headers["Idempotency-Key"];
  expect(screen.queryByText("Resume deletion")).not.toBeInTheDocument();
  expect(apiRequestWithResponse).toHaveBeenCalledTimes(1);
  await confirmNew();
  await waitFor(() => expect(apiRequestWithResponse).toHaveBeenCalledTimes(2));
  expect(
    apiRequestWithResponse.mock.calls[1][1].headers["Idempotency-Key"],
  ).not.toBe(oldKey);
});
it("only omits a conflicting key after explicit server-resume confirmation", async () => {
  apiRequestWithResponse
    .mockReset()
    .mockRejectedValueOnce(
      Object.assign(new Error("Other active operation"), {
        status: 409,
        code: "data_deletion_in_progress",
      }),
    )
    .mockResolvedValue({ status: 200, data: { status: "deleted" } });
  mount();
  await confirmNew();
  await screen.findByText("Deletion not confirmed");
  expect(apiRequestWithResponse).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByText("Review server deletion resume"));
  expect(apiRequestWithResponse).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByText("Confirm deletion"));
  await waitFor(() => expect(apiRequestWithResponse).toHaveBeenCalledTimes(2));
  expect(apiRequestWithResponse.mock.calls[1][1].headers).toBeUndefined();
});
it.each([
  [401, "unauthorized"],
  [503, "settings_unavailable"],
  [409, "data_deletion_conflict"],
])(
  "preserves %s failures and never automatically retries",
  async (status, code) => {
    apiRequestWithResponse
      .mockReset()
      .mockRejectedValue(
        Object.assign(new Error("Not complete"), { status, code }),
      );
    mount();
    await confirmNew();
    await screen.findByText("Deletion not confirmed");
    expect(screen.getByTestId("barrier")).toHaveTextContent("Blocked");
    expect(loadDeletion("a").phase).toBe("pending");
    expect(apiRequestWithResponse).toHaveBeenCalledTimes(1);
  },
);
it("restores only matching account operation identity without automatically resuming", () => {
  const key = "00000000-0000-4000-8000-000000000009";
  localStorage.setItem(
    deletionStorageKey("a"),
    JSON.stringify({ accountId: "a", key, phase: "pending" }),
  );
  apiRequestWithResponse.mockReset();
  const view = mount("b");
  expect(screen.getByTestId("barrier")).toHaveTextContent("Open");
  view.unmount();
  mount("a");
  expect(screen.getByTestId("barrier")).toHaveTextContent("Blocked");
  expect(apiRequestWithResponse).not.toHaveBeenCalled();
  expect(loadDeletion("a")).toEqual({ accountId: "a", key, phase: "pending" });
});
it.each([
  [202, { status: "deleted" }],
  [200, { status: "pending" }],
])(
  "does not settle on HTTP %s with an unconfirmed response",
  async (status, data) => {
    apiRequestWithResponse.mockReset().mockResolvedValue({ status, data });
    mount();
    await confirmNew();
    await screen.findByText("Deletion not confirmed");
    expect(screen.getByTestId("barrier")).toHaveTextContent("Blocked");
  },
);

it("confirms deletion under Strict Mode without losing the response guard", async () => {
  apiRequestWithResponse
    .mockReset()
    .mockResolvedValue({ status: 200, data: { status: "deleted" } });
  render(
    <StrictMode>
      <Harness />
    </StrictMode>,
  );
  await confirmNew();
  expect(
    await screen.findByText(
      "Financial data deleted. Your account and preferences remain.",
    ),
  ).toBeInTheDocument();
  expect(screen.getByTestId("barrier")).toHaveTextContent("Open");
});
it("does not send deletion if the operation key cannot be persisted", async () => {
  apiRequestWithResponse.mockReset();
  mount();
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("Storage denied");
  });
  await confirmNew();
  expect(
    await screen.findByText(/operation key could not be saved/),
  ).toBeInTheDocument();
  expect(apiRequestWithResponse).not.toHaveBeenCalled();
});
it("keeps a corrupt saved operation behind the barrier without starting a new one", () => {
  localStorage.setItem(deletionStorageKey("a"), "corrupt");
  apiRequestWithResponse.mockReset();
  mount();
  expect(screen.getByTestId("barrier")).toHaveTextContent("Blocked");
  expect(screen.getByText("Deletion state cannot be read")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Delete all financial data" }),
  ).not.toBeInTheDocument();
  expect(apiRequestWithResponse).not.toHaveBeenCalled();
});
it("retains a server-supplied operation ID in memory if storage fails while updating it", async () => {
  const operationId = "00000000-0000-4000-8000-000000000017";
  const originalSet = Storage.prototype.setItem;
  apiRequestWithResponse
    .mockReset()
    .mockRejectedValueOnce(
      Object.assign(new Error("Pending"), {
        status: 503,
        code: "data_deletion_pending",
        operationId,
      }),
    )
    .mockResolvedValue({ status: 200, data: { status: "deleted" } });
  mount();
  const setter = vi
    .spyOn(Storage.prototype, "setItem")
    .mockImplementationOnce(function (...args) {
      return originalSet.apply(this, args);
    })
    .mockImplementation(() => {
      throw new Error("Storage full");
    });
  await confirmNew();
  expect(
    await screen.findByText(`Operation ID: ${operationId}`),
  ).toBeInTheDocument();
  setter.mockRestore();
  await userEvent.click(screen.getByText("Resume deletion"));
  await screen.findByText(
    "Financial data deleted. Your account and preferences remain.",
  );
  expect(
    apiRequestWithResponse.mock.calls[1][1].headers["Idempotency-Key"],
  ).toBe(operationId);
});
it("does not settle an aborted browser request even if transport returns a late success", async () => {
  let finish;
  apiRequestWithResponse.mockReset().mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  mount();
  await confirmNew();
  await userEvent.click(screen.getByText("Stop waiting"));
  expect(apiRequestWithResponse.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async () => finish({ status: 200, data: { status: "deleted" } }));
  expect(screen.getByTestId("barrier")).toHaveTextContent("Blocked");
  expect(loadDeletion("a").phase).toBe("pending");
  expect(
    screen.queryByText(
      "Financial data deleted. Your account and preferences remain.",
    ),
  ).not.toBeInTheDocument();
});
it("honors cross-tab operation updates and ignores success for an older operation", async () => {
  let finish;
  apiRequestWithResponse.mockReset().mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  mount();
  await confirmNew();
  const newKey = "00000000-0000-4000-8000-000000000018";
  localStorage.setItem(deletionStorageKey("a"), newKey);
  act(() =>
    window.dispatchEvent(
      new StorageEvent("storage", { key: deletionStorageKey("a") }),
    ),
  );
  expect(screen.getByText(`Operation ID: ${newKey}`)).toBeInTheDocument();
  await act(async () => finish({ status: 200, data: { status: "deleted" } }));
  expect(screen.getByTestId("barrier")).toHaveTextContent("Blocked");
  expect(loadDeletion("a").key).toBe(newKey);
  expect(apiRequestWithResponse).toHaveBeenCalledTimes(1);
});
it("ignores late deletion results after an account change", async () => {
  let finish;
  apiRequestWithResponse.mockReset().mockImplementation(
    () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  );
  const view = mount();
  await confirmNew();
  view.rerender(<Harness id="b" />);
  expect(apiRequestWithResponse.mock.calls[0][1].signal.aborted).toBe(true);
  await act(async () => finish({ status: 200, data: { status: "deleted" } }));
  expect(screen.getByTestId("barrier")).toHaveTextContent("Open");
  expect(loadDeletion("a").phase).toBe("pending");
  expect(loadDeletion("b")).toBeNull();
  expect(
    screen.queryByText(
      "Financial data deleted. Your account and preferences remain.",
    ),
  ).not.toBeInTheDocument();
});

it("ignores an older stopped failure after a deliberate resume has settled", async () => {
  let rejectOld;
  apiRequestWithResponse
    .mockReset()
    .mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectOld = reject;
        }),
    )
    .mockResolvedValue({ status: 200, data: { status: "deleted" } });
  mount();
  await confirmNew();
  await userEvent.click(screen.getByText("Stop waiting"));
  await userEvent.click(screen.getByText("Resume deletion"));
  await screen.findByText(
    "Financial data deleted. Your account and preferences remain.",
  );
  await act(async () => rejectOld(new TypeError("Old request failed late")));
  expect(screen.getByTestId("barrier")).toHaveTextContent("Open");
  expect(loadDeletion("a")).toBeNull();
  expect(screen.queryByText("Old request failed late")).not.toBeInTheDocument();
});
