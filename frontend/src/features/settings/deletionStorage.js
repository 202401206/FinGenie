const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const deletionStorageKey = (accountId) =>
  `fingenie:delete-financial-data:${accountId}`;
/** Only operation identity/account binding is persisted; never financial payloads. */
export function loadDeletion(accountId) {
  if (!accountId) return null;
  try {
    const raw = localStorage.getItem(deletionStorageKey(accountId));
    if (!raw) return null;
    if (uuid.test(raw)) return { accountId, key: raw, phase: "pending" };
    const value = JSON.parse(raw);
    if (
      value.accountId !== accountId ||
      !["pending", "server", "outdated"].includes(value.phase) ||
      !uuid.test(value.key)
    )
      throw new Error("Invalid operation binding");
    return { accountId, key: value.key, phase: value.phase };
  } catch {
    return { accountId, key: null, phase: "storage_unavailable" };
  }
}
export function saveDeletion(operation) {
  if (
    !operation?.accountId ||
    !validOperationId(operation.key) ||
    !["pending", "server", "outdated"].includes(operation.phase)
  )
    throw new Error(
      "Deletion identity could not be preserved. No new request was sent.",
    );
  localStorage.setItem(
    deletionStorageKey(operation.accountId),
    JSON.stringify({
      accountId: operation.accountId,
      key: operation.key,
      phase: operation.phase,
    }),
  );
}
export function clearDeletion(accountId) {
  localStorage.removeItem(deletionStorageKey(accountId));
}
export function validOperationId(id) {
  return typeof id === "string" && uuid.test(id);
}
