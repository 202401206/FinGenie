import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useToast } from "../hooks/useToast.js";
import { useAppAuth } from "../app/authAdapter.js";
import { PreferencesContext } from "../hooks/usePreferences.js";
import {
  createPreferencesStore,
  isTheme,
  PAINT_THEME_KEY,
} from "../context/preferences.js";

const DARK_SCHEME = "(prefers-color-scheme: dark)";

function systemTheme() {
  return globalThis.matchMedia?.(DARK_SCHEME).matches ? "dark" : "light";
}

function ScopedPreferences({ scope, children }) {
  const loading = scope === "loading";
  const notify = useToast();
  const store = useMemo(() => createPreferencesStore(scope), [scope]);
  const preferences = useSyncExternalStore(
    store.subscribe,
    store.getSnapshot,
    store.getSnapshot,
  );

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
    const outcome = await store.update(field, value);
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

  useLayoutEffect(() => store.activate(), [store]);

  useEffect(() => {
    // Defer until the effect survives Strict Mode's setup/cleanup probe.
    let active = true;
    queueMicrotask(() => {
      if (active) store.load();
    });
    return () => {
      active = false;
    };
  }, [store]);

  useEffect(() => {
    const media = window.matchMedia?.(DARK_SCHEME);
    const update = () => setFallback(systemTheme());
    update();
    if (!media) return;
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  useLayoutEffect(() => {
    const { dataset } = document.documentElement;
    dataset.theme = theme;
    dataset.density = density;
    dataset.motion = animations ? "on" : "off";
    return () => {
      dataset.theme = systemTheme();
      delete dataset.density;
      delete dataset.motion;
    };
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
        error: preferences.error ? new Error(preferences.error) : null,
        preferences: preferences.confirmed,
        savePreferences: store.save,
        refreshPreferences: store.load,
        theme,
        scope,
        updateSetting,
        updateInterface: store.updateInterface,
        setAppearance(value) {
          if (value === "system") store.updateInterface("followSystem", true);
          else updateSetting("theme", value);
        },
        retryPreferences: () => store.load(),
      }}
    >
      {children}
    </PreferencesContext.Provider>
  );
}

export function DemoPreferences({ children }) {
  return <ScopedPreferences scope="demo">{children}</ScopedPreferences>;
}
export function PreferencesProvider({ children }) {
  const { user, status } = useAppAuth();
  const scope =
    status === "authenticated" && user?.id
      ? "account:" + user.id
      : "signed-out";
  return (
    <ScopedPreferences key={scope} scope={scope}>
      {children}
    </ScopedPreferences>
  );
}

export function AuthPagePreferences({ children }) {
  const { status } = useAppAuth();
  const scope = status === "initializing" ? "loading" : "signed-out";
  return (
    <ScopedPreferences key={scope} scope={scope}>
      {children}
    </ScopedPreferences>
  );
}
