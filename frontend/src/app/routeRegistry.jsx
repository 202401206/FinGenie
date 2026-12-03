import {
  ForgotPasswordPage,
  ResetPasswordPage,
  AuthCallbackPage,
} from "../features/auth/index.js";
import {
  RoutedDashboard,
  RoutedSummary,
  RoutedAssistant,
  RoutedTransactions,
} from "./WorkspacePages.jsx";
import { Notice } from "../components/ui/Notice.jsx";
const pages = {
  auth: { ForgotPasswordPage, ResetPasswordPage, AuthCallbackPage },
  dashboard: { DashboardPage: RoutedDashboard },
  summary: { SummaryPage: RoutedSummary },
  assistant: { ChatPage: RoutedAssistant },
  transactions: { TransactionsPage: RoutedTransactions },
};
export function OwnerPage({ feature, name }) {
  const Page = pages[feature]?.[name];
  return Page ? (
    <Page />
  ) : (
    <Notice title="Feature unavailable" error="This page is not available." />
  );
}
