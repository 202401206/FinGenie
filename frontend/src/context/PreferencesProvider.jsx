import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useToast } from "../hooks/useToast.js";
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
  const notify = useToast();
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
  const { followSystem, density, animations } = preferences.interface;
  const theme =
    followSystem && preferences.saving !== "theme"
      ? fallback
      : (preferences.settings?.theme ??
        preferences.cachedTheme ??
        (loading && isTheme(initialPaint.current)
          ? initialPaint.current
          : fallback));

  async function updateSetting(field, value) {
    const outcome = await store.update(field, value, token);
    if (outcome === "saved")
      notify(
        field === "theme" ? "Appearance updated." : "Default currency saved.",
      );
    if (outcome === "failed")
      notify(
        field === "theme"
          ? "Could not save appearance."
          : "Could not save default currency.",
        "error",
      );
  }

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
    const { dataset } = document.documentElement;
    dataset.theme = theme;
    dataset.density = density;
    dataset.motion = animations ? "on" : "off";
  }, [theme, density, animations]);

  useLayoutEffect(() => {
    if (loading) return;
    // A tab-local, confirmed theme can paint the authentication splash on reload.
    // Once authentication resolves, only the current scope determines the theme.
    try {
      if (
        scope.startsWith("account:") &&
        preferences.cachedTheme &&
        !followSystem
      ) {
        window.sessionStorage.setItem(PAINT_THEME_KEY, preferences.cachedTheme);
      } else {
        window.sessionStorage.removeItem(PAINT_THEME_KEY);
      }
    } catch {
      // The OS theme remains available as the first-paint fallback.
    }
  }, [loading, scope, preferences.cachedTheme, followSystem]);

  return (
    <PreferencesContext.Provider
      value={{
        ...preferences,
        theme,
        scope,
        updateSetting,
        updateInterface: store.updateInterface,
        setAppearance(value) {
          if (value === "system") store.updateInterface("followSystem", true);
          else updateSetting("theme", value);
        },
        retryPreferences: () => store.load(token),
      }}
    >
      {children}
    </PreferencesContext.Provider>
  );
}
