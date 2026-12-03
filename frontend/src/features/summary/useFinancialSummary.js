import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  createSummarySession,
  getReportAnalysis,
  getSummaryBlockedReason,
  summaryErrorState,
} from "./summaryService.js";
import { DEMO_ANALYSIS, DEMO_SUMMARY } from "./summaryMock.js";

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
    ? { ...state, generate, analysis: { data: DEMO_ANALYSIS }, scenario, setScenario }
    : null;
}

export function useFinancialSummary({
  userId,
  workspaceId,
  documentId,
  visible,
  ready,
  token,
}) {
  const key =
    userId && workspaceId && documentId && ready
      ? JSON.stringify([userId, workspaceId, documentId])
      : null;
  const [session] = useState(createSummarySession);
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot);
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

  useEffect(() => {
    session.setContext(key, userId);
    return () => session.setContext(null, userId);
  }, [session, key, userId]);

  useEffect(() => {
    if (!snapshot.retryAt) return;
    const remaining = snapshot.retryAt - Date.now();
    const timer = setTimeout(
      session.expireCooldown,
      Math.min(Math.max(remaining, 0), 2_147_483_647),
    );
    return () => clearTimeout(timer);
  }, [session, snapshot.retryAt]);

  useEffect(() => {
    if (!analysisKey) {
      setAnalysisState(null);
      return;
    }

    const controller = new AbortController();
    getReportAnalysis(workspaceId, documentId, controller.signal, currentToken.current).then(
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
  const retryAt = snapshot.userId === userId ? snapshot.retryAt : 0;
  const blockedReason = getSummaryBlockedReason(analysis.data?.analysis);

  return {
    ...state,
    retryAt,
    analysis,
    blockedReason,
    retryAnalysis: () => setAttempt((value) => value + 1),
    generate() {
      if (analysis.data && !blockedReason)
        session.generate(key, workspaceId, documentId);
    },
  };
}
