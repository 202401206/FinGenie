import { lazy } from "react";
import {
  RoutedDashboard,
  RoutedSummary,
  RoutedAssistant,
  RoutedTransactions,
} from "./WorkspacePages.jsx";
import { Notice } from "../components/ui/Notice.jsx";
const ForgotPasswordPage = lazy(
  () => import("../features/auth/pages/ForgotPasswordPage.jsx"),
);
const ResetPasswordPage = lazy(
  () => import("../features/auth/pages/ResetPasswordPage.jsx"),
);
const AuthCallbackPage = lazy(
  () => import("../features/auth/pages/AuthCallbackPage.jsx"),
);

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
