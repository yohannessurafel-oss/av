# AVMF CBS: CTMS and NBE changes, run order

Run the SQL files in the Supabase SQL Editor, in this order. Try them on a Supabase branch or a copy first.
Every file can be run again safely.

| # | File | What it does |
|---|------|--------------|
| 1 | avmf_ctms_nbe_migration.sql | New columns and tables, the six CTMS export views, data-quality view, security |
| 2 | cbs-wiring/avmf_cbs_wiring.sql | Ledger defaults, related-party flags, fee-row flagging, repayment verification (checker) |
| 3 | avmf_nbe_mfi_28_2016.sql | NBE directive MFI/28/2016: classification rules, provisioning, quarterly report, limit view |
| 4 | avmf_nbe_report_api.sql | Read-only functions for the Aging and Provisioning Report page |
| 5 | avmf_nbe_limit_check.sql | Article 6 limit check used by the loan application screens |
| 6 | avmf_loan_process.sql | Payment-mode mapping and transaction codes for disbursement, repayment and settlement |
| 7 | ctms-export/avmf_ctms_export.sql | Format-check view used by the export script |

Then copy the files in cbs-wiring/ into the `av` repository (same file names), and add the new pages:
repayment-verification.html, verify-ledger.js, nbe-aging-provisioning.html, nbe-aging-provisioning.js.

Fill in after running: ctms_institution.total_capital, nbe_housing_products, nbe_eligible_collateral_types.
Export for CTMS: ctms-export/export_ctms.py (run on a trusted machine, not in the browser).
