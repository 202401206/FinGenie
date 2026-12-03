import { apiRequest } from "../services/api.js";

const CURRENCIES = ["INR", "USD", "EUR", "GBP", "AED", "AUD", "CAD", "JPY"];
export const PAINT_THEME_KEY = "fingenie:paint-theme";

export function isTheme(value) {
  return value === "light" || value === "dark";
}

function themeKey(scope) {
  return `fingenie:theme:${scope}`;
}

export function readCachedTheme(scope) {
  try {
    const value = window.localStorage.getItem(themeKey(scope));
    return isTheme(value) ? value : null;
  } catch {
    return null;
  }
}

function cacheTheme(scope, value) {
  try {
    window.localStorage.setItem(themeKey(scope), value);
  } catch {
    // Preferences still work when storage is unavailable.
  }
}

function normalizePreferences(data) {
  if (!CURRENCIES.includes(data?.default_currency) || !isTheme(data?.theme)) {
    throw new Error("The server returned invalid settings preferences.");
  }
  return { currency: data.default_currency, theme: data.theme };
}

export function createPreferencesStore(scope, request = apiRequest) {
  const demo = scope === "demo";
  const authenticated = scope.startsWith("account:");
  let active = false;
  let loading = false;
  let lifetime = 0;
  let snapshot = {
    settings: null,
    cachedTheme: demo || authenticated ? readCachedTheme(scope) : null,
    status: demo ? "demo" : authenticated ? "loading" : scope,
    saving: "",
    error: "",
    errorField: "",
    notice: "",
  };
  const listeners = new Set();

  function publish(changes) {
    snapshot = { ...snapshot, ...changes };
    for (const listener of listeners) listener();
  }

  async function load(token) {
    if (!active || !authenticated || !token || loading || snapshot.saving)
      return;
    loading = true;
    const generation = ++lifetime;
    publish({ status: "loading", error: "", errorField: "" });

    try {
      const data = await request("/me/preferences", { method: "GET" }, token);
      if (!active || lifetime !== generation) return;
      const settings = normalizePreferences(data);
      cacheTheme(scope, settings.theme);
      publish({ settings, cachedTheme: settings.theme, status: "ready" });
      try {
        window.localStorage.removeItem("fingenie-settings");
      } catch {
        // The server response is valid regardless of browser storage access.
      }
    } catch (error) {
      if (!active || lifetime !== generation) return;
      publish({
        status: "error",
        error: error.message || "Unable to load your saved preferences.",
      });
    } finally {
      if (lifetime === generation) loading = false;
    }
  }

  async function update(field, value, token) {
    if (!active) return;
    const valid =
      field === "theme"
        ? isTheme(value)
        : field === "currency" && CURRENCIES.includes(value);
    if (!valid) return;

    if (demo && field === "theme") {
      cacheTheme(scope, value);
      publish({ cachedTheme: value });
      return;
    }

    if (!token || snapshot.status !== "ready" || snapshot.saving) return;
    const previous = snapshot.settings;
    if (previous[field] === value) return;
    const generation = lifetime;
    publish({
      settings: { ...previous, [field]: value },
      saving: field,
      error: "",
      errorField: "",
      notice: "",
    });

    try {
      const data = await request(
        "/me/preferences",
        {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            [field === "currency" ? "default_currency" : "theme"]: value,
          }),
        },
        token,
      );
      if (!active || lifetime !== generation) return;
      const settings = normalizePreferences(data);
      cacheTheme(scope, settings.theme);
      publish({
        settings,
        cachedTheme: settings.theme,
        saving: "",
        notice:
          field === "theme"
            ? "Theme preference saved to your account."
            : "Default currency saved to your account.",
      });
    } catch (error) {
      if (!active || lifetime !== generation) return;
      publish({
        settings: previous,
        saving: "",
        error: error.message || "Unable to save your preference.",
        errorField: field,
      });
    }
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    activate() {
      active = true;
      return () => {
        active = false;
        loading = false;
        lifetime += 1;
      };
    },
    load,
    update,
    dismissNotice: () => publish({ notice: "" }),
  };
}
