import { ApiError, apiRequest } from "../../services/api.js";

export const MESSAGE_LIMIT = 2000;
export const CHAT_DISCLAIMER = "This is not financial advice.";

export function messageLength(message) {
  // Match Python's Unicode code-point count, including for emoji.
  return Array.from(message).length;
}

export function isValidQuestion(message) {
  return Boolean(message.trim()) && messageLength(message) <= MESSAGE_LIMIT;
}

const isStrings = (value) =>
  Array.isArray(value) && value.every((item) => typeof item === "string");

function isSourceRef(ref) {
  return (
    typeof ref?.document_id === "string" &&
    (ref.sheet_name === null || typeof ref.sheet_name === "string") &&
    Array.isArray(ref.source_rows) &&
    ref.source_rows.every(Number.isSafeInteger) &&
    isStrings(ref.field_paths)
  );
}

export async function requestAssistantReply({
  workspaceId,
  token,
  message,
  signal,
}) {
  if (!token) throw new ApiError(401, "unauthorized");
  if (!workspaceId) throw new ApiError(404, "workspace_not_found");

  const reply = await apiRequest(
    `/workspaces/${encodeURIComponent(workspaceId)}/chat`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message }),
      signal,
    },
    token,
  );

  if (
    typeof reply?.text !== "string" ||
    !reply.text.trim() ||
    !isStrings(reply.calculation_ids) ||
    !Array.isArray(reply.source_refs) ||
    !reply.source_refs.every(isSourceRef) ||
    typeof reply.disclaimer !== "string"
  ) {
    throw new ApiError(502, "invalid_chat_response");
  }

  return reply;
}

export function retryDeadline(value, now) {
  if (typeof value !== "string" || !value.trim()) return null;
  const header = value.trim();
  if (/^\d+$/.test(header)) {
    const deadline = now + Number(header) * 1000;
    return Number.isSafeInteger(deadline) ? deadline : null;
  }
  // Avoid interpreting malformed delay values as calendar dates.
  if (!/^[a-z]{3}/i.test(header)) return null;
  const date = Date.parse(header);
  return Number.isFinite(date) ? Math.max(now, date) : null;
}

export function describeChatError(error, now = Date.now()) {
  const status = error?.status;
  const code = error?.code;
  const retryAt =
    status === 429 || code === "rate_limit_unavailable"
      ? (retryDeadline(error?.retryAfter, now) ??
        (status === 429 ? now + 10_000 : 0))
      : 0;

  if (status === 401 || status === 403) {
    return {
      message:
        "Your session can no longer access the assistant. Sign out and sign back in.",
      block: "auth",
      retryAt,
    };
  }
  if (status === 404 || code === "data_deletion_in_progress") {
    return {
      message:
        "This workspace is unavailable. Choose a document from Upload / Recent Documents.",
      block: "workspace",
      retryAt,
    };
  }

  const details = {
    document_not_ready:
      "The document is still unavailable for analysis. Try again once it has finished processing.",
    analysis_not_ready:
      "This document needs complete, reliable analysis before the assistant can answer.",
    unsupported_document_type:
      "Choose a bank statement or balance sheet to use the assistant.",
    provider_unavailable:
      "The AI provider is temporarily unavailable. Try again in a moment.",
    ai_provider_error:
      "The AI provider could not complete this answer. Try again in a moment.",
    ai_validation_failed:
      "The answer failed numeric verification. Try again or ask for a single calculation.",
    database_unavailable:
      "Workspace data is temporarily unavailable. Try again in a moment.",
    auth_unavailable:
      "The sign-in service is temporarily unavailable. Try again in a moment.",
    rate_limit_unavailable:
      "The assistant cannot check its request limit right now. Try again shortly.",
    chat_unavailable:
      "The assistant could not finish the answer. Try again in a moment.",
    interrupted_chat_stream:
      "The connection closed before a verified answer arrived. Retry when you’re ready.",
    invalid_chat_response:
      "The assistant returned an unreadable response. Try again.",
  };

  let message = Object.hasOwn(details, code) ? details[code] : undefined;
  if (status === 429) message = "The assistant has reached its request limit.";
  if (status === 422) message = "Enter a question of up to 2,000 characters.";
  return {
    message:
      message ??
      "The assistant could not complete this request. Check your connection and try again.",
    retryable: status !== 422 && code !== "unsupported_document_type",
    retryAt,
  };
}
