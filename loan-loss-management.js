/* loan-loss-management.js  v1.0
   NPL interest suspense, quarterly provision, write-off and recovery (needs avmf_loan_loss.sql).
   Every posting is one database function that writes a balanced journal, the loan ledger and the audit trail, or nothing at all. */
'use strict';
const SUPABASE_URL = 'https://oxzthrubidohuwwhxsrk.supabase.co';
const SUPABASE_ANON_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im94enRocnViaWRvaHV3d2h4c3JrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NzU2MzExMTIsImV4cCI6MjA5MTIwNzExMn0.6NrwYlDDVzYZNouknbdPGtvNb_0GLkT12T370fyPRyA';
const STAFF_KEY = 'avmf_staff_id', STAFF_RE = /^[A-Za-z0-9]{1,50}$/;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const num = v => (v === null || v === undefined || v === '') ? '—' : Number(v).toLocaleString('en-ET', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const $ = id => document.getElementById(id);
const setStatus = t => { $('statusBar').textContent = 'Status: ' + t; };
function toast(msg, type = '', ms = 5000) { const el = $('toastNotification'); if (!el) return; el.textContent = msg; el.className = `toast show ${type}`; clearTimeout(toast._t); toast._t = setTimeout(() => { el.className = 'toast'; }, ms); }
const clean = e => String((e && e.message) || e).replace(/^[A-Z_]+:\s*/, '');

function staffId() {
  let id = localStorage.getItem(STAFF_KEY);
  while (!id || !STAFF_RE.test(id)) {
    const input = window.prompt('Enter your staff ID (letters and digits only, e.g. AVMF0123):');
    if (input === null) return null;
    id = input.trim(); if (!STAFF_RE.test(id)) { window.alert('A staff ID may contain only letters and digits.'); id = null; }
  }
  localStorage.setItem(STAFF_KEY, id); return id;
}
async function rpc(fn, params = {}, write = false) {
  const headers = { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' };
  if (write) { const id = staffId(); if (!id) throw new Error('A staff ID is required to post.'); headers['x-avmf-operator'] = encodeURIComponent(id); }
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${fn}`, { method: 'POST', headers, body: JSON.stringify(params) });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new Error((data && (data.message || data.hint)) || `HTTP ${res.status}`);
  return data;
}

const today = () => new Date().toLocaleDateString('en-CA');
let state = { setup: null, cands: [], wo: [] };

/* ── tabs ── */
$('tabs').addEventListener('click', e => {
  const b = e.target.closest('button[data-tab]'); if (!b) return;
  document.querySelectorAll('#tabs button').forEach(x => x.classList.toggle('on', x === b));
  document.querySelectorAll('.pane').forEach(p => p.classList.toggle('on', p.id === 'pane-' + b.dataset.tab));
});

/* ── setup ── */
async function loadSetup() {
  try {
    const s = await rpc('loss_setup_status'); state.setup = s;
    $('setupTable').querySelector('tbody').innerHTML = (s.roles || []).map(r => `<tr><td><code>${esc(r.role)}</code></td><td>${esc(r.purpose)}</td><td>${r.code ? '<code>' + esc(r.code) + '</code>' : '—'}</td><td>${r.ok ? '<span class="ok">✓ set</span>' : '<span class="bad">⚠ not set</span>'}</td></tr>`).join('');
    $('balProv').textContent = 'ETB ' + num(s.provision_balance); $('balSusp').textContent = 'ETB ' + num(s.suspense_balance);
    const missing = (s.roles || []).filter(r => !r.ok).length;
    setStatus(missing ? `${missing} GL account(s) not set: see the Setup tab` : 'Ready');
  } catch (e) { setStatus('Error: ' + clean(e) + ' (has avmf_loan_loss.sql been run?)'); }
}

/* ── NPL interest ── */
$('btnNpl').addEventListener('click', async () => {
  if (!window.confirm('Run the NPL interest adjustments as of today?\n\nThis posts journal entries. Make sure the Delinquency refresh was run today.')) return;
  try {
    const r = await rpc('run_npl_interest_adjustments', { p_as_of: today() }, true);
    const box = $('nplResult'); box.style.display = 'block';
    box.innerHTML = `<h4>Result as of ${esc(r.as_of)}</h4><table class="ledger-grid"><tr><td>Newly non-performing loans moved to suspense</td><td class="text-right">${esc(r.newly_suspended)}</td><td class="text-right">ETB ${num(r.suspended_amount)}</td></tr>
      <tr><td>Collected in cash, moved back to income</td><td class="text-right">${esc(r.released_loans)}</td><td class="text-right">ETB ${num(r.released_to_income)}</td></tr>
      <tr><td>Loans performing again, moved back to income</td><td class="text-right">${esc(r.reinstated_loans)}</td><td class="text-right">ETB ${num(r.reinstated_to_income)}</td></tr></table>` +
      ((r.needs_review || []).length ? `<div class="bad" style="margin-top:6px;">Needs a manual check:</div>` + r.needs_review.map(x => `<div>${esc(x.application_id)} (${esc(x.status)}): ETB ${num(x.suspense_remaining)} still in suspense. ${esc(x.note)}</div>`).join('') : '');
    toast('NPL interest adjustments posted.', 'success'); loadSetup();
  } catch (e) { toast(clean(e), 'error', 9000); }
});

/* ── provision ── */
async function loadQuarters() {
  try {
    const qs = await rpc('nbe_report_quarters'); const sel = $('pQuarter');
    sel.innerHTML = qs.length ? qs.map(q => `<option value="${esc(q.quarter_end)}">${esc(q.quarter_end)}</option>`).join('') : '<option value="">No quarter generated yet</option>';
    if (qs.length) loadProvision(sel.value); else $('provCard').textContent = 'Generate the quarter first (SQL Editor: select public.nbe_generate_quarter(...), see the runbook in avmf_nbe_report_api.sql).';
  } catch (e) { $('provCard').textContent = clean(e); }
}
async function loadProvision(q) {
  if (!q) return;
  try {
    const p = await rpc('loss_provision_preview', { p_quarter_end: q });
    const cats = Object.entries(p.by_category || {}).map(([k, v]) => `<tr><td>${esc(k)}</td><td class="text-right">${num(v)}</td></tr>`).join('');
    const adj = p.adjustment;
    $('provCard').innerHTML = `<h4>Quarter ending ${esc(q)}</h4>
      <table class="ledger-grid"><thead><tr><th>Category</th><th class="text-right">Required provision (ETB)</th></tr></thead><tbody>${cats || '<tr><td colspan="2" class="gray-text">No non-performing loans.</td></tr>'}</tbody></table>
      <div style="margin:8px 0;">Required in total: <strong>${num(p.required_total)}</strong> &nbsp;·&nbsp; Provision in the ledger now: <strong>${p.gl_balance === null ? '—' : num(p.gl_balance)}</strong> &nbsp;·&nbsp;
        ${p.already_posted ? '<span class="ok">Already posted for this quarter.</span>' : !p.role_set ? '<span class="bad">Provision account not set (Setup tab).</span>' :
          `Entry to post: <strong>${adj > 0 ? 'Dr Provision expense / Cr Loan loss provision ' + num(adj) : adj < 0 ? 'Dr Loan loss provision / Cr Provision expense ' + num(-adj) + ' (release)' : 'none, the balance is already right'}</strong>`}</div>
      <button class="btn-main" id="btnProv" ${p.already_posted || !p.role_set ? 'disabled' : ''}>Post provision</button>
      <div style="margin-top:6px;color:#64748b;">This brings the provision to the NBE minimum and records it as the "actual provision" on the quarter's report, by category.</div>`;
    const b = $('btnProv'); if (b) b.addEventListener('click', () => postProvision(q, adj));
  } catch (e) { $('provCard').textContent = clean(e); }
}
async function postProvision(q, adj) {
  if (!window.confirm(`Post the provision for the quarter ending ${q}?\n\nAdjustment: ETB ${num(adj)}`)) return;
  try { await rpc('post_quarter_provision', { p_quarter_end: q }, true); toast('Provision posted.', 'success'); loadProvision(q); loadSetup(); }
  catch (e) { toast(clean(e), 'error', 9000); }
}
$('pQuarter').addEventListener('change', e => loadProvision(e.target.value));

/* ── write-off ── */
async function loadCands() {
  try {
    state.cands = await rpc('loss_candidates');
    $('candTable').querySelector('tbody').innerHTML = state.cands.length ? state.cands.map(c => `<tr>
      <td>${esc(c.application_id)}</td><td>${esc(c.client_name || c.client_id)}</td><td>${esc(c.nbe_classification)}</td><td class="text-right">${esc(c.days_past_due ?? '—')}</td>
      <td class="text-right">${num(c.principal_outstanding)}</td><td class="text-right">${num(c.interest_unpaid)}</td><td class="text-right">${num(c.in_suspense)}</td>
      <td><button class="btn-sm" data-wo="${esc(c.application_id)}">Write off…</button></td></tr>`).join('')
      : '<tr><td colspan="8" class="gray-text">No non-performing loans. Classify the quarter first if you expect some.</td></tr>';
    document.querySelectorAll('button[data-wo]').forEach(b => b.addEventListener('click', () => openWriteOff(b.dataset.wo)));
  } catch (e) { $('candTable').querySelector('tbody').innerHTML = `<tr><td colspan="8" class="bad">${esc(clean(e))}</td></tr>`; }
}
async function openWriteOff(app) {
  const box = $('woForm'); box.style.display = 'block'; box.textContent = 'Loading…';
  try {
    const p = await rpc('loss_preview_writeoff', { p_application_id: app });
    const lines = [];
    if (+p.provision_used > 0) lines.push(['Dr', 'Loan loss provision', p.provision_used]);
    if (+p.shortfall_to_expense > 0) lines.push(['Dr', 'Provision expense (provision not enough)', p.shortfall_to_expense]);
    lines.push(['Cr', 'Loans receivable (principal)', p.principal_outstanding]);
    if (+p.interest_in_suspense > 0) lines.push(['Dr', 'Interest in suspense', p.interest_in_suspense]);
    if (+p.interest_income_to_reverse > 0) lines.push(['Dr', 'Interest income (reversed: was never collected)', p.interest_income_to_reverse]);
    if (+p.interest_unpaid > 0) lines.push(['Cr', 'Interest receivable', p.interest_unpaid]);
    const notLoss = (p.nbe_classification || '') !== 'Loss';
    box.innerHTML = `<h4>Write off ${esc(p.application_id)}: ${esc(p.client_name || p.client_id)}</h4>
      <div>Classified <strong>${esc(p.nbe_classification || 'not classified')}</strong>, ${esc(p.days_past_due ?? '—')} days past due. Provision in the ledger: ETB ${num(p.provision_balance)}.</div>
      <table class="ledger-grid" style="margin:8px 0;max-width:560px;"><thead><tr><th></th><th>Account</th><th class="text-right">ETB</th></tr></thead><tbody>${lines.map(l => `<tr><td class="${l[0] === 'Dr' ? 'dr' : 'cr'}">${l[0]}</td><td>${esc(l[1])}</td><td class="text-right">${num(l[2])}</td></tr>`).join('')}</tbody></table>
      <div class="fgrid">
        <label>Board / credit committee decision *</label><input id="woApproval" placeholder="e.g. BOARD-2026-14"/>
        <label>Reason</label><input id="woReason"/>
        <label>Posting reference *</label><input id="woRef" value="WO-${esc(p.application_id)}-${today().replace(/-/g, '').slice(2)}"/>
        ${notLoss ? `<label>Not a Loss loan</label><label style="font-weight:400;"><input type="checkbox" id="woForce" style="width:auto;"/> I confirm the Board has decided to write this loan off anyway</label>` : ''}
      </div>
      <div style="margin-top:10px;"><button class="btn-main btn-danger" id="btnWo">Post write-off</button> <button class="btn-sm" id="btnWoCancel">Cancel</button></div>`;
    $('btnWoCancel').addEventListener('click', () => { box.style.display = 'none'; });
    $('btnWo').addEventListener('click', () => postWriteOff(p, notLoss));
  } catch (e) { box.innerHTML = `<span class="bad">${esc(clean(e))}</span>`; }
}
async function postWriteOff(p, notLoss) {
  const approval = $('woApproval').value.trim(), ref = $('woRef').value.trim();
  if (!approval) { toast('Enter the Board or credit committee decision reference.', 'warning'); return; }
  if (!ref) { toast('Enter a posting reference.', 'warning'); return; }
  const force = notLoss && $('woForce') && $('woForce').checked;
  if (notLoss && !force) { toast('This loan is not classified Loss: tick the confirmation box to proceed.', 'warning'); return; }
  if (!window.confirm(`Write off ${p.application_id} (principal ETB ${num(p.principal_outstanding)})?\n\nThis cannot be undone from this screen.`)) return;
  try {
    await rpc('post_loan_writeoff', { p_application_id: p.application_id, p_ref_batch: ref, p_approved_by: approval, p_reason: $('woReason').value.trim() || null, p_force: !!force }, true);
    toast('Loan written off.', 'success'); $('woForm').style.display = 'none'; loadCands(); loadWrittenOff(); loadSetup();
  } catch (e) { toast(clean(e), 'error', 10000); }
}

/* ── recovery ── */
async function loadWrittenOff() {
  try {
    state.wo = await rpc('loss_written_off_list');
    $('woTable').querySelector('tbody').innerHTML = state.wo.length ? state.wo.map(w => `<tr>
      <td>${esc(w.application_id)}</td><td>${esc(w.client_name || '')}</td><td>${esc(w.written_off_on)}</td><td class="text-right">${num(w.principal_written_off)}</td>
      <td class="text-right">${num(w.interest_written_off)}</td><td class="text-right">${num(w.recovered)}</td><td class="text-right">${num(w.still_owed)}</td>
      <td>${+w.still_owed > 0 ? `<button class="btn-sm" data-rec="${esc(w.application_id)}">Record recovery…</button>` : '<span class="ok">fully recovered</span>'}</td></tr>`).join('')
      : '<tr><td colspan="8" class="gray-text">No loans have been written off.</td></tr>';
    document.querySelectorAll('button[data-rec]').forEach(b => b.addEventListener('click', () => openRecovery(b.dataset.rec)));
  } catch (e) { $('woTable').querySelector('tbody').innerHTML = `<tr><td colspan="8" class="bad">${esc(clean(e))}</td></tr>`; }
}
function openRecovery(app) {
  const w = state.wo.find(x => x.application_id === app); if (!w) return;
  const box = $('recForm'); box.style.display = 'block';
  box.innerHTML = `<h4>Recovery on ${esc(app)} (still owed ETB ${num(w.still_owed)})</h4>
    <div class="fgrid">
      <label>Amount received (ETB) *</label><input id="rcAmount" type="number" min="0" step="0.01"/>
      <label>Date received</label><input id="rcDate" type="date" value="${today()}"/>
      <label>Payment mode</label><select id="rcMode"><option>Cash</option><option>Bank transfer</option><option>Cheque</option><option>Mobile money</option></select>
      <label>Receipt reference *</label><input id="rcRef" placeholder="e.g. RCPT-0512"/>
      <label>Cash / bank GL code (optional)</label><input id="rcCash" placeholder="blank = main cash"/>
    </div>
    <div style="margin-top:10px;"><button class="btn-main" id="btnRec">Post recovery</button> <button class="btn-sm" id="btnRecCancel">Cancel</button></div>
    <div style="margin-top:6px;color:#64748b;">Posts Dr Cash / Cr Recoveries on loans written off, and adds a deposit line to the loan ledger.</div>`;
  $('btnRecCancel').addEventListener('click', () => { box.style.display = 'none'; });
  $('btnRec').addEventListener('click', async () => {
    const amount = parseFloat($('rcAmount').value), ref = $('rcRef').value.trim();
    if (!(amount > 0)) { toast('Enter the amount received.', 'warning'); return; }
    if (!ref) { toast('Enter the receipt reference.', 'warning'); return; }
    if (amount > +w.still_owed + 0.005) { toast(`That is more than is still owed (ETB ${num(w.still_owed)}).`, 'warning'); return; }
    if (!window.confirm(`Record a recovery of ETB ${num(amount)} on ${app}?`)) return;
    try {
      await rpc('post_loan_recovery', { p_application_id: app, p_amount: amount, p_recovery_date: $('rcDate').value || today(), p_ref_batch: ref, p_payment_mode: $('rcMode').value, p_gl_cash_account_code: $('rcCash').value.trim() || null }, true);
      toast('Recovery recorded.', 'success'); box.style.display = 'none'; loadWrittenOff(); loadSetup();
    } catch (e) { toast(clean(e), 'error', 9000); }
  });
}

loadSetup(); loadQuarters(); loadCands(); loadWrittenOff();
