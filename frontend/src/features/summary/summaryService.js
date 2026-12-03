import { apiRequest } from "../../services/api.js";
import { isValidAnalysisPayload } from "../dashboard/dashboardService.js";

export async function getReportAnalysis(workspaceId, documentId, signal, token = null) {
  const data = await apiRequest(
    `/workspaces/${encodeURIComponent(workspaceId)}/dashboard`,
    { signal },
    token,
  );
  if (
    data?.workspace_id !== workspaceId ||
    data.document_id !== documentId ||
    !isValidAnalysisPayload(data.analysis) ||
    data.analysis.workspace_id !== workspaceId ||
    data.analysis.document_type !== data.document_type
  ) {
    throw new Error("The server returned an unexpected report analysis.");
  }
  return data;
}

export async function requestSummary(workspaceId, documentId, signal) {
  const data = await apiRequest(
    `/workspaces/${encodeURIComponent(workspaceId)}/summary`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      signal,
    },
  );
  if (
    typeof data?.text !== "string" ||
    !data.text.trim() ||
    typeof data.disclaimer !== "string" ||
    !data.disclaimer.trim() ||
    !Array.isArray(data.calculation_ids) ||
    !data.calculation_ids.every((id) => typeof id === "string") ||
    !Array.isArray(data.source_refs) ||
    !data.source_refs.every(
      (ref) =>
        ref?.document_id === documentId &&
        (ref.sheet_name === null || typeof ref.sheet_name === "string") &&
        Array.isArray(ref.source_rows) &&
        ref.source_rows.every(Number.isSafeInteger) &&
        Array.isArray(ref.field_paths) &&
        ref.field_paths.every((path) => typeof path === "string"),
    )
  ) {
    throw new Error("The server returned an unexpected summary.");
  }
  return data;
}

const EMPTY = { status: "idle", report: null, error: null, generatedAt: null };

export function getSummaryBlockedReason(analysis) {
  if (!analysis) return null;
  if (!analysis.currency)
    return "Confirm the document currency before generating a summary.";
  if (analysis.reliability !== "valid")
    return "This document needs complete, reliable analysis before it can be summarized. Review the analysis notes above.";
  const required =
    analysis.document_type === "balance_sheet"
      ? ["balance_difference", "working_capital", "current_ratio"]
      : ["total_credit", "total_debit", "net_cash_flow", "closing_balance"];
  return required.every((key) =>
    analysis.metrics.some(
      (metric) =>
        metric.key === key &&
        metric.status === "available" &&
        Number.isFinite(metric.value),
    ),
  )
    ? null
    : "One or more required calculations are unavailable for this document.";
}

export function summaryErrorState(error) {
  switch (error.code) {
    case "document_not_ready":
      return {
        message:
          "This document is still being processed. Reopen it from Recent Documents to check its status.",
        retryable: false,
      };
    case "analysis_not_ready":
      return {
        message:
          "This document needs complete, reliable analysis before it can be summarized.",
        retryable: false,
      };
    case "workspace_not_found":
      return {
        message:
          "This workspace is no longer available. Choose a document from Recent Documents.",
        retryable: false,
      };
    case "invalid_workspace_data":
    case "validation_error":
      return {
        message:
          "The selected document could not be summarized. Choose a document from Recent Documents.",
        retryable: false,
      };
    case "rate_limit_exceeded":
      return {
        message: "The summary request limit was reached. Try again later.",
        retryable: true,
      };
    case "rate_limit_unavailable":
      return {
        message:
          "The summary request limit could not be checked. Try again later.",
        retryable: true,
      };
    case "ai_validation_failed":
      return {
        message:
          "The generated narrative did not pass numeric verification. You can try again.",
        retryable: true,
      };
    case "provider_unavailable":
    case "ai_provider_error":
      return {
        message:
          "The summary service is temporarily unavailable. You can try again.",
        retryable: true,
      };
    case "database_unavailable":
    case "auth_unavailable":
      return {
        message:
          "Workspace data or sign-in verification is temporarily unavailable. You can try again.",
        retryable: true,
      };
    default:
      if (error.status === 401)
        return {
          message:
            "Your session has expired. Sign out and sign back in to continue.",
          retryable: false,
        };
      if (error.status === 404)
        return {
          message:
            "This workspace is no longer available. Choose another document.",
          retryable: false,
        };
      if (error.status === 429)
        return {
          message: "The summary request limit was reached. Try again later.",
          retryable: true,
        };
      return {
        message: "The summary could not be loaded. You can try again.",
        retryable: true,
      };
  }
}

function retryDeadline(error, now) {
  if (error.status !== 429 && error.code !== "rate_limit_unavailable") return 0;
  const header = error.retryAfter?.trim();
  if (!header) return 0;
  const deadline = /^\d+$/.test(header)
    ? now + Number(header) * 1000
    : Date.parse(header);
  return Number.isFinite(deadline) && deadline > now ? deadline : 0;
}

export function createSummarySession({
  request = requestSummary,
  now = Date.now,
} = {}) {
  let snapshot = { ...EMPTY, key: null, userId: null, retryAt: 0 };
  let active = null;
  const listeners = new Set();

  function publish(next) {
    snapshot = next;
    listeners.forEach((listener) => listener());
  }

  function setContext(key, userId) {
    if (snapshot.key === key && snapshot.userId === userId) return;
    active?.abort();
    active = null;
    publish({
      ...EMPTY,
      key,
      userId,
      retryAt: userId === snapshot.userId ? snapshot.retryAt : 0,
    });
  }

  async function generate(key, workspaceId, documentId) {
    if (
      !key ||
      snapshot.key !== key ||
      active ||
      snapshot.retryAt > now() ||
      snapshot.error?.retryable === false
    )
      return;
    const controller = new AbortController();
    active = controller;
    publish({ ...snapshot, ...EMPTY, status: "loading" });
    try {
      const report = await request(workspaceId, documentId, controller.signal);
      if (active === controller) {
        publish({ ...snapshot, status: "success", report, generatedAt: now() });
      }
    } catch (error) {
      if (active !== controller) return;
      publish({
        ...snapshot,
        status: "error",
        error: summaryErrorState(error),
        retryAt: retryDeadline(error, now()),
      });
    } finally {
      if (active === controller) active = null;
    }
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    setContext,
    generate,
    expireCooldown() {
      if (snapshot.retryAt && snapshot.retryAt <= now())
        publish({ ...snapshot, retryAt: 0 });
    },
  };
}
