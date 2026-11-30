import React, { useEffect, useRef, useState } from 'react';
import { CALCULATION_LABELS, DEMO_SUMMARY } from './summaryMock.js';
import './AISummaryPage.css';

function Icon({ name, size = 18 }) {
  const paths = {
    document: <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6M8 13h8M8 17h5"/></>,
    arrow: <><path d="M5 12h14m-6-6 6 6-6 6"/></>,
    refresh: <><path d="M20 11a8 8 0 1 0-2 6M20 4v7h-7"/></>,
    copy: <><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></>,
    check: <path d="m5 12 4 4L19 6"/>,
    shield: <><path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6Z"/><path d="m9 12 2 2 4-4"/></>,
    layers: <><path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/></>,
    calculator: <><rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h2m4 0h2m-8 4h2m4 0h2m-8 3h2m4 0h2"/></>,
    chevron: <path d="m9 6 6 6-6 6"/>,
    info: <><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/></>,
    alert: <><circle cx="12" cy="12" r="9"/><path d="M12 7v6m0 3h.01"/></>,
    clock: <><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></>,
  };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>;
}

function Evidence({ result, onNavigate }) {
  const refs = result?.source_refs ?? [];
  const calculations = result?.calculation_ids ?? [];
  const rowCount = refs.reduce((sum, ref) => sum + new Set(ref.source_rows).size, 0);
  return (
    <aside className="fg-summary-evidence" aria-label="Summary evidence">
      <div className="fg-summary-evidence-heading">
        <span className="fg-summary-eyebrow">THE AUDIT TRAIL</span>
        <h2>Behind the numbers</h2>
        <p>See the records and calculation methods that support your report.</p>
      </div>
      <details className="fg-summary-disclosure">
        <summary><span className="fg-summary-evidence-icon"><Icon name="layers" /></span><span className="fg-summary-disclosure-title">Source records<small>{result ? `${rowCount} referenced rows` : 'Original statement rows'}</small></span><Icon name="chevron" size={16}/></summary>
        <div className="fg-summary-detail-body">
          {!result ? <p>Source references will appear when a summary is generated.</p> : refs.length === 0 ? <p>No source references were returned.</p> : refs.map((ref, i) => (
            <div className="fg-summary-reference" key={`${ref.document_id}-${ref.sheet_name}-${i}`}>
              <span className="fg-summary-small-label">Document {i + 1}</span>
              <code>{ref.document_id}</code>
              {ref.sheet_name && <p>Sheet: {ref.sheet_name}</p>}
              <div className="fg-summary-row-tags">{ref.source_rows.length ? ref.source_rows.map((row, j) => <span key={`${row}-${j}`}>Row {row}</span>) : <span>No row numbers supplied</span>}</div>
              {ref.field_paths.length > 0 && <div className="fg-summary-field-paths">{ref.field_paths.map((field, j) => <code key={`${field}-${j}`}>{field}</code>)}</div>}
            </div>
          ))}
          {result && refs.length > 0 && <button className="fg-summary-text-button" type="button" onClick={() => onNavigate('transactions')}>Open transaction ledger <Icon name="arrow" size={15}/></button>}
        </div>
      </details>
      <details className="fg-summary-disclosure">
        <summary><span className="fg-summary-evidence-icon"><Icon name="calculator"/></span><span className="fg-summary-disclosure-title">Calculation methods<small>{result ? `${calculations.length} formula IDs` : 'Versioned formulas'}</small></span><Icon name="chevron" size={16}/></summary>
        <div className="fg-summary-detail-body">
          {!result ? <p>Calculation IDs will appear after generation.</p> : calculations.length === 0 ? <p>No calculation IDs were returned.</p> : calculations.map((id, i) => <div className="fg-summary-formula" key={`${id}-${i}`}><strong>{CALCULATION_LABELS[id] || 'Calculation'}</strong><code>{id}</code></div>)}
        </div>
      </details>
      <div className="fg-summary-method"><Icon name="shield" size={20}/><div><strong>Evidence first</strong><p>FinGenie uses deterministic calculations to ground its summaries in statement data. The audit trail is provided at report level, not for each individual sentence.</p></div></div>
    </aside>
  );
}

export default function AISummaryPage({ isDemoMode, workspaceId, documentMetadata, workspaceLoading, workspaceError, onNavigate }) {
  const [status, setStatus] = useState('ready');
  const [result, setResult] = useState(null);
  const [generatedAt, setGeneratedAt] = useState(null);
  const [copyStatus, setCopyStatus] = useState('');
  const [scenario, setScenario] = useState('success');
  const timer = useRef(null);
  const request = useRef(0);
  useEffect(() => () => { clearTimeout(timer.current); request.current += 1; }, []);

  const hasWorkspace = isDemoMode || Boolean(workspaceId);
  const doc = documentMetadata;
  const canGenerate = isDemoMode && status !== 'loading';
  const docStatus = workspaceLoading ? 'Loading' : doc?.status === 'parsed' ? 'Parsed' : doc?.status || 'Not available';
  const period = doc?.period_start && doc?.period_end ? `${doc.period_start} — ${doc.period_end}` : null;

  function generate() {
    if (!canGenerate) return;
    clearTimeout(timer.current);
    request.current += 1;
    const generation = request.current;
    setStatus('loading');
    setResult(null);
    setGeneratedAt(null);
    setCopyStatus('');
    timer.current = setTimeout(() => {
      if (request.current !== generation) return;
      if (scenario === 'error') {
        setStatus('error');
        setScenario('success');
      } else {
        setResult(DEMO_SUMMARY);
        setGeneratedAt(new Date());
        setStatus('success');
      }
    }, 1100);
  }

  async function copySummary() {
    if (!result) return;
    const generation = request.current;
    try {
      await navigator.clipboard.writeText(`${result.text}\n\n${result.disclaimer}`);
      if (generation === request.current) setCopyStatus('Copied');
    } catch {
      if (generation === request.current) setCopyStatus('Copy failed — select the report text to copy manually.');
    }
  }

  return (
    <section className="fg-summary-page" aria-label="AI financial summary">
      <div className="fg-summary-masthead">
        <div className="fg-summary-masthead-content">
          <div className="fg-summary-kicker"><span className="fg-summary-live-dot"/> STATEMENT INTELLIGENCE</div>
          <h2>Clarity from<br className="fg-summary-desktop-break"/> every transaction.</h2>
          <p>Turn a bank statement into a concise financial narrative, with the evidence behind the numbers.</p>
          <div className="fg-summary-masthead-action">
            {isDemoMode ? <button className="fg-summary-button fg-summary-primary" disabled={!canGenerate} onClick={generate} type="button">{status === 'loading' ? 'Generating…' : status === 'success' ? 'Regenerate summary' : 'Generate summary'}<Icon name={status === 'success' ? 'refresh' : 'arrow'}/></button> : <button className="fg-summary-button fg-summary-primary" onClick={() => onNavigate('home')} type="button">{hasWorkspace ? 'Change statement' : 'Select a statement'}<Icon name="arrow"/></button>}
            {isDemoMode && <span className="fg-summary-demo-label">Demo preview · synthetic data</span>}
          </div>
        </div>
        <div className="fg-summary-illustration" aria-hidden="true">
          <svg viewBox="0 0 320 220" fill="none">
            <path d="M12 170 164 20l145 150M12 192 164 42l145 150M45 220 164 102l120 118M85 220l79-78 79 78" stroke="#a0d3b7" strokeOpacity=".11"/>
            <rect x="104" y="30" width="142" height="163" rx="11" fill="#14392c" stroke="#5f967b" transform="rotate(10 104 30)"/>
            <rect x="64" y="20" width="142" height="168" rx="11" fill="#204638" stroke="#80b69c"/>
            <rect x="82" y="39" width="37" height="5" rx="2.5" fill="#a8d3b8"/>
            <rect x="82" y="57" width="94" height="10" rx="3" fill="#e0f0e6"/>
            <path d="M82 81h106M82 91h83M82 101h99" stroke="#83b39a" strokeWidth="3" strokeLinecap="round"/>
            <path d="M82 152v-13m15 13v-22m15 22v-17m15 17v-28m15 28v-39m15 39v-31m15 31v-44" stroke="#a2d8b7" strokeWidth="6" strokeLinecap="round"/>
            <circle cx="201" cy="169" r="27" fill="#d3ebda" stroke="#14392c" strokeWidth="3"/>
            <path d="m189 169 8 8 15-16" stroke="#1d6649" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
          </svg>
        </div>
      </div>

      <div className="fg-summary-context">
        <span className="fg-summary-doc-icon"><Icon name="document" size={22}/></span>
        <div className="fg-summary-doc-meta"><span className="fg-summary-small-label">ACTIVE STATEMENT</span><strong>{doc?.original_filename || (hasWorkspace ? 'Statement details unavailable' : 'No statement selected')}</strong></div>
        <div className="fg-summary-context-stat"><span className="fg-summary-small-label">CURRENCY</span><strong>{doc?.currency || '—'}</strong></div>
        <div className="fg-summary-context-stat"><span className="fg-summary-small-label">STATUS</span><strong className={docStatus === 'Parsed' ? 'fg-summary-positive' : ''}>{docStatus === 'Parsed' && <Icon name="check" size={15}/>} {docStatus}</strong></div>
        {period && <div className="fg-summary-context-stat"><span className="fg-summary-small-label">PERIOD</span><strong>{period}</strong></div>}
        {!isDemoMode && hasWorkspace && <button className="fg-summary-text-button" onClick={() => onNavigate('home')} type="button">Change <Icon name="arrow" size={14}/></button>}
      </div>

      <div className="fg-summary-report-grid">
        <article className="fg-summary-report" aria-busy={status === 'loading'}>
          <header className="fg-summary-report-header"><div><span className="fg-summary-eyebrow">01 / FINANCIAL REPORT</span><h2>Executive summary</h2></div>{status === 'success' && <button className="fg-summary-button fg-summary-secondary" onClick={copySummary} type="button"><Icon name={copyStatus === 'Copied' ? 'check' : 'copy'} size={16}/>{copyStatus === 'Copied' ? 'Copied' : 'Copy'}</button>}</header>
          <div className="fg-summary-report-body" aria-live="polite">
            {!isDemoMode ? (
              <div className="fg-summary-empty"><span className="fg-summary-empty-icon"><Icon name={workspaceError ? 'alert' : 'document'} size={28}/></span><h3>{!hasWorkspace ? 'Start with a statement' : workspaceLoading ? 'Loading statement details' : workspaceError ? 'Statement not ready' : 'Live summaries are coming next'}</h3><p>{!hasWorkspace ? 'Upload a bank statement or choose a recent document to begin.' : workspaceLoading ? 'Your selected workspace is being loaded.' : workspaceError || 'This version is a UI preview. Real workspace summaries will be enabled when the API is connected. No sample figures are shown for your real data.'}</p><button className="fg-summary-button fg-summary-secondary" type="button" onClick={() => onNavigate('home')}>Go to statements <Icon name="arrow" size={16}/></button></div>
            ) : status === 'ready' ? (
              <div className="fg-summary-empty"><span className="fg-summary-empty-icon"><Icon name="document" size={30}/></span><h3>Your report is ready to begin.</h3><p>Generate a concise overview of deposits, withdrawals, net cash flow and closing balance.</p><button className="fg-summary-button fg-summary-secondary" type="button" onClick={generate}>Generate summary <Icon name="arrow" size={16}/></button></div>
            ) : status === 'loading' ? (
              <div className="fg-summary-loading"><div className="fg-summary-loading-title"><span className="fg-summary-spinner"/> Preparing your report</div><p>Calculating and assembling the statement summary.</p><div className="fg-summary-skeleton" aria-hidden="true"><i/><i/><i/><i/></div></div>
            ) : status === 'error' ? (
              <div className="fg-summary-empty fg-summary-error"><span className="fg-summary-empty-icon"><Icon name="alert" size={28}/></span><h3>We couldn't generate your summary.</h3><p>This is a simulated service error. Try again to preview a successful response.</p><button className="fg-summary-button fg-summary-secondary" type="button" onClick={generate}><Icon name="refresh" size={16}/> Try again</button></div>
            ) : (
              <div className="fg-summary-result"><div className="fg-summary-result-meta"><span className="fg-summary-status"><Icon name="check" size={15}/> Demo report</span><span><Icon name="clock" size={14}/> {generatedAt?.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span></div><p className="fg-summary-narrative">{result.text}</p><div className="fg-summary-report-note"><Icon name="info" size={16}/><span>Explore the audit trail to see the source rows and formula IDs associated with this summary.</span></div>{copyStatus && copyStatus !== 'Copied' && <p role="status" className="fg-summary-copy-error">{copyStatus}</p>}</div>
            )}
          </div>
          <footer className="fg-summary-report-footer"><Icon name="info" size={15}/><span>{result?.disclaimer || 'This is not financial advice.'}</span></footer>
        </article>
        <Evidence result={result} onNavigate={onNavigate}/>
      </div>
      {isDemoMode && <div className="fg-summary-preview-tools"><div><strong>Developer preview</strong><span>Test UI states without calling the backend.</span></div><label htmlFor="fg-summary-scenario">Next generation</label><select id="fg-summary-scenario" value={scenario} disabled={status === 'loading'} onChange={event => setScenario(event.target.value)}><option value="success">Success</option><option value="error">Simulated error</option></select></div>}
    </section>
  );
}
