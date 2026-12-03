import Decimal from "decimal.js";

const reduction = "reduce_debits_percent_v1";
const cancellation = "cancel_recurring_debits_v1";

export function scenarioPercent(value) {
  if (
    typeof value !== "string" ||
    !/^(?:\d{1,3}(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)
  )
    return null;
  const number = new Decimal(value);
  return number.lte(100) ? number : null;
}

// A known operation is the sole executable instruction. Formula descriptions
// and labels from the response never take part in these calculations.
export function scenarioModel(block) {
  const recurring = block.scenario_id === "recurring_debits";
  const adjusted = ["total_debits", "category_debits"].includes(
    block.scenario_id,
  );
  if (!(
    (recurring && block.operation === cancellation) ||
    (adjusted && block.operation === reduction)
  ))
    return null;

  const parameter = block.parameters[0];
  if (
    adjusted &&
    (block.parameters.length !== 1 ||
      parameter.key !== "reduce_percent" ||
      parameter.unit !== "percent" ||
      parameter.min === null ||
      !new Decimal(parameter.min).eq(0) ||
      parameter.max === null ||
      !new Decimal(parameter.max).eq(100) ||
      parameter.step === null ||
      !new Decimal(parameter.step).eq("0.01") ||
      !scenarioPercent(decimalPercentText(parameter.current_value)) ||
      !scenarioPercent(decimalPercentText(parameter.default)))
  )
    return null;
  if (recurring && block.parameters.length) return null;

  const inputs = Object.fromEntries(
    block.verified_inputs.map(({ key, value }) => [key, new Decimal(value)]),
  );
  const {
    target_spend: target,
    current_total_debit: debit,
    current_net_cash_flow: net,
  } = inputs;
  if (!target.gt(0) || target.gt(debit)) return null;

  // Size the working precision for the complete input span plus percentage multiplication.
  const values = [target, debit, net];
  const high = Math.max(0, ...values.map((value) => value.e));
  const low = Math.min(-2, ...values.map((value) => value.e - value.sd() + 1));
  if (high - low > 4096) return null;
  const Exact = Decimal.clone({ precision: Math.max(28, high - low + 12) });
  const spend = new Exact(target);
  const originalDebit = new Exact(debit);
  const originalNet = new Exact(net);
  const initial = adjusted ? decimalPercentText(parameter.current_value) : null;

  function calculate(value) {
    const percent = adjusted ? scenarioPercent(value) : null;
    if (adjusted && !percent) return null;
    const savings =
      !adjusted || percent.eq(100)
        ? spend
        : Exact.min(
            spend,
            spend
              .times(percent)
              .div(100)
              .toDecimalPlaces(2, Exact.ROUND_HALF_UP),
          );
    return {
      estimated_savings: savings.toString(),
      projected_total_debit: originalDebit.minus(savings).toString(),
      projected_net_cash_flow: originalNet.plus(savings).toString(),
    };
  }

  return { calculate, initial, parameter };
}

export function prepareScenario(block) {
  const model = scenarioModel(block);
  if (!model) return null;
  const expected = model.calculate(model.initial);
  return block.results.every(({ key, value }) =>
    new Decimal(expected[key]).eq(value),
  )
    ? model
    : null;
}

function decimalPercentText(token) {
  const value = new Decimal(token);
  return value.gte(0) && value.lte(100) && value.dp() <= 2
    ? value.toFixed()
    : "";
}
