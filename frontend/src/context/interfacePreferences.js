export const INTERFACE_DEFAULTS = Object.freeze({
  followSystem: false,
  density: "comfortable",
  animations: true,
  rememberSidebar: true,
  sidebarCollapsed: null,
  landingPage: "home",
  privacy: false,
});

export const PAGES = [
  { id: "home", title: "Documents" },
  { id: "upload", title: "Upload" },
  { id: "dashboard", title: "Dashboard", document: true },
  { id: "transactions", title: "Transactions", document: true },
  { id: "summary", title: "AI Summary", document: true },
  { id: "assistant", title: "AI Assistant", document: true },
  { id: "settings", title: "Settings" },
];

export function landingPage(page, hasDocument, documentType) {
  const destination = PAGES.find(({ id }) => id === page);
  if (!destination || (destination.document && !hasDocument)) return "home";
  return page === "transactions" && documentType === "balance_sheet"
    ? "dashboard"
    : page;
}

function validField(name, value) {
  if (!Object.hasOwn(INTERFACE_DEFAULTS, name)) return false;
  if (name === "sidebarCollapsed")
    return value === null || typeof value === "boolean";
  if (name === "density") return value === "comfortable" || value === "compact";
  if (name === "landingPage") return PAGES.some(({ id }) => id === value);
  return typeof value === "boolean";
}

function storageKey(scope) {
  return `fingenie:interface:${scope}`;
}

export function readInterfacePreferences(scope) {
  const result = { ...INTERFACE_DEFAULTS };
  try {
    const saved = JSON.parse(window.localStorage.getItem(storageKey(scope)));
    for (const [key, value] of Object.entries(saved ?? {})) {
      if (validField(key, value)) result[key] = value;
    }
  } catch {
    // Keep defaults when storage is blocked or malformed.
  }
  if (!result.rememberSidebar) result.sidebarCollapsed = null;
  return result;
}

export function changeInterfacePreference(scope, previous, name, value) {
  if (!validField(name, value) || previous[name] === value) return previous;
  const next = { ...previous, [name]: value };
  try {
    const saved = { ...next };
    if (!saved.rememberSidebar) delete saved.sidebarCollapsed;
    window.localStorage.setItem(storageKey(scope), JSON.stringify(saved));
  } catch {
    // Preferences remain effective for this session.
  }
  return next;
}

export function workspacePath(page, workspaceId) {
  if (page === "home" || page === "documents") return "/documents";
  if (page === "upload" || page === "settings") return "/" + page;
  if (!PAGES.some((item) => item.id === page)) return "/documents";
  const view = page === "assistant" ? "chat" : page;
  return workspaceId
    ? `/workspaces/${encodeURIComponent(workspaceId)}/${view}`
    : "/" + page;
}
