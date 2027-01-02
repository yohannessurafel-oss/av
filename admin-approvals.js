/* Admin Console > Approvals (needs avmf-approvals.sql). Uses admRpc, admEsc and toast from admin-console.js. */
'use strict';
(function () {
  const box = document.getElementById('apBody');
  if (!box) return;
  let data = null;
  const opt = (v, label, sel) => `<option value="${admEsc(v)}"${String(v) === String(sel ?? '') ? ' selected' : ''}>${admEsc(label)}</option>`;
  const ticks = (cls, items, chosen) => `<div style="display:flex;flex-wrap:wrap;gap:4px 12px;">${items.map(x =>
    `<label style="display:inline-flex;align-items:center;gap:5px;white-space:nowrap;"><input type="checkbox" style="min-width:0;width:15px;height:15px;margin:0;" class="${cls}" value="${admEsc(x.code ?? x.id)}"${(chosen || []).includes(x.code ?? x.id) ? ' checked' : ''}/> ${admEsc(x.name)}</label>`).join('')}</div>`;
  const chosen = (el, cls) => [...el.querySelectorAll('.' + cls + ':checked')].map(i => i.value);

  function levelRow(l) {
    return `<tr>
      <td><input type="number" class="ap-no" min="1" max="9" value="${admEsc(l.level_no)}" style="width:55px;"/></td>
      <td><input type="text" class="ap-name" value="${admEsc(l.level_name || '')}" style="min-width:200px;"/></td>
      <td><select class="ap-scope">${opt('BRANCH', 'Branch', l.scope)}${opt('HEAD_OFFICE', 'Head office', l.scope)}</select></td>
      <td><input type="number" class="ap-max" min="1" value="${admEsc(l.max_amount || '')}" style="width:120px;"/></td>
      <td><input type="number" class="ap-req" min="1" max="7" value="${admEsc(l.approvals_required || 1)}" style="width:55px;"/></td>
      <td style="min-width:260px;">${ticks('ap-role', data.roles, l.approver_roles)}</td>
      <td><select class="ap-chair"><option value="">(none)</option>${data.roles.map(r => opt(r.code, r.name, l.chair_role)).join('')}</select></td>
      <td><button type="button" class="secondary ap-del">Remove</button></td></tr>`;
  }

  function render() {
    const s = data.settings;
    const levels = [1, 2, 3, 4, 5, 6, 7, 8, 9].map(n => ({ id: n, name: 'Level ' + n }));
    box.innerHTML = `
      <div class="adm-form-bar" style="align-items:center;">
        <div style="min-width:360px;"><strong style="color:${s.enforce ? '#1a7a3c' : '#b45309'};">Approval limits are ${s.enforce ? 'ENFORCED' : 'NOT enforced yet'}.</strong>
          ${data.problems.length ? `<ul style="margin:6px 0 0;padding-left:18px;">${data.problems.map(p => `<li>${admEsc(p)}</li>`).join('')}</ul>` : ''}</div>
        <div class="adm-actions"><button type="button" class="secondary" id="apToggle">${s.enforce ? 'Stop enforcing' : 'Start enforcing'}</button></div>
      </div>
      <div class="adm-form-bar">
        <div class="adm-field"><label>Head office branch</label><select id="apHo"><option value="">(choose)</option>${data.branches.map(b => opt(b.id, b.id + ' — ' + b.name, s.head_office_branch_id)).join('')}</select></div>
        <div class="adm-field"><label>Related-party loans start at</label><select id="apRelated">${levels.map(l => opt(l.id, l.name, s.related_party_min_level)).join('')}</select></div>
        <div class="adm-field"><label>Staff loans start at</label><select id="apStaffMin">${levels.map(l => opt(l.id, l.name, s.staff_loan_min_level)).join('')}</select></div>
        <div class="adm-field"><label>Staff loan products</label><div id="apStaffProducts">${ticks('ap-prod', data.products, s.staff_loan_products)}</div></div>
        <div class="adm-field"><label>Who may disburse</label><div id="apDisb">${ticks('ap-dis', data.roles, s.disburse_roles)}</div></div>
      </div>
      <div class="table-scroll" style="max-height:none;overflow-x:auto;">
        <table class="ledger-grid adm-grid"><thead><tr><th>Level</th><th>Authority</th><th>Where</th><th>Up to (ETB)</th><th>Approvals</th><th>Roles that may approve</th><th>Chair must sign</th><th></th></tr></thead>
        <tbody id="apRows">${data.levels.map(levelRow).join('')}</tbody></table>
      </div>
      <div class="adm-form-bar"><div class="adm-actions"><button type="button" class="secondary" id="apAdd">Add level</button><button type="button" id="apSave">💾 Save matrix</button></div></div>
      <div class="adm-note">The limit applies to the client's total exposure: this loan plus their other approved and outstanding loans.
        Whoever entered a loan cannot approve it, and whoever entered or approved it cannot disburse it.</div>`;

    const rows = document.getElementById('apRows');
    rows.addEventListener('click', e => { if (e.target.classList.contains('ap-del')) e.target.closest('tr').remove(); });
    document.getElementById('apAdd').onclick = () => rows.insertAdjacentHTML('beforeend', levelRow({ level_no: rows.children.length + 1 }));
    document.getElementById('apSave').onclick = () => save(data.settings.enforce);
    document.getElementById('apToggle').onclick = () => {
      const on = !data.settings.enforce;
      if (window.confirm(on ? 'Start enforcing approval limits?\n\nLoans can then be approved and disbursed only as this matrix allows.' : 'Stop enforcing approval limits?')) save(on);
    };
  }

  async function save(enforce) {
    const settings = {
      enforce,
      head_office_branch_id: document.getElementById('apHo').value,
      disburse_roles: chosen(document.getElementById('apDisb'), 'ap-dis'),
      staff_loan_products: chosen(document.getElementById('apStaffProducts'), 'ap-prod'),
      staff_loan_min_level: Number(document.getElementById('apStaffMin').value),
      related_party_min_level: Number(document.getElementById('apRelated').value)
    };
    const levels = [...document.querySelectorAll('#apRows tr')].map(tr => ({
      level_no: Number(tr.querySelector('.ap-no').value),
      level_name: tr.querySelector('.ap-name').value.trim(),
      scope: tr.querySelector('.ap-scope').value,
      max_amount: Number(tr.querySelector('.ap-max').value),
      approvals_required: Number(tr.querySelector('.ap-req').value),
      approver_roles: chosen(tr, 'ap-role'),
      chair_role: tr.querySelector('.ap-chair').value || null
    }));
    try { await admRpc('admin_approval_save', { p_settings: settings, p_levels: levels }); toast('Approval matrix saved.', 'success'); await load(); }
    catch (e) { toast(e.message, 'error', 12000); }
  }

  async function load() {
    try { data = await admRpc('admin_approval_get'); render(); }
    catch (e) { box.innerHTML = `<div class="adm-note" style="color:#b3261e;">${admEsc(e.message)} — has avmf-approvals.sql been run?</div>`; }
  }
  document.querySelector('.adm-tab[data-tab="approvals"]').addEventListener('click', load);
})();
