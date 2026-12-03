import { lazy } from "react";

export const RoutedDashboard = lazy(
  () => import("./workspace/RoutedDashboard.jsx"),
);
export const RoutedSummary = lazy(
  () => import("./workspace/RoutedSummary.jsx"),
);
export const RoutedAssistant = lazy(
  () => import("./workspace/RoutedAssistant.jsx"),
);
export const RoutedTransactions = lazy(
  () => import("./workspace/RoutedTransactions.jsx"),
);
