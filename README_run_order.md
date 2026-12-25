# AVMF CBS: CTMS and NBE changes, run order

Run the SQL files in the Supabase SQL Editor, in this order. Try them on a Supabase branch or a copy first.
Every file can be run again safely, in any order after the first install: an older file never overwrites a newer function.
If you ran an earlier version of files 2, 3 or 6, run them again: they now fix a permission problem (see below).

| # | File | What it does |
|---|------|--------------|
| 1 | avmf_ctms_nbe_migration.sql | New columns and tables, the six CTMS export views, data-quality view, security |
| 2 | cbs-wiring/avmf_cbs_wiring.sql | Ledger defaults, related-party flags, fee-row flagging, repayment verification (checker) |
| 3 | avmf_nbe_mfi_28_2016.sql | NBE directive MFI/28/2016: classification rules, provisioning, quarterly report, limit view |
| 4 | avmf_nbe_report_api.sql | Read-only functions for the Aging and Provisioning Report page |
| 5 | avmf_nbe_limit_check.sql | Article 6 limit check used by the loan application screens |
| 6 | avmf_loan_process.sql | Payment-mode mapping and transaction codes for disbursement, repayment and settlement |
| 7 | ctms-export/avmf_ctms_export.sql | Format-check view used by the export script |
| 8 | avmf_admin_settings.sql | Admin Console: GL Roles tab, NBE Settings tab, readiness checklist, change history |
| 9 | avmf_staff_registry.sql | Staff table (the source of staff IDs), Admin Console Staff tab, optional enforcement |
| 10 | avmf_signin.sql | Sign-in: identity taken from the verified login, admin-only changes, "Require sign-in" switch |
| 11 | avmf_staff_roles.sql | Role catalogue (001, 002, ...), Change role with history, system-administrator flag |
| 12 | avmf_delinquency_stamp.sql | Makes your Delinquency refresh record when it ran (needed by the NBE quarter report). Undo file included |

Then copy the files in cbs-wiring/ into the `av` repository (same file names), and add the new pages:
repayment-verification.html, verify-ledger.js, nbe-aging-provisioning.html, nbe-aging-provisioning.js.
admin-console.html and admin-console.js replace the existing files (two new tabs: GL Roles and NBE Settings).

Fill in after running, in Admin Console > NBE Settings: total capital, housing products, eligible collateral types.
The write-off and provisioning accounts are set in Admin Console > GL Roles (see writeoff_gl_accounts.md).
Export for CTMS: ctms-export/export_ctms.py (run on a trusted machine, not in the browser).

## Notes on the latest versions
- Files 2, 3 and 6 now run their trigger functions with the owner's rights. Without that, a posting made with the public key
  could fail with "permission denied for function ctms_request_header".
- Staff IDs: until the CBS has sign-in, people still type their ID. After file 9 and registering staff in Admin Console > Staff,
  switch enforcement on to refuse IDs that are not registered and active.

## Sign-in (see SIGN_IN_ROLLOUT.md for the full steps)
- New files: `cbs-signin/` (auth-guard.js, login-cbs.html, login-cbs.js, add_auth_guard.py).
- Optional protection, run last and only after sign-in works: `security/` (audit, lockdown, staff-only rule, and their undo files).
- Pages in `cbs-wiring/` already include the guard. For all other pages run `python add_auth_guard.py` in the repository root.

## Roles and administrators (file 11)
- A person's **job role** comes from the catalogue (the ten roles on your Change Role screen are loaded; add the rest in Admin Console > Staff > Roles).
- **System administrator** is a separate yes/no flag, not a role. Only administrators can change settings, staff, roles and GL accounts.
- First administrator, if the Admin Console cannot be used yet (SQL Editor): `update public.staff_registry set is_admin = true where staff_code = 'AVMF0001';`
- Files 9, 10 and 11 were updated together: if you ran earlier versions of 9 and 10, run 9, 10 and then 11 again. Anyone who had the role text "Admin" keeps administrator permission.

## Checked against your live database (function definitions and schema you sent)
Your database already had most of these files, but **five functions were older versions** without the sign-in protection
(`ctms_loan_ledger_defaults`, `verify_loan_ledger_entries`, `admin_gl_role_set`, `admin_nbe_settings_save`, `admin_log_setting`).
Until they are updated, "Require sign-in" would not protect postings, verification or those two settings screens.
- **Run again, in this order:** file 2 (`cbs-wiring/avmf_cbs_wiring.sql`), 3 (`avmf_nbe_mfi_28_2016.sql`), 4 (`avmf_nbe_report_api.sql`), 6 (`avmf_loan_process.sql`), 8 (`avmf_admin_settings.sql`), 10 (`avmf_signin.sql`), then the new file 12.
- The switch now **refuses to turn on** until every protected function is up to date, and says which one is missing.
- Check any time: `select jsonb_pretty(public.admin_signin_selfcheck());`
- Optional, after sign-in works: `security/avmf_gate_core_rpcs.sql` puts the same protection on your own core functions
  (create loan, change loan status, open account, day-count refresh, trial balance). Undo file included.
