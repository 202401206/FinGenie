import { Notice } from "../components/ui/Notice.jsx";
const modules = import.meta.glob(
  [
    "../features/dashboard/DashboardPage.jsx",
    "../features/assistant/ChatPage.jsx",
    "../features/auth/ForgotPasswordPage.jsx",
    "../features/auth/ResetPasswordPage.jsx",
    "../features/auth/AuthCallbackPage.jsx",
  ],
  { eager: true },
);
/** Register owner-provided pages; missing exports remain unavailable. */
export function OwnerPage({ feature, name }) {
  const Page = modules[`../features/${feature}/${name}.jsx`]?.default;
  return Page ? (
    <Page />
  ) : (
    <Notice
      title="Feature unavailable"
      error="This page is awaiting its feature owner's integration. Your documents remain available in the library."
    />
  );
}
