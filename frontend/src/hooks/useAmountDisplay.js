import { formatCurrency, formatBalance } from "../utils/formatters.js";
import { usePreferences } from "./usePreferences.js";

export const HIDDEN_AMOUNT = "••••";

export function displayAmount(format, privacy, ...values) {
  const amount = format(...values);
  return privacy && amount !== "—" ? HIDDEN_AMOUNT : amount;
}

export function useAmountDisplay() {
  const privacy = Boolean(usePreferences()?.interface?.privacy);
  return {
    privacy,
    currency: (...values) => displayAmount(formatCurrency, privacy, ...values),
    balance: (...values) => displayAmount(formatBalance, privacy, ...values),
  };
}
