/* ============================================================================
   nbe-aging-provisioning.js  v1.0
   NBE Aging and Provisioning Report per Directive MFI/28/2016 (arts. 7, 8, 11).
   Read-only: the quarter is generated, filled in and approved in the Supabase SQL Editor
   (runbook at the end of avmf_nbe_report_api.sql); this page only displays it.
   ============================================================================ */
'use strict';
const SUPABASE_URL = 'https://oxzthrubidohuwwhxsrk.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im94enRocnViaWRvaHV3d2h4c3JrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU2MzExMTIsImV4cCI6MjA5MTIwNzExMn0.6NrwYlDDVzYZNouknbdPGtvNb_0GLkT12T370fyPRyA';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num = v => (v === null || v === undefined || v === '') ? '' : Number(v).toLocaleString('en-ET', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cnt = v => (v === null || v === undefined) ? '' : Number(v).toLocaleString('en-ET');
const pct = (v, d = 2) => (v === null || v === undefined || v === '') ? '' : (Number(v) * 100).toFixed(d) + '%';
const setStatus = t => { const e = document.getElementById('statusBar'); if (e) e.textContent = 'Status: ' + t; };

async function rpc(fn, params = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(params)
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && (data.message || data.hint)) || `HTTP ${res.status}`);
  return data;
}

let current = null;       // { report, loans }

function renderBanner(rep) {
  const b = document.getElementById('banner');
  const parts = [];
  if (rep.meta && rep.meta.board_approved_on) {
    parts.push(`<div class="ok-box">Approved by the Board on ${esc(rep.meta.board_approved_on)}${rep.meta.board_resolution_ref ? ' (ref. ' + esc(rep.meta.board_resolution_ref) + ')' : ''}.</div>`);
  }
  const w = rep.warnings || [];
  if (w.length) parts.push(`<div class="warn-box"><strong>To complete before submitting:</strong><ul>${w.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>`);
  b.innerHTML = parts.join('');
}

function renderReport(rep) {
  const body = document.getElementById('repBody');
  const rows = rep.rows || [];
  body.innerHTML = rows.map(r => {
    const ratio = r.line_no === '5';
    const sub = ['2', '3', '4', '5'].includes(r.line_no);
    const ex = r.excess_reserve;
    return `<tr class="${sub ? 'rep-sub' : ''}">
      <td>${esc(r.line_no)}</td><td>${esc(r.description)}</td>
      <td class="text-right">${cnt(r.a_loans_in_arrears)}</td>
      <td class="text-right">${ratio ? pct(r.b_outstanding) : num(r.b_outstanding)}</td>
      <td class="text-right">${num(r.c_acceptable_collateral)}</td>
      <td class="text-right">${num(r.d_net_outstanding)}</td>
      <td class="text-right">${pct(r.e_nbe_rate, 0)}</td>
      <td class="text-right">${num(r.f_required_provision)}</td>
      <td class="text-right">${pct(r.g_mfi_rate)}</td>
      <td class="text-right">${num(r.h_actual_provision)}</td>
      <td class="text-right ${ex !== null && ex !== undefined && Number(ex) < 0 ? 'neg' : ''}">${num(ex)}${ex !== null && ex !== undefined && Number(ex) < 0 ? ' (shortfall)' : ''}</td></tr>`;
  }).join('');
  const m = rep.meta || {};
  document.getElementById('repSub').textContent = `Period ending: ${rep.quarter_end}   ·   Report due to NBE by: ${rep.report_due}   ·   Days past due as at: ${m.dpd_as_of || '—'}   ·   Generated: ${m.generated_at ? new Date(m.generated_at).toLocaleString('en-ET') : '—'}`;
  document.getElementById('ftWo').textContent    = num(m.written_off_this_quarter) || '—';
  document.getElementById('ftWoTd').textContent  = num(m.written_off_to_date) || '—';
  document.getElementById('ftRec').textContent   = num(m.recovered_this_period) || '—';
  document.getElementById('ftRecTd').textContent = num(m.recovered_to_date) || '—';
  document.getElementById('sgName').innerHTML = esc(m.officer_name || '') || '&nbsp;';
  document.getElementById('sgDes').innerHTML  = esc(m.designation  || '') || '&nbsp;';
}

function renderLoans(loans) {
  const body = document.getElementById('detBody');
  if (!loans.length) { body.innerHTML = '<tr><td colspan="9" class="text-center gray-text italic">No non-performing loans in this quarter.</td></tr>'; return; }
  body.innerHTML = loans.map(l => `<tr>
    <td>${esc(l.application_id)}</td><td>${esc(l.client_id)}</td><td class="text-right">${cnt(l.days_past_due)}</td>
    <td><span class="cat-pill cat-${esc(String(l.class_name).toLowerCase())}">${esc(l.class_name)}</span></td>
    <td class="text-right">${num(l.outstanding)}</td><td class="text-right">${num(l.eligible_collateral)}</td>
    <td class="text-right">${pct(l.provision_rate, 0)}</td><td class="text-right">${num(l.required_provision)}</td>
    <td>${l.restructured_floor ? 'Restructured: minimum Substandard (art. 8.2.2)' : ''}</td></tr>`).join('');
}

async function loadQuarter(q) {
  const body = document.getElementById('repBody');
  if (!q) { body.innerHTML = '<tr><td colspan="11" class="text-center gray-text italic">Choose a quarter.</td></tr>'; return; }
  setStatus('Loading…');
  try {
    const [rep, loans] = await Promise.all([rpc('nbe_report_get', { p_quarter_end: q }), rpc('nbe_report_loans', { p_quarter_end: q, p_non_performing_only: true })]);
    if (!rep.found) { body.innerHTML = '<tr><td colspan="11" class="text-center gray-text italic">This quarter has not been generated.</td></tr>'; current = null; setStatus('Not generated'); return; }
    current = { rep, loans };
    renderBanner(rep); renderReport(rep); renderLoans(loans);
    setStatus(`Loaded quarter ending ${q}`);
  } catch (e) { setStatus('Error: ' + e.message); body.innerHTML = `<tr><td colspan="11" class="text-center" style="color:#b91c1c;">Could not load: ${esc(e.message)}</td></tr>`; }
}

function csvCell(v) { const s = v === null || v === undefined ? '' : String(v); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }
function exportCsv() {
  if (!current) { setStatus('Nothing to export'); return; }
  const h = ['No.','Description','Loans in arrears (a)','Outstanding loan (b)','Acceptable collateral (c)','Net of collateral (d)','NBE rate (e)','Required provision (f)','MFI rate (g)','Actual provision (h)','Excess reserve'];
  const lines = [h.join(',')].concat(current.rep.rows.map(r => [r.line_no, r.description, r.a_loans_in_arrears, r.b_outstanding, r.c_acceptable_collateral, r.d_net_outstanding, r.e_nbe_rate, r.f_required_provision, r.g_mfi_rate, r.h_actual_provision, r.excess_reserve].map(csvCell).join(',')));
  const blob = new Blob(['\uFEFF' + lines.join('\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `nbe-aging-provisioning-${current.rep.quarter_end}.csv`; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

document.getElementById('fQuarter').addEventListener('change', e => loadQuarter(e.target.value));
document.getElementById('btnCsv').addEventListener('click', exportCsv);
document.getElementById('btnPrint').addEventListener('click', () => window.print());

(async function init() {
  const sel = document.getElementById('fQuarter');
  try {
    const qs = await rpc('nbe_report_quarters');
    if (!qs.length) { sel.innerHTML = '<option value="">No quarter generated yet</option>'; setStatus('No quarter has been generated. See the runbook in avmf_nbe_report_api.sql.'); return; }
    sel.innerHTML = qs.map(q => `<option value="${esc(q.quarter_end)}">${esc(q.quarter_end)}${q.board_approved_on ? ' (approved)' : ''}</option>`).join('');
    loadQuarter(sel.value);
  } catch (e) { sel.innerHTML = '<option value="">Unavailable</option>'; setStatus('Error: ' + e.message + ' — has avmf_nbe_report_api.sql been run?'); }
})();
