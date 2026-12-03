import { apiRequest } from "../../services/api.js";
import { confirmedRequest } from "../../app/confirmedRequest.js";
import { validatePage } from "../documents/documentService.js";
const statuses = ["pending", "completed", "cleaned", "needs_review"];
export function validateAttempt(attempt) {
  if (
    typeof attempt?.attempt_id !== "string" ||
    !attempt.attempt_id.trim() ||
    !statuses.includes(attempt.status)
  )
    throw new Error("Upload attempt could not be verified.");
  if (
    attempt.status === "completed" &&
    (typeof attempt.receipt?.workspace_id !== "string" ||
      !attempt.receipt.workspace_id.trim() ||
      typeof attempt.receipt?.document_id !== "string" ||
      !attempt.receipt.document_id.trim() ||
      attempt.receipt.status !== "parsed")
  )
    throw new Error("Completed upload receipt is unavailable.");
  if (attempt.status !== "completed" && attempt.receipt != null)
    throw new Error("Unexpected upload receipt. Review is required.");
  if (
    attempt.receipt &&
    ((attempt.workspace_id != null &&
      attempt.workspace_id !== attempt.receipt.workspace_id) ||
      (attempt.document_id != null &&
        attempt.document_id !== attempt.receipt.document_id))
  )
    throw new Error("Upload receipt does not match the original document.");
  return attempt;
}
export async function listAttempts(offset = 0, signal) {
  if (!Number.isInteger(offset) || offset < 0)
    throw new Error("Invalid attempt page offset.");
  const page = validatePage(
    await apiRequest(`/upload-attempts?limit=50&offset=${offset}`, { signal }),
  );
  page.items.forEach(validateAttempt);
  return page;
}
export async function readAttempt(id, signal) {
  const attempt = validateAttempt(
    await apiRequest(`/upload-attempts/${encodeURIComponent(id)}`, { signal }),
  );
  if (attempt.attempt_id !== id)
    throw new Error("Upload attempt identity could not be verified.");
  return attempt;
}
export async function recoverAttempt(id, signal, originalAttempt) {
  const result = validateAttempt(
    await confirmedRequest(
      `/upload-attempts/${encodeURIComponent(id)}/recover`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "{}",
        signal,
      },
      200,
    ),
  );
  if (!["completed", "cleaned"].includes(result.status))
    throw new Error(
      "Recovery completion could not be verified. Refresh attempt details before trying again.",
    );
  if (result.attempt_id !== id)
    throw new Error("Recovery identity could not be verified.");
  if (originalAttempt) {
    validateAttempt({
      ...result,
      workspace_id: originalAttempt.workspace_id,
      document_id: originalAttempt.document_id,
    });
  }
  return result;
}
