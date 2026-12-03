import { useEffect, useRef, useState } from "react";
import { useAppAuth } from "../app/authAdapter.js";
import { PreferencesContext } from "./contexts.js";
import { useOwnedRead } from "./useOwnedRead.js";
import {
  readPreferences,
  patchPreferences,
  normalizePreferences,
} from "../features/settings/settingsService.js";
/** Server-confirmed preferences remain outside the financial reset subtree. */
function AccountPreferencesProvider({ children }) {
  const { user, status: authStatus } = useAppAuth();
  const id = user?.id ?? null;
  const read = useOwnedRead(
    id,
    readPreferences,
    Boolean(id) && authStatus === "authenticated",
  );
  const [saved, setSaved] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const current = useRef(id);
  current.current = id;
  const lock = useRef(false);
  const controller = useRef(null);
  useEffect(() => {
    current.current = id;
    return () => {
      current.current = null;
      controller.current?.abort();
    };
  }, [id]);
  const preferences =
    authStatus === "authenticated"
      ? saved?.id === id && saved.base === read.data
        ? saved.preferences
        : read.data
      : null;
  useEffect(() => {
    document.documentElement.dataset.theme = preferences?.theme ?? "light";
    return () => {
      document.documentElement.dataset.theme = "light";
    };
  }, [preferences?.theme]);
  const savePreferences = async (changes) => {
    if (!id || authStatus !== "authenticated" || !preferences || lock.current)
      throw new Error("Preferences cannot be saved yet.");
    if (
      Object.keys(changes).some(
        (key) => !["default_currency", "theme"].includes(key),
      )
    )
      throw new Error("Unsupported preference.");
    normalizePreferences({ ...preferences, ...changes });
    const patch = Object.fromEntries(
      Object.entries(changes).filter(
        ([key, value]) => value !== preferences[key],
      ),
    );
    if (!Object.keys(patch).length) return preferences;
    lock.current = true;
    setSaving(true);
    setSaveError(null);
    controller.current = new AbortController();
    const stamp = id;
    try {
      const response = await patchPreferences(patch, controller.current.signal);
      if (current.current !== stamp)
        throw new Error("Account changed. Save result ignored.");
      setSaved({ id, base: read.data, preferences: response });
      return response;
    } catch (error) {
      if (current.current === stamp) setSaveError(error);
      throw error;
    } finally {
      lock.current = false;
      if (current.current === stamp) setSaving(false);
    }
  };
  return (
    <PreferencesContext.Provider
      value={{
        preferences,
        status: preferences ? "ready" : read.status,
        error: saveError ?? read.error,
        saving,
        savePreferences,
        refreshPreferences: () => {
          setSaveError(null);
          read.refresh();
        },
      }}
    >
      {children}
    </PreferencesContext.Provider>
  );
}

/** Clear all saved overrides and pending writes on account changes. */
export function PreferencesProvider({ children }) {
  const { user } = useAppAuth();
  return (
    <AccountPreferencesProvider key={user?.id ?? "signed-out"}>
      {children}
    </AccountPreferencesProvider>
  );
}
