import Decimal from "decimal.js";

export function compareExact(left, right) {
  return new Decimal(left).comparedTo(right);
}

export function formatExact(value, unit) {
  if (value == null) return "—";
  const amount = new Decimal(value);
  const magnitude = amount.abs();
  const currency = /^[A-Z]{3}$/.test(unit);
  let text;
  if (!amount.isZero() && Math.abs(amount.e) > 60) {
    text = magnitude.toExponential();
  } else {
    const [whole, fraction = ""] = magnitude.toFixed().split(".");
    const integer =
      unit === "INR"
        ? whole
            .replace(/\B(?=(\d\d)+(\d{3})$)/g, ",")
            .replace(/\B(?=\d{3}$)/, ",")
        : whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    const fractionText = currency ? fraction.padEnd(2, "0") : fraction;
    text = fractionText ? `${integer}.${fractionText}` : integer;
  }
  const sign = amount.isNegative() && !amount.isZero() ? "−" : "";
  if (currency) return `${sign}${unit === "INR" ? "₹" : unit + " "}${text}`;
  const suffix = { percent: "%", ratio: "×", months: " mo" }[unit] ?? "";
  return `${sign}${text}${suffix}`;
}
