import React from 'react';

export function TopNav({ title = 'Transactions', documentName = 'All Records' }) {
  return (
    <header style={{
      minHeight: '70px', background: 'var(--fg-surface)', borderBottom: '1px solid var(--fg-border)',
      display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px clamp(12px, 4vw, 32px)', flexWrap: 'wrap', gap: '8px',
      position: 'sticky', top: 0, zIndex: 30
    }}>
      <div>
        <div style={{ fontSize: '12px', color: 'var(--fg-muted)' }}>FinGenie / {title}</div>
        <h1 style={{ margin: 0, fontSize: '20px', fontWeight: 700 }}>{title}</h1>
      </div>
      <div style={{
        background: 'var(--fg-surface-2)', border: '1px solid var(--fg-border)',
        padding: '6px 12px', borderRadius: '9999px', fontSize: '12px', fontWeight: 500
      }}>
        <span>Active Document: <strong>{documentName}</strong></span>
      </div>
    </header>
  );
}
