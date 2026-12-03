import * as transport from "../services/api.js";
/** Owner extension: apiRequestWithResponse(path, options) -> {status, data}. Never replay. */
export function mutationTransportAvailable() {
  return typeof Reflect.get(transport, "apiRequestWithResponse") === "function";
}
export async function confirmedRequest(path, options, expectedStatus) {
  if (!mutationTransportAvailable())
    throw Object.assign(
      new Error(
        "This action is unavailable until the authenticated connection supports confirmed responses.",
      ),
      { code: "transport_unavailable" },
    );
  const response = await Reflect.get(transport, "apiRequestWithResponse")(
    path,
    options,
  );
  if (response?.status !== expectedStatus)
    throw Object.assign(
      new Error(
        "The server response could not confirm completion. Review the operation before trying again.",
      ),
      { code: "unconfirmed_response", status: response?.status },
    );
  return response.data;
}
/** Preserve safe IDs from the legacy transport's raw detail until owner normalization lands. */
export function operationError(error) {
  const detail = error?.rawDetail;
  return {
    message:
      error?.message ||
      "The connection was interrupted. Completion is unknown.",
    status: error?.status,
    code: error?.code,
    attemptId: error?.attemptId ?? detail?.attempt_id ?? null,
    operationId: error?.operationId ?? detail?.operation_id ?? null,
    retryAfterSeconds: Number.isFinite(error?.retryAfterSeconds)
      ? Math.max(0, error.retryAfterSeconds)
      : null,
  };
}
