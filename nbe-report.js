/* NBE reports: one page, chosen by ?r=... in the address. */
'use strict';

const SUPABASE_URL = 'https://oxzthrubidohuwwhxsrk.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im94enRocnViaWRvaHV3d2h4c3JrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU2MzExMTIsImV4cCI6MjA5MTIwNzExMn0.6NrwYlDDVzYZNouknbdPGtvNb_0GLkT12T370fyPRyA';

const HEADERS = { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' };

async function call(path, opts) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { headers: HEADERS, ...opts });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || `HTTP ${res.status}`);
  return res.json();
}
// Supabase returns at most 1,000 rows at a time, so keep reading until nothing is left.
async function all(path, order, opts) {
  const rows = [];
  for (;;) {
    const page = await call(`${path}${path.includes('?') ? '&' : '?'}order=${order}&limit=1000&offset=${rows.length}`, opts);
    if (!page.length) return rows;
    rows.push(...page);
  }
}

const $ = id => document.getElementById(id);
const num = v => parseFloat(v) || 0;
const money = v => num(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => new Date().toLocaleDateString('en-CA');
let exportRows = [];

/* A table: cols = [[heading, kind]] with kind 'text' | 'money' | 'count' | 'pct' */
function table(title, cols, rows, total) {
  const show = (v, k) => v === null || v === undefined || v === '' ? '' : k === 'money' ? money(v) : k === 'pct' ? num(v).toFixed(2) + '%' : esc(v);
  const tr = (r, cls) => `<tr class="${cls}">${r.map((v, i) => `<td class="${cols[i][1] === 'text' ? '' : 'text-right'}">${show(v, cols[i][1])}</td>`).join('')}</tr>`;
  exportRows.push([title], cols.map(c => c[0]), ...rows, ...(total ? [total] : []), []);
  return `<h3 style="margin:4px 0 8px;font-size:14px;">${esc(title)}</h3><table class="ledger-grid"><thead><tr>${cols.map(c => `<th class="${c[1] === 'text' ? '' : 'text-right'}">${esc(c[0])}</th>`).join('')}</tr></thead>
    <tbody>${rows.length ? rows.map(r => tr(r, '')).join('') + (total ? tr(total, 'total') : '') : `<tr><td colspan="${cols.length}" class="text-center gray-text italic">Nothing to show for these filters.</td></tr>`}</tbody></table>`;
}

/* ── Loan book as at a date ── */
async function loanBook(asOf, branch, clientColumns = 'client_id,client_name,gender,client_type') {
  const [loans, ledger, clients] = await Promise.all([
    all('loanmasterrecords?select=application_id,client_id,client_name,branch_id,group_id,product_id', 'application_id'),
    all(`loan_ledger?post_date=lte.${asOf}&select=id,application_id,running_balance,post_date`, 'post_date.asc,id.asc'),
    all(`ClientMasterRecords?select=${clientColumns}`, 'client_id')
  ]);
  const outstanding = {};
  ledger.forEach(l => { outstanding[l.application_id] = num(l.running_balance); });   // last entry wins
  const client = Object.fromEntries(clients.map(c => [c.client_id, c]));
  const list = loans.filter(l => !branch || l.branch_id === branch)
    .map(l => ({ ...l, outstanding: Math.max(outstanding[l.application_id] || 0, 0), client: client[l.client_id] || {} }));
  return { list, byId: Object.fromEntries(list.map(l => [l.application_id, l])) };
}

async function distribution(f, title, keys, keyOf, clientColumns) {
  const [book, disb] = await Promise.all([
    loanBook(f.to, f.branch, clientColumns),
    all(`loan_disbursement?disbursement_date=gte.${f.from}&disbursement_date=lte.${f.to}&select=id,application_id,amount_disbursed`, 'id')
  ]);
  const t = Object.fromEntries(keys.map(k => [k, { loans: new Set(), disbursed: 0, borrowers: new Set(), out: 0 }]));
  disb.forEach(d => { const l = book.byId[d.application_id]; if (!l) return; const g = t[keyOf(l.client)]; g.loans.add(d.application_id); g.disbursed += num(d.amount_disbursed); });
  book.list.forEach(l => { if (l.outstanding <= 0) return; const g = t[keyOf(l.client)]; g.borrowers.add(l.client_id); g.out += l.outstanding; });
  const sum = fn => keys.reduce((s, k) => s + fn(t[k]), 0);
  const totalOut = sum(g => g.out);
  return table(title, [['Category', 'text'], ['Loans disbursed', 'count'], ['Amount disbursed (ETB)', 'money'], ['Active borrowers', 'count'], ['Outstanding (ETB)', 'money'], ['Share of outstanding', 'pct']],
    keys.map(k => [k, t[k].loans.size, t[k].disbursed, t[k].borrowers.size, t[k].out, totalOut ? t[k].out / totalOut * 100 : 0]),
    ['TOTAL', sum(g => g.loans.size), sum(g => g.disbursed), sum(g => g.borrowers.size), totalOut, totalOut ? 100 : 0]);
}

async function capital() {
  try { return num((await call('ctms_institution?select=total_capital&limit=1'))[0]?.total_capital); } catch (e) { return 0; }
}

async function topBorrowers(f, groups) {
  const [book, cap, groupRows] = await Promise.all([loanBook(f.to, f.branch), capital(),
    groups ? all('portfoliogrouphierarchy?select=group_registry_id,group_name_alias', 'group_registry_id') : []]);
  const names = Object.fromEntries(groupRows.map(g => [g.group_registry_id, g.group_name_alias]));
  const t = {};
  book.list.forEach(l => {
    if (l.outstanding <= 0) return;
    const id = groups ? l.group_id : l.client_id;
    if (!id || (!groups && /corporate/i.test(l.client.client_type || ''))) return;
    const g = t[id] || (t[id] = { id, name: groups ? names[id] || id : l.client_name || l.client.client_name || id, loans: 0, members: new Set(), out: 0 });
    g.loans++; g.members.add(l.client_id); g.out += l.outstanding;
  });
  const rows = Object.values(t).sort((a, b) => b.out - a.out).slice(0, f.top);
  const cols = [['Rank', 'count'], [groups ? 'Group ID' : 'Client ID', 'text'], ['Name', 'text'], [groups ? 'Borrowing members' : 'Loans', 'count'], ['Outstanding (ETB)', 'money'], ['% of total capital', 'pct']];
  $('repNote').textContent = cap ? `NBE MFI/28/2016 limits: ${groups ? 'a group 4%' : 'a single borrower 1%'} of total capital.` : 'Total capital is not available, so the percentage is blank (Admin Console > NBE Settings).';
  return table(groups ? 'Top borrowing groups' : 'Top borrowing individuals', cols,
    rows.map((g, i) => [i + 1, g.id, g.name, groups ? g.members.size : g.loans, g.out, cap ? g.out / cap * 100 : null]),
    ['', 'TOTAL', '', rows.reduce((s, g) => s + (groups ? g.members.size : g.loans), 0), rows.reduce((s, g) => s + g.out, 0), null]);
}

async function provisionByProduct(f) {
  if (!f.quarter) throw new Error('No quarter has been generated yet. Generate one first (nbe_generate_quarter).');
  const [rows, loans, products] = await Promise.all([
    all('rpc/nbe_report_loans', 'application_id', { method: 'POST', body: JSON.stringify({ p_quarter_end: f.quarter, p_non_performing_only: false }) }),
    all('loanmasterrecords?select=application_id,product_id,branch_id', 'application_id'),
    all('lendingproductparametermatrix?select=product_code_id,product_name_title', 'product_code_id')
  ]);
  const loan = Object.fromEntries(loans.map(l => [l.application_id, l]));
  const name = Object.fromEntries(products.map(p => [p.product_code_id, p.product_name_title]));
  const order = ['Performing', 'Pass', 'Special Mention', 'Substandard', 'Doubtful', 'Loss'];   // show whatever classes the quarter holds
  const rank = c => (order.indexOf(c) + 1) || order.length + 1;
  const classes = [...new Set(rows.map(r => r.class_name))].sort((x, y) => rank(x) - rank(y));
  const t = {};
  rows.forEach(r => {
    const l = loan[r.application_id] || {};
    if (f.branch && l.branch_id !== f.branch) return;
    const p = t[l.product_id] || (t[l.product_id] = { loans: 0, out: 0, coll: 0, prov: 0, by: {} });
    p.loans++; p.out += num(r.outstanding); p.coll += num(r.eligible_collateral); p.prov += num(r.required_provision);
    p.by[r.class_name] = (p.by[r.class_name] || 0) + num(r.outstanding);
  });
  const line = (label, list) => [label, list.reduce((s, p) => s + p.loans, 0), ...classes.map(c => list.reduce((s, p) => s + (p.by[c] || 0), 0)),
    list.reduce((s, p) => s + p.out, 0), list.reduce((s, p) => s + p.coll, 0), list.reduce((s, p) => s + p.prov, 0)];
  $('repNote').textContent = (rows.length >= 3000 ? 'Warning: only the first 3,000 loans of the quarter are included. ' : '') +
    'Taken from the generated quarter, so it uses the same classification as the Aging and Provisioning report.';
  return table(`Loan loss provision by product, quarter ending ${f.quarter}`,
    [['Product', 'text'], ['Loans', 'count'], ...classes.map(c => [c, 'money']), ['Total outstanding', 'money'], ['Eligible collateral', 'money'], ['Required provision', 'money']],
    Object.entries(t).map(([id, p]) => line(name[id] || id, [p])), line('TOTAL', Object.values(t)));
}

/* ── Accounting reports, computed from the journal ── */
const accounts = () => all('chart_of_accounts?select=gl_account_code,account_name_title,account_type,parent_account_code', 'gl_account_code');
const journal = filter => all(`gl_transaction_journal?${filter}&select=journal_entry_id,transaction_reference,gl_account_code,debit_amount,credit_amount`, 'journal_entry_id');

async function incomeStatement(f) {
  const [coa, lines, closures] = await Promise.all([accounts(), journal(`value_date=gte.${f.from}&value_date=lte.${f.to}`),
    all('accounting_period_closures?select=closure_id,ref_batch', 'closure_id')]);
  const closing = new Set(closures.map(c => c.ref_batch));   // period-close entries would cancel the income and expense
  const net = {};
  lines.forEach(l => { if (!closing.has(l.transaction_reference)) net[l.gl_account_code] = (net[l.gl_account_code] || 0) + num(l.credit_amount) - num(l.debit_amount); });
  const section = (type, sign, title) => {
    const rows = coa.filter(a => a.account_type === type && Math.abs(net[a.gl_account_code] || 0) > 0.005)
      .map(a => [a.gl_account_code, a.account_name_title, sign * net[a.gl_account_code]]);
    const total = rows.reduce((s, r) => s + r[2], 0);
    return { total, html: table(title, [['GL code', 'text'], ['Account', 'text'], ['Amount (ETB)', 'money']], rows, ['', 'Total ' + title.toLowerCase(), total]) };
  };
  const inc = section('INCOME', 1, 'Income'), exp = section('EXPENSE', -1, 'Expenses');
  return inc.html + exp.html + table('Result', [['Item', 'text'], ['Amount (ETB)', 'money']], [[`Net profit (loss), ${f.from} to ${f.to}`, inc.total - exp.total]]);
}

let liquidChoice = null, depositChoice = null;   // accounts the user has ticked
async function cashLiquidity(f) {
  const [coa, lines] = await Promise.all([accounts(), journal(`value_date=lte.${f.to}`)]);
  const dates = await journal(`value_date=lt.${f.from}`);
  const before = new Set(dates.map(l => l.journal_entry_id));
  const parents = new Set(coa.map(a => a.parent_account_code).filter(Boolean));
  const leaf = coa.filter(a => !parents.has(a.gl_account_code));
  const assets = leaf.filter(a => a.account_type === 'ASSET'), debts = leaf.filter(a => a.account_type === 'LIABILITY');
  liquidChoice = liquidChoice || assets.filter(a => a.gl_account_code.startsWith('111') || (/\bcash\b|\bbank\b/i.test(a.account_name_title) && !/receivable|loan/i.test(a.account_name_title))).map(a => a.gl_account_code);
  depositChoice = depositChoice || debts.filter(a => /deposit|saving/i.test(a.account_name_title) || a.gl_account_code === '41100').map(a => a.gl_account_code);
  const m = {};
  lines.forEach(l => {
    const a = m[l.gl_account_code] || (m[l.gl_account_code] = { open: 0, in: 0, out: 0 });
    const d = num(l.debit_amount), c = num(l.credit_amount);
    if (before.has(l.journal_entry_id)) a.open += d - c; else { a.in += d; a.out += c; }
  });
  const get = code => m[code] || { open: 0, in: 0, out: 0 };
  const cash = assets.filter(a => liquidChoice.includes(a.gl_account_code)).map(a => { const x = get(a.gl_account_code); return [a.gl_account_code, a.account_name_title, x.open, x.in, x.out, x.open + x.in - x.out]; });
  const dep = debts.filter(a => depositChoice.includes(a.gl_account_code)).map(a => { const x = get(a.gl_account_code); return [a.gl_account_code, a.account_name_title, -(x.open + x.in - x.out)]; });
  const col = (rows, i) => rows.reduce((s, r) => s + r[i], 0);
  const liquid = col(cash, 5), deposits = col(dep, 2), ratio = deposits > 0 ? liquid / deposits * 100 : null;
  const verdict = !f.min || ratio === null ? '' : ratio >= f.min ? `Meets the ${f.min}% entered` : `BELOW the ${f.min}% entered`;
  const pick = (title, list, chosen, cls) => `<details style="margin-bottom:10px;"><summary>${title} (${chosen.length} chosen)</summary>${list.map(a =>
    `<label style="display:inline-flex;gap:5px;align-items:center;margin:3px 14px 3px 0;"><input type="checkbox" class="${cls}" style="min-width:0;width:15px;height:15px;margin:0;" value="${esc(a.gl_account_code)}"${chosen.includes(a.gl_account_code) ? ' checked' : ''}> ${esc(a.gl_account_code)} ${esc(a.account_name_title)}</label>`).join('')}</details>`;
  $('repNote').textContent = 'Check the chosen accounts before using the figures; tick or untick them and press Run again. Enter the required ratio from the NBE liquidity directive (MFI/15/2002 or its replacement).';
  return pick('Cash and bank accounts', assets, liquidChoice, 'pick-liquid') + pick('Deposit accounts', debts, depositChoice, 'pick-deposit') +
    table(`Cash movement, ${f.from} to ${f.to}`, [['GL code', 'text'], ['Account', 'text'], ['Opening', 'money'], ['Money in', 'money'], ['Money out', 'money'], ['Closing', 'money']],
      cash, ['', 'TOTAL', col(cash, 2), col(cash, 3), col(cash, 4), liquid]) +
    table(`Deposits held at ${f.to}`, [['GL code', 'text'], ['Account', 'text'], ['Balance', 'money']], dep, ['', 'TOTAL', deposits]) +
    table('Liquidity ratio', [['Cash and bank (ETB)', 'money'], ['Deposits (ETB)', 'money'], ['Ratio', 'pct'], ['Result', 'text']], [[liquid, deposits, ratio, verdict]]);
}

const REPORTS = {
  gender: { title: 'Loan Distribution by Gender', filters: ['branch', 'from', 'to'],
    run: f => distribution(f, 'Loan distribution by gender', ['Female', 'Male', 'Not recorded / entity'], c => c.gender === 'Female' || c.gender === 'Male' ? c.gender : 'Not recorded / entity') },
  disability: { title: 'Loan Distribution for Persons with Disability', filters: ['branch', 'from', 'to'],
    run: f => distribution(f, 'Loan distribution by disability', ['With disability', 'Without disability', 'Not recorded / entity'],
      c => c.disability_status === 'Yes' ? 'With disability' : c.disability_status === 'No' ? 'Without disability' : 'Not recorded / entity', '*') },   // '*': works before the column exists
  'provision-product': { title: 'Loan Loss Provision by Product', filters: ['branch', 'quarter'], run: provisionByProduct },
  'top-groups': { title: 'Top Borrowing Groups', filters: ['branch', 'to', 'top'], asOf: true, run: f => topBorrowers(f, true) },
  'top-individuals': { title: 'Top Borrowing Individuals', filters: ['branch', 'to', 'top'], asOf: true, run: f => topBorrowers(f, false) },
  income: { title: 'Income Statement', filters: ['from', 'to'], run: incomeStatement },
  liquidity: { title: 'Cash Liquidity', filters: ['from', 'to', 'min'], run: cashLiquidity }
};

const key = new URLSearchParams(location.search).get('r');
const report = REPORTS[key] || REPORTS.gender;

async function run() {
  const body = $('repBody');
  const ticked = cls => [...document.querySelectorAll('.' + cls)].filter(i => i.checked).map(i => i.value);
  if (document.querySelector('.pick-liquid')) { liquidChoice = ticked('pick-liquid'); depositChoice = ticked('pick-deposit'); }
  const f = { branch: report.filters.includes('branch') ? $('fBranch').value : '', from: $('fFrom').value, to: $('fTo').value,
    quarter: $('fQuarter').value, top: Number($('fTop').value), min: num($('fMin').value) };
  if ((report.filters.includes('from') && !f.from) || (report.filters.includes('to') && !f.to) || (f.from > f.to && report.filters.includes('from'))) {
    body.innerHTML = '<div style="color:#dc2626;">Choose valid dates.</div>'; return;
  }
  body.innerHTML = '<div class="gray-text italic">Running…</div>';
  $('repNote').textContent = ''; exportRows = [];
  try { body.innerHTML = await report.run(f); $('statusBar').textContent = `Run at ${new Date().toLocaleString()}`; }
  catch (e) { exportRows = []; body.innerHTML = `<div style="color:#dc2626;">Error: ${esc(e.message)}</div>`; $('statusBar').textContent = 'Run failed.'; }
}

function exportCSV() {
  if (!exportRows.length) { alert('Run the report first.'); return; }
  // a leading = + - @ in text would be run as a formula by a spreadsheet
  const cell = v => { let s = String(v ?? ''); if (typeof v !== 'number' && /^[=+\-@]/.test(s)) s = "'" + s; return `"${s.replace(/"/g, '""')}"`; };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['\ufeff' + exportRows.map(r => r.map(cell).join(',')).join('\n')], { type: 'text/csv;charset=utf-8;' }));
  a.download = `${key || 'report'}-${today()}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

(async function init() {
  $('repTitle').textContent = report.title;
  $('repSub').textContent = 'NBE Reports — ' + report.title;
  document.querySelectorAll('[data-f]').forEach(el => { if (!report.filters.includes(el.dataset.f)) el.style.display = 'none'; });
  if (report.asOf) $('lblTo').textContent = 'As of';
  // start with the last completed quarter, which is what is usually being reported
  const now = new Date(), q = Math.floor(now.getMonth() / 3) * 3;
  $('fFrom').value = new Date(now.getFullYear(), q - 3, 1).toLocaleDateString('en-CA');
  $('fTo').value = new Date(now.getFullYear(), q, 0).toLocaleDateString('en-CA');
  $('btnRun').addEventListener('click', run);
  $('btnExport').addEventListener('click', exportCSV);
  try {
    const br = await call('branchregistry?select=branch_id,branch_name&order=branch_name.asc');
    $('fBranch').innerHTML += br.map(b => `<option value="${esc(b.branch_id)}">${esc(b.branch_name)}</option>`).join('');
    if (report.filters.includes('quarter')) {
      const q = await call('rpc/nbe_report_quarters', { method: 'POST', body: '{}' });
      $('fQuarter').innerHTML = q.map(x => `<option value="${esc(x.quarter_end)}">${esc(x.quarter_end)}</option>`).join('') || '<option value="">(none generated)</option>';
    }
  } catch (e) { $('statusBar').textContent = 'Could not load the filter lists: ' + e.message; }
})();
