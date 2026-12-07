/* ============================================================================
   verify-ledger.js  v1.0
   Africa Village Microfinance — Repayment Verification (checker step)

   A second staff member confirms repayments that were already posted. The write goes
   through the verify_loan_ledger_entries() RPC (avmf_cbs_wiring.sql), which refuses
   to let someone verify their own entry. The staff ID is self-reported (the CBS has no
   login), so this records who confirmed an entry; it is not a security control.
   ============================================================================ */
'use strict';
const SUPABASE_URL = 'https://oxzthrubidohuwwhxsrk.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im94enRocnViaWRvaHV3d2h4c3JrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU2MzExMTIsImV4cCI6MjA5MTIwNzExMn0.6NrwYlDDVzYZNouknbdPGtvNb_0GLkT12T370fyPRyA';

const STAFF_ID_STORAGE_KEY = 'avmf_staff_id';
const STAFF_ID_PATTERN = /^[A-Za-z0-9]{1,50}$/;

function toast(msg, type = '', duration = 4000) {
  const el = document.getElementById('toastNotification');
  if (!el) return;
  el.textContent = msg; el.className = `toast show ${type}`;
  clearTimeout(toast._t); toast._t = setTimeout(() => { el.className = 'toast'; }, duration);
}
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const money = v => Number(v || 0).toLocaleString('en-ET', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function getStaffId(forcePrompt = false) {
  let id = forcePrompt ? null : localStorage.getItem(STAFF_ID_STORAGE_KEY);
  while (!id || !STAFF_ID_PATTERN.test(id)) {
    const input = window.prompt('Enter your staff ID (letters and digits only, e.g. AVMF0456):');
    if (input === null) return null;
    id = input.trim();
    if (!STAFF_ID_PATTERN.test(id)) { toast('Staff ID may contain only letters and digits.', 'warning'); id = null; }
  }
  localStorage.setItem(STAFF_ID_STORAGE_KEY, id);
  return id;
}

async function sbFetch(path) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}` }
  });
  if (!res.ok) throw new Error((await res.text().catch(() => '')) || `HTTP ${res.status}`);
  return res.json();
}
async function sbRpc(fn, params) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(params)
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && (data.message || data.hint)) || `HTTP ${res.status}`);
  return data;
}

let staffId = '';
let rows = [];

function renderWho() { document.getElementById('vfWho').textContent = staffId; }

function render() {
  const body = document.getElementById('vfBody');
  if (!rows.length) { body.innerHTML = '<tr><td colspan="8" style="padding:14px; color:#64748b;">Nothing waiting for verification.</td></tr>'; updateSummary(); return; }
  body.innerHTML = rows.map(r => {
    const own = r.maker_id && r.maker_id === staffId;
    return `<tr style="border-bottom:1px solid #f1f5f9;${own ? ' opacity:.55;' : ''}">
      <td style="padding:6px;"><input type="checkbox" class="vfSel" data-id="${esc(r.id)}" ${own ? 'disabled title="You posted this entry"' : ''}></td>
      <td style="padding:6px;">${esc(r.post_date)}</td>
      <td style="padding:6px;">${esc(r.application_id)}</td>
      <td style="padding:6px;">${esc(r.client_name || r.client_id)}</td>
      <td style="padding:6px; text-align:right;">${money(r.total_paid)}</td>
      <td style="padding:6px;">${esc(r.transaction_mode || '')}</td>
      <td style="padding:6px;">${esc(r.maker_id || '(not recorded)')}</td>
      <td style="padding:6px;">${esc(r.ref_batch || '')}</td></tr>`;
  }).join('');
  updateSummary();
}

function selectedIds() { return [...document.querySelectorAll('.vfSel:checked')].map(el => Number(el.dataset.id)); }
function updateSummary() {
  const ids = new Set(selectedIds());
  const total = rows.filter(r => ids.has(Number(r.id))).reduce((s, r) => s + Number(r.total_paid || 0), 0);
  document.getElementById('vfSelSummary').textContent = ids.size ? `${ids.size} selected — ETB ${money(total)}` : '';
  document.getElementById('vfVerifyBtn').disabled = ids.size === 0;
}

async function load() {
  const status = document.getElementById('vfStatus');
  const from = document.getElementById('vfFrom').value, to = document.getElementById('vfTo').value;
  const app = document.getElementById('vfApp').value.trim();
  let q = 'loan_ledger?select=id,application_id,client_id,post_date,total_paid,transaction_mode,maker_id,ref_batch'
        + '&checker_id=is.null&total_paid=gt.0&fee_flag=eq.0&order=post_date.desc,id.desc&limit=300';
  if (from) q += `&post_date=gte.${encodeURIComponent(from)}`;
  if (to)   q += `&post_date=lte.${encodeURIComponent(to)}`;
  if (app)  q += `&application_id=eq.${encodeURIComponent(app)}`;
  status.textContent = 'Loading…';
  try {
    rows = await sbFetch(q);
    const ids = [...new Set(rows.map(r => r.client_id).filter(Boolean))];
    if (ids.length) {
      const names = await sbFetch(`ClientMasterRecords?client_id=in.(${ids.map(i => '"' + String(i).replace(/"/g, '') + '"').map(encodeURIComponent).join(',')})&select=client_id,client_name`);
      const m = Object.fromEntries((names || []).map(n => [n.client_id, n.client_name]));
      rows.forEach(r => { r.client_name = m[r.client_id]; });
    }
    status.textContent = rows.length === 300 ? 'Showing the newest 300: narrow the dates to see others.' : `${rows.length} entr${rows.length === 1 ? 'y' : 'ies'} waiting.`;
    document.getElementById('vfAll').checked = false;
    render();
  } catch (e) { status.textContent = ''; toast('Could not load: ' + e.message, 'error'); }
}

async function verifySelected() {
  const ids = selectedIds();
  if (!ids.length) return;
  if (!window.confirm(`Confirm that you have checked ${ids.length} repayment(s) as ${staffId}? This cannot be undone.`)) return;
  const btn = document.getElementById('vfVerifyBtn'); btn.disabled = true;
  try {
    const done = await sbRpc('verify_loan_ledger_entries', { p_ids: ids, p_checker: staffId });
    toast(done === ids.length ? `✔ ${done} repayment(s) verified.` : `${done} of ${ids.length} verified; the rest were already verified or posted by you.`, done ? 'success' : 'warning', 6000);
    await load();
  } catch (e) { toast('Verification failed: ' + e.message, 'error', 7000); btn.disabled = false; }
}

document.getElementById('vfLoadBtn').addEventListener('click', load);
document.getElementById('vfVerifyBtn').addEventListener('click', verifySelected);
document.getElementById('vfBody').addEventListener('change', updateSummary);
document.getElementById('vfAll').addEventListener('change', e => {
  document.querySelectorAll('.vfSel:not(:disabled)').forEach(el => { el.checked = e.target.checked; }); updateSummary();
});
document.getElementById('vfChangeId').addEventListener('click', e => { e.preventDefault(); const n = getStaffId(true); if (n) { staffId = n; renderWho(); render(); } });
document.getElementById('systemDate') && (document.getElementById('systemDate').textContent = new Date().toLocaleDateString('en-ET', { weekday:'short', year:'numeric', month:'short', day:'numeric' }));

(function init() {
  const d = new Date(), pad = n => String(n).padStart(2, '0'), iso = x => `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
  document.getElementById('vfTo').value = iso(d);
  d.setDate(d.getDate() - 30); document.getElementById('vfFrom').value = iso(d);
  staffId = getStaffId();
  if (!staffId) {
    document.getElementById('vfStatus').textContent = 'A staff ID is needed to verify repayments. Reload the page to enter it.';
    document.getElementById('vfWho').textContent = 'not signed in';
    return;
  }
  renderWho(); load();
})();
