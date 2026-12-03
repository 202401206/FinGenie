import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useAuth } from "../hooks/useAuth.js";
import { PreferencesContext } from "../hooks/usePreferences.js";
import {
  createPreferencesStore,
  isTheme,
  PAINT_THEME_KEY,
} from "./preferences.js";

const DARK_SCHEME = "(prefers-color-scheme: dark)";

function systemTheme() {
  return globalThis.matchMedia?.(DARK_SCHEME).matches ? "dark" : "light";
}

export function PreferencesProvider({ demo, children }) {
  const { session, user, loading } = useAuth();
  const token = session?.user?.id === user?.id ? session?.access_token : null;
  const scope = loading
    ? "loading"
    : token && user
      ? `account:${user.id}`
      : demo
        ? "demo"
        : "signed-out";
  const store = useMemo(() => createPreferencesStore(scope), [scope]);
  const preferences = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );
  const tokenRef = useRef(token);
  const [fallback, setFallback] = useState(systemTheme);
  const initialPaint = useRef(
    globalThis.document?.documentElement.dataset.theme,
  );
  const theme =
    preferences.settings?.theme ??
    preferences.cachedTheme ??
    (loading && isTheme(initialPaint.current)
      ? initialPaint.current
      : fallback);

  useLayoutEffect(() => {
    tokenRef.current = token;
  }, [token]);

  useLayoutEffect(() => store.activate(), [store]);

  useEffect(() => {
    // Defer until the effect survives Strict Mode's setup/cleanup probe.
    let active = true;
    queueMicrotask(() => {
      if (active) store.load(tokenRef.current);
    });
    return () => {
      active = false;
    };
  }, [store]);

  useEffect(() => {
    const media = window.matchMedia(DARK_SCHEME);
    const update = () => setFallback(systemTheme());
    update();
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useLayoutEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  useLayoutEffect(() => {
    if (loading) return;
    // A tab-local, confirmed theme can paint the authentication splash on reload.
    // Once authentication resolves, only the current scope determines the theme.
    try {
      if (scope.startsWith("account:") && preferences.cachedTheme) {
        window.sessionStorage.setItem(PAINT_THEME_KEY, preferences.cachedTheme);
      } else {
        window.sessionStorage.removeItem(PAINT_THEME_KEY);
      }
    } catch {
      // The OS theme remains available as the first-paint fallback.
    }
  }, [loading, scope, preferences.cachedTheme]);

  return (
    <PreferencesContext.Provider
      value={{
        ...preferences,
        theme,
        updateSetting: (field, value) => store.update(field, value, token),
        retryPreferences: () => store.load(token),
        dismissPreferenceNotice: store.dismissNotice,
      }}
    >
      {children}
    </PreferencesContext.Provider>
  );
}
