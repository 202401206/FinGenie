import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  createSummarySession,
  getReportAnalysis,
  getSummaryBlockedReason,
  requestSummary,
  summaryErrorState,
} from "./summaryService.js";
import { DEMO_ANALYSIS, DEMO_SUMMARY } from "./summaryMock.js";

const noSubscribe = () => () => {};
const noDeadline = () => 0;

const EMPTY_ANALYSIS = { data: null, error: null, loading: false };
const EMPTY_SUMMARY = {
  status: "idle",
  report: null,
  error: null,
  generatedAt: null,
};

export function useDemoSummary(enabled) {
  const [state, setState] = useState(EMPTY_SUMMARY);
  const [scenario, setScenario] = useState("success");
  const timer = useRef(null);

  useEffect(() => {
    if (!enabled) {
      setState(EMPTY_SUMMARY);
      setScenario("success");
    }
    return () => {
      clearTimeout(timer.current);
      timer.current = null;
    };
  }, [enabled]);

  function generate() {
    if (!enabled || timer.current !== null) return;
    setState({ ...EMPTY_SUMMARY, status: "loading" });
    timer.current = setTimeout(() => {
      timer.current = null;
      if (scenario === "error") {
        setState({
          ...EMPTY_SUMMARY,
          status: "error",
          error: {
            message:
              "The simulated summary request failed. Try again to generate the sample report.",
            retryable: true,
          },
        });
        setScenario("success");
      } else {
        setState({
          ...EMPTY_SUMMARY,
          status: "success",
          report: DEMO_SUMMARY,
          generatedAt: Date.now(),
        });
      }
    }, 700);
  }

  return enabled
    ? {
        ...state,
        generate,
        analysis: { data: DEMO_ANALYSIS },
        scenario,
        setScenario,
      }
    : null;
}

export function useFinancialSummary({
  userId,
  workspaceId,
  documentId,
  visible,
  ready,
  token,
  documentType,
  version = "1.0",
  cooldown,
}) {
  const key =
    userId && workspaceId && documentId && ready
      ? JSON.stringify([userId, workspaceId, documentId, version])
      : null;
  const [session] = useState(() =>
    createSummarySession({
      cooldown,
      async request(workspaceId, documentId, signal, options) {
        if (options?.version !== "2.0")
          return requestSummary(workspaceId, documentId, signal);
        const { requestSummaryV2 } = await import("../ai-v2/api.js");
        return requestSummaryV2(
          { workspaceId, documentId, documentType: options.documentType },
          signal,
          options.token,
        );
      },
    }),
  );
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const sharedRetryAt = useSyncExternalStore(
    cooldown?.subscribe ?? noSubscribe,
    cooldown?.getSnapshot ?? noDeadline,
  );
  const [analysisState, setAnalysisState] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const [requestedKey, setRequestedKey] = useState(null);
  const currentToken = useRef(token);

  useLayoutEffect(() => {
    currentToken.current = token;
  }, [token]);
  const analysisKey = visible || requestedKey === key ? key : null;

  useEffect(() => {
    if (visible || !key) setRequestedKey(key);
  }, [key, visible]);

  useLayoutEffect(() => {
    session.setContext(key, userId);
    return () => session.setContext(null, userId);
  }, [session, key, userId]);

  useEffect(() => {
    const deadline = Math.max(snapshot.retryAt, sharedRetryAt);
    if (!deadline) return;
    const remaining = deadline - Date.now();
    const timer = setTimeout(
      () => {
        session.expireCooldown();
        cooldown?.expire();
      },
      Math.min(Math.max(remaining, 0), 2_147_483_647),
    );
    return () => clearTimeout(timer);
  }, [session, snapshot.retryAt, sharedRetryAt, cooldown]);

  useEffect(() => {
    if (!analysisKey) {
      setAnalysisState(null);
      return;
    }

    const controller = new AbortController();
    getReportAnalysis(
      workspaceId,
      documentId,
      controller.signal,
      currentToken.current,
    ).then(
      (data) => {
        if (!controller.signal.aborted)
          setAnalysisState({
            key: analysisKey,
            attempt,
            data,
            loading: false,
            error: null,
          });
      },
      (error) => {
        if (!controller.signal.aborted)
          setAnalysisState({
            key: analysisKey,
            attempt,
            ...EMPTY_ANALYSIS,
            error: summaryErrorState(error),
          });
      },
    );
    return () => controller.abort();
  }, [analysisKey, workspaceId, documentId, attempt]);

  const analysis =
    analysisState?.key === analysisKey && analysisState.attempt === attempt
      ? analysisState
      : { ...EMPTY_ANALYSIS, loading: Boolean(analysisKey) };
  const state = snapshot.key === key ? snapshot : EMPTY_SUMMARY;
  const retryAt = Math.max(
    sharedRetryAt,
    snapshot.userId === userId ? snapshot.retryAt : 0,
  );
  const blockedReason =
    version === "2.0" ? null : getSummaryBlockedReason(analysis.data?.analysis);

  return {
    ...state,
    version,
    retryAt,
    analysis,
    blockedReason,
    retryAnalysis: () => setAttempt((value) => value + 1),
    generate() {
      if (version === "2.0") {
        if (!currentToken.current) return;
        return session.generate(key, workspaceId, documentId, {
          version,
          documentType,
          token: currentToken.current,
          retainReport: true,
        });
      }
      if (analysis.data && !blockedReason)
        return session.generate(key, workspaceId, documentId);
    },
  };
}
