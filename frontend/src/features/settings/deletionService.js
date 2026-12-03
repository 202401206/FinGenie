import { confirmedRequest } from "../../app/confirmedRequest.js";
/** DELETE has no body. Omitting key is reserved for explicitly confirmed server resume. */
export async function deleteFinancialData(key, signal) {
  const options = { method: "DELETE", signal };
  if (key) options.headers = { "Idempotency-Key": key };
  const result = await confirmedRequest("/me/data", options, 200);
  if (result?.status !== "deleted")
    throw Object.assign(
      new Error("Financial deletion has not been confirmed."),
      { code: "unconfirmed_response" },
    );
  return result;
}
