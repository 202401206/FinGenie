import { lazy } from "react";
import { Navigate, useLocation, useNavigate, useMatch } from "react-router-dom";
import { AuthProvider } from "../context/AuthContext.jsx";
import { useAppAuth } from "./authAdapter.js";
import { Notice } from "../components/ui/Notice.jsx";
import { sanitizeReturnPath } from "../features/auth/utils/urlSecurity.js";
import { RouteContent } from "./RouteContent.jsx";

const LoginPage = lazy(() =>
  import("../features/auth/LoginPage.jsx").then(({ LoginPage }) => ({
    default: LoginPage,
  })),
);
const SignUpPage = lazy(() => import("../features/auth/SignUpPage.jsx"));
export function AppAuthProvider({ children }) {
  const demo = useMatch("/demo");
  return demo ? children : <AuthProvider>{children}</AuthProvider>;
}
function AuthUnavailable({ auth, showDemo = false }) {
  return (
    <Notice
      title="Sign-in service unavailable"
      error={
        auth.error || "Your session could not be verified. Please try again."
      }
      onRetry={
        auth.errorReason === "configuration"
          ? undefined
          : auth.retrySessionVerification
      }
    >
      {showDemo && <a href="/demo">Explore demo</a>}
    </Notice>
  );
}

export function Protected({ children }) {
  const auth = useAppAuth();
  const location = useLocation();
  if (auth.status === "initializing")
    return <Notice title="Checking your session…" />;
  if (auth.status === "unavailable") return <AuthUnavailable auth={auth} />;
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
    returnTo && returnTo !== "/" ? sanitizeReturnPath(returnTo) : "/";
  const reauthenticate =
    new URLSearchParams(location.search).get("reauth") === "1";
  if (auth.status === "authenticated" && !reauthenticate)
    return <Navigate to={safeTarget} replace />;
  if (auth.status === "initializing")
    return <Notice title="Checking your session…" />;
  if (auth.status === "unavailable")
    return <AuthUnavailable auth={auth} showDemo />;
  const form = signup ? (
    <SignUpPage
      returnTo={safeTarget}
      onSignUpSuccess={() =>
        navigate("/login", { state: { returnTo: safeTarget } })
      }
      onNavigateLogin={() =>
        navigate("/login", { state: { returnTo: safeTarget } })
      }
    />
  ) : (
    <LoginPage
      returnTo={safeTarget}
      onNavigateSignUp={() =>
        navigate("/signup", { state: { returnTo: safeTarget } })
      }
      onLoginSuccess={(destination) =>
        navigate(
          safeTarget === "/"
            ? "/"
            : sanitizeReturnPath(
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
      {auth.status === "unauthenticated" &&
        ["expired_session", "identity_mismatch"].includes(auth.errorReason) && (
          <p role="alert">{auth.error}</p>
        )}
      <RouteContent>{form}</RouteContent>
    </>
  );
}
