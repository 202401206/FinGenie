import "./AuthPage.css";

export function AuthShell({ title, description, children }) {
  return (
    <div className="fg-auth">
      <aside className="fg-auth-brand">
        <div className="fg-auth-wordmark">
          <span className="fg-auth-mark" aria-hidden="true">
            F
          </span>
          FinGenie
        </div>
        <div className="fg-auth-brand-copy">
          <p className="fg-auth-tagline">
            Your finances.
            <br />
            <span>In focus.</span>
          </p>
          <p>
            Turn bank statements into a clear view of cash flow and the
            transactions behind it.
          </p>
        </div>
        <div className="fg-auth-workflow">
          <span>Upload a statement</span>
          <span>Review transactions</span>
          <span>Explore your finances</span>
        </div>
      </aside>
      <main className="fg-auth-form">
        <div className="fg-auth-content">
          <header className="fg-auth-heading">
            <h1>{title}</h1>
            {description && <p>{description}</p>}
          </header>
          {children}
        </div>
      </main>
    </div>
  );
}

export function PasswordField({
  id,
  value,
  onChange,
  autoComplete,
  placeholder,
  visible,
  onToggle,
  describedBy,
  disabled = false,
}) {
  return (
    <div className="fg-auth-field">
      <label htmlFor={id}>Password</label>
      <div className="fg-auth-password">
        <input
          id={id}
          name="password"
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          disabled={disabled}
          required
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          aria-describedby={describedBy}
        />
        <button
          type="button"
          className="fg-auth-password-toggle"
          onClick={onToggle}
          disabled={disabled}
          aria-label={visible ? "Hide password" : "Show password"}
        >
          {visible ? "Hide" : "Show"}
        </button>
      </div>
    </div>
  );
}
