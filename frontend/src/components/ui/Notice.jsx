export function Notice({ title, error, children, onRetry }) {
  return (
    <section className="panel" aria-live="polite">
      <h2>{title}</h2>
      {error && (
        <p role="alert">
          {typeof error === "string"
            ? error
            : error.message || "Request unavailable. Try again."}
        </p>
      )}
      {children}
      {onRetry && (
        <button type="button" onClick={onRetry}>
          Try again
        </button>
      )}
    </section>
  );
}
