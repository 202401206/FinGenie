import { useCallback, useEffect, useRef, useState } from "react";

/** Cancel and discard reads after scope changes, refresh, invalidation or unmount. */
export function useOwnedRead(scope, loader, enabled = true) {
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const current = useRef(scope);
  current.current = scope;
  const refresh = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let active = true;
    setResult({ scope, status: "loading", data: null, error: null });
    Promise.resolve()
      .then(() => loader(controller.signal))
      .then(
        (data) => {
          if (active && current.current === scope && !controller.signal.aborted)
            setResult({ scope, status: "ready", data, error: null });
        },
        (error) => {
          if (active && current.current === scope && !controller.signal.aborted)
            setResult({ scope, status: "error", data: null, error });
        },
      );
    return () => {
      active = false;
      controller.abort();
    };
  }, [scope, loader, enabled, revision]);

  const visible =
    enabled && result?.scope === scope
      ? result
      : { status: enabled ? "loading" : "idle", data: null, error: null };
  return { ...visible, refresh };
}
