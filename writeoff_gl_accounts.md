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

## Step 2: create the accounts (parent groups first if they do not exist), then register their roles
The Admin Console has no screen for system roles, so register them with SQL after the accounts exist:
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
Interest in Suspense is only needed if you accrue interest on loans that are more than 90 days past due
(NBE MFI/28/2016 art. 10: such interest is income only when collected in cash). If interest is recognised when collected, skip it.
