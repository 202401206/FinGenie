import {
  CURRENCIES,
  readPreferences,
  patchPreferences,
  normalizePreferences as normalizeAccountPreferences,
} from "../features/settings/settingsService.js";
import {
  changeInterfacePreference,
  readInterfacePreferences,
} from "./interfacePreferences.js";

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
  const { default_currency, theme } = normalizeAccountPreferences(data);
  return { currency: default_currency, theme };
}

export function createPreferencesStore(scope, request = null) {
  const demo = scope === "demo";
  const authenticated = scope.startsWith("account:");
  let active = false;
  let loading = false;
  let lifetime = 0;
  let controller;
  let snapshot = {
    settings: null,
    confirmed: null,
    cachedTheme: demo || authenticated ? readCachedTheme(scope) : null,
    status: demo ? "demo" : authenticated ? "loading" : scope,
    saving: "",
    error: "",
    errorField: "",
    interface: readInterfacePreferences(scope),
  };
  const listeners = new Set();

  function publish(changes) {
    snapshot = { ...snapshot, ...changes };
    for (const listener of listeners) listener();
  }

  async function load(token) {
    if (!active || !authenticated || loading || snapshot.saving) return;
    loading = true;
    const generation = ++lifetime;
    publish({ status: "loading", error: "", errorField: "" });

    try {
      controller = new AbortController();
      const data = request
        ? await request("/me/preferences", { method: "GET" }, token)
        : await readPreferences(controller.signal);
      if (!active || lifetime !== generation) return;
      const settings = normalizePreferences(data);
      cacheTheme(scope, settings.theme);
      publish({
        settings,
        confirmed: {
          default_currency: settings.currency,
          theme: settings.theme,
        },
        cachedTheme: settings.theme,
        status: "ready",
      });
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

  function updateInterface(name, value) {
    if (!active) return;
    const next = changeInterfacePreference(
      scope,
      snapshot.interface,
      name,
      value,
    );
    if (next !== snapshot.interface) publish({ interface: next });
  }

  function explicitTheme() {
    return changeInterfacePreference(
      scope,
      snapshot.interface,
      "followSystem",
      false,
    );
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
      publish({ cachedTheme: value, interface: explicitTheme() });
      return "saved";
    }

    return save(
      { [field === "currency" ? "default_currency" : field]: value },
      token,
      field,
    );
  }

  async function save(changes, token, displayField) {
    if (!active || snapshot.status !== "ready" || snapshot.saving) {
      if (!displayField) throw new Error("Preferences cannot be saved yet.");
      return;
    }
    const previous = snapshot.settings;
    if (
      Object.keys(changes).some(
        (key) => !["theme", "default_currency"].includes(key),
      )
    )
      throw new Error("Unsupported preference.");
    const next = normalizePreferences({ ...snapshot.confirmed, ...changes });
    const patch = Object.fromEntries(
      Object.entries(changes).filter(
        ([key, value]) => snapshot.confirmed[key] !== value,
      ),
    );
    if (!Object.keys(patch).length) {
      if (displayField === "theme") updateInterface("followSystem", false);
      return displayField ? undefined : snapshot.confirmed;
    }
    const field = displayField || "account";
    const generation = lifetime;
    publish({
      settings: displayField ? next : previous,
      saving: field,
      error: "",
      errorField: "",
    });
    controller = new AbortController();
    try {
      const data = request
        ? await request(
            "/me/preferences",
            {
              method: "PATCH",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(patch),
            },
            token,
          )
        : await patchPreferences(patch, controller.signal);
      if (!active || lifetime !== generation) {
        if (!displayField)
          throw new Error("Account changed. Save result ignored.");
        return;
      }
      const settings = normalizePreferences(data);
      cacheTheme(scope, settings.theme);
      publish({
        settings,
        confirmed: {
          default_currency: settings.currency,
          theme: settings.theme,
        },
        cachedTheme: settings.theme,
        saving: "",
        interface: "theme" in patch ? explicitTheme() : snapshot.interface,
      });
      return displayField ? "saved" : snapshot.confirmed;
    } catch (error) {
      if (!active || lifetime !== generation) {
        if (!displayField) throw error;
        return;
      }
      publish({
        settings: previous,
        saving: "",
        error: error.message || "Unable to save your preference.",
        errorField: field,
      });
      if (!displayField) throw error;
      return "failed";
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
        controller?.abort();
      };
    },
    save,
    load,
    update,
    updateInterface,
  };
}
