import React, { useState, useEffect } from "react";

/**
 * Mount point for Person 4's FinancialSummary component.
 * Ensures:
 * 1. AI Summary is NEVER auto-generated on mount (requires explicit user trigger).
 * 2. Summary errors/failures are isolated and do not crash deterministic KPI metrics or tables.
 * 3. Without Person 4's component, displays an honest unavailable state with zero fabricated conclusions.
 * 4. Resets generation state across workspace switches.
 */
export function FinancialSummaryMount({
  workspaceId = null,
  SummaryComponent = null,
  summaryProps = null,
  onNavigateChat = null,
}) {
  const [requested, setRequested] = useState(false);
  const [summaryError, setSummaryError] = useState(null);

  // Invalidate and reset summary state when switching workspace
  useEffect(() => {
    setRequested(false);
    setSummaryError(null);
  }, [workspaceId]);

  const handleGenerate = () => {
    setSummaryError(null);
    setRequested(true);
  };

  if (SummaryComponent && summaryProps) {
    return <SummaryComponent {...summaryProps} workspaceId={workspaceId} embedded />;
  }

  return (
    <section
      className="fg-summary-mount-panel"
      aria-label="AI Executive Financial Summary"
    >
      <div className="fg-summary-mount-header">
        <div className="fg-summary-title-group">
          <span className="fg-summary-icon" aria-hidden="true">
            🤖
          </span>
          <div>
            <h4 className="fg-summary-title">Executive AI Financial Summary</h4>
            <p className="fg-summary-subtitle">
              Verified narrative overview generated from deterministic
              calculation tools.
            </p>
          </div>
        </div>

        {/* Chat action is only rendered when a working chat destination exists and summary is available */}
        {SummaryComponent && onNavigateChat && (
          <button
            type="button"
            className="fg-summary-chat-btn"
            onClick={onNavigateChat}
            aria-label="Open AI conversational assistant"
          >
            Open Chat Assistant →
          </button>
        )}
      </div>

      {/* Case 1: Person 4 Component is NOT yet integrated (Stage A) */}
      {!SummaryComponent ? (
        <div className="fg-summary-unavailable-box" role="status">
          <p className="fg-summary-unavailable-msg">
            AI summary is not available yet. (Awaiting Person 4 integration)
          </p>
          <p className="fg-summary-unavailable-note">
            Deterministic metrics, balance figures, and transaction ledgers
            remain fully operational above.
          </p>
        </div>
      ) : (
        /* Case 2: Person 4 Component is integrated (Stage B / Injectable in Tests) */
        <>
          {/* Explicit User Generation Trigger */}
          {!requested && (
            <div className="fg-summary-cta-box">
              <p className="fg-summary-cta-text">
                Click below to generate a concise audit summary of this
                statement's cash flow, risks, and liquidity standing.
              </p>
              <button
                type="button"
                className="fg-state-btn primary"
                onClick={handleGenerate}
              >
                Generate AI Summary
              </button>
            </div>
          )}

          {/* Failure Isolation Container */}
          {summaryError && (
            <div className="fg-summary-error-box" role="alert">
              <p>⚠️ AI summary generation failed: {summaryError}</p>
              <button
                type="button"
                className="fg-state-btn secondary"
                onClick={handleGenerate}
              >
                Retry AI Summary
              </button>
            </div>
          )}

          {/* Render Integrated Person 4 Component */}
          {requested && !summaryError && (
            <div className="fg-summary-content-area">
              <SummaryComponent
                workspaceId={workspaceId}
                onError={(err) =>
                  setSummaryError(err?.message || "Summary unavailable")
                }
              />

              {/* Mandatory Financial Disclaimer */}
              <div className="fg-summary-disclaimer" role="note">
                ℹ️ <strong>Financial Disclaimer:</strong> AI-generated summaries
                are automated analytical narratives for exploration purposes.
                All decisions should be verified against the deterministic
                statement rows and official banking documents above.
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}

export default FinancialSummaryMount;
