"""Analysis module for FinGenie financial statement processing."""

from app.analysis.balance_sheet_kpis import (
    analyze_balance_sheet,
    calculate_balance_difference,
    calculate_current_ratio,
    calculate_working_capital,
    serialize_analysis_result,
)
from app.analysis.bank_kpis import (
    CALCULATION_ID_AVERAGE_MONTHLY_EXPENSES,
    CALCULATION_ID_HIGHEST_EXPENSE_MONTH,
    CALCULATION_ID_HIGHEST_INCOME_MONTH,
    CALCULATION_ID_MOM_CASH_FLOW_CHANGE,
    CALCULATION_ID_MONTHLY_CASH_FLOW,
    analyze_bank_statement,
    calculate_average_monthly_expenses,
    calculate_closing_balance,
    calculate_highest_expense_month,
    calculate_highest_income_month,
    calculate_monthly_cash_flow,
    calculate_net_cash_flow,
    calculate_opening_balance,
    calculate_total_credit,
    calculate_total_debit,
)
from app.analysis.duplicate_detector import (
    CALCULATION_ID_DUPLICATE_DETECTOR,
    detect_duplicate_transactions,
)
from app.analysis.recurring_detector import (
    CALCULATION_ID_RECURRING_DETECTOR,
    detect_recurring_transactions,
)
from app.analysis.spending_category_analyzer import (
    CALCULATION_ID_SPENDING_CATEGORIES,
    analyze_spending_categories,
)
from app.analysis.unusual_detector import (
    CALCULATION_ID_UNUSUAL_DETECTOR,
    detect_unusual_transactions,
)

__all__ = [
    "calculate_working_capital",
    "calculate_current_ratio",
    "calculate_balance_difference",
    "analyze_balance_sheet",
    "serialize_analysis_result",
    "analyze_bank_statement",
    "calculate_closing_balance",
    "calculate_net_cash_flow",
    "calculate_opening_balance",
    "calculate_total_credit",
    "calculate_total_debit",
    "calculate_monthly_cash_flow",
    "calculate_highest_income_month",
    "calculate_highest_expense_month",
    "calculate_average_monthly_expenses",
    "CALCULATION_ID_MONTHLY_CASH_FLOW",
    "CALCULATION_ID_HIGHEST_INCOME_MONTH",
    "CALCULATION_ID_HIGHEST_EXPENSE_MONTH",
    "CALCULATION_ID_AVERAGE_MONTHLY_EXPENSES",
    "CALCULATION_ID_MOM_CASH_FLOW_CHANGE",
    "detect_duplicate_transactions",
    "CALCULATION_ID_DUPLICATE_DETECTOR",
    "detect_recurring_transactions",
    "CALCULATION_ID_RECURRING_DETECTOR",
    "analyze_spending_categories",
    "CALCULATION_ID_SPENDING_CATEGORIES",
    "detect_unusual_transactions",
    "CALCULATION_ID_UNUSUAL_DETECTOR",
]
