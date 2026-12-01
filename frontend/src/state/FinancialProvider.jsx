import { useCallback, useEffect, useRef, useState } from "react";
import { useAppAuth } from "../app/authAdapter.js";
import {
  mutationTransportAvailable,
  operationError,
} from "../app/confirmedRequest.js";
import { FinancialContext } from "./contexts.js";
import { deleteFinancialData } from "../features/settings/deletionService.js";
import {
  loadDeletion,
  saveDeletion,
  clearDeletion,
  deletionStorageKey,
  validOperationId,
} from "../features/settings/deletionStorage.js";
/** One account-scoped deletion owner. Every resume is explicit and never automatic. */
function AccountFinancialProvider({ children }) {
  const { user, status: authStatus } = useAppAuth();
  const id = user?.id ?? null;
  const [financialEpoch, setEpoch] = useState(0);
  const [operation, setOperation] = useState(() => loadDeletion(id));
  const [deletionError, setError] = useState(null);
  const [deletionBusy, setBusy] = useState(false);
  const [deletionMessage, setMessage] = useState("");
  const current = useRef(id);
  current.current = id;
  const operationRef = useRef(operation);
  operationRef.current = operation;
  const lock = useRef(false);
  const controller = useRef(null);
  const generation = useRef(0);
  const invalidateFinancialData = useCallback(
    () => setEpoch((epoch) => epoch + 1),
    [],
  );
  useEffect(() => {
    current.current = id;
    return () => {
      current.current = null;
      generation.current += 1;
      controller.current?.abort();
    };
  }, [id]);
  useEffect(() => {
    const sync = (event) => {
      if (event.key === deletionStorageKey(id) || event.key === null) {
        generation.current += 1;
        controller.current?.abort();
        lock.current = false;
        setBusy(false);
        const restored = loadDeletion(id);
        operationRef.current = restored;
        setOperation(restored);
        setError(null);
        invalidateFinancialData();
        setMessage("");
      }
    };
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, [id, invalidateFinancialData]);
  const publish = (next) => {
    saveDeletion(next);
    operationRef.current = next;
    setOperation(next);
  };
  const perform = async (candidate) => {
    if (
      lock.current ||
      !id ||
      authStatus !== "authenticated" ||
      candidate.accountId !== id
    )
      return;
    if (!mutationTransportAvailable()) {
      setError({
        message:
          "Deletion is unavailable until authenticated response confirmation is integrated.",
        code: "transport_unavailable",
      });
      return;
    }
    lock.current = true;
    setBusy(true);
    setError(null);
    setMessage("");
    controller.current = new AbortController();
    const stamp = id;
    const requestGeneration = ++generation.current;
    const signal = controller.current.signal;
    try {
      await deleteFinancialData(
        candidate.phase === "server" ? null : candidate.key,
        controller.current.signal,
      );
      if (current.current !== stamp || generation.current !== requestGeneration)
        return;
      if (signal.aborted)
        throw new DOMException(
          "Stopped waiting. Deletion remains unconfirmed.",
          "AbortError",
        );
      clearDeletion(id);
      operationRef.current = null;
      setOperation(null);
      invalidateFinancialData();
      setMessage(
        "Financial data deleted. Your account and preferences remain.",
      );
    } catch (problem) {
      if (current.current !== stamp || generation.current !== requestGeneration)
        return;
      const error = operationError(problem);
      let next = candidate;
      if (
        error.code === "data_deletion_pending" &&
        validOperationId(error.operationId)
      )
        next = { ...candidate, key: error.operationId, phase: "pending" };
      else if (error.code === "data_deletion_in_progress")
        next = { ...candidate, phase: "server" };
      else if (error.code === "deletion_request_outdated")
        next = { ...candidate, phase: "outdated" };
      try {
        publish(next);
      } catch {
        operationRef.current = next;
        setOperation(next);
        error.message +=
          " The operation identity could not be updated in browser storage. Keep this tab open and resume the same request after storage is available.";
      }
      setError(error);
    } finally {
      if (
        current.current === stamp &&
        generation.current === requestGeneration
      ) {
        lock.current = false;
        setBusy(false);
      }
    }
  };
  const beginDeletion = async () => {
    if (lock.current || !id || authStatus !== "authenticated") return;
    if (operationRef.current && operationRef.current.phase !== "outdated")
      return;
    if (!mutationTransportAvailable()) {
      setError({
        message: "Deletion connection unavailable. No request sent.",
      });
      return;
    }
    let candidate;
    try {
      candidate = { accountId: id, key: crypto.randomUUID(), phase: "pending" };
      publish(candidate);
    } catch {
      setError({
        message:
          "Deletion cannot start because its operation key could not be saved. No request sent.",
      });
      return;
    }
    invalidateFinancialData();
    await perform(candidate);
  };
  const resumeDeletion = async (confirmServerResume = false) => {
    const candidate = operationRef.current;
    if (
      !candidate ||
      !["pending", "server"].includes(candidate.phase) ||
      (candidate.phase === "server" && !confirmServerResume)
    )
      return;
    invalidateFinancialData();
    await perform(candidate);
  };
  const deletionPending = Boolean(operation && operation.phase !== "outdated");
  return (
    <FinancialContext.Provider
      value={{
        financialEpoch,
        deletionPending,
        invalidateFinancialData,
        deletionOperation: operation,
        deletionError,
        deletionBusy,
        deletionMessage,
        beginDeletion,
        resumeDeletion,
        stopWaiting: () => {
          generation.current += 1;
          controller.current?.abort();
          lock.current = false;
          setBusy(false);
          setError({
            message:
              "Stopped waiting. Deletion may still be running. Resume explicitly with the same operation ID.",
          });
        },
      }}
    >
      {children}
    </FinancialContext.Provider>
  );
}

/** Account changes discard request state and restore only the new account's key. */
export function FinancialProvider({ children }) {
  const { user } = useAppAuth();
  return (
    <AccountFinancialProvider key={user?.id ?? "signed-out"}>
      {children}
    </AccountFinancialProvider>
  );
}
