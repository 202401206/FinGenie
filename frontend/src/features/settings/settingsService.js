import { apiRequest } from "../../services/api.js";
import { confirmedRequest } from "../../app/confirmedRequest.js";
export const CURRENCIES = [
  "INR",
  "USD",
  "EUR",
  "GBP",
  "AED",
  "AUD",
  "CAD",
  "JPY",
];
export function normalizePreferences(data) {
  if (
    !data ||
    !CURRENCIES.includes(data.default_currency) ||
    !["light", "dark"].includes(data.theme)
  )
    throw new Error("The server returned invalid preferences.");
  return { default_currency: data.default_currency, theme: data.theme };
}
export async function readPreferences(signal) {
  return normalizePreferences(await apiRequest("/me/preferences", { signal }));
}
export async function patchPreferences(patch, signal) {
  return normalizePreferences(
    await confirmedRequest(
      "/me/preferences",
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
        signal,
      },
      200,
    ),
  );
}
