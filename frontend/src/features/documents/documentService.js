import { apiRequest } from "../../services/api.js";

/** Validate server pagination; preserve ordering and unknown optional metadata. */
export function validatePage(page) {
  if (
    !page ||
    !Array.isArray(page.items) ||
    !Number.isInteger(page.limit) ||
    page.limit < 1 ||
    page.limit > 100 ||
    !Number.isInteger(page.offset) ||
    page.offset < 0 ||
    !Number.isInteger(page.total) ||
    page.total < 0
  )
    throw new Error("The server returned an invalid page.");
  return page;
}

export async function listWorkspaces(offset = 0, signal) {
  if (!Number.isInteger(offset) || offset < 0)
    throw new Error("Invalid page offset.");
  return validatePage(
    await apiRequest(`/workspaces?limit=50&offset=${offset}`, { signal }),
  );
}

export async function readWorkspace(id, signal) {
  const result = await apiRequest(`/workspaces/${encodeURIComponent(id)}`, {
    signal,
  });
  if (result?.workspace?.id !== id || !Array.isArray(result.documents))
    throw new Error("Workspace details could not be verified.");
  return result;
}
