import { AuthShell, PasswordField } from "./AuthShell.jsx";
import React, { useState } from "react";
import { useAuth } from "../../hooks/useAuth.js";
import { isLiveSupabase } from "../../services/auth.js";

export function SignUpPage({ onSignUpSuccess, onNavigateLogin }) {
  const { signUp } = useAuth();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [isConfirmationNotice, setIsConfirmationNotice] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!fullName.trim() || !email.trim() || !password) {
      setError("Please fill in all fields.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError("Please enter a valid email address.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }

    setError("");
    setLoading(true);

    try {
      if (!isLiveSupabase) {
        onSignUpSuccess && onSignUpSuccess();
        return;
      }
      const data = await signUp({
        email: email.trim(),
        password,
        fullName: fullName.trim(),
      });

      // Email confirmation required
      if (data?.user && !data.session) {
        setIsConfirmationNotice(true);
      } else {
        onSignUpSuccess && onSignUpSuccess();
      }
    } catch (err) {
      setError(err.message || "Sign-up failed. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  if (isConfirmationNotice) {
    return (
      <AuthShell title="Check your inbox">
        <p className="fg-auth-confirmed" role="status">
          We sent a confirmation link to <strong>{email}</strong>. Open that
          link to verify your email and activate your account.
        </p>
        <button
          type="button"
          className="fg-button fg-button--primary"
          onClick={onNavigateLogin}
        >
          Back to sign in
        </button>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Create your account"
      description="Set up your financial workspace."
    >
      {error && (
        <p className="fg-auth-error" role="alert">
          {error}
        </p>
      )}
      <form className="fg-auth-fields" onSubmit={handleSubmit}>
        <div className="fg-auth-field">
          <label htmlFor="signup-name">Full name</label>
          <input
            id="signup-name"
            name="name"
            autoComplete="name"
            required
            value={fullName}
            onChange={(event) => setFullName(event.target.value)}
            placeholder="Enter your full name"
          />
        </div>
        <div className="fg-auth-field">
          <label htmlFor="signup-email">Email address</label>
          <input
            id="signup-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
          />
        </div>
        <div>
          <PasswordField
            id="signup-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="new-password"
            placeholder="Create a password"
            visible={showPassword}
            onToggle={() => setShowPassword((visible) => !visible)}
            describedBy="signup-password-hint"
          />
          <p className="fg-auth-hint" id="signup-password-hint">
            Use at least 8 characters.
          </p>
        </div>
        <button
          type="submit"
          className="fg-button fg-button--primary"
          disabled={loading}
        >
          {loading ? "Creating account…" : "Create account"}
        </button>
        <p className="fg-auth-hint">
          By creating an account you agree to our Terms of Service and Privacy
          Policy.
        </p>
      </form>
      <p className="fg-auth-switch">
        Already have an account?{" "}
        <button
          type="button"
          className="fg-auth-link"
          onClick={onNavigateLogin}
        >
          Sign in
        </button>
      </p>
    </AuthShell>
  );
}

export default SignUpPage;
