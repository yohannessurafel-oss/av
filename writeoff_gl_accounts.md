# GL accounts for loan write-off, provisioning and recovery

## What you already have, and what is missing
Each lending product already carries `gl_loan_receivable_code` and `gl_interest_receivable_code` (Admin Console, Lending Products).
Write-offs use those two accounts as they are. **Do not create new ones for them.**
These accounts are missing: the provision, the provision expense, the recoveries income, and (optionally) interest suspense.

## Suggested accounts (create in Admin Console > GL accounts)
| Code | Name | Type | Normal side | Parent (group) | Required |
|------|------|------|-------------|----------------|----------|
| 11309001 | Loan Loss Provision (Allowance for Loan Losses) | ASSET (contra) | C | 1130 Loans and Advances | Yes |
| 52101001 | Loan Loss Provision Expense | EXPENSE | D | 5210 Provision and Impairment Expenses | Yes |
| 41201001 | Recoveries on Loans Written Off | INCOME | C | 4120 Other Operating Income | Yes |
| 21409001 | Interest in Suspense (Non-performing Loans) | LIABILITY | C | 2140 Interest Suspense and Other Liabilities | Optional |

Numbering assumption: your cash accounts are 8 digits starting `1110` (Main Cash = 11101004), so I read the code as a 4-digit
group plus a 4-digit account, with the first digit as the class (1 assets, 2 liabilities, 4 income, 5 expense).
I could only see the asset side. **If your parent groups use other codes, keep the 4-digit account part (9001 / 1001) and change the group.**
Use the checks below first.

## Step 1: check the codes are free and the layout matches (Supabase SQL Editor, read-only)
```sql
select gl_account_code, account_name_title, account_type, normal_side, parent_account_code
from chart_of_accounts order by gl_account_code;                     -- is class 1/2/4/5 what I assumed?

select gl_account_code from chart_of_accounts
where gl_account_code in ('11309001','52101001','41201001','21409001');   -- must return no rows

select account_role, gl_account_code from system_gl_account_registry order by 1;   -- roles already registered
```

## Step 2: create the accounts and register their roles
**Easiest: Admin Console > GL Roles** (needs `avmf_admin_settings.sql`). Press Configure on each role: the suggested code and name are filled in,
the screen creates the account if it does not exist and checks its type and normal side. Create the parent groups first (Chart of Accounts tab) if you want them.

SQL alternative, after the accounts exist:
```sql
insert into system_gl_account_registry (account_role, gl_account_code, account_description, is_mandatory) values
 ('LOAN_LOSS_PROVISION','11309001','Allowance for loan losses (contra asset)', true),
 ('PROVISION_EXPENSE',  '52101001','Loan loss provision expense',              true),
 ('WRITEOFF_RECOVERY',  '41201001','Recoveries on loans written off',          true),
 ('INTEREST_SUSPENSE',  '21409001','Interest suspended on non-performing loans', false)
on conflict (account_role) do update
  set gl_account_code = excluded.gl_account_code, account_description = excluded.account_description;
```
The write-off and provisioning screens will read the codes from these roles. If you choose different codes,
register those instead; nothing else needs to change.

## The entries these accounts support
| Event | Debit | Credit |
|-------|-------|--------|
| Quarterly provision top-up (to at least the NBE required amount) | Provision Expense | Loan Loss Provision |
| Write off a loan: principal | Loan Loss Provision | The product's Loan Receivable |
| Write off a loan: interest and penalties receivable | Loan Loss Provision (or Interest in Suspense) | The product's Interest Receivable |
| Write-off larger than the provision held | Provision Expense (the shortfall) | Loan Loss Provision |
| Cash recovered after write-off | Cash or Bank | Recoveries on Loans Written Off |
| Release of excess provision | Loan Loss Provision | Provision Expense |

The Loan Loss Provision balance is a credit inside the assets section. That is normal for a contra account.
**Interest in Suspense is needed.** Your disbursement function books the whole term's interest as income on the day of disbursement
(Dr Interest Receivable / Cr Interest Income). NBE MFI/28/2016 art. 10 says interest on a non-performing loan (over 90 days past due) is income only when collected in cash,
so when a loan becomes non-performing the interest not yet collected has to be taken out of income (Dr Interest Income / Cr Interest in Suspense) and released as it is collected.
The write-off and NPL screens I build next will do this; create the account now.

**Check the code numbers against your chart first.** Your own functions use codes such as `CASH`, `11100`, `13100` and `41100`
(`41100` is your deposit-liability account, so a class-4 code may mean liabilities in your chart, not income). Run
`select gl_account_code, account_name_title, account_type from chart_of_accounts order by 1;` and choose codes that fit the pattern you actually use.
The suggested codes are only suggestions; the roles, not the numbers, are what the system reads.
