import React, { useState, useEffect } from "react";
import { useAuth } from "../hooks/useAuth.js";
import { AuthShell, PasswordField } from "../AuthShell.jsx";
import { GoogleSignInButton } from "../components/GoogleSignInButton.jsx";

export function SignupPage({ onSignUpSuccess, onNavigateLogin, returnTo }) {
  const {
    signUp,
    resendConfirmationEmail,
    status,
    error: authError,
  } = useAuth();
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const busy = loading || googleLoading;
  const [isConfirmationNotice, setIsConfirmationNotice] = useState(false);

  // Resend confirmation state
  const [resending, setResending] = useState(false);
  const [resendNotice, setResendNotice] = useState("");
  const [resendCooldown, setResendCooldown] = useState(0);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const timer = setInterval(() => {
      setResendCooldown((prev) => Math.max(0, prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [resendCooldown]);

  const handleNavigateSignIn = (e) => {
    if (e && e.preventDefault) e.preventDefault();
    if (onNavigateLogin) {
      onNavigateLogin();
    } else if (typeof window !== "undefined") {
      window.location.assign("/login");
    }
  };

  const handleResendConfirmation = async () => {
    if (resending || resendCooldown > 0 || !email) return;

    setResending(true);
    setResendNotice("");
    setError("");

    try {
      await resendConfirmationEmail({ email: email.trim() });
      setResendNotice(
        "A new confirmation email has been dispatched. Please check your inbox.",
      );
      setResendCooldown(30); // 30-second cooldown to prevent spam
    } catch (err) {
      setError(
        err.message ||
          "Unable to resend confirmation email. Please try again shortly.",
      );
    } finally {
      setResending(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (busy) return;

    if (!fullName.trim() || !email.trim() || !password) {
      setError("Please fill in all required fields.");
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
      if (status === "unavailable" && authError?.includes("not configured")) {
        throw new Error(authError);
      }

      const data = await signUp({
        email: email.trim(),
        password,
        fullName: fullName.trim(),
      });

      if (data?.cancelled || data?.verified === false || data?.error) {
        setError(
          data?.error?.message ||
            "Signup could not be completed. Please try again.",
        );
        return;
      }

      // If email confirmation is required by Supabase project
      if (data?.user && !data?.session) {
        setIsConfirmationNotice(true);
      } else if (data?.session) {
        if (onSignUpSuccess) {
          onSignUpSuccess();
        } else if (typeof window !== "undefined") {
          window.location.assign("/documents");
        }
      }
    } catch (err) {
      setError(err.message || "Signup failed. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  // Screen shown when user was created but needs to confirm email before signing in
  if (isConfirmationNotice) {
    return (
      <AuthShell title="Check your inbox">
        <p className="fg-auth-confirmed" role="status">
          We sent a confirmation link to <strong>{email}</strong>. Open that
          link to verify your email and activate your account.
        </p>
        {resendNotice && <p role="status">{resendNotice}</p>}
        {error && <p role="alert">{error}</p>}
        <button
          className="fg-button"
          disabled={resending || resendCooldown > 0}
          onClick={handleResendConfirmation}
        >
          {resendCooldown
            ? `Resend available in ${resendCooldown}s`
            : "Resend confirmation email"}
        </button>
        <button
          type="button"
          className="fg-button fg-button--primary"
          onClick={handleNavigateSignIn}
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
      <GoogleSignInButton
        returnTo={returnTo}
        disabled={loading || status === "initializing"}
        onBusyChange={setGoogleLoading}
        onError={setError}
      />
      <div className="fg-auth-divider">
        <span>or use your email</span>
      </div>
      <form className="fg-auth-fields" onSubmit={handleSubmit}>
        <div className="fg-auth-field">
          <label htmlFor="signup-name">Full name</label>
          <input
            id="signup-name"
            name="name"
            autoComplete="name"
            disabled={busy}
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
            disabled={busy}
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
            disabled={busy}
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
          disabled={busy}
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
          onClick={handleNavigateSignIn}
        >
          Sign in
        </button>
      </p>
    </AuthShell>
  );
}

export default SignupPage;
