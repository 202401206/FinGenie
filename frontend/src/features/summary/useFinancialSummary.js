import { useEffect, useState, useSyncExternalStore } from "react";
import {
  createSummarySession,
  getReportAnalysis,
  getSummaryBlockedReason,
  summaryErrorState,
} from "./summaryService.js";

const EMPTY_ANALYSIS = { data: null, error: null, loading: false };
const EMPTY_SUMMARY = {
  status: "idle",
  report: null,
  error: null,
  generatedAt: null,
};

export function useFinancialSummary({
  userId,
  workspaceId,
  documentId,
  visible,
  ready,
}) {
  const key =
    userId && workspaceId && documentId && ready
      ? JSON.stringify([userId, workspaceId, documentId])
      : null;
  const [session] = useState(createSummarySession);
  const snapshot = useSyncExternalStore(session.subscribe, session.getSnapshot);
  const [analysisState, setAnalysisState] = useState(null);
  const [attempt, setAttempt] = useState(0);
  const analysisKey = visible ? key : null;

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
    getReportAnalysis(workspaceId, documentId, controller.signal).then(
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
