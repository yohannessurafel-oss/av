/* Client Profile Details: client-profile.html?clientId=... */
'use strict';

const SUPABASE_URL      = 'https://oxzthrubidohuwwhxsrk.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im94enRocnViaWRvaHV3d2h4c3JrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU2MzExMTIsImV4cCI6MjA5MTIwNzExMn0.6NrwYlDDVzYZNouknbdPGtvNb_0GLkT12T370fyPRyA';

const BUCKET = 'client-documents';
const clientId = new URLSearchParams(location.search).get('clientId') || '';
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = v => v === null || v === undefined ? '—' : Number(v).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const date = v => v ? String(v).slice(0, 10) : '—';
const q = v => encodeURIComponent(v);
const inList = list => `in.(${list.map(v => q(`"${String(v).replace(/["\\]/g, '\\$&')}"`)).join(',')})`;

async function api(path, opts = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, { ...opts,
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json', ...(opts.headers || {}) } });
  const text = await res.text();
  let body = null; try { body = text ? JSON.parse(text) : null; } catch { /* not JSON */ }
  if (!res.ok) throw new Error(body?.message || `HTTP ${res.status}`);
  return body || [];
}
const add = (table, row) => api(table, { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) });
const change = (table, id, row) => api(`${table}?id=eq.${q(id)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(row) });

/* One section failing (for example a table not created yet) must not blank the rest */
async function safe(promise) {
  try { return { rows: await promise }; }
  catch (e) {
    const missing = /client_(family_members|documents|share_accounts)/.test(e.message);
    return { rows: [], error: missing ? 'Not set up yet: run avmf-client-profile.sql in the Supabase SQL Editor. (' + e.message + ')' : e.message };
  }
}

/* cols = [[heading, row => html]] ; the functions must return safe HTML */
function table(title, result, cols, empty = 'No records.') {
  const body = result.error ? `<tr><td colspan="${cols.length}" style="color:#dc2626">${esc(result.error)}</td></tr>`
    : result.rows.length ? result.rows.map(r => `<tr>${cols.map(c => `<td>${c[1](r)}</td>`).join('')}</tr>`).join('')
    : `<tr><td colspan="${cols.length}" class="gray-text italic">${esc(empty)}</td></tr>`;
  return `<h3>${esc(title)}</h3><table class="ledger-grid"><thead><tr>${cols.map(c => `<th>${esc(c[0])}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table>`;
}
const field = (name, label, type = 'text', extra = '') => `<label>${label}<input name="${name}" type="${type}" ${extra}></label>`;
const select = (name, label, options) => `<label>${label}<select name="${name}">${options.map(o => `<option>${o}</option>`).join('')}</select></label>`;

/* ── Data ─────────────────────────────────────────────── */
let data = {};
async function load() {
  const id = q(clientId);
  const client = (await api(`ClientMasterRecords?client_id=eq.${id}&select=*`))[0];
  if (!client) throw new Error('No client with ID ' + clientId);
  const [accounts, loans, shares, family, documents, owned, guaranteeing, teller, ledger, partyOf] = await Promise.all([
    safe(api(`clientfinancialaccounts?client_id=eq.${id}&select=*&order=created_on.asc`)),
    safe(api(`loanmasterrecords?client_id=eq.${id}&select=*&order=application_date.desc`)),
    safe(api(`client_share_accounts?client_id=eq.${id}&select=*&order=purchase_date.asc`)),
    safe(api(`client_family_members?client_id=eq.${id}&is_active=eq.true&select=*&order=id.asc`)),
    safe(api(`client_documents?client_id=eq.${id}&is_active=eq.true&select=*&order=id.desc`)),
    safe(api(`collateralinventory?owner_id=eq.${id}&select=*`)),
    safe(api(`guarantorriskregistry?guarantor_id=eq.${id}&select=*`)),
    safe(api(`teller_transactions?client_id=eq.${id}&select=*&order=transaction_time.desc&limit=500`)),
    safe(api(`loan_ledger?client_id=eq.${id}&select=*&order=post_date.desc,id.desc&limit=1000`)),
    safe(api(`account_related_parties?party_client_id=eq.${id}&select=*`))
  ]);
  const apps = loans.rows.map(l => l.application_id), numbers = accounts.rows.map(a => a.account_number);
  const none = Promise.resolve([]);
  const [disbursed, pledged, guarantors, status, parties] = await Promise.all([
    safe(apps.length ? api(`loan_disbursement?application_id=${inList(apps)}&select=*`) : none),
    safe(apps.length ? api(`collateralinventory?application_id=${inList(apps)}&select=*`) : none),
    safe(apps.length ? api(`guarantorriskregistry?application_id=${inList(apps)}&select=*`) : none),
    safe(apps.length ? api(`loan_status_audit_log?application_id=${inList(apps)}&select=*`) : none),
    safe(numbers.length ? api(`account_related_parties?account_number=${inList(numbers)}&select=*`) : none)
  ]);
  // collateral the client owns, plus collateral pledged for the client's loans, without repeats
  const collateral = { rows: Object.values(Object.fromEntries([...owned.rows, ...pledged.rows].map(c => [c.collateral_id, c]))), error: owned.error || pledged.error };
  data = { client, accounts, loans, shares, family, documents, collateral, guaranteeing, guarantors, teller, ledger, partyOf, parties, disbursed, status };
}

/* ── Tabs ─────────────────────────────────────────────── */
const GROUPS = [
  ['Personal', ['client_id', 'client_name', 'client_type', 'title', 'first_name', 'middle_name', 'last_name', 'gender', 'date_of_birth', 'age', 'marital_status', 'nationality', 'birth_place', 'mother_name', 'grandfather_name', 'literacy_level', 'disability_status', 'house_members', 'children', 'dependents', 'blood_group', 'is_staff']],
  ['Identification and KYC', ['fayda_id', 'fayda_issue_date', 'id_type', 'id_no', 'issued_by', 'id_issued_date', 'id_expiry_date', 'id_issue_country', 'tin', 'kyc_status', 'kyc_tier', 'last_kyc_date', 'is_pep', 'pep_details', 'cbs_risk_code', 'source_of_funds', 'source_of_wealth', 'source_of_income']],
  ['Contact and address', ['mobile', 'phone_home', 'phone_work', 'email', 'region', 'sub_city', 'woreda', 'city', 'physical_address', 'postal_address', 'zip_code', 'country', 'address_type', 'residence_type']],
  ['Employment and income', ['employment_type', 'occupation', 'designation', 'company_name', 'company_type', 'working_since', 'employee_no', 'employer_code', 'gross_income', 'family_income', 'other_income', 'total_income', 'rent_expenses', 'other_expenses', 'total_expenses', 'net_savings', 'net_worth', 'total_assets']],
  ['Registration', ['status', 'open_date', 'closed_date', 'relationship_manager', 'opened_by', 'created_by', 'created_on', 'modified_by', 'modified_on', 'supervised_by', 'supervised_on', 'remarks']]
];
const label = k => k.replace(/_/g, ' ').replace(/^./, c => c.toUpperCase()).replace(/\b(id|tin|kyc|pep|cbs)\b/gi, w => w.toUpperCase());

function details() {
  const c = data.client, used = new Set(GROUPS.flatMap(g => g[1]));
  const filled = k => c[k] !== null && c[k] !== undefined && c[k] !== '';
  const groups = [...GROUPS, ['Other', Object.keys(c).filter(k => !used.has(k) && !['id', 'application_id', 'base_id'].includes(k))]];
  return groups.map(([title, keys]) => {
    const items = keys.filter(filled);
    return items.length ? `<h3>${title}</h3><div class="cp-grid">${items.map(k => `<div><small>${esc(label(k))}</small><b>${esc(typeof c[k] === 'boolean' ? (c[k] ? 'Yes' : 'No') : c[k])}</b></div>`).join('')}</div>` : '';
  }).join('');
}

const accountsTab = () =>
  table('Savings, current and repayment accounts', data.accounts, [['Account no.', a => esc(a.account_number)], ['Type', a => esc(a.account_type)], ['Product', a => esc(a.product_type || '—')],
    ['Status', a => esc(a.account_status)], ['Opened', a => date(a.created_on)], ['Balance (ETB)', a => money(a.current_balance)]]) +
  table('Related parties on these accounts', data.parties, [['Account no.', p => esc(p.account_number)], ['Name', p => esc(p.full_name)], ['Role', p => esc(p.party_role)], ['Mobile', p => esc(p.mobile_number || '—')]]) +
  table("Other people's accounts where this client is a party", data.partyOf, [['Account no.', p => esc(p.account_number)], ['Role', p => esc(p.party_role)]]);

function sharesTab() {
  const active = data.shares.rows.filter(s => s.status === 'Active');
  const total = active.reduce((t, s) => t + s.shares * s.par_value, 0);
  return `<p><b>Active shares:</b> ${active.reduce((t, s) => t + Number(s.shares), 0)} &nbsp; <b>Value:</b> ETB ${money(total)}</p>` +
    table('Share certificates', data.shares, [['Certificate no.', s => esc(s.certificate_no)], ['Shares', s => esc(s.shares)], ['Par value', s => money(s.par_value)], ['Value', s => money(s.shares * s.par_value)],
      ['Date', s => date(s.purchase_date)], ['Status', s => esc(s.status)], ['Recorded by', s => esc(s.created_by || '—')]]) +
    `<form class="cp-form" data-form="share">${field('certificate_no', 'Certificate no.', 'text', 'required')}${field('shares', 'Number of shares', 'number', 'min="1" step="1" required')}${field('par_value', 'Par value (ETB)', 'number', 'min="0.01" step="0.01" required')}${field('purchase_date', 'Date', 'date', 'required')}${field('remarks', 'Remarks')}<button class="action-btn" style="width:auto">Add certificate</button></form>
     <p class="gray-text">This is a register only. Receive the money and post it to the ledger as you do now.</p>`;
}

const loansTab = () => {
  const balance = {}; [...data.ledger.rows].reverse().forEach(l => { balance[l.application_id] = l.running_balance; });
  const paidOut = {}; data.disbursed.rows.forEach(d => { paidOut[d.application_id] = (paidOut[d.application_id] || 0) + Number(d.amount_disbursed); });
  return table('Loan accounts', data.loans, [['Loan no.', l => esc(l.application_id)], ['Product', l => esc(l.product_id)], ['Status', l => esc(l.application_status)], ['Applied on', l => date(l.application_date)],
    ['Applied', l => money(l.applied_amount)], ['Approved', l => money(l.approved_amount)], ['Disbursed', l => money(paidOut[l.application_id])], ['Outstanding', l => money(balance[l.application_id])], ['Term (months)', l => esc(l.term_months)], ['Maturity', l => date(l.maturity_date)]]);
};

const familyTab = () =>
  table('Family members', data.family, [['Name', f => esc(f.full_name)], ['Relationship', f => esc(f.relationship)], ['Gender', f => esc(f.gender || '—')], ['Date of birth', f => date(f.date_of_birth)], ['Phone', f => esc(f.phone || '—')],
    ['Dependent', f => f.is_dependent ? 'Yes' : 'No'], ['', f => `<button class="action-btn" style="width:auto" data-remove="client_family_members" data-id="${esc(f.id)}">Remove</button>`]]) +
  `<form class="cp-form" data-form="family">${field('full_name', 'Full name', 'text', 'required')}${select('relationship', 'Relationship', ['Spouse', 'Child', 'Father', 'Mother', 'Sibling', 'Other relative'])}${select('gender', 'Gender', ['Female', 'Male'])}${field('date_of_birth', 'Date of birth', 'date')}${field('phone', 'Phone', 'tel')}${select('is_dependent', 'Dependent', ['No', 'Yes'])}<button class="action-btn" style="width:auto">Add member</button></form>`;

const documentsTab = () =>
  table('Documents', data.documents, [['Type', d => esc(d.doc_type)], ['File', d => esc(d.file_name)], ['Added', d => date(d.created_on)], ['By', d => esc(d.created_by || '—')], ['Remarks', d => esc(d.remarks || '')],
    ['', d => `<button class="action-btn" style="width:auto" data-open="${esc(d.storage_path)}">Open</button> <button class="action-btn" style="width:auto" data-remove="client_documents" data-id="${esc(d.id)}">Remove</button>`]]) +
  `<form class="cp-form" data-form="document">${select('doc_type', 'Document type', ['National ID (Fayda)', 'Kebele ID', 'Passport', 'Photo', 'Signature', 'Marriage certificate', 'Business license', 'TIN certificate', 'Loan application', 'Collateral title', 'Guarantee letter', 'Other'])}${field('file', 'File (PDF, JPG or PNG, up to 5 MB)', 'file', 'accept=".pdf,.jpg,.jpeg,.png" required')}${field('remarks', 'Remarks')}<button class="action-btn" style="width:auto">Upload</button></form>`;

const collateralTab = () => {
  const g = [['Loan no.', r => esc(r.application_id || '—')], ['Guarantor', r => esc(r.guarantor_name || r.guarantor_id || '—')], ['Borrower', r => esc(r.client_name || r.client_id || '—')], ['Guarantee (ETB)', r => money(r.max_guarantee_amount)]];
  return table('Collateral', data.collateral, [['ID', c => esc(c.collateral_id)], ['Type', c => esc(c.collateral_type || '—')], ['Description', c => esc(c.description || '—')], ['Loan no.', c => esc(c.application_id || '—')], ['Value (ETB)', c => money(c.collateral_value)], ['Status', c => esc(c.status || '—')]]) +
    table("Guarantors of this client's loans", data.guarantors, g) + table('Loans this client guarantees', data.guaranteeing, g);
};

function historyTab() {
  const c = data.client, events = [];
  const push = (when, what, info, by) => { if (when) events.push({ when: String(when), what, info, by }); };
  push(c.created_on || c.open_date, 'Client registered', '', c.created_by || c.opened_by);
  push(c.modified_on, 'Profile changed', '', c.modified_by);
  data.accounts.rows.forEach(a => push(a.created_on, 'Account opened', `${a.account_type} ${a.account_number}`, a.created_by));
  data.loans.rows.forEach(l => push(l.application_date, 'Loan application', `${l.application_id}, ETB ${money(l.applied_amount)}`, l.created_by));
  data.status.rows.forEach(s => push(s.changed_on, 'Loan status', `${s.application_id}: ${s.from_status || 'new'} → ${s.to_status}`, s.changed_by));
  data.teller.rows.forEach(t => push(t.transaction_time || t.transaction_date, 'Cash ' + String(t.transaction_type).toLowerCase(), `ETB ${money(t.total_amount)} ${t.account_number || ''} ${t.narration || ''}`, t.created_by));
  data.ledger.rows.forEach(l => push(l.post_date, 'Loan ledger', `${l.application_id}: ${l.description || ''}, paid ${money(l.total_paid || 0)}, balance ${money(l.running_balance)}`, l.maker_id));
  data.family.rows.forEach(f => push(f.created_on, 'Family member added', f.full_name, f.created_by));
  data.documents.rows.forEach(d => push(d.created_on, 'Document added', d.doc_type, d.created_by));
  events.sort((a, b) => b.when.localeCompare(a.when));
  const errors = ['teller', 'ledger', 'status'].map(k => data[k].error).filter(Boolean).join('; ');
  return table('History', { rows: events, error: errors }, [['Date', e => date(e.when)], ['Event', e => esc(e.what)], ['Details', e => esc(e.info)], ['By', e => esc(e.by || '—')]]) +
    (data.ledger.rows.length === 1000 || data.teller.rows.length === 500 ? '<p class="gray-text">Only the most recent transactions are shown. Use Loan Ledger Report for the full list.</p>' : '');
}

const TABS = [['details', 'Full Details', details], ['accounts', 'Savings Accounts', accountsTab], ['shares', 'Share Account', sharesTab], ['loans', 'Loan Accounts', loansTab],
  ['family', 'Family Members', familyTab], ['documents', 'Documents', documentsTab], ['collateral', 'Collaterals', collateralTab], ['history', 'History', historyTab]];
let active = 'details';

function render() {
  const c = data.client;
  $('cpName').textContent = c.client_name || clientId;
  $('cpMeta').textContent = [c.client_id, c.client_type, c.mobile, c.status].filter(Boolean).join(' · ');
  $('cpTabs').innerHTML = TABS.map(t => `<button type="button" class="cp-tab${t[0] === active ? ' active' : ''}" data-tab="${t[0]}">${t[1]}</button>`).join('');
  $('cpBody').innerHTML = TABS.find(t => t[0] === active)[2]();
}
const status = msg => { $('statusBar').textContent = msg; };
async function reload(message) { await load(); render(); status(message); }

/* ── Documents (private file store) ───────────────────── */
async function storage(path, opts = {}) {
  await api(`ClientMasterRecords?client_id=eq.${q(clientId)}&select=client_id`);   // lets auth-guard renew the sign-in first
  const token = window.AVMF_AUTH?.session()?.access_token;
  if (!token) throw new Error('Please sign in again.');
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${path}`, { ...opts, headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${token}`, ...(opts.headers || {}) } });
  if (!res.ok) throw new Error((await res.json().catch(() => ({}))).message || `File store error ${res.status}`);
  return res;
}
async function upload(values) {
  const file = values.file;
  if (!file || !file.size) throw new Error('Choose a file.');
  if (file.size > 5 * 1024 * 1024) throw new Error('The file is larger than 5 MB.');
  if (!['application/pdf', 'image/jpeg', 'image/png'].includes(file.type)) throw new Error('Only PDF, JPG and PNG files are accepted.');
  if (data.documents.error) throw new Error(data.documents.error);
  const path = `${clientId.replace(/[^\w-]/g, '_')}/${crypto.randomUUID()}.${{ 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png' }[file.type]}`;
  await storage(`${BUCKET}/${path}`, { method: 'POST', headers: { 'Content-Type': file.type }, body: file });
  await add('client_documents', { client_id: clientId, doc_type: values.doc_type, file_name: file.name, storage_path: path, remarks: values.remarks || null });
}

/* ── Events ───────────────────────────────────────────── */
$('cpTabs').addEventListener('click', e => { const t = e.target.dataset.tab; if (t) { active = t; render(); } });
$('cpEdit').addEventListener('click', () => { location.href = `client-maintenance.html?clientId=${q(clientId)}`; });
$('cpBody').addEventListener('submit', async e => {
  e.preventDefault();
  const form = e.target, button = form.querySelector('button');
  const values = Object.fromEntries(new FormData(form));
  button.disabled = true; status('Saving…');
  try {
    if (form.dataset.form === 'family') {
      await add('client_family_members', { client_id: clientId, full_name: values.full_name.trim(), relationship: values.relationship, gender: values.gender,
        date_of_birth: values.date_of_birth || null, phone: values.phone || null, is_dependent: values.is_dependent === 'Yes' });
    } else if (form.dataset.form === 'share') {
      await add('client_share_accounts', { client_id: clientId, certificate_no: values.certificate_no.trim(), shares: Number(values.shares),
        par_value: Number(values.par_value), purchase_date: values.purchase_date, remarks: values.remarks || null });
    } else await upload(values);
    await reload('Saved.');
  } catch (err) { button.disabled = false; status('Not saved.'); alert(err.message); }
});
$('cpBody').addEventListener('click', async e => {
  const { open, remove, id } = e.target.dataset;
  try {
    if (open) {
      const tab = window.open('', '_blank');   // opened straight away so the browser does not block it
      try {
        const blob = await (await storage(`authenticated/${BUCKET}/${open}`)).blob();
        const url = URL.createObjectURL(blob);
        if (tab) tab.location = url; else location.href = url;
      } catch (err) { tab?.close(); throw err; }
    } else if (remove && confirm('Remove this entry from the profile?')) {
      await change(remove, id, { is_active: false });
      await reload('Removed.');
    }
  } catch (err) { alert(err.message); }
});

(async function init() {
  try {
    if (!clientId) throw new Error('No client selected. Open a client from the Client Directory.');
    await load(); render();
  } catch (e) { $('cpName').textContent = 'Client profile'; $('cpBody').innerHTML = `<div style="color:#dc2626">${esc(e.message)}</div>`; }
})();
