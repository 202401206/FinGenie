import { ApiError, apiRequestRaw } from "../../services/api.js";
import { decodeChat, decodeSummary } from "./contracts.js";
import { invalidChat, mediaType, readChatEvents } from "./eventStream.js";

export async function requestSummaryV2(scope, signal, token) {
  if (!token) throw new ApiError(401, "unauthorized", "Sign in to continue.");
  signal?.throwIfAborted();
  const response = await apiRequestRaw(
    `/workspaces/${encodeURIComponent(scope.workspaceId)}/summary/v2`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      signal,
    },
    token,
  );
  if (mediaType(response) !== "application/json")
    throw new ApiError(
      502,
      "invalid_summary_response",
      "Expected a JSON summary.",
    );
  const raw = await response.text();
  signal?.throwIfAborted();
  try {
    return decodeSummary(raw, scope);
  } catch {
    throw new ApiError(
      502,
      "invalid_summary_response",
      "The report response could not be verified.",
    );
  }
}

export const assistantVersion =
  import.meta.env?.VITE_AI_ASSISTANT_VERSION === "1.0" ? "1.0" : "2.0";

export const chatTransport =
  import.meta.env?.VITE_AI_CHAT_TRANSPORT === "json" ? "json" : "stream";

export async function requestChatV2({
  workspaceId,
  documentId,
  token,
  message,
  history,
  signal,
  onProgress,
  transport = chatTransport,
}) {
  if (!token) throw new ApiError(401, "unauthorized");
  if (!workspaceId || !documentId)
    throw new ApiError(404, "workspace_not_found");
  signal?.throwIfAborted();
  const stream = transport === "stream";
  const response = await apiRequestRaw(
    `/workspaces/${encodeURIComponent(workspaceId)}/chat/v2${stream ? "/stream" : ""}`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: stream ? "text/event-stream" : "application/json",
      },
      body: JSON.stringify({ message, history }),
      signal,
    },
    token,
  );
  if (stream)
    return readChatEvents(response, { documentId, signal, onProgress });
  if (mediaType(response) !== "application/json") throw invalidChat();
  const body = await response.text();
  signal?.throwIfAborted();
  try {
    return decodeChat(body, { documentId });
  } catch {
    throw invalidChat();
  }
}
