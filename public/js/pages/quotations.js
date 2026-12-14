import {
  $, $$, api, confirmDialog, emptyState, errorPage, escapeAttr, escapeHtml, fmtDate, icon, money, number,
  openModal, setHeader, toast,
} from '../core.js';

function lineMarkup() {
  return `<tr class="quote-line">
    <td class="line-no">1</td>
    <td><input type="text" class="item-name" list="inventory-names" placeholder="Type or select a product…" autocomplete="off"></td>
    <td><input type="number" class="item-qty qty-input" min="1" step="1" value="1"></td>
    <td><input type="number" class="item-price price-input" min="0" step="0.01" placeholder="Custom price"></td>
    <td class="num"><span class="quote-line-total">Rs 0.00</span></td>
    <td><button type="button" class="line-remove" data-remove-line title="Remove line">${icon('x')}</button></td>
  </tr>`;
}

function savedQuoteMarkup(q) {
  return `<div class="saved-quote" data-quote-search="${escapeAttr(`${q.quote_no} ${q.customer_name} ${q.customer_phone}`.toLowerCase())}">
    <span class="qfile">${icon('file')}</span>
    <div class="saved-quote-info">
      <strong>${escapeHtml(q.customer_name)}</strong>
      <span>${escapeHtml(q.quote_no)} • ${escapeHtml(fmtDate(q.quote_date))}</span>
    </div>
    <span class="amount">${money(q.grand_total)}</span>
    <div class="q-actions">
      <a class="mini-btn" href="/api/quotations/${q.id}/pdf" title="Download PDF" aria-label="Download PDF">${icon('download')}</a>
      <a class="mini-btn" href="/api/quotations/${q.id}/pdf?inline=1" target="_blank" rel="noopener" title="Open / print PDF" aria-label="Open or print PDF">${icon('printer')}</a>
      <button type="button" class="mini-btn danger" data-delete-quote="${q.id}" title="Delete quotation">${icon('trash')}</button>
    </div>
  </div>`;
}

export async function renderQuotations(container) {
  setHeader('Quotations', 'Create & download customer quotes');
  container.innerHTML = '<div class="page-loading"><span class="spinner"></span><p>Preparing quotations…</p></div>';
  let quotations = [];
  let products = [];
  let meta;
  try {
    [quotations, products, meta] = await Promise.all([
      api('/api/quotations'),
      api('/api/products'),
      api('/api/meta'),
    ]);
  } catch (error) {
    container.innerHTML = errorPage(error.message);
    return;
  }

  const inventoryOptions = products.map((p) => `<option value="${escapeAttr(p.model ? `${p.name} — ${p.model}` : p.name)}"></option>`).join('');

  container.innerHTML = `
    <div class="page-intro">
      <div>
        <div class="eyebrow">Customer quotations</div>
        <h2>Create a professional quotation</h2>
        <p>Build a complete computer setup quote. Set your own price for every line — inventory prices are not filled in automatically.</p>
      </div>
      <div class="page-actions">
        <span class="pill pill-blue no-dot">${quotations.length} saved quotation${quotations.length === 1 ? '' : 's'}</span>
      </div>
    </div>

    <div class="quote-grid">
      <section class="panel quote-builder-panel">
        <div class="panel-body">
          <div class="quote-brand-strip">
            <div class="quote-brand">
              <div class="brand-mark"><span>MR</span></div>
              <div><strong>M.R COMPUTERS</strong><span>Sales • Service • Accessories</span></div>
            </div>
            <span class="quote-badge">QUOTATION</span>
          </div>

          <form id="quote-form">
            <div class="form-grid">
              <label class="field"><span>Customer name <b class="req">*</b></span><input name="customer_name" id="quote-customer" placeholder="Customer or company name" required maxlength="120"></label>
              <label class="field"><span>Contact number</span><input name="customer_phone" placeholder="Phone number" maxlength="40"></label>
            </div>
            <div style="display:flex;justify-content:space-between;align-items:center;margin-top:17px">
              <div class="form-section-title" style="margin:0">Products & services</div>
              <span class="pill pill-muted no-dot">${escapeHtml(fmtDate(meta.server_date))}</span>
            </div>
            <div class="quote-lines-wrap">
              <table class="quote-lines">
                <thead><tr><th style="width:30px">#</th><th>Product / service</th><th style="width:70px">Qty</th><th style="width:110px;text-align:right">Unit price</th><th style="width:110px;text-align:right">Amount</th><th style="width:35px"></th></tr></thead>
                <tbody id="quote-lines">${lineMarkup()}</tbody>
              </table>
            </div>
            <button type="button" class="btn btn-secondary btn-sm add-line-btn" id="add-line">${icon('plus')} Add another product</button>
            <datalist id="inventory-names">${inventoryOptions}</datalist>

            <div class="form-grid" style="margin-top:18px">
              <label class="field full"><span>Notes on quotation</span><textarea name="notes" placeholder="Warranty, delivery, assembly or payment terms…" rows="2" maxlength="600"></textarea></label>
            </div>

            <div class="quote-summary-box">
              <div class="quote-sum-row"><span>Subtotal</span><span id="quote-subtotal">Rs 0.00</span></div>
              <div class="quote-sum-row"><span>Discount</span><input type="number" id="quote-discount" min="0" step="0.01" value="0" placeholder="0"></div>
              <div class="quote-sum-row total"><span>Grand total</span><span id="quote-grand">Rs 0.00</span></div>
            </div>

            <div class="quote-actions">
              <button type="submit" class="btn btn-secondary" id="save-quote">${icon('save')} Save quotation</button>
              <button type="button" class="btn btn-primary" id="save-download">${icon('download')} Save & download PDF</button>
            </div>
          </form>
        </div>
      </section>

      <aside class="quote-side">
        <section class="panel">
          <div class="panel-head">
            <div><h3 class="panel-title">${icon('file')} Saved quotations</h3><p class="panel-subtitle">Download or print any quote</p></div>
            <span class="badge badge-blue" id="saved-count">${quotations.length}</span>
          </div>
          <div style="padding:12px 16px 4px">
            <div class="search-box">
              ${icon('search')}
              <input type="search" id="quote-search" placeholder="Search customer or quote no.…" autocomplete="off">
              <button class="search-clear" type="button" aria-label="Clear search">${icon('x')}</button>
            </div>
          </div>
          <div id="saved-quote-list">
            ${quotations.length ? quotations.map(savedQuoteMarkup).join('') : emptyState('file', 'No quotations yet', 'Create your first quotation with the builder on the left.', '', true)}
          </div>
          <div class="quote-tip">${icon('info')} Quotations never create a sale or reduce inventory. Stock changes only when the actual sale is recorded in Daily Entry.</div>
        </section>
      </aside>
    </div>
  `;

  const form = $('#quote-form');
  const linesBody = $('#quote-lines');
  const discountInput = $('#quote-discount');
  let saving = false;
  let quoteSearch = '';

  function rowTotal(row) {
    const qty = Math.max(1, Math.floor(number(row.querySelector('.item-qty')?.value) || 1));
    const price = Math.max(0, number(row.querySelector('.item-price')?.value));
    return qty * price;
  }

  function recalc() {
    let subtotal = 0;
    $$('.quote-line').forEach((row, index) => {
      row.querySelector('.line-no').textContent = index + 1;
      const total = rowTotal(row);
      row.querySelector('.quote-line-total').textContent = money(total);
      subtotal += total;
    });
    const discount = Math.min(subtotal, Math.max(0, number(discountInput.value)));
    $('#quote-subtotal').textContent = money(subtotal);
    $('#quote-grand').textContent = money(subtotal - discount);
    return { subtotal, discount, grand: subtotal - discount };
  }

  function addLine(select = false) {
    linesBody.insertAdjacentHTML('beforeend', lineMarkup());
    recalc();
    if (select) {
      const rows = $$('.quote-line');
      rows[rows.length - 1]?.querySelector('.item-name')?.focus();
    }
  }

  function renderSavedList() {
    const list = $('#saved-quote-list');
    const count = $('#saved-count');
    if (!list) return;
    const filtered = quotations.filter((q) => !quoteSearch || `${q.quote_no} ${q.customer_name} ${q.customer_phone}`.toLowerCase().includes(quoteSearch));
    count.textContent = filtered.length;
    list.innerHTML = filtered.length ? filtered.map(savedQuoteMarkup).join('') : emptyState('search', quoteSearch ? 'No matching quotations' : 'No quotations yet', quoteSearch ? 'Try another customer name or quote number.' : 'Create your first quotation with the builder on the left.', '', true);
    $$('[data-delete-quote]').forEach((button) => {
      button.addEventListener('click', () => deleteQuote(button.dataset.deleteQuote));
    });
  }

  function resetBuilder() {
    form.querySelector('[name="customer_name"]').value = '';
    form.querySelector('[name="customer_phone"]').value = '';
    form.querySelector('[name="notes"]').value = '';
    discountInput.value = '0';
    linesBody.innerHTML = lineMarkup();
    recalc();
    $('#quote-customer')?.focus();
  }

  async function deleteQuote(id) {
    const quote = quotations.find((q) => String(q.id) === String(id));
    if (!quote) return;
    const ok = await confirmDialog({
      title: 'Delete this quotation?',
      message: `Delete ${quote.quote_no} for “${quote.customer_name}”?`,
      detail: 'The PDF will no longer be available. This does not affect any sales or stock.',
      confirmText: 'Delete quotation',
      iconName: 'trash',
    });
    if (!ok) return;
    try {
      await api(`/api/quotations/${id}`, { method: 'DELETE' });
      quotations = quotations.filter((q) => String(q.id) !== String(id));
      renderSavedList();
      toast('Quotation deleted.');
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function saveQuote(download) {
    if (saving) return;
    const customer = form.querySelector('[name="customer_name"]').value.trim();
    if (!customer) {
      toast('Enter the customer name.', 'error');
      $('#quote-customer').focus();
      return;
    }
    const items = $$('.quote-line').map((row) => ({
      name: row.querySelector('.item-name').value.trim(),
      qty: Math.max(1, Math.floor(number(row.querySelector('.item-qty').value) || 1)),
      price: Math.max(0, number(row.querySelector('.item-price').value)),
    })).filter((item) => item.name);
    if (!items.length) {
      toast('Add at least one product or service.', 'error');
      $('.item-name')?.focus();
      return;
    }
    const totals = recalc();
    saving = true;
    $('#save-quote').disabled = true;
    $('#save-download').disabled = true;
    try {
      const result = await api('/api/quotations', {
        method: 'POST',
        body: {
          customer_name: customer,
          customer_phone: form.querySelector('[name="customer_phone"]').value.trim(),
          notes: form.querySelector('[name="notes"]').value.trim(),
          discount: totals.discount,
          items,
        },
      });
      const fresh = await api('/api/quotations');
      quotations = fresh;
      renderSavedList();
      resetBuilder();
      if (download) {
        const link = document.createElement('a');
        link.href = `/api/quotations/${result.id}/pdf`;
        link.download = `M-R-Computers-${result.quote_no}.pdf`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        toast(`Quotation ${result.quote_no} saved. Your PDF download has started.`);
      } else {
        toast(`Quotation ${result.quote_no} saved.`);
      }
    } catch (error) {
      toast(error.message, 'error');
    } finally {
      saving = false;
      $('#save-quote').disabled = false;
      $('#save-download').disabled = false;
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    saveQuote(false);
  });
  $('#save-download').addEventListener('click', () => saveQuote(true));
  $('#add-line').addEventListener('click', () => addLine(true));
  linesBody.addEventListener('input', recalc);
  linesBody.addEventListener('click', (event) => {
    const button = event.target.closest('[data-remove-line]');
    if (!button) return;
    if ($$('.quote-line').length === 1) {
      toast('A quotation needs at least one product line.', 'info');
      return;
    }
    button.closest('.quote-line').remove();
    recalc();
  });
  discountInput.addEventListener('input', recalc);
  $('#quote-search')?.addEventListener('input', (event) => {
    quoteSearch = event.target.value.trim().toLowerCase();
    event.target.closest('.search-box').classList.toggle('has-value', !!quoteSearch);
    renderSavedList();
  });
  $('.search-clear')?.addEventListener('click', () => {
    const search = $('#quote-search');
    if (!search) return;
    search.value = '';
    quoteSearch = '';
    search.dispatchEvent(new Event('input'));
    search.focus();
  });

  renderSavedList();
  recalc();
  const firstProduct = $('.item-name');
  if (firstProduct) firstProduct.placeholder = 'Type or select a product…';
}
