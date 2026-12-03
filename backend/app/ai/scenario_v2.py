"""Reproducible bank statement what-if operations for AI V2."""

from decimal import ROUND_HALF_UP, Decimal, InvalidOperation, localcontext

from app.ai.tools import SourceRef, ToolResult

CALCULATION_ID = "bank.simulate_scenario.v2"
STEP = Decimal("0.01")


def simulate(data, arguments, run):
    """Use report totals as inputs and round the reduction once."""
    currency = data["currency"]
    category = str(arguments.get("reduce_category") or "").strip()
    merchant = str(arguments.get("cancel_keyword") or "").strip()
    raw_percent = arguments.get("reduce_percent")

    def unavailable(reason):
        return ToolResult(
            name="bank_simulate_scenario",
            value=None,
            unit=currency,
            calculation_id=CALCULATION_ID,
            status="unavailable",
            reason=reason,
        )

    if (merchant and (category or raw_percent is not None)) or (
        not merchant and raw_percent is None
    ):
        return unavailable(
            "Specify a percentage for total or category debits, or identify a recurring debit stream."
        )
    pct = None
    if not merchant:
        try:
            pct = Decimal(str(raw_percent))
        except InvalidOperation:
            return unavailable("Reduction must be a decimal percentage from 0 to 100.")
        if not pct.is_finite() or not 0 <= pct <= 100 or pct % STEP != 0:
            return unavailable(
                "Reduction must be between 0 and 100 in increments of 0.01 percentage points."
            )

    debit, net = run("bank_total_debit"), run("bank_net_cash_flow")
    if debit.status != "available" or net.status != "available":
        return unavailable("Verified debit and net cash flow totals are required.")
    scope, label, target, source = (
        "total_debits",
        "All recorded debits",
        debit.value,
        debit,
    )
    target_refs = debit.source_refs
    if category or merchant:
        source = run(
            "bank_spending_categories" if category else "bank_recurring_transactions"
        )
        if source.status != "available":
            return unavailable("The requested debit target could not be verified.")
        if category:
            scope = "category_debits"
            matches = [
                c
                for c in source.report["categories"]
                if c["category"].casefold() == category.casefold() and c["amount"] > 0
            ]
        else:
            scope = "recurring_debits"
            matches = [
                s
                for s in source.report["recurring_streams"]
                if s["direction"] == "debit"
                and merchant.casefold() in s["description"].casefold()
            ]
        if len(matches) != 1:
            return unavailable(
                "No unique recorded category or recurring debit stream matches the requested target."
            )
        match = matches[0]
        label = match["category" if category else "description"]
        target = match["amount" if category else "total_amount"]
        target_refs = [SourceRef(**ref) for ref in match["source_refs"]]

    if not 0 < target <= debit.value:
        return unavailable(
            "The target does not reconcile to recorded statement debits."
        )
    with localcontext() as ctx:
        ctx.prec = max(
            28,
            *(
                len(x.as_tuple().digits) + abs(x.adjusted()) + 8
                for x in (target, debit.value, net.value)
            ),
        )
        reduction = (
            target
            if pct is None or pct == 100
            else min(
                target, (target * pct / 100).quantize(STEP, rounding=ROUND_HALF_UP)
            )
        )
        projected_debit = debit.value - reduction
        projected_net = net.value + reduction
    return ToolResult(
        name="bank_simulate_scenario",
        value=reduction,
        unit=currency,
        calculation_id=CALCULATION_ID,
        source_refs=target_refs + debit.source_refs + net.source_refs,
        report={
            "scope": scope,
            "target_label": label,
            "target_spend": target,
            "target_refs": target_refs,
            "target_calculation": source.calculation_id,
            "debit_tool": debit,
            "net_tool": net,
            "reduce_percent": pct,
            "estimated_savings": reduction,
            "projected_total_debit": projected_debit,
            "projected_net_cash_flow": projected_net,
            "period_start": data.get("period_start"),
            "period_end": data.get("period_end"),
        },
    )
