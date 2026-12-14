import {
  $, $$, api, emptyState, errorPage, escapeAttr, escapeHtml, fmtDate, icon, money, parseLocalDate,
  setHeader, toast, monthNames,
} from '../core.js';

function statCard(label, value, iconName, tone = '', note = '') {
  return `<div class="stat-card">
    <div class="stat-top"><span class="stat-label">${label}</span><span class="stat-icon ${tone}">${icon(iconName)}</span></div>
    <div class="stat-value"><span class="currency">Rs</span>${Number(value).toLocaleString('en-US', { maximumFractionDigits: 0 })}</div>
    <div class="stat-bottom"><span class="stat-note">${note}</span></div>
  </div>`;
}

function monthCard(month, year, current) {
  const hasSales = Number(month.total_sales) > 0;
  return `<button class="month-card ${hasSales ? 'has-sales' : ''}" data-month="${month.month}" style="--m-accent:${hasSales ? '#2d9cf5' : '#d8e3f0'}">
    <div class="month-head">
      <span class="month-name"><span class="month-num">${String(month.month).padStart(2, '0')}</span>${month.name}${current ? ' <span class="badge badge-blue">This month</span>' : ''}</span>
      <span class="month-arrow">${icon('chevron-right')}</span>
    </div>
    <div class="month-main">
      <div>
        <div class="month-sales-label">Total sales</div>
        <div class="month-sales">${money(month.total_sales, false)}</div>
        <div class="month-profit ${hasSales ? '' : 'zero'}">${hasSales ? `${money(month.total_profit, false)} profit` : 'No sales recorded'}</div>
      </div>
    </div>
    <div class="month-meta">
      <span>${icon('calendar')} ${month.active_days} day${month.active_days === 1 ? '' : 's'}</span>
      <span>${icon('box')} ${month.total_products} sold</span>
      ${month.returns ? `<span>${icon('undo')} ${month.returns} return${month.returns === 1 ? '' : 's'}</span>` : ''}
    </div>
  </button>`;
}

async function renderYear(container, yearParam) {
  setHeader('Monthly Records', 'Your 12-month sales archive');
  container.innerHTML = '<div class="page-loading"><span class="spinner"></span><p>Loading monthly records…</p></div>';
  let meta;
  let year = Number(yearParam) || null;
  try {
    meta = await api('/api/meta');
    if (!year) year = Number(meta.server_date.slice(0, 4));
    const data = await api(`/api/months?year=${year}`);
    const currentYear = Number(meta.server_date.slice(0, 4));
    const currentMonth = Number(meta.server_date.slice(5, 7));
    const totals = data.months.reduce((acc, m) => ({
      cost: acc.cost + Number(m.total_cost),
      sales: acc.sales + Number(m.total_sales),
      profit: acc.profit + Number(m.total_profit),
      products: acc.products + Number(m.total_products),
      entries: acc.entries + Number(m.entries),
    }), { cost: 0, sales: 0, profit: 0, products: 0, entries: 0 });

    container.innerHTML = `
      <div class="page-intro">
        <div>
          <div class="eyebrow">Business archive</div>
          <h2>Monthly records</h2>
          <p>Every completed day is filed automatically under its month. Open any month to see the full daily history and report.</p>
        </div>
        <div class="page-actions">
          <div class="year-switcher">
            <button type="button" id="prev-year" title="Previous year">${icon('chevron-left')}</button>
            <span>${year}</span>
            <button type="button" id="next-year" title="Next year">${icon('chevron-right')}</button>
          </div>
          ${year !== currentYear ? `<button class="btn btn-secondary" id="current-year">Current year</button>` : ''}
        </div>
      </div>

      <div class="stats-grid">
        ${statCard('Year total sales', totals.sales, 'receipt', '', `${totals.entries} sale entries`)}
        ${statCard('Year total cost', totals.cost, 'wallet', 'amber', `${totals.products} units sold`)}
        ${statCard('Year total profit', totals.profit, 'trending-up', 'green', totals.sales ? `${((totals.profit / totals.sales) * 100).toFixed(1)}% margin` : 'No sales yet')}
        <div class="stat-card">
          <div class="stat-top"><span class="stat-label">Business activity</span><span class="stat-icon purple">${icon('chart')}</span></div>
          <div class="stat-value">${data.months.filter((m) => m.entries > 0).length}<span style="font-size:12px;color:var(--muted);font-weight:500"> / 12 months</span></div>
          <div class="stat-bottom"><span class="stat-note">${data.months.filter((m) => m.entries > 0).length ? 'Months with recorded sales' : 'Start recording daily sales'}</span></div>
        </div>
      </div>

      <div class="toolbar">
        <div><h3 class="panel-title">${icon('calendar')} All months — ${year}</h3><p class="panel-subtitle" style="margin-top:3px">Click a month to open its complete report</p></div>
        <span class="pill pill-muted no-dot">${totals.entries} entries filed</span>
      </div>
      <div class="month-grid">
        ${data.months.map((m) => monthCard(m, year, year === currentYear && m.month === currentMonth)).join('')}
      </div>
      <div class="daily-note">${icon('info')} Monthly reports are built from daily sale entries. Completing a day does not move it — it is always stored under its own date.</div>
    `;

    $('#prev-year')?.addEventListener('click', () => { location.hash = `#/monthly/${year - 1}`; });
    $('#next-year')?.addEventListener('click', () => { location.hash = `#/monthly/${year + 1}`; });
    $('#current-year')?.addEventListener('click', () => { location.hash = `#/monthly/${currentYear}`; });
    $$('[data-month]').forEach((button) => {
      button.addEventListener('click', () => { location.hash = `#/monthly/${year}/${button.dataset.month}`; });
    });
  } catch (error) {
    container.innerHTML = errorPage(error.message);
  }
}

async function renderDetail(container, yearParam, monthParam) {
  const year = Number(yearParam);
  const month = Number(monthParam);
  if (!year || !month || month < 1 || month > 12) {
    location.hash = '#/monthly';
    return;
  }
  setHeader(`${monthNames[month - 1]} ${year}`, 'Monthly report');
  container.innerHTML = '<div class="page-loading"><span class="spinner"></span><p>Opening month report…</p></div>';
  let data;
  try {
    data = await api(`/api/months/${year}/${month}`);
  } catch (error) {
    container.innerHTML = errorPage(error.message);
    return;
  }

  const days = data.days || [];
  const returns = data.returns || [];
  const entries = data.entries || [];
  const t = data.totals;

  container.innerHTML = `
    <button class="back-link" id="back-months">${icon('arrow-left')} Back to monthly records</button>
    <div class="page-intro">
      <div>
        <div class="eyebrow">Monthly report • ${year}</div>
        <h2>${data.name} ${year}</h2>
        <p>Complete sales history, profit report and returned products for ${data.name}.</p>
      </div>
      <div class="page-actions month-report-actions">
        <a class="btn btn-secondary" href="#/daily">${icon('receipt')} Daily entry</a>
        <button class="btn btn-primary" id="print-report">${icon('print')} Print report</button>
      </div>
    </div>

    <div class="stats-grid month-summary">
      ${statCard('Monthly sales', t.total_sales, 'receipt', '', `${t.entries} sale entries`)}
      ${statCard('Monthly cost', t.total_cost, 'wallet', 'amber', `${t.total_products} units sold`)}
      ${statCard('Monthly profit', t.total_profit, 'trending-up', 'green', t.total_sales ? `${((t.total_profit / t.total_sales) * 100).toFixed(1)}% margin` : 'No sales yet')}
      <div class="stat-card">
        <div class="stat-top"><span class="stat-label">Products sold</span><span class="stat-icon purple">${icon('box')}</span></div>
        <div class="stat-value">${t.total_products}</div>
        <div class="stat-bottom"><span class="stat-note">Across ${days.length} active day${days.length === 1 ? '' : 's'}</span></div>
      </div>
    </div>

    <section class="panel">
      <div class="panel-head">
        <div><h3 class="panel-title">${icon('calendar')} Daily sales history</h3><p class="panel-subtitle">${days.length ? 'Click a day to open its complete register' : 'No daily entries in this month yet'}</p></div>
        <div class="search-box" style="min-width:220px">
          ${icon('search')}
          <input type="search" id="month-search" placeholder="Search product or date…" autocomplete="off">
          <button class="search-clear" type="button" aria-label="Clear search">${icon('x')}</button>
        </div>
      </div>
      <div id="history-body">
        ${days.length ? `<div class="table-wrap">
          <table class="data-table">
            <thead><tr><th>Date</th><th class="num">Entries</th><th class="num">Items</th><th class="num">Cost</th><th class="num">Sales</th><th class="num">Profit</th><th>Status</th><th></th></tr></thead>
            <tbody>
              ${days.map((day) => {
                const d = parseLocalDate(day.date);
                return `<tr class="day-row-click" data-day="${day.date}">
                  <td><div class="date-cell"><div class="date-block"><strong>${d.getDate()}</strong><span>${monthNames[d.getMonth()].slice(0, 3)}</span></div><div class="date-words"><strong>${escapeHtml(fmtDate(day.date))}</strong><span>${escapeHtml(d.toLocaleDateString('en-US', { weekday: 'long' }))}</span></div></div></td>
                  <td class="num">${day.entries}</td>
                  <td class="num">${day.total_products}</td>
                  <td class="num">${money(day.total_cost)}</td>
                  <td class="num strong">${money(day.total_sales)}</td>
                  <td class="num text-green">${money(day.total_profit)}</td>
                  <td>${day.closed ? '<span class="pill pill-green">Completed</span>' : '<span class="pill pill-blue">Open</span>'}</td>
                  <td class="actions"><button class="mini-btn" title="Open day">${icon('arrow-up-right')}</button></td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>` : emptyState('calendar', 'No sales this month', 'Daily sales will appear here automatically when you record them.', '<a class="btn btn-primary btn-sm" href="#/daily">' + icon('plus') + ' Record a sale</a>')}
      </div>
      <div id="search-body" hidden></div>
      <div class="table-footer"><span>Month totals are calculated automatically from saved sale entries.</span><strong>${money(t.total_sales)} total sales</strong></div>
    </section>

    ${returns.length ? `<section class="panel section-gap">
      <div class="panel-head"><div><h3 class="panel-title">${icon('undo')} Returned products</h3><p class="panel-subtitle">Return records saved in ${data.name}</p></div><span class="pill pill-amber no-dot">${returns.length} return${returns.length === 1 ? '' : 's'}</span></div>
      <div class="table-wrap">
        <table class="data-table">
          <thead><tr><th>Return date</th><th>Product</th><th class="num">Qty</th><th class="num">Refund</th><th>Note</th></tr></thead>
          <tbody>${returns.map((r) => `<tr><td>${escapeHtml(fmtDate(r.return_date))}</td><td class="strong">${escapeHtml(r.product_name)}</td><td class="num">${r.quantity}</td><td class="num">${money(r.amount)}</td><td class="muted">${escapeHtml(r.note || '—')}</td></tr>`).join('')}</tbody>
        </table>
      </div>
    </section>` : ''}

    <div class="daily-note">${icon('info')} This monthly report uses live saved data. Returns and edits update these totals automatically.</div>
  `;

  $('#back-months')?.addEventListener('click', () => { location.hash = `#/monthly/${year}`; });
  $('#print-report')?.addEventListener('click', () => window.print());
  $$('[data-day]').forEach((row) => {
    row.addEventListener('click', () => { location.hash = `#/daily/${row.dataset.day}`; });
  });

  const search = $('#month-search');
  search?.addEventListener('input', () => {
    const query = search.value.trim().toLowerCase();
    search.closest('.search-box')?.classList.toggle('has-value', !!query);
    const history = $('#history-body');
    const searchBody = $('#search-body');
    if (!query) {
      history.hidden = false;
      searchBody.hidden = true;
      searchBody.innerHTML = '';
      return;
    }
    history.hidden = true;
    searchBody.hidden = false;
    const matches = entries.filter((entry) => entry.product_name.toLowerCase().includes(query) || entry.date.includes(query));
    searchBody.innerHTML = matches.length ? `<div class="table-wrap"><table class="data-table">
      <thead><tr><th>Date</th><th>Product</th><th class="num">Qty</th><th class="num">Cost</th><th class="num">Sale</th><th class="num">Profit</th></tr></thead>
      <tbody>${matches.map((entry) => `<tr>
        <td><button class="link-btn" data-search-day="${entry.date}">${escapeHtml(fmtDate(entry.date))}</button></td>
        <td class="strong">${escapeHtml(entry.product_name)}</td>
        <td class="num">${entry.quantity}</td>
        <td class="num">${money(entry.cost * entry.quantity)}</td>
        <td class="num">${money(entry.sale_price * entry.quantity)}</td>
        <td class="num text-green">${money(entry.profit)}</td>
      </tr>`).join('')}</tbody>
    </table></div><div class="table-footer"><span>${matches.length} matching entr${matches.length === 1 ? 'y' : 'ies'}</span><a href="#/daily" class="link-btn">Open daily entry</a></div>`
      : emptyState('search', 'No matching sales', 'Try a different product name or date.', '', true);
    searchBody.querySelectorAll('[data-search-day]').forEach((button) => {
      button.addEventListener('click', () => { location.hash = `#/daily/${button.dataset.searchDay}`; });
    });
  });
  $('.search-clear')?.addEventListener('click', () => {
    if (!search) return;
    search.value = '';
    search.dispatchEvent(new Event('input'));
    search.focus();
  });
}

export async function renderMonthly(container, params = {}) {
  if (params.year && params.month) {
    await renderDetail(container, params.year, params.month);
  } else {
    await renderYear(container, params.year);
  }
}
