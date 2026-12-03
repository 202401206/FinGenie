import { useLayoutEffect, useState, useSyncExternalStore } from "react";
import { loadDemoReport } from "./demoDocuments.js";
import { createSummarySession } from "../summary/summaryService.js";

export function useDemoSummaryV2(sample) {
  const [session] = useState(() =>
    createSummarySession({
      async request(name, _, signal) {
        const report = await loadDemoReport(name);
        signal.throwIfAborted();
        return report;
      },
    }),
  );
  const snapshot = useSyncExternalStore(
    session.subscribe,
    session.getSnapshot,
    session.getSnapshot,
  );
  useLayoutEffect(() => {
    session.setContext(sample, "demo");
    return () => session.setContext(null, "demo");
  }, [sample, session]);
  const current =
    snapshot.key === sample
      ? snapshot
      : { status: "idle", report: null, retryAt: 0 };
  return {
    ...current,
    version: "2.0",
    generate: () => sample && session.generate(sample, sample, null),
  };
}
