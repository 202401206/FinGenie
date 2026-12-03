import { useCallback, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAppAuth } from "../app/authAdapter.js";
import { useFinancialData, useWorkspace } from "./contexts.js";
import { WorkspaceExperienceContext } from "./WorkspaceExperienceContext.js";
import { useOwnedRead } from "./useOwnedRead.js";
import { apiRequest } from "../services/api.js";
import { validatePage } from "../features/documents/documentService.js";
import { adaptTransactionList } from "../utils/transactionAdapter.js";
import { useFinancialSummary } from "../features/summary/useFinancialSummary.js";
import { useAssistantConversation } from "../features/assistant/useAssistantConversation.js";

function Experience({ children, seen }) {
  const auth = useAppAuth();
  const owned = useWorkspace();
  const financial = useFinancialData();
  const location = useLocation();
  const navigate = useNavigate();
  const [offset, setOffset] = useState(0);
  const workspaceId = owned.workspaceId;
  const verified =
    owned.status === "ready" && owned.workspace?.id === workspaceId;
  const document = verified
    ? (owned.documents.find((d) => d.status === "parsed") ??
      owned.documents[0] ??
      null)
    : null;
  const metadata = document
    ? { ...document, document_type: owned.workspace.document_type }
    : null;
  const ready = Boolean(
    verified && document?.status === "parsed" && !financial.deletionPending,
  );
  const bank = ready && owned.workspace.document_type === "bank_statement";
  const load = useCallback(
    async (signal) =>
      validatePage(
        await apiRequest(
          `/workspaces/${encodeURIComponent(workspaceId)}/transactions?limit=50&offset=${offset}`,
          { signal },
        ),
      ),
    [workspaceId, offset],
  );
  const page = useOwnedRead(
    `${auth.user?.id}:${workspaceId}:${document?.id}:${financial.financialEpoch}:${offset}`,
    load,
    bank,
  );
  const summary = useFinancialSummary({
    userId: auth.user?.id,
    workspaceId,
    documentId: document?.id,
    ready,
    token: auth.session?.access_token,
    visible: /\/(dashboard|summary)$/.test(location.pathname),
  });
  const conversation = useAssistantConversation(
    auth.user?.id,
    workspaceId,
    ready ? document.id : null,
  );
  function onNavigate(view) {
    const publicPages = {
      home: "/documents",
      upload: "/upload",
      documents: "/documents",
      settings: "/settings",
    };
    const ownedPages = {
      dashboard: "dashboard",
      summary: "summary",
      assistant: "chat",
      chat: "chat",
      transactions: "transactions",
    };
    navigate(
      publicPages[view] ??
        (workspaceId && ownedPages[view]
          ? `/workspaces/${encodeURIComponent(workspaceId)}/${ownedPages[view]}`
          : "/documents"),
    );
  }
  const summaryProps = {
    workspaceId,
    documentMetadata: metadata,
    workspaceLoading: owned.status === "loading",
    workspaceError: owned.error?.message ?? null,
    deletionPending: financial.deletionPending,
    onNavigate,
    onRetryWorkspace: owned.refreshWorkspace,
    summary,
  };
  const value = {
    chartMotion: { seen, key: workspaceId },
    auth,
    owned,
    financial,
    metadata,
    ready,
    conversation,
    summaryProps,
    transactions:
      bank && page.data ? adaptTransactionList(page.data.items, metadata) : [],
    transactionLoading: bank && page.status === "loading",
    transactionError: bank ? page.error : null,
    total: bank ? (page.data?.total ?? 0) : 0,
    offset,
    setOffset,
    refreshTransactions: page.refresh,
    onNavigate,
    inspectEvidence(metric) {
      const reference = metric?.source_refs?.[0];
      const query = new URLSearchParams();
      if (reference?.document_id)
        query.set("documentId", reference.document_id);
      if (reference?.source_rows?.[0])
        query.set("sourceRow", reference.source_rows[0]);
      navigate(
        `/workspaces/${encodeURIComponent(workspaceId)}/dashboard?${query}`,
      );
    },
  };
  return (
    <WorkspaceExperienceContext.Provider value={value}>
      {children}
    </WorkspaceExperienceContext.Provider>
  );
}

/** Keep answers across route changes, but never across an owner, workspace or financial reset. */
export function WorkspaceExperienceProvider({ children }) {
  const [seen] = useState(() => new Set());
  const auth = useAppAuth();
  const { workspaceId } = useWorkspace();
  const { financialEpoch } = useFinancialData();
  return (
    <Experience
      seen={seen}
      key={`${auth.user?.id}:${workspaceId}:${financialEpoch}`}
    >
      {children}
    </Experience>
  );
}
