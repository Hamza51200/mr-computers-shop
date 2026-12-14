import {
  $, $$, api, addDays, confirmDialog, escapeAttr, escapeHtml, errorPage, fmtDateLong, icon, money,
  openModal, setHeader, toast, todayString, refreshBell, number,
} from '../core.js';
import { attachProductPicker } from '../product-picker.js';

function profitOf(cost, price, qty) {
  return (number(price) - number(cost)) * number(qty);
}

function productLabelFromSale(sale) {
  return sale.product_id ? 'Linked to inventory' : 'Custom sale / repair';
}

function rowMarkup(entry, index, closed) {
  const disabled = closed ? 'disabled' : '';
  return `<div class="sheet-row" data-id="${entry.id}" data-search="${escapeAttr(entry.product_name.toLowerCase())}">
    <span class="row-save-indicator"></span>
    <div class="sheet-cell row-num">${index + 1}</div>
    <div class="sheet-cell product-cell">
      <div class="product-inline">
        <span class="product-link-dot ${entry.product_id ? '' : 'custom'}" title="${productLabelFromSale(entry)}"></span>
        <input type="text" data-field="product_name" value="${escapeAttr(entry.product_name)}" placeholder="Product or service" ${disabled}>
      </div>
    </div>
    <div class="sheet-cell num"><input type="number" data-field="quantity" min="1" step="1" value="${entry.quantity}" ${disabled}></div>
    <div class="sheet-cell num"><input type="number" data-field="cost" min="0" step="0.01" value="${entry.cost}" ${disabled}></div>
    <div class="sheet-cell num"><input type="number" data-field="sale_price" min="0" step="0.01" value="${entry.sale_price}" ${disabled}></div>
    <div class="sheet-cell ro"><span class="profit-value ${number(entry.profit) < 0 ? 'negative' : ''}" data-profit>${money(entry.profit)}</span></div>
    <div class="sheet-cell">
      <div class="cell-actions">
        <button class="mini-btn green" type="button" data-action="return" title="Record a product return">${icon('undo')}</button>
        ${closed ? '' : `<button class="mini-btn danger" type="button" data-action="delete" title="Delete sale">${icon('trash')}</button>`}
      </div>
    </div>
  </div>`;
}

function draftMarkup(nextSerial) {
  return `<div class="draft-row" id="draft-row">
    <div class="sheet-cell row-num">${nextSerial}</div>
    <div class="sheet-cell product-cell">
      <div class="product-inline">
        <span class="product-link-dot custom" id="draft-dot" title="Type any product or service"></span>
        <input type="text" id="draft-product" placeholder="Search inventory, or type custom item / repair…" autocomplete="off">
      </div>
    </div>
    <div class="sheet-cell num"><input type="number" id="draft-qty" min="1" step="1" value="1"></div>
    <div class="sheet-cell num"><input type="number" id="draft-cost" min="0" step="0.01" placeholder="0.00"></div>
    <div class="sheet-cell num"><input type="number" id="draft-sale" min="0" step="0.01" placeholder="0.00"></div>
    <div class="sheet-cell ro"><span class="profit-value" id="draft-profit">Rs 0.00</span></div>
    <div class="sheet-cell"><div class="cell-actions"><button class="add-draft-btn" id="draft-add" type="button" title="Add entry">${icon('plus')}</button></div></div>
  </div>`;
}

function sparklineTotalMarkup(totals) {
  return `<div class="sheet-totals">
    <div class="total-label">Totals — ${totals.rows} entr${totals.rows === 1 ? 'y' : 'ies'}</div>
    <div class="total-cell"><span>Qty sold</span><strong id="total-qty">${totals.total_products}</strong></div>
    <div class="total-cell"><span>Total cost</span><strong id="total-cost">${money(totals.total_cost)}</strong></div>
    <div class="total-cell"><span>Total sales</span><strong id="total-sales">${money(totals.total_sales)}</strong></div>
    <div class="total-cell profit ${totals.total_profit < 0 ? 'negative' : ''}" id="total-profit-cell"><span>Total profit</span><strong id="total-profit">${money(totals.total_profit)}</strong></div>
    <div class="total-action"><span>${icon('check')}</span></div>
  </div>`;
}

export async function renderDaily(container, params = {}) {
  setHeader('Daily Entry', 'Excel-style sales register');
  let date = params.date || todayString();
  let serverDate = todayString();
  try {
    const meta = await api('/api/meta');
    serverDate = meta.server_date;
    if (!params.date) date = meta.server_date;
  } catch { /* Use the local date if the server did not answer. */ }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) date = serverDate;

  let daily = null;
  container.innerHTML = '<div class="page-loading"><span class="spinner"></span><p>Opening your sales register…</p></div>';

  async function load(showSpinner = false, focusDraft = false) {
    if (showSpinner) {
      container.innerHTML = '<div class="page-loading"><span class="spinner"></span><p>Opening your sales register…</p></div>';
    }
    try {
      daily = await api(`/api/daily/${encodeURIComponent(date)}`);
    } catch (error) {
      container.innerHTML = errorPage(error.message);
      return;
    }
    paint();
    if (focusDraft) {
      setTimeout(() => {
        const draft = document.getElementById('draft-product');
        if (draft) {
          draft.scrollIntoView({ block: 'center', behavior: 'smooth' });
          draft.focus();
        }
      }, 60);
    }
  }

  function paint() {
    const closed = daily.closed;
    const entries = daily.entries || [];
    const totals = daily.totals;
    const canComplete = !closed && entries.length > 0 && date <= serverDate;
    const nextSerial = entries.length + 1;
    const thisDateLabel = fmtDateLong(date);
    const serverToday = date === serverDate;

    document.title = `${fmtDateLong(date).split(',')[0]} — Daily Entry — M.R Computers`;

    container.innerHTML = `
      <div class="page-intro">
        <div>
          <div class="eyebrow">Daily Entry</div>
          <h2>Daily sales register</h2>
          <p>${escapeHtml(thisDateLabel)}. Record sales, repairs and custom items. Inventory and totals update automatically.</p>
        </div>
        <div class="page-actions">
          <button class="btn btn-secondary" id="custom-entry-btn">${icon('service')} Custom / repair</button>
          <button class="btn btn-secondary" id="today-btn">${icon('calendar')} Today</button>
        </div>
      </div>

      <div class="daily-topbar">
        <div class="date-nav">
          <button class="icon-btn" id="prev-day" title="Previous day">${icon('chevron-left')}</button>
          <input type="date" id="daily-date" value="${date}" aria-label="Daily entry date">
          <button class="icon-btn" id="next-day" title="Next day">${icon('chevron-right')}</button>
        </div>
        <span class="day-status ${closed ? 'closed' : ''}"><span class="dot"></span>${closed ? 'Day completed & saved' : serverToday ? 'Open — today' : 'Open day'}</span>
        <span class="daily-date-note">${escapeHtml(daily.server_date === date ? 'Server date' : 'Server today: ' + daily.server_date)}</span>
        <div class="daily-actions">
          <button class="btn ${closed ? 'btn-secondary' : 'btn-success'}" id="complete-day" ${canComplete ? '' : 'disabled'} title="${closed ? 'This day is already saved' : entries.length === 0 ? 'Add at least one entry first' : date > serverDate ? 'You can complete this day when its date arrives' : 'Save and lock this day'}">
            ${icon(closed ? 'lock' : 'check')} ${closed ? 'Day completed' : 'Complete Day & Save'}
          </button>
        </div>
      </div>

      <div class="excel-window">
        <div class="excel-titlebar">
          <span class="xls-icon">X</span>
          <strong>MR-Daily-Sales-${date}.xlsx</strong>
          <span class="sheet-state">${closed ? 'Saved & locked' : 'Auto-calculating'}</span>
        </div>
        <div class="excel-toolbar">
          <div class="search-box excel-search">
            ${icon('search')}
            <input type="search" id="entry-search" placeholder="Search today's entries…" autocomplete="off">
            <button class="search-clear" type="button" aria-label="Clear search">${icon('x')}</button>
          </div>
          <span class="pill pill-blue no-dot">${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}</span>
          <div class="excel-help"><kbd>Tab</kbd> or <kbd>Enter</kbd> to move between cells</div>
        </div>
        <div class="formula-bar">
          <div class="name-box" id="formula-name">A${entries.length + 1}</div>
          <div class="fx">fx</div>
          <div class="formula-text">= Sale Price × Quantity − Cost × Quantity</div>
        </div>
        ${closed ? `<div class="closed-banner">${icon('lock')}<span><strong>This day is complete.</strong> Entries are locked. You can still record a return; totals and monthly records will update. <button class="link-btn" id="open-monthly">View monthly records →</button></span></div>` : ''}
        <div class="sheet-scroll" id="sheet-scroll">
          <div class="sheet">
            <div class="sheet-cols">
              <div class="sheet-col"><span class="letter">#</span><span class="label">S.No.</span></div>
              <div class="sheet-col"><span class="letter">A</span><span class="label">Sale Product Name</span><span class="col-sort">▾</span></div>
              <div class="sheet-col"><span class="letter">B</span><span class="label">Qty</span></div>
              <div class="sheet-col"><span class="letter">C</span><span class="label">Cost</span></div>
              <div class="sheet-col"><span class="letter">D</span><span class="label">Sale Price</span></div>
              <div class="sheet-col profit-head"><span class="letter">E</span><span class="label">Profit</span></div>
              <div class="sheet-col"><span class="letter">F</span><span class="label">Actions</span></div>
            </div>
            ${entries.map((entry, index) => rowMarkup(entry, index, closed)).join('')}
            ${closed ? '' : draftMarkup(nextSerial)}
            ${sparklineTotalMarkup(totals)}
          </div>
        </div>
        <div class="sheet-hint">
          <span>${icon('info')} Select an inventory product to reduce stock. Custom items and repair services keep cost at zero if needed.</span>
          <span>${closed ? 'Locked records' : 'Saved automatically'} • Rs currency</span>
        </div>
      </div>
      <div class="daily-note">${icon('lock')} Every change is stored in your local database. Completing the day closes editing and files totals under the correct month.</div>
    `;
    wire();
  }

  function updateProfitDisplay(row) {
    const cost = number(row.querySelector('[data-field="cost"]').value);
    const price = number(row.querySelector('[data-field="sale_price"]').value);
    const qty = Math.max(1, number(row.querySelector('[data-field="quantity"]').value));
    const profit = profitOf(cost, price, qty);
    const node = row.querySelector('[data-profit]');
    node.textContent = money(profit);
    node.classList.toggle('negative', profit < 0);
  }

  function updateDraftProfit() {
    const profit = profitOf($('#draft-cost')?.value, $('#draft-sale')?.value, $('#draft-qty')?.value || 1);
    const node = $('#draft-profit');
    if (node) {
      node.textContent = money(profit);
      node.classList.toggle('negative', profit < 0);
    }
  }

  function syncTotals(totals) {
    if (!totals) return;
    daily.totals = totals;
    const qty = $('#total-qty');
    const cost = $('#total-cost');
    const sales = $('#total-sales');
    const profit = $('#total-profit');
    const profitCell = $('#total-profit-cell');
    if (qty) qty.textContent = totals.total_products;
    if (cost) cost.textContent = money(totals.total_cost);
    if (sales) sales.textContent = money(totals.total_sales);
    if (profit) profit.textContent = money(totals.total_profit);
    if (profitCell) profitCell.classList.toggle('negative', totals.total_profit < 0);
    const label = $('.total-label');
    if (label) label.textContent = `Totals — ${totals.rows} entr${totals.rows === 1 ? 'y' : 'ies'}`;
  }

  async function saveRow(row) {
    if (daily.closed) return;
    const prodInput = row.querySelector('[data-field="product_name"]');
    const qtyInput = row.querySelector('[data-field="quantity"]');
    const costInput = row.querySelector('[data-field="cost"]');
    const priceInput = row.querySelector('[data-field="sale_price"]');
    const productName = prodInput.value.trim();
    if (!productName) {
      toast('Enter a product or service name first.', 'error');
      prodInput.focus();
      return;
    }
    const payload = {
      product_id: prodInput.dataset.productId || null,
      product_name: productName,
      quantity: Math.max(1, Math.floor(number(qtyInput.value) || 1)),
      cost: Math.max(0, number(costInput.value)),
      sale_price: Math.max(0, number(priceInput.value)),
    };
    const key = JSON.stringify(payload);
    if (row._lastKey === key) return;
    row.classList.add('saving');
    try {
      const result = await api(`/api/sales/${row.dataset.id}`, { method: 'PUT', body: payload });
      const sale = result.sale;
      row._lastKey = JSON.stringify({
        product_id: sale.product_id || null,
        product_name: sale.product_name,
        quantity: sale.quantity,
        cost: sale.cost,
        sale_price: sale.sale_price,
      });
      prodInput.dataset.productId = sale.product_id || '';
      prodInput.value = sale.product_name;
      qtyInput.value = sale.quantity;
      costInput.value = sale.cost;
      priceInput.value = sale.sale_price;
      const entryIndex = daily.entries.findIndex((item) => String(item.id) === row.dataset.id);
      if (entryIndex >= 0) daily.entries[entryIndex] = sale;
      const dot = row.querySelector('.product-link-dot');
      dot.classList.toggle('custom', !sale.product_id);
      dot.title = productLabelFromSale(sale);
      syncTotals(result.totals);
      updateProfitDisplay(row);
      row.classList.add('saved');
      setTimeout(() => row.classList.remove('saved'), 700);
      refreshBell();
    } catch (error) {
      toast(error.message, 'error');
      await load(false);
    } finally {
      row.classList.remove('saving');
    }
  }

  async function addDraft() {
    if (daily.closed) return;
    const name = $('#draft-product').value.trim();
    if (!name) {
      toast('Enter or select a product first.', 'error');
      $('#draft-product').focus();
      return;
    }
    const payload = {
      date,
      product_id: $('#draft-product').dataset.productId || null,
      product_name: name,
      quantity: Math.max(1, Math.floor(number($('#draft-qty').value) || 1)),
      cost: Math.max(0, number($('#draft-cost').value)),
      sale_price: Math.max(0, number($('#draft-sale').value)),
    };
    const button = $('#draft-add');
    button.disabled = true;
    try {
      const result = await api('/api/sales', { method: 'POST', body: payload });
      toast('Sale added. Totals and inventory updated.');
      await refreshBell();
      if (result.sale?.product_id) {
        try {
          const product = await api(`/api/products/${result.sale.product_id}`);
          if (product.qty <= 2) {
            toast(`Low stock: ${product.name}${product.model ? ` (${product.model})` : ''} has ${product.qty} left.`, 'info');
          }
        } catch { /* The sale is already saved. */ }
      }
      await load(false, true);
    } catch (error) {
      toast(error.message, 'error');
      button.disabled = false;
    }
  }

  function returnModal(entry) {
    let closedModal = false;
    openModal({
      title: 'Record a product return',
      subtitle: entry.product_name,
      content: `
        <form id="return-form">
          <div class="credit-balance-card">
            <div><span>Original sale</span><strong>${money(entry.sale_price * entry.quantity)}</strong><small>${entry.quantity} unit${entry.quantity === 1 ? '' : 's'} at ${money(entry.sale_price)} each</small></div>
            <span class="pill pill-blue no-dot">${escapeHtml(fmtDateLong(entry.date))}</span>
          </div>
          <div class="form-grid">
            <label class="field"><span>Returned quantity <b class="req">*</b></span><input type="number" name="quantity" min="1" max="${entry.quantity}" value="1" required></label>
            <label class="field"><span>Refund amount (auto)</span><input type="text" value="${money(entry.sale_price * entry.quantity)}" disabled></label>
            <label class="field full"><span>Reason / note</span><textarea name="note" placeholder="Faulty item, wrong model, customer changed mind…" rows="2"></textarea></label>
          </div>
          <p class="helper" style="margin-top:10px">The returned quantity goes back into inventory. Today's cost, sales and profit totals are reduced automatically.</p>
        </form>`,
      footer: `
        <button class="btn btn-secondary" type="button" data-cancel>Cancel</button>
        <button class="btn btn-primary" type="submit" form="return-form">${icon('undo')} Confirm return</button>
      `,
      onMount(root, close) {
        root.querySelector('[data-cancel]').addEventListener('click', close);
        const form = root.querySelector('#return-form');
        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          if (closedModal) return;
          const quantity = Math.floor(number(new FormData(form).get('quantity')));
          if (quantity < 1 || quantity > entry.quantity) {
            toast(`Enter a quantity between 1 and ${entry.quantity}.`, 'error');
            return;
          }
          const button = root.querySelector('[type="submit"]');
          button.disabled = true;
          try {
            await api(`/api/sales/${entry.id}/return`, {
              method: 'POST',
              body: { quantity, note: String(new FormData(form).get('note') || '') },
            });
            closedModal = true;
            close();
            toast(`${quantity} unit${quantity === 1 ? '' : 's'} returned to inventory.`);
            await load(false);
            refreshBell();
          } catch (error) {
            toast(error.message, 'error');
            button.disabled = false;
          }
        });
      },
    });
  }

  async function deleteEntry(entry) {
    const ok = await confirmDialog({
      title: 'Delete this sale?',
      message: `Remove “${entry.product_name}” from ${fmtDateLong(entry.date)}?`,
      detail: entry.product_id ? 'The sold quantity will be returned to inventory before the entry is deleted.' : 'This custom sale or service entry will be removed from the day totals.',
      confirmText: 'Delete sale',
      iconName: 'trash',
    });
    if (!ok) return;
    try {
      await api(`/api/sales/${entry.id}`, { method: 'DELETE' });
      toast('Sale deleted. Inventory and totals restored.');
      await load(false);
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  async function completeDay() {
    if (!daily || daily.closed || !daily.entries.length) return;
    const ok = await confirmDialog({
      title: 'Complete day and save?',
      message: `Close ${fmtDateLong(date)} and save its totals under the correct month.`,
      detail: `Total sales ${money(daily.totals.total_sales)} • Total profit ${money(daily.totals.total_profit)}. The day will be locked for editing.`,
      confirmText: 'Complete & save',
      danger: false,
      iconName: 'check-circle',
    });
    if (!ok) return;
    const button = $('#complete-day');
    if (button) button.disabled = true;
    try {
      const result = await api(`/api/days/${encodeURIComponent(date)}/complete`, { method: 'POST' });
      toast(`Day saved. Starting a new entry page for ${result.next_date}.`);
      location.hash = `#/daily/${result.next_date}`;
    } catch (error) {
      toast(error.message, 'error');
      if (button) button.disabled = false;
    }
  }

  function moveNext(current, field) {
    const row = current.closest('.sheet-row');
    if (!row) return;
    const next = row.nextElementSibling;
    if (next && next.classList.contains('sheet-row')) {
      next.querySelector(`[data-field="${field}"]`)?.focus();
    } else {
      const draftField = { product_name: '#draft-product', quantity: '#draft-qty', cost: '#draft-cost', sale_price: '#draft-sale' }[field];
      if (!daily.closed && draftField) $(draftField)?.focus();
    }
  }

  function wire() {
    $('#prev-day')?.addEventListener('click', () => { location.hash = `#/daily/${addDays(date, -1)}`; });
    $('#next-day')?.addEventListener('click', () => { location.hash = `#/daily/${addDays(date, 1)}`; });
    $('#daily-date')?.addEventListener('change', (event) => {
      if (/^\d{4}-\d{2}-\d{2}$/.test(event.target.value)) location.hash = `#/daily/${event.target.value}`;
    });
    $('#today-btn')?.addEventListener('click', () => { location.hash = `#/daily/${serverDate}`; });
    $('#complete-day')?.addEventListener('click', completeDay);
    $('#open-monthly')?.addEventListener('click', () => { location.hash = `#/monthly/${date.slice(0, 4)}/${Number(date.slice(5, 7))}`; });
    $('#custom-entry-btn')?.addEventListener('click', () => {
      if (daily.closed) {
        toast('This day is completed. Open another day to add entries.', 'info');
        return;
      }
      const input = $('#draft-product');
      input?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      input?.focus();
      if (input) input.placeholder = 'e.g. Laptop repair service — cost can be zero';
    });

    const search = $('#entry-search');
    search?.addEventListener('input', () => {
      const query = search.value.trim().toLowerCase();
      search.closest('.search-box')?.classList.toggle('has-value', !!query);
      $$('.sheet-row').forEach((row) => {
        row.style.display = !query || row.dataset.search.includes(query) ? '' : 'none';
      });
    });
    $('.search-clear')?.addEventListener('click', () => {
      if (search) {
        search.value = '';
        search.dispatchEvent(new Event('input'));
        search.focus();
      }
    });

    // Editable saved rows
    $$('.sheet-row').forEach((row) => {
      const entry = daily.entries.find((e) => String(e.id) === row.dataset.id);
      if (!entry) return;
      const productInput = row.querySelector('[data-field="product_name"]');
      const initialPayload = {
        product_id: entry.product_id || null,
        product_name: entry.product_name,
        quantity: entry.quantity,
        cost: entry.cost,
        sale_price: entry.sale_price,
      };
      row._lastKey = JSON.stringify(initialPayload);
      productInput.dataset.productId = entry.product_id || '';

      if (!daily.closed) {
        attachProductPicker(productInput, (product) => {
          row._lastKey = '';
          if (product) {
            row.querySelector('[data-field="cost"]').value = product.cost;
            row.querySelector('[data-field="sale_price"]').value = product.price;
            const qty = row.querySelector('[data-field="quantity"]');
            if (!number(qty.value)) qty.value = 1;
            const dot = row.querySelector('.product-link-dot');
            dot.classList.remove('custom');
            dot.title = 'Linked to inventory';
            updateProfitDisplay(row);
          } else {
            row.querySelector('.product-link-dot').classList.add('custom');
          }
          saveRow(row);
        });
      }

      $$('input', row).forEach((input) => {
        input.addEventListener('input', () => {
          if (input.dataset.field !== 'product_name') updateProfitDisplay(row);
        });
        input.addEventListener('blur', () => { saveRow(row); });
        input.addEventListener('change', () => { if (input.dataset.field === 'product_name') saveRow(row); });
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            saveRow(row).then(() => moveNext(input, input.dataset.field));
          }
        });
      });

      row.querySelector('[data-action="return"]')?.addEventListener('click', () => {
        const current = daily.entries.find((item) => String(item.id) === row.dataset.id) || entry;
        returnModal(current);
      });
      row.querySelector('[data-action="delete"]')?.addEventListener('click', () => {
        const current = daily.entries.find((item) => String(item.id) === row.dataset.id) || entry;
        deleteEntry(current);
      });
    });

    // Draft row
    if (!daily.closed) {
      const product = $('#draft-product');
      const qty = $('#draft-qty');
      const cost = $('#draft-cost');
      const sale = $('#draft-sale');
      attachProductPicker(product, (selected) => {
        const dot = $('#draft-dot');
        if (selected) {
          cost.value = selected.cost;
          sale.value = selected.price;
          if (!number(qty.value)) qty.value = 1;
          dot.classList.remove('custom');
          dot.title = 'Linked to inventory — stock will reduce';
        } else {
          dot.classList.add('custom');
          dot.title = 'Custom sale / repair service';
        }
        updateDraftProfit();
        product.focus();
      });
      [product, qty, cost, sale].forEach((input) => {
        input.addEventListener('input', updateDraftProfit);
        input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            addDraft();
          }
        });
      });
      $('#draft-add')?.addEventListener('click', addDraft);
    }
    syncTotals(daily.totals);
  }

  await load(true);
}
