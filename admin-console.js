/* ═══════════════════════════════════════════════════════════
   Africa Village Microfinance — Admin Console
   admin-console.js  v1.0
   Tables: branchregistry, lendingproductparametermatrix, chart_of_accounts
   GL Roles and NBE Settings tabs use the admin_* functions from avmf_admin_settings.sql
═══════════════════════════════════════════════════════════ */

'use strict';

const SUPABASE_URL = 'https://oxzthrubidohuwwhxsrk.supabase.co';
const SUPABASE_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im94enRocnViaWRvaHV3d2h4c3JrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU2MzExMTIsImV4cCI6MjA5MTIwNzExMn0.6NrwYlDDVzYZNouknbdPGtvNb_0GLkT12T370fyPRyA';

async function sbFetch(path, options = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    method: options.method || 'GET',
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: `Bearer ${SUPABASE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: options.prefer || 'return=representation',
      ...(options.headers || {})
    },
    body: options.body
  });
  const text = await res.text();
  if (!res.ok) throw new Error(text || `HTTP ${res.status}`);
  return text ? JSON.parse(text) : null;
}

const toastEl = document.getElementById('toastNotification');
let _toastTimer = null;
function toast(msg, type = '', duration = 3500) {
  if (!toastEl) return;
  toastEl.textContent = msg;
  toastEl.className = `toast show ${type}`;
  clearTimeout(_toastTimer);
  _toastTimer = setTimeout(() => { toastEl.className = 'toast'; }, duration);
}

(function initDate() {
  const el = document.getElementById('systemDate');
  if (el) el.textContent = new Date().toLocaleDateString('en-ET', {
    weekday: 'short', year: 'numeric', month: 'short', day: 'numeric'
  });
})();

/* ── Tab switching ──────────────────────────────────────── */
document.querySelectorAll('.adm-tab').forEach(tab => {
  tab.addEventListener('click', function () {
    document.querySelectorAll('.adm-tab').forEach(t => t.classList.remove('active'));
    document.querySelectorAll('.adm-panel').forEach(p => p.classList.remove('active'));
    this.classList.add('active');
    document.getElementById('panel-' + this.dataset.tab)?.classList.add('active');
  });
});

const fmt = n => parseFloat(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/* ═══════════════════════════════════════════════════════════
   BRANCHES
   Only branch_id / branch_name are used — the only columns
   confirmed against the live schema this session (they're the
   only ones ever selected in every other module's branch
   dropdown). Add more fields once real column names are known.
═══════════════════════════════════════════════════════════ */
let _branchSelected = null;

async function loadBranches() {
  const tbody = document.querySelector('#branchTable tbody');
  try {
    const rows = await sbFetch('branchregistry?select=branch_id,branch_name&order=branch_id.asc');
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="3" class="text-center gray-text italic">No branches found.</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map(b => `
      <tr data-id="${b.branch_id}">
        <td><code>${b.branch_id}</code></td>
        <td>${b.branch_name || ''}</td>
        <td><span class="search-btn" onclick="selectBranch('${b.branch_id}','${(b.branch_name || '').replace(/'/g, "\\'")}')">✏️</span></td>
      </tr>
    `).join('');
  } catch (e) {
    tbody.innerHTML = `<tr><td colspan="3" class="text-center" style="color:#b3261e;">Error: ${e.message}</td></tr>`;
  }
}

function selectBranch(id, name) {
  _branchSelected = id;
  document.getElementById('fBranchId').value = id;
  document.getElementById('fBranchId').readOnly = true;
  document.getElementById('fBranchName').value = name;
  document.querySelectorAll('#branchTable tbody tr').forEach(tr =>
    tr.classList.toggle('selected', tr.dataset.id === id));
}

document.getElementById('btnBranchNew').addEventListener('click', () => {
  _branchSelected = null;
  document.getElementById('fBranchId').value = '';
  document.getElementById('fBranchId').readOnly = false;
  document.getElementById('fBranchName').value = '';
  document.querySelectorAll('#branchTable tbody tr').forEach(tr => tr.classList.remove('selected'));
});

document.getElementById('btnBranchSave').addEventListener('click', async () => {
  const branch_id = document.getElementById('fBranchId').value.trim();
  const branch_name = document.getElementById('fBranchName').value.trim();
  if (!branch_id || !branch_name) return toast('Branch ID and Name are both required.', 'warning');

  try {
    if (_branchSelected) {
      await sbFetch(`branchregistry?branch_id=eq.${encodeURIComponent(_branchSelected)}`, {
        method: 'PATCH', prefer: 'return=minimal',
        body: JSON.stringify({ branch_name })
      });
      toast(`Branch ${branch_id} updated.`, 'success');
    } else {
      await sbFetch('branchregistry', {
        method: 'POST', prefer: 'return=minimal',
        body: JSON.stringify({ branch_id, branch_name })
      });
      toast(`Branch ${branch_id} created.`, 'success');
    }
    document.getElementById('btnBranchNew').click();
    loadBranches();
  } catch (e) {
    toast('Save failed: ' + e.message, 'error');
  }
});

document.getElementById('btnBranchDelete').addEventListener('click', async () => {
  if (!_branchSelected) return toast('Select a branch first.', 'warning');
  if (!confirm(`Delete branch ${_branchSelected}? This cannot be undone, and will fail if other records (loans, accounts, staff) still reference it.`)) return;
  try {
    await sbFetch(`branchregistry?branch_id=eq.${encodeURIComponent(_branchSelected)}`, { method: 'DELETE', prefer: 'return=minimal' });
    toast('Branch deleted.', 'success');
    document.getElementById('btnBranchNew').click();
    loadBranches();
  } catch (e) {
    toast('Delete failed — likely still referenced by other records: ' + e.message, 'error');
  }
});

/* ═══════════════════════════════════════════════════════════
   LENDING PRODUCTS
   gl_loan_receivable_code / gl_interest_receivable_code are
   REQUIRED — post_loan_disbursement/repayment/settlement all
   RAISE EXCEPTION if either is missing for the product being
   used, so a product saved without both is not usable yet.
═══════════════════════════════════════════════════════════ */
let _productSelected = null;
let _glAccountOptions = [];

async function loadGlAccountOptionsForDropdowns() {
  const rows = await sbFetch('chart_of_accounts?select=gl_account_code,account_name_title&order=gl_account_code.asc');
  _glAccountOptions = rows;
  const optHtml = '<option value="">– Select GL Account –</option>' +
    rows.map(a => `<option value="${a.gl_account_code}">${a.account_name_title} (${a.gl_account_code})</option>`).join('');
  document.getElementById('fLoanRecCode').innerHTML = optHtml;
  document.getElementById('fInterestRecCode').innerHTML = optHtml;
}

async function loadProducts() {
  const tbody = document.querySelector('#productTable tbody');
  try {
    const rows = await sbFetch('lendingproductparametermatrix?select=product_code_id,product_name_title,maximum_permissible_limit,base_interest_rate,default_term_months,tax_rate_percentage,penalty_rate_daily,grace_period_days,interest_calculation_method,early_settlement_penalty_rate,security_requirement,gl_loan_receivable_code,gl_interest_receivable_code&order=product_code_id.asc');
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="text-center gray-text italic">No products found.</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map(p => `
      <tr data-id="${p.product_code_id}">
        <td><code>${p.product_code_id}</code></td>
        <td>${p.product_name_title || ''}</td>
        <td class="text-right">${fmt(p.maximum_permissible_limit)}</td>
        <td>${p.gl_loan_receivable_code
          ? `<code>${p.gl_loan_receivable_code}</code>`
          : '<span style="color:#b3261e;">⚠ missing</span>'}</td>
        <td>${p.gl_interest_receivable_code
          ? `<code>${p.gl_interest_receivable_code}</code>`
          : '<span style="color:#b3261e;">⚠ missing</span>'}</td>
        <td><span class="search-btn" onclick='selectProduct(${JSON.stringify(p).replace(/'/g, "&apos;")})'>✏️</span></td>
      </tr>
    `).join('');
  } catch (e) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center" style="color:#b3261e;">Error: ${e.message}</td></tr>`;
  }
}

function selectProduct(p) {
  _productSelected = p.product_code_id;
  document.getElementById('fProductCode').value = p.product_code_id;
  document.getElementById('fProductCode').readOnly = true;
  document.getElementById('fProductName').value = p.product_name_title || '';
  document.getElementById('fMaxLimit').value = p.maximum_permissible_limit ?? '';
  document.getElementById('fBaseRate').value = p.base_interest_rate ?? '0.00';
  document.getElementById('fTermMonths').value = p.default_term_months ?? '12';
  document.getElementById('fTaxRate').value = p.tax_rate_percentage ?? '0.00';
  document.getElementById('fPenaltyDaily').value = p.penalty_rate_daily ?? '0.00025';
  document.getElementById('fGracePeriod').value = p.grace_period_days ?? '5';
  document.getElementById('fCalcMethod').value = p.interest_calculation_method || 'declining_balance_actual_365';
  document.getElementById('fEarlyPenalty').value = p.early_settlement_penalty_rate ?? '0.02';
  document.getElementById('fSecurityReq').value = p.security_requirement || 'ANY';
  document.getElementById('fLoanRecCode').value = p.gl_loan_receivable_code || '';
  document.getElementById('fInterestRecCode').value = p.gl_interest_receivable_code || '';
  document.querySelectorAll('#productTable tbody tr').forEach(tr =>
    tr.classList.toggle('selected', tr.dataset.id === p.product_code_id));
}

document.getElementById('btnProductNew').addEventListener('click', () => {
  _productSelected = null;
  document.getElementById('fProductCode').value = '';
  document.getElementById('fProductCode').readOnly = false;
  document.getElementById('fProductName').value = '';
  document.getElementById('fMaxLimit').value = '';
  document.getElementById('fBaseRate').value = '0.00';
  document.getElementById('fTermMonths').value = '12';
  document.getElementById('fTaxRate').value = '0.00';
  document.getElementById('fPenaltyDaily').value = '0.00025';
  document.getElementById('fGracePeriod').value = '5';
  document.getElementById('fCalcMethod').value = 'declining_balance_actual_365';
  document.getElementById('fEarlyPenalty').value = '0.02';
  document.getElementById('fSecurityReq').value = 'ANY';
  document.getElementById('fLoanRecCode').value = '';
  document.getElementById('fInterestRecCode').value = '';
  document.querySelectorAll('#productTable tbody tr').forEach(tr => tr.classList.remove('selected'));
});

document.getElementById('btnProductSave').addEventListener('click', async () => {
  const product_code_id = document.getElementById('fProductCode').value.trim();
  const product_name_title = document.getElementById('fProductName').value.trim();
  const maxLimitRaw = document.getElementById('fMaxLimit').value;
  const gl_loan_receivable_code = document.getElementById('fLoanRecCode').value || null;
  const gl_interest_receivable_code = document.getElementById('fInterestRecCode').value || null;

  if (!product_code_id || !product_name_title) return toast('Product Code and Name are both required.', 'warning');
  // FIX: maximum_permissible_limit is NOT NULL with no database default —
  // this previously converted a blank field to an explicit null and sent
  // it anyway, which is exactly what caused the 23502 not-null-violation
  // crash. Now blocked client-side with a clear message instead.
  if (maxLimitRaw === '') return toast('Max Limit is required — this column has no database default and cannot be blank.', 'warning');
  const maximum_permissible_limit = parseFloat(maxLimitRaw);

  if (!gl_loan_receivable_code || !gl_interest_receivable_code) {
    if (!confirm('No GL accounts assigned — this product cannot be disbursed, repaid, or settled until both are set. Save anyway?')) return;
  }

  const body = {
    product_name_title,
    maximum_permissible_limit,
    base_interest_rate: parseFloat(document.getElementById('fBaseRate').value) || 0,
    default_term_months: parseInt(document.getElementById('fTermMonths').value, 10) || 12,
    tax_rate_percentage: parseFloat(document.getElementById('fTaxRate').value) || 0,
    penalty_rate_daily: parseFloat(document.getElementById('fPenaltyDaily').value) || 0,
    grace_period_days: parseInt(document.getElementById('fGracePeriod').value, 10) || 0,
    interest_calculation_method: document.getElementById('fCalcMethod').value.trim() || 'declining_balance_actual_365',
    early_settlement_penalty_rate: parseFloat(document.getElementById('fEarlyPenalty').value) || 0,
    security_requirement: document.getElementById('fSecurityReq').value.trim() || null,
    gl_loan_receivable_code,
    gl_interest_receivable_code
  };

  try {
    if (_productSelected) {
      await sbFetch(`lendingproductparametermatrix?product_code_id=eq.${encodeURIComponent(_productSelected)}`, {
        method: 'PATCH', prefer: 'return=minimal',
        body: JSON.stringify(body)
      });
      toast(`Product ${product_code_id} updated.`, 'success');
    } else {
      await sbFetch('lendingproductparametermatrix', {
        method: 'POST', prefer: 'return=minimal',
        body: JSON.stringify({ product_code_id, ...body })
      });
      toast(`Product ${product_code_id} created.`, 'success');
    }
    document.getElementById('btnProductNew').click();
    loadProducts();
  } catch (e) {
    toast('Save failed: ' + e.message, 'error');
  }
});

document.getElementById('btnProductDelete').addEventListener('click', async () => {
  if (!_productSelected) return toast('Select a product first.', 'warning');
  if (!confirm(`Delete product ${_productSelected}? This will fail if any loan was ever disbursed under it.`)) return;
  try {
    await sbFetch(`lendingproductparametermatrix?product_code_id=eq.${encodeURIComponent(_productSelected)}`, { method: 'DELETE', prefer: 'return=minimal' });
    toast('Product deleted.', 'success');
    document.getElementById('btnProductNew').click();
    loadProducts();
  } catch (e) {
    toast('Delete failed — likely referenced by existing loans: ' + e.message, 'error');
  }
});

/* ═══════════════════════════════════════════════════════════
   CHART OF ACCOUNTS
   current_balance is intentionally never editable here — every
   report in this system now computes live from
   gl_transaction_journal rather than trusting that column.
═══════════════════════════════════════════════════════════ */
let _glSelected = null;

async function loadGlParentOptions() {
  const sel = document.getElementById('fGlParent');
  const current = sel.value;
  sel.innerHTML = '<option value="">(none — root)</option>' +
    _glAccountOptions.map(a => `<option value="${a.gl_account_code}">${a.account_name_title} (${a.gl_account_code})</option>`).join('');
  sel.value = current;
}

async function loadChartOfAccounts() {
  const tbody = document.querySelector('#coaAdminTable tbody');
  try {
    const rows = await sbFetch('chart_of_accounts?select=gl_account_code,account_name_title,account_type,parent_account_code,normal_side&order=gl_account_code.asc');
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="6" class="text-center gray-text italic">No accounts found.</td></tr>';
      return;
    }
    tbody.innerHTML = rows.map(a => `
      <tr data-id="${a.gl_account_code}">
        <td><code>${a.gl_account_code}</code></td>
        <td>${a.account_name_title || ''}</td>
        <td><span class="badge-type ${a.account_type}">${a.account_type}</span></td>
        <td>${a.parent_account_code ? `<code>${a.parent_account_code}</code>` : '—'}</td>
        <td>${a.normal_side || '—'}</td>
        <td><span class="search-btn" onclick='selectGlAccount(${JSON.stringify(a).replace(/'/g, "&apos;")})'>✏️</span></td>
      </tr>
    `).join('');
  } catch (e) {
    tbody.innerHTML = `<tr><td colspan="6" class="text-center" style="color:#b3261e;">Error: ${e.message}</td></tr>`;
  }
}

function selectGlAccount(a) {
  _glSelected = a.gl_account_code;
  document.getElementById('fGlCode').value = a.gl_account_code;
  document.getElementById('fGlCode').readOnly = true;
  document.getElementById('fGlName').value = a.account_name_title || '';
  document.getElementById('fGlType').value = a.account_type || 'ASSET';
  document.getElementById('fGlParent').value = a.parent_account_code || '';
  document.getElementById('fGlSide').value = a.normal_side || '';
  document.querySelectorAll('#coaAdminTable tbody tr').forEach(tr =>
    tr.classList.toggle('selected', tr.dataset.id === a.gl_account_code));
}

document.getElementById('btnGlNew').addEventListener('click', () => {
  _glSelected = null;
  document.getElementById('fGlCode').value = '';
  document.getElementById('fGlCode').readOnly = false;
  document.getElementById('fGlName').value = '';
  document.getElementById('fGlType').value = 'ASSET';
  document.getElementById('fGlParent').value = '';
  document.getElementById('fGlSide').value = '';
  document.querySelectorAll('#coaAdminTable tbody tr').forEach(tr => tr.classList.remove('selected'));
});

document.getElementById('btnGlSave').addEventListener('click', async () => {
  const gl_account_code = document.getElementById('fGlCode').value.trim();
  const account_name_title = document.getElementById('fGlName').value.trim();
  const account_type = document.getElementById('fGlType').value;
  const parent_account_code = document.getElementById('fGlParent').value || null;
  const normal_side = document.getElementById('fGlSide').value || null;

  if (!gl_account_code || !account_name_title) return toast('GL Code and Name are both required.', 'warning');
  if (parent_account_code === gl_account_code) return toast('An account cannot be its own parent.', 'warning');

  try {
    if (_glSelected) {
      await sbFetch(`chart_of_accounts?gl_account_code=eq.${encodeURIComponent(_glSelected)}`, {
        method: 'PATCH', prefer: 'return=minimal',
        body: JSON.stringify({ account_name_title, account_type, parent_account_code, normal_side })
      });
      toast(`Account ${gl_account_code} updated.`, 'success');
    } else {
      await sbFetch('chart_of_accounts', {
        method: 'POST', prefer: 'return=minimal',
        body: JSON.stringify({ gl_account_code, account_name_title, account_type, parent_account_code, normal_side, current_balance: 0.00 })
      });
      toast(`Account ${gl_account_code} created.`, 'success');
    }
    document.getElementById('btnGlNew').click();
    await loadGlAccountOptionsForDropdowns();
    await loadGlParentOptions();
    loadChartOfAccounts();
  } catch (e) {
    toast('Save failed: ' + e.message, 'error');
  }
});

document.getElementById('btnGlDelete').addEventListener('click', async () => {
  if (!_glSelected) return toast('Select an account first.', 'warning');
  if (!confirm(`Delete GL account ${_glSelected}? This will fail if it has child accounts, is referenced by a lending product, appears in gl_account_crosswalk, or has ever been posted to.`)) return;
  try {
    await sbFetch(`chart_of_accounts?gl_account_code=eq.${encodeURIComponent(_glSelected)}`, { method: 'DELETE', prefer: 'return=minimal' });
    toast('Account deleted.', 'success');
    document.getElementById('btnGlNew').click();
    await loadGlAccountOptionsForDropdowns();
    await loadGlParentOptions();
    loadChartOfAccounts();
  } catch (e) {
    toast('Delete failed — likely still referenced elsewhere: ' + e.message, 'error');
  }
});

/* ═══════════════════════════════════════════════════════════
   SYSTEM HEALTH
   Turns the diagnostic checks run manually throughout this
   session into a live, refreshable panel.
═══════════════════════════════════════════════════════════ */
async function loadTrialBalanceHealth() {
  const el = document.getElementById('healthTrialBalance');
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_trial_balance`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    const data = await res.json();
    const debit = parseFloat(data?.total_debit) || 0;
    const credit = parseFloat(data?.total_credit) || 0;
    const diff = Math.round((debit - credit) * 100) / 100;
    el.innerHTML = Math.abs(diff) < 0.01
      ? `<span style="color:#1a7a3c;font-weight:700;">✓ Balanced</span> — Total Dr ${fmt(debit)} = Total Cr ${fmt(credit)}`
      : `<span style="color:#b3261e;font-weight:700;">⚠ Off by ${fmt(Math.abs(diff))}</span> — Total Dr ${fmt(debit)} vs Total Cr ${fmt(credit)}`;
  } catch (e) {
    el.innerHTML = `<span style="color:#b3261e;">Error: ${e.message}</span>`;
  }
}

async function loadUnbalancedEntries() {
  const tbody = document.querySelector('#healthUnbalancedTable tbody');
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/check_unbalanced_journal_entries`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    const rows = await res.json();
    if (!res.ok) throw new Error(rows?.message || `HTTP ${res.status}`);
    tbody.innerHTML = !rows.length
      ? '<tr><td colspan="4" class="text-center" style="color:#1a7a3c;">✓ None found — every transaction_reference balances.</td></tr>'
      : rows.map(r => `
        <tr><td><code>${r.transaction_reference}</code></td>
          <td class="text-right">${fmt(r.total_debit)}</td>
          <td class="text-right">${fmt(r.total_credit)}</td>
          <td class="text-right" style="color:#b3261e;font-weight:700;">${fmt(r.imbalance)}</td></tr>
      `).join('');
  } catch (e) {
    tbody.innerHTML = `<tr><td colspan="4" class="text-center" style="color:#b3261e;">Error: ${e.message} — has 2026-08-13_admin_system_health_functions.sql been run yet?</td></tr>`;
  }
}

async function loadProductsMissingGl() {
  const tbody = document.querySelector('#healthProductsTable tbody');
  try {
    const rows = await sbFetch('lendingproductparametermatrix?select=product_code_id,product_name_title,gl_loan_receivable_code,gl_interest_receivable_code&or=(gl_loan_receivable_code.is.null,gl_interest_receivable_code.is.null)');
    tbody.innerHTML = !rows.length
      ? '<tr><td colspan="4" class="text-center" style="color:#1a7a3c;">✓ Every product has both GL accounts mapped.</td></tr>'
      : rows.map(p => `
        <tr><td><code>${p.product_code_id}</code></td><td>${p.product_name_title || ''}</td>
          <td>${p.gl_loan_receivable_code ? `<code>${p.gl_loan_receivable_code}</code>` : '<span style="color:#b3261e;">missing</span>'}</td>
          <td>${p.gl_interest_receivable_code ? `<code>${p.gl_interest_receivable_code}</code>` : '<span style="color:#b3261e;">missing</span>'}</td></tr>
      `).join('');
  } catch (e) {
    tbody.innerHTML = `<tr><td colspan="4" class="text-center" style="color:#b3261e;">Error: ${e.message}</td></tr>`;
  }
}

async function loadRlsStatus() {
  const tbody = document.querySelector('#healthRlsTable tbody');
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/check_rls_status`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    const rows = await res.json();
    if (!res.ok) throw new Error(rows?.message || `HTTP ${res.status}`);
    tbody.innerHTML = rows.map(r => {
      const risky = r.rls_enabled && !r.has_write_policy;
      return `<tr>
        <td><code>${r.table_name}</code></td>
        <td>${r.rls_enabled ? 'Yes' : 'No'}</td>
        <td>${r.has_write_policy ? 'Yes' : 'No'}</td>
        <td>${r.policy_count}</td>
        <td>${risky
          ? '<span style="color:#b3261e;font-weight:700;">⚠ RLS on, no write policy — writes will fail</span>'
          : '<span style="color:#1a7a3c;">✓ OK</span>'}</td>
      </tr>`;
    }).join('');
  } catch (e) {
    tbody.innerHTML = `<tr><td colspan="5" class="text-center" style="color:#b3261e;">Error: ${e.message} — has 2026-08-13_admin_system_health_functions.sql been run yet?</td></tr>`;
  }
}

async function loadSystemHealth() {
  await Promise.all([loadTrialBalanceHealth(), loadUnbalancedEntries(), loadProductsMissingGl(), loadRlsStatus()]);
}
document.getElementById('btnRefreshHealth').addEventListener('click', loadSystemHealth);

/* ═══════════════════════════════════════════════════════════
   AUDIT LOG VIEWER (read-only)
═══════════════════════════════════════════════════════════ */
async function loadAuditLog() {
  const tbody = document.querySelector('#auditLogTable tbody');
  const appId = document.getElementById('fAuditAppId').value.trim();
  const module = document.getElementById('fAuditModule').value.trim();
  let q = 'loan_status_audit_log?select=*&order=changed_on.desc&limit=200';
  if (appId) q += `&application_id=eq.${encodeURIComponent(appId)}`;
  if (module) q += `&source_module=eq.${encodeURIComponent(module)}`;

  try {
    const rows = await sbFetch(q);
    tbody.innerHTML = !rows.length
      ? '<tr><td colspan="7" class="text-center gray-text italic">No matching entries.</td></tr>'
      : rows.map(r => `
        <tr>
          <td><code>${r.application_id}</code></td>
          <td>${r.from_status || '—'}</td>
          <td>${r.to_status}</td>
          <td>${r.source_module}</td>
          <td>${r.changed_by || '—'}</td>
          <td><small>${r.changed_on ? new Date(r.changed_on).toLocaleString() : ''}</small></td>
          <td>${r.remarks || ''}</td>
        </tr>
      `).join('');
  } catch (e) {
    tbody.innerHTML = `<tr><td colspan="7" class="text-center" style="color:#b3261e;">Error: ${e.message}</td></tr>`;
  }
}
document.getElementById('btnAuditRefresh').addEventListener('click', loadAuditLog);
document.getElementById('btnAuditClear').addEventListener('click', () => {
  document.getElementById('fAuditAppId').value = '';
  document.getElementById('fAuditModule').value = '';
  loadAuditLog();
});

/* ═══════════════════════════════════════════════════════════
   GL CROSSWALK MANAGER
═══════════════════════════════════════════════════════════ */
async function loadCrosswalkOpCodeOptions() {
  const sel = document.getElementById('fCrosswalkOpCode');
  sel.innerHTML = _glAccountOptions.map(a => `<option value="${a.gl_account_code}">${a.account_name_title} (${a.gl_account_code})</option>`).join('');
}
async function loadCrosswalkDetCodeOptions() {
  const sel = document.getElementById('fCrosswalkDetCode');
  sel.innerHTML = '<option value="">(unresolved)</option>' +
    _glAccountOptions.map(a => `<option value="${a.gl_account_code}">${a.account_name_title} (${a.gl_account_code})</option>`).join('');
}

async function loadCrosswalk() {
  const tbody = document.querySelector('#crosswalkTable tbody');
  try {
    const rows = await sbFetch('gl_account_crosswalk?select=*&order=mapping_confidence.asc,operational_code.asc');
    const badge = c => {
      const colors = { confirmed: '#1a7a3c', high: '#2560a0', ambiguous: '#b45309', no_counterpart: '#b3261e' };
      return `<span style="color:${colors[c] || '#555'};font-weight:700;">${c}</span>`;
    };
    tbody.innerHTML = !rows.length
      ? '<tr><td colspan="5" class="text-center gray-text italic">No crosswalk entries found.</td></tr>'
      : rows.map(r => `
        <tr data-op="${r.operational_code}">
          <td><code>${r.operational_code}</code></td>
          <td>${r.detailed_code ? `<code>${r.detailed_code}</code>` : '—'}</td>
          <td>${badge(r.mapping_confidence)}</td>
          <td style="max-width:280px;white-space:normal;">${r.note || ''}</td>
          <td><span class="search-btn" onclick='selectCrosswalk(${JSON.stringify(r).replace(/'/g, "&apos;")})'>✏️</span></td>
        </tr>
      `).join('');
  } catch (e) {
    tbody.innerHTML = `<tr><td colspan="5" class="text-center" style="color:#b3261e;">Error: ${e.message}</td></tr>`;
  }
}

function selectCrosswalk(r) {
  document.getElementById('fCrosswalkOpCode').value = r.operational_code;
  document.getElementById('fCrosswalkDetCode').value = r.detailed_code || '';
  document.getElementById('fCrosswalkConfidence').value = r.mapping_confidence || 'ambiguous';
  document.getElementById('fCrosswalkNote').value = r.note || '';
}

document.getElementById('btnCrosswalkSave').addEventListener('click', async () => {
  const operational_code = document.getElementById('fCrosswalkOpCode').value;
  const detailed_code = document.getElementById('fCrosswalkDetCode').value || null;
  const mapping_confidence = document.getElementById('fCrosswalkConfidence').value;
  const note = document.getElementById('fCrosswalkNote').value.trim() || null;
  if (!operational_code) return toast('Select an operational code.', 'warning');

  try {
    // Upsert: try PATCH first (existing row), fall back to POST if none matched.
    const existing = await sbFetch(`gl_account_crosswalk?operational_code=eq.${encodeURIComponent(operational_code)}&select=operational_code`);
    if (existing.length) {
      await sbFetch(`gl_account_crosswalk?operational_code=eq.${encodeURIComponent(operational_code)}`, {
        method: 'PATCH', prefer: 'return=minimal',
        body: JSON.stringify({ detailed_code, mapping_confidence, note })
      });
    } else {
      await sbFetch('gl_account_crosswalk', {
        method: 'POST', prefer: 'return=minimal',
        body: JSON.stringify({ operational_code, detailed_code, mapping_confidence, note })
      });
    }
    toast(`Crosswalk mapping for ${operational_code} saved.`, 'success');
    loadCrosswalk();
  } catch (e) {
    toast('Save failed: ' + e.message, 'error');
  }
});

/* ═══════════════════════════════════════════════════════════
   TEST RUNNER
   Works against an existing Sanctioned test loan. Calls the same
   RPCs the real modules use, and re-runs the unbalanced-journal
   check before and after every step so drift is caught immediately.
═══════════════════════════════════════════════════════════ */
let _trLoan = null;

function trLog(action, result, ok) {
  const tbody = document.querySelector('#trLogTable tbody');
  if (tbody.querySelector('.gray-text')) tbody.innerHTML = '';
  const row = document.createElement('tr');
  row.innerHTML = `<td><small>${new Date().toLocaleTimeString()}</small></td><td>${action}</td>
    <td style="color:${ok ? '#1a7a3c' : '#b3261e'};">${result}</td>`;
  tbody.prepend(row);
}

async function trCheckBalance(label) {
  const el = document.getElementById('trBalanceCheck');
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/check_unbalanced_journal_entries`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    const rows = await res.json();
    if (!res.ok) throw new Error(rows?.message || `HTTP ${res.status}`);
    const ok = !rows.length;
    el.innerHTML = `<strong>${label}:</strong> ${ok
      ? '<span style="color:#1a7a3c;">✓ Journal still balanced — no unbalanced transaction_reference found.</span>'
      : `<span style="color:#b3261e;">⚠ ${rows.length} unbalanced entr${rows.length === 1 ? 'y' : 'ies'} found — check System Health tab.</span>`}`;
    return ok;
  } catch (e) {
    el.innerHTML = `<strong>${label}:</strong> <span style="color:#b3261e;">Check failed: ${e.message} — has the System Health migration been run?</span>`;
    return null;
  }
}

async function trLoadBankAccounts() {
  const sel = document.getElementById('trBankAccount');
  sel.innerHTML = _glAccountOptions
    .filter(a => a.gl_account_code === '11101004' || (a.gl_account_code.length === 8 && a.gl_account_code.startsWith('1110')))
    .map(a => `<option value="${a.gl_account_code}">${a.account_name_title} (${a.gl_account_code})</option>`).join('');
}

document.getElementById('btnTrLoad').addEventListener('click', async () => {
  const appId = document.getElementById('trAppId').value.trim();
  const statusBlock = document.getElementById('trStatusBlock');
  if (!appId) return toast('Enter an Application ID.', 'warning');

  try {
    const rows = await sbFetch(`loanmasterrecords?application_id=eq.${encodeURIComponent(appId)}&select=application_id,application_status,product_id,client_name`);
    if (!rows.length) { statusBlock.innerHTML = `<span style="color:#b3261e;">Application ${appId} not found.</span>`; return; }
    _trLoan = rows[0];

    const ledgerRows = await sbFetch(`loan_ledger?application_id=eq.${encodeURIComponent(appId)}&order=id.desc&limit=1&select=running_balance`);
    const balance = ledgerRows[0]?.running_balance ?? null;

    statusBlock.innerHTML = `<strong>${_trLoan.client_name || appId}</strong> — Product: <code>${_trLoan.product_id}</code>
      — Status: <strong>${_trLoan.application_status}</strong>
      — Ledger balance: ${balance !== null ? fmt(balance) : '(none yet)'}`;

    document.getElementById('btnTrDisburse').disabled = _trLoan.application_status !== 'Sanctioned';
    document.getElementById('btnTrRepay').disabled = _trLoan.application_status !== 'Disbursed';
    document.getElementById('btnTrSettle').disabled = !['Disbursed', 'Matured'].includes(_trLoan.application_status);

    await trLoadBankAccounts();
    trLog('Load', `Loaded ${appId} (${_trLoan.application_status})`, true);
  } catch (e) {
    statusBlock.innerHTML = `<span style="color:#b3261e;">Error: ${e.message}</span>`;
  }
});

document.getElementById('btnTrDisburse').addEventListener('click', async () => {
  if (!_trLoan) return;
  const principal = parseFloat(document.getElementById('trPrincipal').value);
  const rate = parseFloat(document.getElementById('trRate').value);
  const paymentMode = document.getElementById('trPaymentMode').value;
  const bankAccount = document.getElementById('trBankAccount').value;
  if (!principal || principal <= 0) return toast('Enter a principal amount.', 'warning');
  if (!bankAccount) return toast('Select a cash/bank account.', 'warning');
  if (!confirm(`Disburse ETB ${fmt(principal)} against ${_trLoan.application_id}? This posts real GL entries.`)) return;

  await trCheckBalance('Before disbursement');

  // Minimal single-installment schedule — enough to exercise the GL
  // posting mechanics without replicating full amortization logic.
  const dueDate = new Date(); dueDate.setMonth(dueDate.getMonth() + 1);
  const interest = Math.round(principal * (rate / 100) * 100) / 100;
  const schedule = [{ installment_no: 1, due_date: dueDate.toISOString().slice(0, 10), principal_due: principal, interest_due: interest }];

  const refBatch = 'TEST-DISB-' + Date.now();
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/post_loan_disbursement`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_application_id: _trLoan.application_id,
        p_customer_name: _trLoan.client_name,
        p_principal: principal,
        p_disbursement_date: new Date().toISOString().slice(0, 10),
        p_payment_mode: paymentMode,
        p_interest_rate: rate,
        p_tenor_months: 1,
        p_account_number: bankAccount,
        p_schedule: schedule,
        p_ref_batch: refBatch,
        p_gl_cash_account_code: bankAccount
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || `HTTP ${res.status}`);
    trLog('Disbursement', `Success — ref ${refBatch}`, true);
    toast('Test disbursement posted.', 'success');
  } catch (e) {
    trLog('Disbursement', `Failed: ${e.message}`, false);
    toast('Disbursement failed: ' + e.message, 'error');
  }
  await trCheckBalance('After disbursement');
  document.getElementById('btnTrLoad').click();
});

document.getElementById('btnTrRepay').addEventListener('click', async () => {
  if (!_trLoan) return;
  const amount = parseFloat(document.getElementById('trRepayAmount').value);
  if (!amount || amount <= 0) return toast('Enter a repayment amount.', 'warning');
  if (!confirm(`Post a repayment of ETB ${fmt(amount)} against ${_trLoan.application_id}?`)) return;

  await trCheckBalance('Before repayment');
  const refBatch = 'TEST-REPAY-' + Date.now();
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/post_loan_repayment`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_application_id: _trLoan.application_id,
        p_amount_received: amount,
        p_payment_date: new Date().toISOString().slice(0, 10),
        p_ref_batch: refBatch,
        p_payment_mode: 'Cash Vault Handout',
        p_penalty_collected: 0,
        p_posted_by: 'admin-test-runner'
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || `HTTP ${res.status}`);
    trLog('Repayment', `Success — ref ${refBatch}`, true);
    toast('Test repayment posted.', 'success');
  } catch (e) {
    trLog('Repayment', `Failed: ${e.message}`, false);
    toast('Repayment failed: ' + e.message, 'error');
  }
  await trCheckBalance('After repayment');
  document.getElementById('btnTrLoad').click();
});

document.getElementById('btnTrSettle').addEventListener('click', async () => {
  if (!_trLoan) return;
  const waiver = parseFloat(document.getElementById('trWaiver').value) || 0;
  const bankAccount = document.getElementById('trBankAccount').value;
  if (!bankAccount) return toast('Select a cash/bank account.', 'warning');

  const ledgerRows = await sbFetch(`loan_ledger?application_id=eq.${encodeURIComponent(_trLoan.application_id)}&order=id.desc&limit=1&select=running_balance`);
  const balance = parseFloat(ledgerRows[0]?.running_balance || 0);
  if (balance <= 0) return toast('Ledger balance is already zero or negative — nothing to settle.', 'warning');

  const principal = Math.max(balance - waiver, 0);
  const netAmount = principal;

  if (!confirm(`Settle ${_trLoan.application_id} — principal ${fmt(principal)}, waiver ${fmt(waiver)}, net ${fmt(netAmount)}?`)) return;

  await trCheckBalance('Before settlement');
  const refBatch = 'TEST-SETTLE-' + Date.now();
  try {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/post_loan_settlement`, {
      method: 'POST',
      headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        p_application_id: _trLoan.application_id,
        p_settlement_date: new Date().toISOString().slice(0, 10),
        p_amount_received: netAmount,
        p_penalty_amount: 0,
        p_interest_amount: 0,
        p_waiver_amount: waiver,
        p_principal_amount: principal,
        p_reference_no: refBatch,
        p_narration: 'Test Runner settlement',
        p_payment_mode: 'Cash Vault Handout',
        p_settled_by: 'admin-test-runner',
        p_gl_cash_account_code: bankAccount
      })
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data?.message || `HTTP ${res.status}`);
    trLog('Settlement', `Success — ref ${refBatch}`, true);
    toast('Test settlement posted.', 'success');
  } catch (e) {
    trLog('Settlement', `Failed: ${e.message}`, false);
    toast('Settlement failed: ' + e.message, 'error');
  }
  await trCheckBalance('After settlement');
  document.getElementById('btnTrLoad').click();
});

/* ── Init ───────────────────────────────────────────────── */
async function init() {
  await loadBranches();
  await loadGlAccountOptionsForDropdowns();
  await loadGlParentOptions();
  await loadProducts();
  await loadChartOfAccounts();
  await loadCrosswalkOpCodeOptions();
  await loadCrosswalkDetCodeOptions();
  await loadAuditLog();
  await loadCrosswalk();
  await loadSystemHealth();
}
init();

/* ── Window Controls ──────────────────────────────────────── */
const windowContainer = document.querySelector('.window-container');
const wcMinimizeBtn = document.getElementById('wcMinimize');
const wcMaximizeBtn = document.getElementById('wcMaximize');
const dockSliver = document.getElementById('dockSliver');

function toggleMinimize() {
  if (!windowContainer || !dockSliver) return;
  windowContainer.classList.remove('is-maximized');
  if (wcMaximizeBtn) wcMaximizeBtn.textContent = '▢';
  windowContainer.classList.toggle('is-minimized');
  const minimized = windowContainer.classList.contains('is-minimized');
  dockSliver.classList.toggle('show', minimized);
  if (wcMinimizeBtn) wcMinimizeBtn.title = minimized ? 'Restore' : 'Minimize';
}

function toggleMaximize() {
  if (!windowContainer) return;
  if (windowContainer.classList.contains('is-minimized')) {
    windowContainer.classList.remove('is-minimized');
    if (dockSliver) dockSliver.classList.remove('show');
    if (wcMinimizeBtn) wcMinimizeBtn.title = 'Minimize';
  }
  windowContainer.classList.toggle('is-maximized');
  const maximized = windowContainer.classList.contains('is-maximized');
  if (wcMaximizeBtn) {
    wcMaximizeBtn.textContent = maximized ? '❐' : '▢';
    wcMaximizeBtn.title = maximized ? 'Restore Down' : 'Maximize';
  }
}


/* ═══════════════════════════════════════════════════════════
   GL ROLES + NBE SETTINGS  (needs avmf_admin_settings.sql)
   The console has no login, so changes are stamped with a staff ID
   (letters and digits) typed once and kept in this browser. It records
   who saved a change in admin_settings_audit; it is not authentication.
   ═══════════════════════════════════════════════════════════ */
const admEsc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ADM_STAFF_KEY = 'avmf_staff_id';
const ADM_STAFF_RE = /^[A-Za-z0-9]{1,50}$/;

function admStaffId() {
  let id = localStorage.getItem(ADM_STAFF_KEY);
  while (!id || !ADM_STAFF_RE.test(id)) {
    const input = window.prompt('Enter your staff ID (letters and digits only, e.g. AVMF0123):');
    if (input === null) return null;
    id = input.trim();
    if (!ADM_STAFF_RE.test(id)) { window.alert('A staff ID may contain only letters and digits.'); id = null; }
  }
  localStorage.setItem(ADM_STAFF_KEY, id);
  return id;
}

async function admRpc(fn, params = {}, staffId = null) {
  const headers = { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}`, 'Content-Type': 'application/json' };
  if (staffId) headers['x-avmf-operator'] = encodeURIComponent(staffId);
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers, body: JSON.stringify(params) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && (data.message || data.hint)) || `HTTP ${res.status}`);
  return data;
}

/* ── GL Roles ─────────────────────────────────────────── */
let _glRoles = [];
const ROLE_STATUS = {
  ok:         '<span style="color:#1a7a3c;">✓ Configured</span>',
  missing:    '<span style="color:#b45309;font-weight:700;">Not set</span>',
  wrong_type: '<span style="color:#b3261e;font-weight:700;">⚠ Wrong account type</span>'
};

async function loadGlRoles() {
  const tb = document.querySelector('#glRolesTable tbody');
  const tb2 = document.querySelector('#glOtherRolesTable tbody');
  try {
    const [s, coa] = await Promise.all([
      admRpc('admin_gl_roles_status'),
      sbFetch('chart_of_accounts?select=gl_account_code,account_name_title,account_type&order=gl_account_code.asc')
    ]);
    _glRoles = s.required || [];
    tb.innerHTML = _glRoles.map(r => `<tr>
      <td><code>${admEsc(r.account_role)}</code>${r.mandatory ? '' : ' <span class="gray-text">(optional)</span>'}</td>
      <td>${admEsc(r.label)}</td>
      <td>${admEsc(r.expected_type)}, normal side ${admEsc(r.expected_side)}</td>
      <td>${r.configured_code ? `<code>${admEsc(r.configured_code)}</code> ${admEsc(r.account_name)}` : '<span class="gray-text">—</span>'}</td>
      <td>${ROLE_STATUS[r.status] || admEsc(r.status)}</td>
      <td><button class="secondary" data-role="${admEsc(r.account_role)}" style="padding:2px 10px;">Configure</button></td></tr>`).join('');
    tb.querySelectorAll('button[data-role]').forEach(b => b.addEventListener('click', () => admEditRole(b.dataset.role)));
    const others = s.other_roles || [];
    tb2.innerHTML = others.length ? others.map(o => `<tr><td><code>${admEsc(o.account_role)}</code></td><td><code>${admEsc(o.gl_account_code)}</code></td>
      <td>${admEsc(o.account_name)}</td><td>${admEsc(o.account_type)}</td><td>${admEsc(o.description)}</td></tr>`).join('')
      : '<tr><td colspan="5" class="text-center gray-text italic">No other roles registered.</td></tr>';
    document.getElementById('dlRoleCodes').innerHTML = (coa || []).map(a => `<option value="${admEsc(a.gl_account_code)}">${admEsc(a.account_name_title)} (${admEsc(a.account_type)})</option>`).join('');
    document.getElementById('fRoleParent').innerHTML = '<option value="">(none — root)</option>' +
      (coa || []).map(a => `<option value="${admEsc(a.gl_account_code)}">${admEsc(a.gl_account_code)} — ${admEsc(a.account_name_title)}</option>`).join('');
  } catch (e) {
    tb.innerHTML = `<tr><td colspan="6" class="text-center" style="color:#b3261e;">Error: ${admEsc(e.message)} — has avmf_admin_settings.sql been run?</td></tr>`;
  }
}

function admEditRole(role) {
  const r = _glRoles.find(x => x.account_role === role);
  if (!r) return;
  document.getElementById('fRoleName').value = r.account_role;
  document.getElementById('fRoleCode').value = r.configured_code || r.suggested_code;
  document.getElementById('fRoleNewName').value = r.configured_code ? '' : r.suggested_name;
  document.getElementById('fRoleParent').value = (!r.configured_code && r.suggested_parent_exists) ? r.suggested_parent : '';
  if (!r.configured_code && !r.suggested_parent_exists) toast(`Suggested parent group ${r.suggested_parent} does not exist: pick a parent, or leave it as root.`, '', 6000);
}

document.getElementById('btnRoleSave')?.addEventListener('click', async () => {
  const role = document.getElementById('fRoleName').value;
  const code = document.getElementById('fRoleCode').value.trim();
  if (!role) { toast('Choose a role first (Configure).', 'warning'); return; }
  if (!code) { toast('GL code is required.', 'warning'); return; }
  const staff = admStaffId();
  if (!staff) { toast('A staff ID is required to save changes.', 'warning'); return; }
  try {
    const res = await admRpc('admin_gl_role_set', {
      p_role: role, p_code: code,
      p_create_name: document.getElementById('fRoleNewName').value.trim() || null,
      p_create_parent: document.getElementById('fRoleParent').value || null
    }, staff);
    toast(res.account_created ? `Account ${res.gl_account_code} created and set as ${role}.` : `${role} now uses account ${res.gl_account_code}.`, 'success');
    document.getElementById('fRoleName').value = ''; document.getElementById('fRoleNewName').value = '';
    await loadGlRoles();
  } catch (e) { toast(e.message, 'error', 7000); }
});

/* ── NBE Settings ─────────────────────────────────────── */
let _nbe = { housing: new Set(), eligible: [], products: [], known: [] };

function admRenderEligible() {
  document.getElementById('nbeEligibleChips').innerHTML = _nbe.eligible.length
    ? _nbe.eligible.map((t, i) => `<span style="display:inline-block;margin:2px 6px 2px 0;padding:3px 8px;border:1px solid #b6c6dc;border-radius:12px;background:#eef4fb;font-size:12px;">${admEsc(t)}
        <a href="#" data-rm="${i}" style="margin-left:6px;color:#b3261e;text-decoration:none;" title="Remove">✕</a></span>`).join('')
    : '<span class="gray-text italic" style="font-size:12px;">None yet. No collateral is deducted before provisioning.</span>';
  document.querySelectorAll('#nbeEligibleChips a[data-rm]').forEach(a => a.addEventListener('click', e => {
    e.preventDefault(); _nbe.eligible.splice(Number(a.dataset.rm), 1); admRenderEligible(); admRenderKnown();
  }));
}
function admRenderKnown() {
  const box = document.getElementById('nbeKnownTypes');
  const avail = _nbe.known.filter(k => !_nbe.eligible.includes(k.type));
  box.innerHTML = avail.length
    ? avail.map(k => `<a href="#" data-add="${admEsc(k.type)}" style="margin-right:10px;">${admEsc(k.type)} (${admEsc(k.count)})</a>`).join('')
    : '<span class="gray-text">none left</span>';
  box.querySelectorAll('a[data-add]').forEach(a => a.addEventListener('click', e => { e.preventDefault(); admAddType(a.dataset.add); }));
}
function admAddType(t) {
  t = (t || '').trim();
  if (!t) return;
  if (_nbe.eligible.some(x => x.toLowerCase() === t.toLowerCase())) { toast('Already in the list.', 'warning'); return; }
  _nbe.eligible.push(t); admRenderEligible(); admRenderKnown();
}
function admRenderHousing() {
  const box = document.getElementById('nbeHousingBox');
  box.innerHTML = _nbe.products.length
    ? _nbe.products.map(p => `<label style="display:inline-block;margin:2px 14px 2px 0;"><input type="checkbox" data-hp="${admEsc(p.id)}" ${_nbe.housing.has(p.id) ? 'checked' : ''}/> ${admEsc(p.name)} <span class="gray-text">(${admEsc(p.id)})</span></label>`).join('')
    : '<span class="gray-text italic">No lending products found.</span>';
  box.querySelectorAll('input[data-hp]').forEach(c => c.addEventListener('change', () => { c.checked ? _nbe.housing.add(c.dataset.hp) : _nbe.housing.delete(c.dataset.hp); }));
}

async function loadNbeSettings() {
  const ready = document.querySelector('#nbeReadyTable tbody');
  try {
    const [s, rd, au] = await Promise.all([admRpc('admin_nbe_settings_get'), admRpc('admin_nbe_readiness'), admRpc('admin_settings_audit_recent', { p_limit: 25 })]);
    const i = s.institution || {};
    document.getElementById('nbeBankId').value = i.bank_id || '';
    document.getElementById('nbeBankName').value = i.bank_name || '';
    document.getElementById('nbeLicense').value = i.license_no || '';
    document.getElementById('nbeCategory').value = i.nbe_category || '';
    document.getElementById('nbeCapital').value = i.total_capital ?? '';
    document.getElementById('nbeCapitalAsOf').value = i.total_capital_as_of || '';
    _nbe = { housing: new Set(s.housing_products || []), eligible: [...(s.eligible_collateral_types || [])], products: s.products || [], known: s.known_collateral_types || [] };
    admRenderHousing(); admRenderEligible(); admRenderKnown();
    ready.innerHTML = (rd || []).map(c => `<tr>
      <td>${c.ok ? '<span style="color:#1a7a3c;">✓</span>' : (c.severity === 'required' ? '<span style="color:#b3261e;font-weight:700;">⚠</span>' : '<span style="color:#b45309;">!</span>')}</td>
      <td>${admEsc(c.check)}</td><td>${admEsc(c.detail)}</td>
      <td class="gray-text">${c.severity === 'required' ? 'Required' : 'Recommended'}</td></tr>`).join('');
    const fmtVal = v => v === null || v === undefined ? '—' : admEsc(typeof v === 'object' ? JSON.stringify(v) : v);
    document.querySelector('#nbeAuditTable tbody').innerHTML = (au || []).length
      ? au.map(a => `<tr><td>${admEsc(new Date(a.changed_on).toLocaleString('en-ET'))}</td><td>${admEsc(a.changed_by || '(not recorded)')}</td><td><code>${admEsc(a.setting)}</code></td>
          <td style="max-width:260px;overflow:hidden;text-overflow:ellipsis;">${fmtVal(a.old_value)}</td><td style="max-width:260px;overflow:hidden;text-overflow:ellipsis;">${fmtVal(a.new_value)}</td></tr>`).join('')
      : '<tr><td colspan="5" class="text-center gray-text italic">No changes recorded yet.</td></tr>';
  } catch (e) {
    ready.innerHTML = `<tr><td colspan="4" class="text-center" style="color:#b3261e;">Error: ${admEsc(e.message)} — has avmf_admin_settings.sql been run?</td></tr>`;
  }
}

document.getElementById('btnNbeAddType')?.addEventListener('click', () => {
  const inp = document.getElementById('nbeEligibleInput'); admAddType(inp.value); inp.value = '';
});
document.getElementById('nbeEligibleInput')?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); document.getElementById('btnNbeAddType').click(); } });
document.getElementById('btnNbeRefresh')?.addEventListener('click', loadNbeSettings);

document.getElementById('btnNbeSave')?.addEventListener('click', async () => {
  const capRaw = document.getElementById('nbeCapital').value.trim();
  const inst = {
    bank_id: document.getElementById('nbeBankId').value.trim(),
    bank_name: document.getElementById('nbeBankName').value.trim(),
    license_no: document.getElementById('nbeLicense').value.trim(),
    nbe_category: document.getElementById('nbeCategory').value.trim(),
    total_capital: capRaw === '' ? null : capRaw,
    total_capital_as_of: document.getElementById('nbeCapitalAsOf').value || null
  };
  if (!inst.bank_id || !inst.bank_name) { toast('Bank ID and institution name are required.', 'warning'); return; }
  if (inst.total_capital !== null && !inst.total_capital_as_of) { toast('Enter the date the total capital figure is as of.', 'warning'); return; }
  const summary = `Save NBE settings?\n\nTotal capital: ${inst.total_capital === null ? 'not set' : 'ETB ' + Number(inst.total_capital).toLocaleString('en-US')}` +
    `\nHousing products: ${_nbe.housing.size}\nEligible collateral types: ${_nbe.eligible.length}\n\nThese change loan limit warnings and the provisioning report.`;
  if (!window.confirm(summary)) return;
  const staff = admStaffId();
  if (!staff) { toast('A staff ID is required to save changes.', 'warning'); return; }
  try {
    await admRpc('admin_nbe_settings_save', { p_institution: inst, p_housing: [..._nbe.housing], p_eligible: _nbe.eligible }, staff);
    toast('NBE settings saved.', 'success');
    await loadNbeSettings();
  } catch (e) { toast(e.message, 'error', 7000); }
});

document.querySelector('.adm-tab[data-tab="glroles"]')?.addEventListener('click', loadGlRoles);
document.querySelector('.adm-tab[data-tab="nbe"]')?.addEventListener('click', loadNbeSettings);


/* ═══════════════════════════════════════════════════════════
   STAFF REGISTRY  (needs avmf_staff_registry.sql)
   ═══════════════════════════════════════════════════════════ */
let _staff = { list: [], enforce: false, active: 0, unlinked: [] };
const STAFF_DOMAIN = 'staff.avmf.local';   // must match login-cbs.js
const admSignInId = email => String(email || '').endsWith('@' + STAFF_DOMAIN) ? email.split('@')[0].toUpperCase() : email;
let _staffClient = null;                  // registered client chosen for the new staff member

function admLoginHint() {
  const code = document.getElementById('staffCode').value.trim();
  document.getElementById('staffLoginHint').textContent = code ? `Supabase login: ${code.toLowerCase()}@${STAFF_DOMAIN}` : '';
}

async function loadStaff() {
  const tb = document.querySelector('#staffTable tbody');
  try {
    const [s, un, br, roles] = await Promise.all([
      admRpc('admin_staff_list'),
      admRpc('admin_staff_unlinked_logins').catch(() => admRpc('admin_staff_unlinked_profiles')),   // logins by email; falls back to profiles
      sbFetch('branchregistry?select=branch_id,branch_name&order=branch_id.asc'),
      admRpc('admin_roles_list').catch(() => null)          // null = roles file not installed yet
    ]);
    _staff = { list: s.staff || [], enforce: !!s.enforce, active: Number(s.active_count || 0), unlinked: un || [], roles: roles || [], rolesInstalled: roles !== null,
               requireSignin: !!s.require_signin, adminLogins: Number(s.admin_login_count || 0) };
    const cur = document.getElementById('staffBranch').value;
    document.getElementById('staffBranch').innerHTML = '<option value="">(none)</option>' +
      (br || []).map(b => `<option value="${admEsc(b.branch_id)}">${admEsc(b.branch_id)} — ${admEsc(b.branch_name)}</option>`).join('');
    document.getElementById('staffBranch').value = cur;
    admFillLoginSelect(null);
    tb.innerHTML = _staff.list.length ? _staff.list.map(p => `<tr style="${p.is_active ? '' : 'opacity:.55;'}">
        <td><code>${admEsc(p.staff_code)}</code></td><td>${admEsc(p.full_name)}</td><td>${admEsc(p.branch_id || '')}</td>
        <td>${admEsc(p.role || '')}${p.role_code ? ` <span class="gray-text">(${admEsc(p.role_code)})</span>` : ''}${p.role_since ? `<div class="gray-text" style="font-size:11px;">since ${admEsc(p.role_since)}</div>` : ''}</td>
        <td>${p.is_admin ? '<strong style="color:#1b5199;">✓ Admin</strong>' : '<span class="gray-text">—</span>'}</td>
        <td>${p.auth_user_id ? admEsc(admSignInId(p.login_email) || '✓') : '<span class="gray-text">—</span>'}</td>
        <td>${p.is_active ? '<span style="color:#1a7a3c;">Active</span>' : '<span class="gray-text">Inactive</span>'}</td>
        <td style="white-space:nowrap;"><button class="secondary" data-edit="${admEsc(p.staff_code)}" style="padding:2px 8px;">Edit</button>
          ${_staff.rolesInstalled ? `<button class="secondary" data-role="${admEsc(p.staff_code)}" style="padding:2px 8px;">Change role</button>
          <button class="secondary" data-admin="${admEsc(p.staff_code)}" style="padding:2px 8px;">${p.is_admin ? 'Remove admin' : 'Make admin'}</button>` : ''}</td></tr>`).join('')
      : '<tr><td colspan="8" class="text-center gray-text italic">No staff registered yet.</td></tr>';
    tb.querySelectorAll('button[data-edit]').forEach(b => b.addEventListener('click', () => admEditStaff(b.dataset.edit)));
    tb.querySelectorAll('button[data-role]').forEach(b => b.addEventListener('click', () => admOpenRoleModal(b.dataset.role)));
    tb.querySelectorAll('button[data-admin]').forEach(b => b.addEventListener('click', () => admToggleAdmin(b.dataset.admin)));
    admRenderRoles();
    document.getElementById('staffEnforceText').innerHTML = _staff.enforce
      ? `<strong style="color:#1a7a3c;">Enforcement is ON.</strong> Only the ${_staff.active} active staff IDs below are accepted on postings and verifications.`
      : `<strong style="color:#b45309;">Enforcement is OFF.</strong> Any ID in the right format is accepted. ${_staff.active} active staff registered (at least 2 needed to switch it on).`;
    document.getElementById('btnStaffEnforce').textContent = _staff.enforce ? 'Switch enforcement off' : 'Switch enforcement on';
    document.getElementById('staffSigninText').innerHTML = _staff.requireSignin
      ? '<strong style="color:#1a7a3c;">Sign-in is REQUIRED.</strong> Postings, verifications and admin changes are refused unless a linked, active staff member is signed in. Admin changes also need a system administrator.'
      : `<strong style="color:#b45309;">Sign-in is not required yet.</strong> People who are signed in are always recorded under their own ID; people who are not can still post with a typed ID. ${_staff.adminLogins} administrator login(s) linked.`;
    document.getElementById('btnSigninRequire').textContent = _staff.requireSignin ? 'Stop requiring sign-in' : 'Require sign-in';
  } catch (e) {
    tb.innerHTML = `<tr><td colspan="8" class="text-center" style="color:#b3261e;">Error: ${admEsc(e.message)} — has avmf_staff_registry.sql been run?</td></tr>`;
  }
}

function admFillLoginSelect(selectedId, selectedLabel) {
  const opts = ['<option value="">(none)</option>'];
  if (selectedId) opts.push(`<option value="${admEsc(selectedId)}">${admEsc(selectedLabel || selectedId)} (linked)</option>`);
  _staff.unlinked.forEach(p => opts.push(`<option value="${admEsc(p.id)}" data-name="${admEsc(p.full_name || '')}">${admEsc(p.email || p.full_name || p.id)}${p.full_name && p.email ? ' — ' + admEsc(p.full_name) : ''}</option>`));
  const sel = document.getElementById('staffLogin');
  sel.innerHTML = opts.join('');
  sel.value = selectedId || '';
}

function admEditStaff(code) {
  const p = _staff.list.find(x => x.staff_code === code);
  if (!p) return;
  document.getElementById('staffCode').value = p.staff_code;
  document.getElementById('staffCode').readOnly = true;
  document.getElementById('staffName').value = p.full_name || '';
  document.getElementById('staffBranch').value = p.branch_id || '';
  document.getElementById('staffRole').value = p.role_code || '';
  document.getElementById('staffRole').disabled = true;       // an existing person's role is changed with "Change role"
  document.getElementById('staffRole').title = 'Use Change role on the staff row';
  document.getElementById('staffActive').checked = !!p.is_active;
  admFillLoginSelect(p.auth_user_id, p.full_name);
  _staffClient = null;
  admLoginHint();
}
function admClearStaff() {
  ['staffCode', 'staffName', 'staffRole'].forEach(i => { document.getElementById(i).value = ''; });
  document.getElementById('staffCode').readOnly = false;
  document.getElementById('staffRole').disabled = false; document.getElementById('staffRole').title = '';
  document.getElementById('staffBranch').value = '';
  document.getElementById('staffActive').checked = true;
  admFillLoginSelect(null);
  _staffClient = null;
  admLoginHint();
}

document.getElementById('staffLogin')?.addEventListener('change', e => {
  const o = e.target.selectedOptions[0];
  if (o && o.dataset.name !== undefined && !document.getElementById('staffName').value) document.getElementById('staffName').value = o.dataset.name;
});
document.getElementById('staffSuggest')?.addEventListener('click', e => {
  e.preventDefault();
  const nums = _staff.list.map(p => /^AVMF(\d+)$/i.exec(p.staff_code)).filter(Boolean).map(m => parseInt(m[1], 10));
  document.getElementById('staffCode').value = 'AVMF' + String((nums.length ? Math.max(...nums) : 0) + 1).padStart(4, '0');
  admLoginHint();
});
document.getElementById('staffCode')?.addEventListener('input', admLoginHint);

async function admFindClients() {
  const q = document.getElementById('staffClientQuery').value.replace(/[(),*%\\"]/g, ' ').trim();
  if (q.length < 2) { toast('Type at least 2 characters of the name or Client ID.', 'warning'); return; }
  try {
    const like = encodeURIComponent(`*${q}*`);
    const rows = await sbFetch(`ClientMasterRecords?client_type=eq.Individual%20Client&status=eq.Active&or=(client_id.ilike.${like},client_name.ilike.${like})&select=client_id,client_name,base_id&order=client_name.asc&limit=20`) || [];
    const sel = document.getElementById('staffClientPick');
    sel.innerHTML = `<option value="">${rows.length ? 'Choose a client' : 'No active individual client found'}</option>` +
      rows.map(c => `<option value="${admEsc(c.client_id)}" data-name="${admEsc(c.client_name || '')}" data-branch="${admEsc(c.base_id || '')}">${admEsc(c.client_name)} — ${admEsc(c.client_id)}</option>`).join('');
  } catch (e) { toast('Client search failed: ' + e.message, 'error'); }
}
document.getElementById('btnStaffClientFind')?.addEventListener('click', admFindClients);
document.getElementById('staffClientQuery')?.addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); admFindClients(); } });
document.getElementById('staffClientPick')?.addEventListener('change', e => {
  const o = e.target.selectedOptions[0];
  if (!o || !o.value) return;
  admClearStaff();
  _staffClient = o.value;
  document.getElementById('staffName').value = o.dataset.name;
  document.getElementById('staffBranch').value = o.dataset.branch;
  document.getElementById('staffSuggest').click();
});
document.getElementById('btnStaffClear')?.addEventListener('click', admClearStaff);

document.getElementById('btnStaffSave')?.addEventListener('click', async () => {
  const code = document.getElementById('staffCode').value.trim();
  const name = document.getElementById('staffName').value.trim();
  if (!/^[A-Za-z0-9]{1,50}$/.test(code)) { toast('Staff ID may contain only letters and digits.', 'warning'); return; }
  if (!name) { toast('Full name is required.', 'warning'); return; }
  const me = admStaffId();
  if (!me) { toast('A staff ID is required to save changes.', 'warning'); return; }
  try {
    const r = await admRpc('admin_staff_save', {
      p_staff_code: code, p_full_name: name, p_branch_id: document.getElementById('staffBranch').value || null,
      p_role: document.getElementById('staffRole').value.trim() || null, p_is_active: document.getElementById('staffActive').checked,
      p_auth_user_id: document.getElementById('staffLogin').value || null
    }, me);
    toast(r.created ? `Staff member ${code} added.` : `Staff member ${code} updated.`, 'success');
    if (_staffClient) {
      // Mark the client as staff (used for related-party reporting)
      try { await sbFetch(`ClientMasterRecords?client_id=eq.${encodeURIComponent(_staffClient)}`, { method: 'PATCH', body: JSON.stringify({ is_staff: true }) }); }
      catch (e) { toast('Saved, but the client could not be marked as staff: ' + e.message, 'warning', 7000); }
    }
    admClearStaff(); await loadStaff();
  } catch (e) { toast(e.message, 'error', 7000); }
});

document.getElementById('btnStaffEnforce')?.addEventListener('click', async () => {
  const turnOn = !_staff.enforce;
  const msg = turnOn
    ? `Switch enforcement ON?\n\nFrom now on only the ${_staff.active} active staff IDs listed here are accepted when posting or verifying.\nAnyone using another ID will be refused until it is registered.`
    : 'Switch enforcement OFF?\n\nAny ID in the right format will be accepted again.';
  if (!window.confirm(msg)) return;
  const me = admStaffId();
  if (!me) { toast('A staff ID is required to save changes.', 'warning'); return; }
  try { await admRpc('admin_staff_set_enforcement', { p_on: turnOn }, me); toast(turnOn ? 'Enforcement is on.' : 'Enforcement is off.', 'success'); await loadStaff(); }
  catch (e) { toast(e.message, 'error', 7000); }
});
document.querySelector('.adm-tab[data-tab="staff"]')?.addEventListener('click', loadStaff);


document.getElementById('btnSigninRequire')?.addEventListener('click', async () => {
  const turnOn = !_staff.requireSignin;
  const msg = turnOn
    ? 'Require sign-in?\n\nFrom now on, postings, verifications and admin changes are refused unless a staff member is signed in.\nMake sure everyone who posts has a login linked to their staff record first. You must be signed in as an Admin.'
    : 'Stop requiring sign-in?\n\nPeople who are not signed in will again be able to post with a typed staff ID.';
  if (!window.confirm(msg)) return;
  try { await admRpc('admin_signin_set_required', { p_on: turnOn }); toast(turnOn ? 'Sign-in is now required.' : 'Sign-in is no longer required.', 'success'); await loadStaff(); }
  catch (e) { toast(e.message.replace(/^[A-Z_]+:\s*/, ''), 'error', 8000); }
});


/* ═══════════════════════════════════════════════════════════
   ROLES: catalogue, Change role window, administrator flag
   (needs avmf_staff_roles.sql)
   ═══════════════════════════════════════════════════════════ */
const admErr = e => String((e && e.message) || e).replace(/^[A-Z_]+:\s*/, '');

function admRenderRoles() {
  const rb = document.querySelector('#rolesTable tbody');
  const sel = document.getElementById('staffRole');
  if (!_staff.rolesInstalled) {
    rb.innerHTML = '<tr><td colspan="5" class="text-center gray-text italic">Roles are not installed yet (avmf_staff_roles.sql).</td></tr>';
    sel.innerHTML = '<option value="">(none)</option>'; return;
  }
  const keep = sel.value;
  sel.innerHTML = '<option value="">(none)</option>' + _staff.roles.filter(r => r.is_active)
    .map(r => `<option value="${admEsc(r.role_code)}">${admEsc(r.role_name)}  (${admEsc(r.role_code)})</option>`).join('');
  sel.value = keep;
  rb.innerHTML = _staff.roles.length ? _staff.roles.map(r => `<tr style="${r.is_active ? '' : 'opacity:.55;'}">
      <td><code>${admEsc(r.role_code)}</code></td><td>${admEsc(r.role_name)}</td><td>${admEsc(r.staff_count)}</td>
      <td>${r.is_active ? '<span style="color:#1a7a3c;">Active</span>' : '<span class="gray-text">Inactive</span>'}</td>
      <td><button class="secondary" data-redit="${admEsc(r.role_code)}" style="padding:2px 8px;">Edit</button></td></tr>`).join('')
    : '<tr><td colspan="5" class="text-center gray-text italic">No roles yet.</td></tr>';
  rb.querySelectorAll('button[data-redit]').forEach(b => b.addEventListener('click', () => {
    const r = _staff.roles.find(x => x.role_code === b.dataset.redit); if (!r) return;
    document.getElementById('roleCode').value = r.role_code; document.getElementById('roleCode').readOnly = true;
    document.getElementById('roleName').value = r.role_name; document.getElementById('roleActive').checked = !!r.is_active;
  }));
}
function admClearRoleForm() {
  document.getElementById('roleCode').value = ''; document.getElementById('roleCode').readOnly = false;
  document.getElementById('roleName').value = ''; document.getElementById('roleActive').checked = true;
}
document.getElementById('btnRoleClear')?.addEventListener('click', admClearRoleForm);
document.getElementById('btnRoleSave2')?.addEventListener('click', async () => {
  const code = document.getElementById('roleCode').value.trim(), name = document.getElementById('roleName').value.trim();
  if (!/^[0-9A-Za-z]{1,10}$/.test(code)) { toast('Role code must be 1-10 letters or digits.', 'warning'); return; }
  if (!name) { toast('Role name is required.', 'warning'); return; }
  const me = admStaffId(); if (!me) { toast('A staff ID is required to save changes.', 'warning'); return; }
  try {
    const r = await admRpc('admin_role_save', { p_role_code: code, p_role_name: name, p_is_active: document.getElementById('roleActive').checked }, me);
    toast(r.created ? `Role ${code} added.` : `Role ${code} updated.`, 'success'); admClearRoleForm(); await loadStaff();
  } catch (e) { toast(admErr(e), 'error', 7000); }
});

let _roleModalStaff = null;
function admCloseRoleModal() { document.getElementById('roleModal').style.display = 'none'; _roleModalStaff = null; }
document.getElementById('roleModalClose')?.addEventListener('click', e => { e.preventDefault(); admCloseRoleModal(); });
document.getElementById('rmCancel')?.addEventListener('click', admCloseRoleModal);

async function admOpenRoleModal(code) {
  const p = _staff.list.find(x => x.staff_code === code); if (!p) return;
  _roleModalStaff = code;
  document.getElementById('rmName').textContent = (p.full_name || '').toUpperCase();
  document.getElementById('rmCode').textContent = '@' + p.staff_code;
  document.getElementById('rmBadges').innerHTML =
    `<span style="background:#1b5199;color:#fff;font-size:11px;font-weight:700;padding:2px 8px;border-radius:2px;">${p.is_active ? 'ACTIVE' : 'INACTIVE'}</span>` +
    (p.is_admin ? ' <span style="background:#b45309;color:#fff;font-size:11px;font-weight:700;padding:2px 8px;border-radius:2px;">ADMIN</span>' : '');
  document.getElementById('rmWorksOn').innerHTML = `${admEsc(p.branch_id || '—')}<div class="gray-text" style="font-size:11px;">starting from ${admEsc(p.branch_since || '—')}</div>`;
  document.getElementById('rmWorksAs').innerHTML = `${admEsc(p.role || '—')}${p.role_code ? ` <span class="gray-text">(${admEsc(p.role_code)})</span>` : ''}<div class="gray-text" style="font-size:11px;">starting from ${admEsc(p.role_since || '—')}</div>`;
  document.getElementById('rmLogin').textContent = p.login_email || (p.auth_user_id ? 'linked' : 'not linked');
  document.getElementById('rmSelect').innerHTML = '<option value="">Select</option>' + _staff.roles.filter(r => r.is_active && r.role_code !== p.role_code)
    .map(r => `<option value="${admEsc(r.role_code)}">${admEsc(r.role_name)}  —  ${admEsc(r.role_code)}</option>`).join('');
  document.getElementById('rmReason').value = '';
  document.getElementById('rmHistory').textContent = 'Loading…';
  document.getElementById('roleModal').style.display = 'flex';
  try {
    const h = await admRpc('admin_staff_role_history', { p_staff_code: code, p_limit: 5 });
    document.getElementById('rmHistory').innerHTML = (h || []).length
      ? h.map(x => `<div>${admEsc(new Date(x.changed_on).toLocaleDateString('en-ET'))}: ${admEsc(x.old_role_name || '—')} → <strong>${admEsc(x.new_role_name)}</strong>` +
          ` <span class="gray-text">by ${admEsc(x.changed_by || '?')}${x.reason ? ' — ' + admEsc(x.reason) : ''}</span></div>`).join('')
      : '<span class="gray-text">No earlier changes recorded.</span>';
  } catch (e) { document.getElementById('rmHistory').textContent = ''; }
}

document.getElementById('rmUpdate')?.addEventListener('click', async () => {
  const code = _roleModalStaff, p = _staff.list.find(x => x.staff_code === code);
  const newCode = document.getElementById('rmSelect').value;
  if (!p) return;
  if (!newCode) { toast('Select the new role first.', 'warning'); return; }
  const nr = _staff.roles.find(r => r.role_code === newCode);
  if (!window.confirm(`Change the role of ${p.full_name} (${p.staff_code})\nfrom ${p.role || '—'}\nto ${nr ? nr.role_name : newCode}?`)) return;
  const me = admStaffId(); if (!me) { toast('A staff ID is required to save changes.', 'warning'); return; }
  try {
    await admRpc('admin_staff_change_role', { p_staff_code: code, p_role_code: newCode, p_reason: document.getElementById('rmReason').value.trim() || null }, me);
    toast(`Role changed to ${nr ? nr.role_name : newCode}.`, 'success'); admCloseRoleModal(); await loadStaff();
  } catch (e) { toast(admErr(e), 'error', 8000); }
});

async function admToggleAdmin(code) {
  const p = _staff.list.find(x => x.staff_code === code); if (!p) return;
  const make = !p.is_admin;
  if (!window.confirm(make ? `Make ${p.full_name} a system administrator?\n\nAdministrators can change settings, staff, roles and GL accounts.`
                           : `Remove administrator permission from ${p.full_name}?`)) return;
  const me = admStaffId(); if (!me) { toast('A staff ID is required to save changes.', 'warning'); return; }
  try { await admRpc('admin_staff_set_admin', { p_staff_code: code, p_is_admin: make }, me); toast(make ? 'Administrator permission granted.' : 'Administrator permission removed.', 'success'); await loadStaff(); }
  catch (e) { toast(admErr(e), 'error', 8000); }
}
