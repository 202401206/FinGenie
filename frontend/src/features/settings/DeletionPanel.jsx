import { useState } from "react";
import { Link } from "react-router-dom";
import { useFinancialData } from "../../state/index.js";
import { mutationTransportAvailable } from "../../app/confirmedRequest.js";
import { Dialog } from "../../components/ui/Dialog.jsx";
import { Notice } from "../../components/ui/Notice.jsx";
export default function DeletionPanel() {
  const state = useFinancialData();
  const [confirm, setConfirm] = useState(null);
  const operation = state.deletionOperation;
  return (
    <section className="panel settings-card">
      <h2>Delete financial data</h2>
      <p>
        Remove all your documents, workspaces, transactions and upload journals.
        Your sign-in account, profile and saved preferences remain. This cannot
        be undone.
      </p>
      {!mutationTransportAvailable() && (
        <p>
          Deletion is unavailable until authenticated response confirmation is
          integrated.
        </p>
      )}
      {state.deletionMessage && <p role="status">{state.deletionMessage}</p>}
      {(!operation || operation.phase === "outdated") && (
        <button
          type="button"
          disabled={state.deletionBusy || !mutationTransportAvailable()}
          onClick={() => setConfirm("new")}
        >
          {operation?.phase === "outdated"
            ? "Review deletion of new data"
            : "Delete all financial data"}
        </button>
      )}
      {operation?.phase === "outdated" && (
        <Notice title="Previous deletion key is outdated">
          <p>
            That operation already completed and new data exists. New data will
            only be deleted after fresh confirmation with a new key.
          </p>
        </Notice>
      )}
      {state.deletionPending && (
        <>
          <p role="status">
            Financial data is hidden and new uploads are blocked until deletion
            is confirmed.
          </p>
          {operation?.key && <p>Operation ID: {operation.key}</p>}
          {operation?.phase === "pending" && (
            <button
              type="button"
              disabled={state.deletionBusy || !mutationTransportAvailable()}
              onClick={() => state.resumeDeletion()}
            >
              Resume deletion
            </button>
          )}
          {operation?.phase === "server" && (
            <>
              <p>
                A different deletion is active on the server. Explicitly review
                its resume before continuing.
              </p>
              <button
                type="button"
                disabled={state.deletionBusy || !mutationTransportAvailable()}
                onClick={() => setConfirm("server")}
              >
                Review server deletion resume
              </button>
            </>
          )}
          {operation?.phase === "storage_unavailable" && (
            <Notice title="Deletion state cannot be read">
              <p>
                Browser storage is unavailable or the saved operation is
                invalid. Restore storage access and reload this page before
                proceeding. No new deletion will be sent.
              </p>
            </Notice>
          )}
        </>
      )}
      {state.deletionBusy && (
        <>
          <p role="status">Waiting for deletion confirmation…</p>
          <button type="button" onClick={state.stopWaiting}>
            Stop waiting
          </button>
          <p>
            Stopping this request does not cancel server deletion. The operation
            remains pending.
          </p>
        </>
      )}
      {state.deletionError && (
        <Notice
          title="Deletion not confirmed"
          error={state.deletionError.message}
        >
          {state.deletionError.status === 401 && (
            <p>
              <Link to="/login?reauth=1" state={{ returnTo: "/settings" }}>
                Reauthenticate
              </Link>{" "}
              with this same account, then explicitly resume the same operation.
            </p>
          )}
          {state.deletionError.code === "data_deletion_conflict" && (
            <p>
              The server reports a conflicting deletion state. Preserve this
              operation ID for review.
            </p>
          )}
        </Notice>
      )}
      {confirm && (
        <Dialog
          title={
            confirm === "server"
              ? "Resume server deletion?"
              : "Delete all financial data?"
          }
          onClose={() => setConfirm(null)}
        >
          <p>
            {confirm === "server"
              ? "This will send DELETE without a key so the server can discover its current operation. If it already completed, this can start deletion of current data. Continue only if you intend to remove all current financial data."
              : "Permanently remove your current financial documents and results? Your account and preferences remain."}
          </p>
          <button
            type="button"
            onClick={() => {
              setConfirm(null);
              if (confirm === "server") state.resumeDeletion(true);
              else state.beginDeletion();
            }}
          >
            Confirm deletion
          </button>
        </Dialog>
      )}
    </section>
  );
}
