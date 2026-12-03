import { AuthShell, PasswordField } from "./AuthShell.jsx";
import React, { useState } from "react";
import { useAuth } from "../../hooks/useAuth.js";
import { signInWithGoogle, isLiveSupabase } from "../../services/auth.js";

export function LoginPage({
  onLoginSuccess,
  onEnableDemoMode,
  onNavigateSignUp,
}) {
  const { signIn } = useAuth();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setLoading(true);

    try {
      if (!isLiveSupabase) {
        throw new Error(
          'Sign-in is not available right now. Try "Explore Demo" below, or contact your administrator.',
        );
      }
      await signIn({ email, password });
      onLoginSuccess && onLoginSuccess();
    } catch (err) {
      setError(
        err.message ||
          "Login failed. Please check your credentials and try again.",
      );
    } finally {
      setLoading(false);
    }
  };

  const handleGoogle = async () => {
    setError("");
    try {
      await signInWithGoogle();
    } catch (err) {
      setError(err.message || "Google sign-in failed. Please try again.");
    }
  };

  return (
    <AuthShell
      title="Welcome back"
      description="Sign in to open your financial workspace."
    >
      {error && (
        <p className="fg-auth-error" role="alert">
          {error}
        </p>
      )}

      <button
        type="button"
        className="fg-button fg-auth-wide"
        onClick={handleGoogle}
      >
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 48 48">
          <path
            fill="#EA4335"
            d="M24 9.5c3.5 0 6.6 1.2 9 3.2l6.7-6.7C35.8 2.5 30.3 0 24 0 14.7 0 6.7 5.4 2.9 13.3l7.8 6C12.4 13 17.8 9.5 24 9.5z"
          />
          <path
            fill="#4285F4"
            d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v8.5h12.7c-.6 3-2.3 5.5-4.8 7.2l7.5 5.8c4.4-4.1 7.1-10.1 7.1-17z"
          />
          <path
            fill="#FBBC05"
            d="M10.7 28.7A14.5 14.5 0 0 1 9.5 24c0-1.6.3-3.2.8-4.7l-7.8-6A23.9 23.9 0 0 0 0 24c0 3.9.9 7.5 2.5 10.7l8.2-6z"
          />
          <path
            fill="#34A853"
            d="M24 48c6.5 0 12-2.1 16-5.8l-7.5-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.2 0-11.5-4.2-13.4-9.9l-8.2 6C6.5 42.5 14.6 48 24 48z"
          />
        </svg>
        Continue with Google
      </button>

      <p className="fg-auth-divider">or sign in with email</p>

      <form className="fg-auth-fields" onSubmit={handleSubmit}>
        <div className="fg-auth-field">
          <label htmlFor="login-email">Email address</label>
          <input
            id="login-email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
          />
        </div>
        <PasswordField
          id="login-password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="current-password"
          placeholder="Enter your password"
          visible={showPassword}
          onToggle={() => setShowPassword((visible) => !visible)}
        />
        <button
          type="submit"
          className="fg-button fg-button--primary"
          disabled={loading}
        >
          {loading ? "Signing in…" : "Sign in"}
        </button>
      </form>
      <p className="fg-auth-switch">
        New to FinGenie?{" "}
        <button
          type="button"
          className="fg-auth-link"
          onClick={onNavigateSignUp}
        >
          Create an account
        </button>
      </p>
      {onEnableDemoMode && (
        <button
          type="button"
          className="fg-button fg-auth-demo fg-auth-wide"
          onClick={onEnableDemoMode}
        >
          Explore demo <span aria-hidden="true">↗</span>
        </button>
      )}
    </AuthShell>
  );
}

export default LoginPage;
