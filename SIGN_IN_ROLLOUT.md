# Sign-in rollout for the AVMF CBS

Do the phases in order. Each phase can be reversed (see the end).

## Phase 0: Supabase dashboard settings (about 10 minutes)
1. **Switch off public sign-ups.** Authentication > Sign In / Providers > Email: turn off "Allow new users to sign up".
   If you skip this, anyone can create a login. (The staff-only rule in Phase 5 would still keep them out of your data, but do both.)
2. **Add the sign-in page address.** Authentication > URL Configuration: set Site URL to your CBS site and add
   `https://<your-cbs-site>/login-cbs.html` to Redirect URLs. Password-reset emails need this.
3. **Password rules.** Authentication > Sign In / Providers > Email: minimum length 10 or more. Turn on leaked-password protection if your plan has it.
4. **Create the logins.** Authentication > Users > Add user (email and password, or send an invite). One login per person. Never share a login.

## Phase 1: Database
Run the SQL files in the order in `README_run_order.md`, ending with `avmf_staff_registry.sql` then `avmf_signin.sql`.
Nothing changes for users yet: sign-in is not required until Phase 4.

## Phase 2: Staff and logins
Admin Console > Staff:
- Add each person (staff ID such as AVMF0001, name, branch, role).
- Choose their login under "Login user".
- Make at least one person a **system administrator** (the "Make admin" button on their row; or, before the screen is available, `update public.staff_registry set is_admin = true where staff_code = 'AVMF0001';`) and link their login. Only an administrator can change settings once sign-in is required.
- Give each person their job role from the role catalogue. Administrators change a role later with **Change role**; it is recorded with the date and reason.

## Phase 3: Put the sign-in on the pages
1. Copy into the repository root: `auth-guard.js`, `login-cbs.html`, `login-cbs.js`, `add_auth_guard.py`, and the updated files from `cbs-wiring/`.
2. In the repository root run `python add_auth_guard.py`. It adds `<script src="auth-guard.js"></script>` to every page except the login pages.
   `python add_auth_guard.py --check` lists pages without it; `--remove` takes it out again.
3. Commit and publish. Every page now sends people who are not signed in to the sign-in page.
   To try it quietly first, set `REQUIRE_LOGIN = false` at the top of `auth-guard.js`: pages stay open as before, but anyone who signs in is already recorded under their own ID.

## Phase 4: Require sign-in
Sign in as the Admin, open Admin Console > Staff and press **Require sign-in**.
From then on the database refuses postings, verifications and admin changes unless an active, linked staff member is signed in,
and admin changes also need the system-administrator permission. It will not switch on if no Admin login is linked, so you cannot lock yourself out.

## Phase 5: Close the public-key door (strongly recommended)
Until this phase, someone holding the public key could still talk to the database directly and skip the login page.
Run these in the SQL Editor, on a copy of the project first:
1. `security/avmf_security_audit.sql`, then `select * from public.admin_security_audit() order by 1,2,3;` and read it.
2. `security/avmf_lockdown_anon.sql`: takes away everything the public key can do. It stops by itself if sign-in is not required
   or a rule would lock out signed-in users.
3. `security/avmf_staff_only_rls.sql`: from then on a signed-in user must also be an active staff member to touch any table.
Undo files: `avmf_lockdown_undo.sql` and `avmf_staff_only_rls_undo.sql`.

## Checklist before you rely on it
- [ ] An Admin, a loan officer and a cashier can each sign in and open their screens.
- [ ] A non-administrator gets "needs a system administrator" when trying to change a setting.
- [ ] Posting a repayment shows the cashier's own staff ID on the entry, even if another ID is typed.
- [ ] A cashier cannot verify their own repayment.
- [ ] A deactivated staff member is sent back to the sign-in page within five minutes.
- [ ] After 30 minutes of inactivity the page signs out.
- [ ] "Forgot your password" sends an email and the new password works.
- [ ] Signing out in one tab signs out the others.

## If something goes wrong
- Page redirects in a loop: set `REQUIRE_LOGIN = false` in `auth-guard.js`, or run `python add_auth_guard.py --remove`.
- Nobody can post: in the SQL Editor run `update public.ctms_institution set require_signin = false;` (the SQL Editor is never blocked).
- Locked out after Phase 5: run the undo files.

## What this does not do
- **No second factor.** Passwords only. Supabase supports authenticator-app MFA; it can be added later.
- **Staff are not separated by job role** except for admin settings (the roles are recorded, but do not yet limit which screens a person can use). Any active staff member can open any screen and edit any table the screens use,
  including the chart of accounts and lending products. Role-based permissions are the natural next step.
- **The session is kept in the browser**, as with most web apps. Keep third-party scripts off the CBS pages.
- The old `login.html` and `login22.html` are no longer used by the CBS.
