import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { AuthProvider as LegacyProvider } from "../context/AuthContext.jsx";
import { LoginPage } from "../features/auth/LoginPage.jsx";
import { SignUpPage } from "../features/auth/SignUpPage.jsx";
import { authContract, useAppAuth } from "./authAdapter.js";
import { Notice } from "../components/ui/Notice.jsx";
import { sanitizeReturnPath } from "../features/auth/utils/urlSecurity.js";
const Provider = authContract?.AuthProvider ?? LegacyProvider;
export function AppAuthProvider({ children }) {
  return <Provider>{children}</Provider>;
}
export function Protected({ children }) {
  const auth = useAppAuth();
  const location = useLocation();
  if (auth.status === "initializing")
    return <Notice title="Checking your session…" />;
  if (auth.status === "unavailable")
    return (
      <Notice
        title="Sign-in service unavailable"
        error="Your session could not be verified. Try again after the service is configured or restored."
        onRetry={auth.retrySessionVerification}
      />
    );
  if (auth.status !== "authenticated")
    return (
      <Navigate
        to="/login"
        state={{ returnTo: location.pathname + location.search }}
        replace
      />
    );
  return children;
}
export function AuthEntry({ signup = false }) {
  const auth = useAppAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const returnTo =
    location.state?.returnTo ??
    new URLSearchParams(location.search).get("returnTo");
  const safeTarget =
    typeof returnTo === "string" &&
    returnTo.startsWith("/") &&
    !returnTo.startsWith("//") &&
    !Array.from(returnTo).some(
      (character) => character === "\\" || character.charCodeAt(0) < 32,
    ) &&
    !/^\/(login|signup|auth|reset-password|forgot-password)/.test(returnTo)
      ? returnTo
      : "/documents";
  const reauthenticate =
    new URLSearchParams(location.search).get("reauth") === "1";
  if (auth.status === "authenticated" && !reauthenticate)
    return <Navigate to={safeTarget} replace />;
  if (auth.status === "initializing")
    return <Notice title="Checking your session…" />;
  if (auth.status === "unavailable")
    return (
      <Notice
        title="Sign-in service unavailable"
        error="Configure the public Supabase connection before signing in."
        onRetry={auth.retrySessionVerification}
      />
    );
  const form = signup ? (
    <SignUpPage
      onSignUpSuccess={() =>
        navigate("/login", { state: { returnTo: safeTarget } })
      }
      onNavigateLogin={() =>
        navigate("/login", { state: { returnTo: safeTarget } })
      }
    />
  ) : (
    <LoginPage
      defaultReturnTo={safeTarget}
      onNavigateSignUp={() =>
        navigate("/signup", { state: { returnTo: safeTarget } })
      }
      onLoginSuccess={(destination) =>
        navigate(
          sanitizeReturnPath(
            typeof destination === "string" ? destination : safeTarget,
          ),
        )
      }
      onNavigateForgotPassword={() =>
        navigate(`/forgot-password?returnTo=${encodeURIComponent(safeTarget)}`)
      }
      onEnableDemoMode={() => navigate("/demo")}
    />
  );
  return (
    <>
      {location.state?.logoutNotice && (
        <p role="alert" data-testid="logout-notice">
          {location.state.logoutNotice}
        </p>
      )}
      {form}
    </>
  );
}
