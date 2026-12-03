import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { getWorkspaces } from "./uploadService.js";

const EMPTY = { items: [], status: "idle", error: "" };

export function useWorkspaceList({ accountId, token, enabled }) {
  const scope = useMemo(() => ({ accountId }), [accountId]);
  const activeScope = useRef(scope);
  const currentToken = useRef(token);
  const inFlight = useRef(null);
  const [response, setResponse] = useState(null);
  const current = response?.scope === scope ? response : EMPTY;

  useLayoutEffect(() => {
    activeScope.current = scope;
    return () => {
      activeScope.current = null;
      inFlight.current = null;
    };
  }, [scope]);

  useLayoutEffect(() => {
    currentToken.current = token;
  }, [token]);

  const refresh = useCallback(
    async (options) => {
      if (
        !scope.accountId ||
        activeScope.current !== scope ||
        !currentToken.current ||
        (inFlight.current && !options?.supersede)
      )
        return;
      const request = {};
      inFlight.current = request;
      setResponse({ ...EMPTY, scope, status: "loading" });
      try {
        const data = await getWorkspaces({ token: currentToken.current });
        if (activeScope.current !== scope || inFlight.current !== request)
          return;
        const items = Array.isArray(data?.items) ? data.items : [];
        setResponse({
          scope,
          items,
          status: items.length ? "loaded" : "empty",
          error: "",
        });
      } catch (error) {
        if (activeScope.current !== scope || inFlight.current !== request)
          return;
        setResponse({
          ...EMPTY,
          scope,
          status: error.status === 401 ? "signed-out" : "error",
          error: error.message || "Unable to load your recent documents.",
        });
      } finally {
        if (inFlight.current === request) inFlight.current = null;
      }
    },
    [scope],
  );

  useEffect(() => {
    if (!enabled || current.status !== "idle") return;
    let active = true;
    queueMicrotask(() => {
      if (active) refresh();
    });
    return () => {
      active = false;
    };
  }, [enabled, current.status, refresh]);

  return {
    ...current,
    status: accountId ? current.status : "signed-out",
    refresh,
  };
}
