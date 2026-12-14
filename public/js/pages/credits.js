import {
  $, $$, api, confirmDialog, emptyState, errorPage, escapeAttr, escapeHtml, fmtDate, icon, initials, money,
  number, openModal, setHeader, toast,
} from '../core.js';

function statusPill(status) {
  if (status === 'paid') return '<span class="pill pill-green">Paid</span>';
  if (status === 'partial') return '<span class="pill pill-amber">Partial</span>';
  return '<span class="pill pill-red">Unpaid</span>';
}

function statCard(label, value, iconName, tone, note) {
  return `<div class="stat-card">
    <div class="stat-top"><span class="stat-label">${label}</span><span class="stat-icon ${tone}">${icon(iconName)}</span></div>
    <div class="stat-value"><span class="currency">Rs</span>${Number(value).toLocaleString('en-US', { maximumFractionDigits: 0 })}</div>
    <div class="stat-bottom"><span class="stat-note">${escapeHtml(note)}</span></div>
  </div>`;
}

export async function renderCredits(container) {
  setHeader('Customer Credit', 'Udhaar & payment records');
  container.innerHTML = '<div class="page-loading"><span class="spinner"></span><p>Opening your credit book…</p></div>';
  let credits = [];
  let stats = { total: 0, paid: 0, remaining: 0, pending: 0 };
  let meta;
  try {
    const data = await api('/api/credits');
    credits = data.credits;
    stats = data.stats;
    meta = await api('/api/meta');
  } catch (error) {
    container.innerHTML = errorPage(error.message);
    return;
  }
  let filter = 'all';
  let query = '';

  async function reload() {
    try {
      const data = await api('/api/credits');
      credits = data.credits;
      stats = data.stats;
      updateSummary();
      renderRows();
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  function updateSummary() {
    const values = $$('[data-credit-stat]');
    const map = {
      remaining: stats.remaining,
      total: stats.total,
      paid: stats.paid,
      pending: stats.pending,
    };
    values.forEach((node) => {
      const key = node.dataset.creditStat;
      if (key === 'pending') node.textContent = map[key];
      else node.innerHTML = `<span class="currency">Rs</span>${Number(map[key]).toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
    });
  }

  function visibleCredits() {
    return credits.filter((credit) => {
      const matchQuery = !query || [credit.customer_name, credit.phone, credit.product_name].some((v) => String(v || '').toLowerCase().includes(query));
      const matchFilter = filter === 'all' || (filter === 'pending' && credit.remaining > 0) || (filter === 'paid' && credit.remaining <= 0);
      return matchQuery && matchFilter;
    });
  }

  function renderRows() {
    const shown = visibleCredits();
    const body = $('#credit-body');
    if (!body) return;
    const unreadPending = credits.filter((c) => c.remaining > 0).length;
    const paidCount = credits.filter((c) => c.remaining <= 0).length;
    const countAll = $('#filter-all-count');
    const countPending = $('#filter-pending-count');
    const countPaid = $('#filter-paid-count');
    if (countAll) countAll.textContent = credits.length;
    if (countPending) countPending.textContent = unreadPending;
    if (countPaid) countPaid.textContent = paidCount;
    $$('[data-credit-filter]').forEach((button) => button.classList.toggle('active', button.dataset.creditFilter === filter));

    body.innerHTML = shown.length ? shown.map((credit) => {
      const progress = credit.total_amount > 0 ? Math.min(100, (credit.paid_amount / credit.total_amount) * 100) : 0;
      return `<tr>
        <td><div class="customer-cell"><span class="customer-avatar">${escapeHtml(initials(credit.customer_name))}</span><div><strong>${escapeHtml(credit.customer_name)}</strong><span>Credit #${credit.id}</span></div></div></td>
        <td>${credit.phone ? `<a href="tel:${escapeAttr(credit.phone)}" class="text-muted" style="font-size:10px">${escapeHtml(credit.phone)}</a>` : '<span class="text-muted">—</span>'}</td>
        <td><div class="credit-product"><strong>${escapeHtml(credit.product_name)}</strong><span>Quantity ${credit.quantity}</span></div></td>
        <td class="num strong">${money(credit.total_amount)}</td>
        <td class="num"><span class="text-green">${money(credit.paid_amount)}</span><div class="payment-progress"><span style="width:${progress}%"></span></div></td>
        <td class="num"><span class="balance-amount ${credit.remaining <= 0 ? 'clear' : ''}">${money(credit.remaining)}</span></td>
        <td class="muted nowrap">${escapeHtml(fmtDate(credit.purchase_date))}</td>
        <td>${statusPill(credit.status)}</td>
        <td class="actions"><div class="row-actions">
          ${credit.remaining > 0 ? `<button class="mini-btn green" data-pay="${credit.id}" title="Record payment">${icon('credit-card')}</button>` : ''}
          <button class="mini-btn" data-history="${credit.id}" title="Payment history">${icon('history')}</button>
          <button class="mini-btn" data-edit-credit="${credit.id}" title="Edit credit record">${icon('edit')}</button>
          <button class="mini-btn danger" data-delete-credit="${credit.id}" title="Delete record">${icon('trash')}</button>
        </div></td>
      </tr>`;
    }).join('') : `<tr><td colspan="9">${emptyState(
      credits.length ? 'search' : 'wallet',
      credits.length ? 'No matching credit records' : 'No credit customers yet',
      credits.length ? 'Try a different name, phone number or filter.' : 'Add a customer who purchased on credit and track their payments here.',
      credits.length ? '' : `<button class="btn btn-primary btn-sm" id="empty-add-credit">${icon('plus')} Add credit customer</button>`,
    )}</td></tr>`;

    const count = $('#credit-count');
    if (count) count.textContent = `${shown.length} record${shown.length === 1 ? '' : 's'}`;
    wireRowActions();
    $('#empty-add-credit')?.addEventListener('click', () => openCreditForm());
  }

  function wireRowActions() {
    $$('[data-pay]').forEach((button) => {
      button.addEventListener('click', () => {
        const credit = credits.find((c) => String(c.id) === button.dataset.pay);
        if (credit) openPaymentForm(credit);
      });
    });
    $$('[data-history]').forEach((button) => {
      button.addEventListener('click', () => {
        const credit = credits.find((c) => String(c.id) === button.dataset.history);
        if (credit) openHistory(credit);
      });
    });
    $$('[data-edit-credit]').forEach((button) => {
      button.addEventListener('click', () => {
        const credit = credits.find((c) => String(c.id) === button.dataset.editCredit);
        if (credit) openCreditForm(credit);
      });
    });
    $$('[data-delete-credit]').forEach((button) => {
      button.addEventListener('click', () => {
        const credit = credits.find((c) => String(c.id) === button.dataset.deleteCredit);
        if (credit) deleteCredit(credit);
      });
    });
  }

  function openCreditForm(credit = null) {
    const editing = !!credit;
    let saving = false;
    const close = openModal({
      title: editing ? 'Edit credit record' : 'Add credit customer',
      subtitle: editing ? 'Update the purchase details. Payments are kept separately.' : `Purchase date will be saved automatically as ${fmtDate(meta.server_date)}.`,
      size: 'modal-lg',
      content: `
        <form id="credit-form">
          ${editing ? `<div class="credit-balance-card"><div><span>Current balance</span><strong>${money(credit.remaining)}</strong><small>${money(credit.paid_amount)} already paid of ${money(credit.total_amount)}</small></div><span class="pill pill-amber">${statusPill(credit.status).replace(/<[^>]+>/g, '')}</span></div>` : ''}
          <div class="form-grid">
            <label class="field"><span>Customer name <b class="req">*</b></span><input name="customer_name" value="${escapeAttr(credit?.customer_name || '')}" placeholder="Full name" required maxlength="120"></label>
            <label class="field"><span>Phone number</span><input name="phone" value="${escapeAttr(credit?.phone || '')}" placeholder="Contact number" maxlength="40"></label>
            <label class="field"><span>Product name <b class="req">*</b></span><input name="product_name" value="${escapeAttr(credit?.product_name || '')}" placeholder="Product or service purchased" required maxlength="160"></label>
            <label class="field"><span>Quantity</span><input type="number" name="quantity" min="1" step="1" value="${credit?.quantity ?? 1}" required></label>
            <label class="field"><span>Total amount <b class="req">*</b></span><div class="input-money"><input type="number" name="total_amount" min="0.01" step="0.01" value="${credit?.total_amount ?? ''}" placeholder="0.00" required></div></label>
            ${editing ? `<label class="field"><span>Paid so far</span><input type="text" value="${money(credit.paid_amount)}" disabled><small>Use “Record payment” to add a payment.</small></label>` : `<label class="field"><span>Initial payment (optional)</span><div class="input-money"><input type="number" name="paid_amount" min="0" step="0.01" value="0" placeholder="0.00"></div></label>`}
            <label class="field full"><span>Notes</span><textarea name="notes" placeholder="Due date, agreement or other details…" rows="2" maxlength="500">${escapeHtml(credit?.notes || '')}</textarea></label>
          </div>
          <p class="helper" style="margin-top:10px">${editing ? 'Changing the total updates the remaining balance automatically.' : 'A purchase date is set from the server. The remaining balance updates as payments are recorded.'}</p>
        </form>`,
      footer: `
        <button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
        <button type="submit" class="btn btn-primary" form="credit-form">${icon(editing ? 'save' : 'plus')} ${editing ? 'Save changes' : 'Add credit record'}</button>`,
      onMount(root, closeModal) {
        root.querySelector('[data-cancel]').addEventListener('click', closeModal);
        const form = root.querySelector('#credit-form');
        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          if (saving) return;
          if (!form.reportValidity()) return;
          const fd = new FormData(form);
          const total = Number(fd.get('total_amount'));
          if (!Number.isFinite(total) || total <= 0) {
            toast('Enter a total amount greater than zero.', 'error');
            return;
          }
          const payload = {
            customer_name: String(fd.get('customer_name') || '').trim(),
            phone: String(fd.get('phone') || '').trim(),
            product_name: String(fd.get('product_name') || '').trim(),
            quantity: Math.max(1, Math.floor(Number(fd.get('quantity')) || 1)),
            total_amount: total,
            notes: String(fd.get('notes') || '').trim(),
          };
          if (!editing) payload.paid_amount = Math.max(0, Number(fd.get('paid_amount')) || 0);
          const button = root.querySelector('[type="submit"]');
          saving = true;
          button.disabled = true;
          try {
            await api(editing ? `/api/credits/${credit.id}` : '/api/credits', {
              method: editing ? 'PUT' : 'POST',
              body: payload,
            });
            closeModal();
            toast(editing ? 'Credit record updated.' : 'Credit customer added.');
            await reload();
          } catch (error) {
            toast(error.message, 'error');
            button.disabled = false;
            saving = false;
          }
        });
      },
    });
    return close;
  }

  function openPaymentForm(credit) {
    let saving = false;
    openModal({
      title: 'Record a payment',
      subtitle: `${credit.customer_name} — ${credit.product_name}`,
      content: `
        <div class="credit-balance-card">
          <div><span>Remaining balance</span><strong>${money(credit.remaining)}</strong><small>${money(credit.paid_amount)} paid of ${money(credit.total_amount)}</small></div>
          <span class="pill pill-amber no-dot">Due</span>
        </div>
        <form id="payment-form">
          <div class="form-grid">
            <label class="field"><span>Payment amount <b class="req">*</b></span><div class="input-money"><input type="number" name="amount" min="0.01" max="${credit.remaining}" step="0.01" value="" placeholder="0.00" required autofocus></div><small>Maximum ${money(credit.remaining)}</small></label>
            <label class="field"><span>Payment date</span><input type="text" value="${fmtDate(meta.server_date)} (automatic)" disabled></label>
            <label class="field full"><span>Note</span><input name="note" placeholder="Cash, bank transfer, reference number…" maxlength="300"></label>
          </div>
        </form>`,
      footer: `
        <button type="button" class="btn btn-secondary" data-cancel>Cancel</button>
        <button type="submit" class="btn btn-success" form="payment-form">${icon('check')} Save payment</button>`,
      onMount(root, close) {
        root.querySelector('[data-cancel]').addEventListener('click', close);
        const form = root.querySelector('#payment-form');
        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          if (saving) return;
          if (!form.reportValidity()) return;
          const fd = new FormData(form);
          const amount = Number(fd.get('amount'));
          if (!Number.isFinite(amount) || amount <= 0) {
            toast('Enter a payment amount greater than zero.', 'error');
            return;
          }
          if (amount > credit.remaining + 0.001) {
            toast(`The remaining balance is ${money(credit.remaining)}.`, 'error');
            return;
          }
          const button = root.querySelector('[type="submit"]');
          saving = true;
          button.disabled = true;
          try {
            await api(`/api/credits/${credit.id}/payments`, {
              method: 'POST',
              body: { amount, note: String(fd.get('note') || '').trim() },
            });
            close();
            toast('Payment saved. Remaining balance updated.');
            await reload();
          } catch (error) {
            toast(error.message, 'error');
            button.disabled = false;
            saving = false;
          }
        });
      },
    });
  }

  async function openHistory(credit) {
    let data;
    try {
      data = await api(`/api/credits/${credit.id}/payments`);
    } catch (error) {
      toast(error.message, 'error');
      return;
    }
    const payments = data.payments || [];
    openModal({
      title: 'Payment history',
      subtitle: `${data.credit.customer_name} • ${data.credit.product_name}`,
      content: `
        <div class="credit-balance-card">
          <div><span>Remaining balance</span><strong>${money(data.credit.remaining)}</strong><small>Purchased ${fmtDate(data.credit.purchase_date)} • ${data.credit.quantity} unit${data.credit.quantity === 1 ? '' : 's'}</small></div>
          ${statusPill(data.credit.status)}
        </div>
        ${payments.length ? `<div class="payment-history">
          ${payments.map((payment) => `<div class="payment-history-item">
            <div><strong>+ ${money(payment.amount)}</strong><span>${escapeHtml(payment.note || 'Payment received')}</span></div>
            <div class="date">${escapeHtml(fmtDate(payment.payment_date))}<br>${escapeHtml(String(payment.created_at || '').slice(11, 16))}</div>
          </div>`).join('')}
        </div>` : emptyState('history', 'No payments yet', 'Payments recorded for this customer will be kept here.', '', true)}
        <div class="confirm-detail" style="margin-top:12px;display:flex;justify-content:space-between"><span>Total amount</span><strong>${money(data.credit.total_amount)}</strong></div>
        <div class="confirm-detail" style="margin-top:6px;display:flex;justify-content:space-between"><span>Total paid</span><strong class="text-green">${money(data.credit.paid_amount)}</strong></div>
      `,
      footer: '<button type="button" class="btn btn-secondary" data-close>Close</button>',
      onMount(root, close) {
        root.querySelector('[data-close]').addEventListener('click', close);
      },
    });
  }

  async function deleteCredit(credit) {
    const ok = await confirmDialog({
      title: 'Delete this credit record?',
      message: `Delete the credit record for “${credit.customer_name}”?`,
      detail: `The remaining balance is ${money(credit.remaining)}. All payment history for this customer will also be deleted permanently.`,
      confirmText: 'Delete record',
      iconName: 'trash',
    });
    if (!ok) return;
    try {
      await api(`/api/credits/${credit.id}`, { method: 'DELETE' });
      toast('Credit record deleted.');
      await reload();
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  container.innerHTML = `
    <div class="page-intro">
      <div>
        <div class="eyebrow">Udhaar management</div>
        <h2>Customer credit</h2>
        <p>Track purchases made on credit, record partial payments and keep a clear history of every customer balance.</p>
      </div>
      <div class="page-actions">
        <button class="btn btn-primary" id="add-credit">${icon('plus')} Add credit customer</button>
      </div>
    </div>

    <div class="stats-grid credit-stats">
      <div class="stat-card"><div class="stat-top"><span class="stat-label">Outstanding balance</span><span class="stat-icon amber">${icon('wallet')}</span></div><div class="stat-value text-amber" data-credit-stat="remaining"><span class="currency">Rs</span>${Number(stats.remaining).toLocaleString('en-US', { maximumFractionDigits: 0 })}</div><div class="stat-bottom"><span class="stat-note">Money still to collect</span></div></div>
      <div class="stat-card"><div class="stat-top"><span class="stat-label">Total credit given</span><span class="stat-icon">${icon('credit-card')}</span></div><div class="stat-value" data-credit-stat="total"><span class="currency">Rs</span>${Number(stats.total).toLocaleString('en-US', { maximumFractionDigits: 0 })}</div><div class="stat-bottom"><span class="stat-note">${credits.length} credit record${credits.length === 1 ? '' : 's'}</span></div></div>
      <div class="stat-card"><div class="stat-top"><span class="stat-label">Total collected</span><span class="stat-icon green">${icon('check-circle')}</span></div><div class="stat-value text-green" data-credit-stat="paid"><span class="currency">Rs</span>${Number(stats.paid).toLocaleString('en-US', { maximumFractionDigits: 0 })}</div><div class="stat-bottom"><span class="stat-note">Payments received</span></div></div>
      <div class="stat-card"><div class="stat-top"><span class="stat-label">Pending customers</span><span class="stat-icon purple">${icon('users')}</span></div><div class="stat-value" data-credit-stat="pending">${stats.pending}</div><div class="stat-bottom"><span class="stat-note">With an open balance</span></div></div>
    </div>

    <section class="panel">
      <div class="panel-head">
        <div><h3 class="panel-title">${icon('users')} Credit records</h3><p class="panel-subtitle">Search by customer name or phone number</p></div>
        <span class="pill pill-muted no-dot" id="credit-count">${credits.length} records</span>
      </div>
      <div class="toolbar" style="padding:13px 17px 0;margin-bottom:0">
        <div class="filter-tabs">
          <button type="button" data-credit-filter="all" class="active">All <span class="count" id="filter-all-count">${credits.length}</span></button>
          <button type="button" data-credit-filter="pending">Pending <span class="count" id="filter-pending-count">${stats.pending}</span></button>
          <button type="button" data-credit-filter="paid">Paid <span class="count" id="filter-paid-count">0</span></button>
        </div>
        <div class="search-box">
          ${icon('search')}
          <input type="search" id="credit-search" placeholder="Search name or phone…" autocomplete="off">
          <button class="search-clear" type="button" aria-label="Clear search">${icon('x')}</button>
        </div>
      </div>
      <div class="table-wrap" style="margin-top:13px">
        <table class="data-table credit-table">
          <thead><tr><th>Customer</th><th>Phone</th><th>Product</th><th class="num">Total</th><th class="num">Paid</th><th class="num">Balance</th><th>Purchased</th><th>Status</th><th></th></tr></thead>
          <tbody id="credit-body"></tbody>
        </table>
      </div>
      <div class="table-footer"><span>Purchase date is recorded automatically from the server.</span><strong>Payments update balances instantly.</strong></div>
    </section>
    <div class="daily-note">${icon('info')} Credit records are separate from daily sales. Record the actual sale in Daily Entry when the product leaves your shop.</div>
  `;

  $('#add-credit')?.addEventListener('click', () => openCreditForm());
  $$('[data-credit-filter]').forEach((button) => {
    button.addEventListener('click', () => {
      filter = button.dataset.creditFilter;
      renderRows();
    });
  });
  const search = $('#credit-search');
  search?.addEventListener('input', () => {
    query = search.value.trim().toLowerCase();
    search.closest('.search-box')?.classList.toggle('has-value', !!query);
    renderRows();
  });
  $('.search-clear')?.addEventListener('click', () => {
    if (!search) return;
    search.value = '';
    search.dispatchEvent(new Event('input'));
    search.focus();
  });

  renderRows();
}
