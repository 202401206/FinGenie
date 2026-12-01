import { useCallback, useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useAppAuth } from "../../app/authAdapter.js";
import {
  mutationTransportAvailable,
  operationError,
} from "../../app/confirmedRequest.js";
import { useFinancialData, useWorkspace } from "../../state/index.js";
import { useOwnedRead } from "../../state/useOwnedRead.js";
import { Notice } from "../../components/ui/Notice.jsx";
import {
  listAttempts,
  readAttempt,
  recoverAttempt,
} from "./recoveryService.js";
function RecoveryPanelContent({ knownAttemptId }) {
  const { user, status: authStatus } = useAppAuth();
  const { financialEpoch, deletionPending } = useFinancialData();
  const { refreshWorkspaces } = useWorkspace();
  const [opened, setOpened] = useState(false);
  const [offset, setOffset] = useState(0);
  const [selected, setSelected] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const controller = useRef(null);
  const id = selected ?? knownAttemptId ?? null;
  const scope = `${user?.id}:${financialEpoch}:${id}:${deletionPending}:${authStatus}`;
  const current = useRef(scope);
  current.current = scope;
  useEffect(() => {
    current.current = scope;
    return () => {
      current.current = null;
      controller.current?.abort();
    };
  }, [scope]);
  const allowed =
    authStatus === "authenticated" && Boolean(user?.id) && !deletionPending;
  const loadList = useCallback(
    (signal) => listAttempts(offset, signal),
    [offset],
  );
  const loadDetail = useCallback((signal) => readAttempt(id, signal), [id]);
  const list = useOwnedRead(
    `${user?.id}:${financialEpoch}:attempts:${offset}`,
    loadList,
    allowed && opened,
  );
  const detail = useOwnedRead(scope, loadDetail, allowed && Boolean(id));
  const attempt = allowed
    ? result?.scope === scope
      ? result.data
      : detail.data
    : null;
  const currentError = error ?? detail.error ?? list.error;
  const recover = async () => {
    if (!allowed || lock.current || !id || attempt?.status !== "pending")
      return;
    lock.current = true;
    setBusy(true);
    setError(null);
    controller.current = new AbortController();
    const stamp = scope;
    try {
      const data = await recoverAttempt(id, controller.current.signal, attempt);
      if (current.current !== stamp) return;
      setResult({ scope, data });
      list.refresh();
      if (data.status === "completed") refreshWorkspaces();
    } catch (problem) {
      if (current.current === stamp) setError(operationError(problem));
    } finally {
      lock.current = false;
      if (current.current === stamp) setBusy(false);
    }
  };
  if (deletionPending) return null;
  return (
    <section className="panel">
      <h2>Interrupted upload recovery</h2>
      <p>
        If an upload response was lost, discover recent attempts before
        submitting another file. Recovery is always a separate deliberate
        action.
      </p>
      <button
        type="button"
        disabled={!allowed}
        onClick={() => {
          setOpened(true);
          list.refresh();
        }}
      >
        Find recent attempts
      </button>
      {opened && list.status === "loading" && (
        <p role="status">Loading recent attempts…</p>
      )}
      {list.error && (
        <Notice
          title="Recent attempts unavailable"
          error={list.error}
          onRetry={list.refresh}
        />
      )}
      {list.data && (
        <>
          <ul>
            {list.data.items.map((item) => (
              <li key={item.attempt_id}>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setSelected(item.attempt_id);
                    setResult(null);
                    setError(null);
                  }}
                >
                  {item.attempt_id} · {item.status} · {item.created_at}
                </button>
              </li>
            ))}
          </ul>
          {!list.data.items.length && <p>No recent attempts on this page.</p>}
          <div className="actions">
            <button
              type="button"
              disabled={offset === 0 || busy}
              onClick={() => setOffset(Math.max(0, offset - 50))}
            >
              Previous attempts
            </button>
            <button
              type="button"
              disabled={offset + list.data.limit >= list.data.total || busy}
              onClick={() => setOffset(offset + list.data.limit)}
            >
              Next attempts
            </button>
          </div>
        </>
      )}
      {id && detail.status === "loading" && !attempt && (
        <p role="status">Loading attempt details…</p>
      )}
      {detail.error && (
        <Notice
          title="Attempt unavailable"
          error={
            detail.error.status === 404
              ? "This upload attempt is unavailable."
              : detail.error
          }
          onRetry={detail.refresh}
        />
      )}
      {attempt && (
        <section aria-label="Selected upload attempt">
          <h3>Attempt {attempt.attempt_id}</h3>
          <p role="status">Status: {attempt.status}</p>
          {attempt.document_type && <p>{attempt.document_type}</p>}
          {attempt.last_error_code && (
            <p>Last error: {attempt.last_error_code}</p>
          )}
          {attempt.status === "cleaned" && (
            <p>
              The original upload failed and cleanup completed. No document was
              imported.
            </p>
          )}
          {attempt.status === "needs_review" && (
            <p>This attempt needs review. Do not force retry or cleanup.</p>
          )}
          {attempt.status === "completed" && (
            <>
              <p>The original document import is confirmed.</p>
              <p>Document ID: {attempt.receipt.document_id}</p>
              <Link
                to={`/workspaces/${encodeURIComponent(attempt.receipt.workspace_id)}/dashboard?documentId=${encodeURIComponent(attempt.receipt.document_id)}`}
              >
                Open original workspace
              </Link>
            </>
          )}
          {attempt.status === "pending" && (
            <button
              type="button"
              disabled={
                busy ||
                !allowed ||
                !mutationTransportAvailable() ||
                [401, 404, 409].includes(error?.status) ||
                error?.code === "state_conflict"
              }
              onClick={recover}
            >
              {busy ? "Recovering…" : "Recover this attempt"}
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setResult(null);
              setError(null);
              detail.refresh();
            }}
          >
            Refresh attempt details
          </button>
        </section>
      )}
      {error && (
        <Notice
          title="Recovery not confirmed"
          error={
            error.status === 404
              ? "This upload attempt is unavailable."
              : error.message
          }
        >
          {error.code === "state_conflict" && (
            <p>
              This attempt needs review. No forced retry or cleanup will run.
            </p>
          )}
          {["reconciliation_required", "cleanup_required"].includes(
            error.code,
          ) && (
            <p>
              This attempt remains pending. Resume explicitly later using the
              same ID.
            </p>
          )}
        </Notice>
      )}
      {currentError?.status === 401 && (
        <p>
          <Link to="/login?reauth=1" state={{ returnTo: "/upload" }}>
            Reauthenticate
          </Link>{" "}
          with the same account, then find or refresh this attempt before
          deliberately recovering it.
        </p>
      )}
      {!mutationTransportAvailable() && (
        <p>
          Attempt discovery is available when signed in; recovery awaits the
          authenticated response-confirmation update.
        </p>
      )}
    </section>
  );
}

/** Reset all attempt selection, errors and receipts when the account/epoch changes. */
export default function RecoveryPanel(props) {
  const { user } = useAppAuth();
  const { financialEpoch } = useFinancialData();
  return (
    <RecoveryPanelContent
      key={`${user?.id ?? "signed-out"}:${financialEpoch}`}
      {...props}
    />
  );
}
