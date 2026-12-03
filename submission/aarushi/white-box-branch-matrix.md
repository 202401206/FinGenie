# Balance Sheet Analytics White-Box Branch & Condition Matrix

**Module:** `backend/app/analysis/balance_sheet_kpis.py`  
**Test Suite:** `backend/tests/analysis/test_balance_sheet_kpis.py`  
**Verified Coverage:** **185 / 185 statements (100%)** and **78 / 78 branches (100%)** across **17 passing tests**

| Function / Helper | Branches & Defensive Conditions Covered | Verifying Test Case(s) |
| --- | --- | --- |
| `_to_decimal` | `None` / `""`, `bool` rejection, comma-stripped strings, whitespace-only strings, `InvalidOperation`, non-finite `NaN` / `Infinity` rejection | `test_defensive_type_checks_dirty_corrupt_data`, `test_helper_decimal_metadata_and_extraction_guards` |
| `_is_valid_source_row` | Positive `int` (`>= 1`) vs. `0`, negative, and `bool` rejection | `test_helper_decimal_metadata_and_extraction_guards` |
| `_get_document_metadata` | Non-`dict` root, non-`dict` `source_metadata`, valid `document_id` and `sheet_name` | `test_helper_decimal_metadata_and_extraction_guards`, `test_working_capital_contract_fixture` |
| `_extract_line_items_total` | Non-`list` items, non-`dict` entries, invalid values, valid vs. invalid `source_row` | `test_defensive_type_checks_dirty_corrupt_data`, `test_helper_decimal_metadata_and_extraction_guards` |
| `_get_positive_unit_scale` | Missing `unit_scale`, `0`, negative scales, formatted positive scales (`"1,000"`) | `test_balance_sheet_various_unit_scales`, `test_non_positive_unit_scale_and_reliability_precedence` |
| `calculate_working_capital` | Non-`dict` input, missing/non-positive `unit_scale`, missing `assets`/`liabilities`, positive & negative working capital with `Decimal` scaling | `test_working_capital_contract_fixture`, `test_kpi_unavailable_and_pipeline_branches`, `test_negative_working_capital_and_decimal_precision`, `test_non_positive_unit_scale_and_reliability_precedence` |
| `calculate_current_ratio` | Non-`dict` input, missing `assets`/`liabilities`, zero-division guard (`current_liabilities == 0`), empty vs. populated `source_refs` | `test_current_ratio_contract_fixture`, `test_current_ratio_zero_division_guard`, `test_kpi_unavailable_and_pipeline_branches` |
| `calculate_balance_difference` | Non-`dict` input, missing sections, missing `total` fields, balanced (`0`) vs. unbalanced reconciliation | `test_balance_difference_contract_fixture`, `test_unbalanced_balance_sheet_triggers_unreliable_warning`, `test_kpi_unavailable_and_pipeline_branches` |
| `analyze_balance_sheet` | Non-`dict` fallback, missing currency (`unreliable`), missing/non-positive `unit_scale` (`insufficient_data` precedence), optional `include_current_ratio=True`, unavailable diff reason vs. empty reason | `test_analyze_balance_sheet_full_contract_envelope`, `test_missing_currency_triggers_unreliable`, `test_missing_unit_scale_triggers_insufficient_data`, `test_kpi_unavailable_and_pipeline_branches`, `test_non_positive_unit_scale_and_reliability_precedence` |
| `serialize_analysis_result` | Non-`dict` envelope, missing/non-`list` metrics, non-`dict` metric entries, integral vs. fractional `Decimal`, `None` and pre-serialized `int` values | `test_serialize_balance_sheet_analysis_result`, `test_serialize_analysis_result_edge_branches`, `test_analyze_balance_sheet_matches_contract_example_exactly` |
