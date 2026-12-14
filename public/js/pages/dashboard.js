import {
  api, escapeHtml, fmtDate, fmtDateLong, icon, money, setHeader, emptyState, errorPage, monthNames, parseLocalDate,
} from '../core.js';

function greeting(dateString) {
  const d = parseLocalDate(dateString) || new Date();
  const hour = new Date().getHours();
  if (hour < 12) return `Good morning`;
  if (hour < 18) return `Good afternoon`;
  return `Good evening`;
}

function chartMarkup(chart) {
  if (!chart?.length) return '<div class="chart-empty">No monthly sales yet.</div>';
  const max = Math.max(...chart.map((m) => Number(m.sales) || 0), 1);
  const totalSales = chart.reduce((sum, m) => sum + Number(m.sales || 0), 0);
  const totalProfit = chart.reduce((sum, m) => sum + Number(m.profit || 0), 0);
  return `
    <div class="bar-chart">
      ${chart.map((m) => {
        const salesHeight = Math.max(3, (Number(m.sales) / max) * 100);
        const profitHeight = Math.max(2, (Number(m.profit) / max) * 100);
        return `<div class="chart-group">
          <div class="chart-bar sales" style="height:${salesHeight}%" title="${escapeHtml(m.label)} sales: ${money(m.sales)}"></div>
          <div class="chart-bar profit" style="height:${profitHeight}%" title="${escapeHtml(m.label)} profit: ${money(m.profit)}"></div>
          <span class="chart-label">${escapeHtml(m.label)}</span>
        </div>`;
      }).join('')}
    </div>
    <div class="chart-summary">
      <div>6-month sales<strong>${money(totalSales)}</strong></div>
      <div>6-month profit<strong class="text-green">${money(totalProfit)}</strong></div>
    </div>`;
}

function renderRecent(sales) {
  if (!sales?.length) {
    return emptyState('receipt', 'No sales yet', 'Your latest sale entries will appear here.', '<a class="btn btn-primary btn-sm" href="#/daily">' + icon('plus') + ' Record a sale</a>', true);
  }
  return `<div class="table-wrap">
    <table class="data-table">
      <thead><tr><th>Product</th><th>Date</th><th class="num">Qty</th><th class="num">Sale</th><th class="num">Profit</th></tr></thead>
      <tbody>
        ${sales.map((sale) => `<tr>
          <td class="strong">${escapeHtml(sale.product_name)}</td>
          <td class="muted">${escapeHtml(fmtDate(sale.date))}</td>
          <td class="num">${sale.quantity}</td>
          <td class="num">${money(sale.sale_price * sale.quantity)}</td>
          <td class="num text-green">${money(sale.profit)}</td>
        </tr>`).join('')}
      </tbody>
    </table>
  </div>`;
}

function renderTop(products) {
  if (!products?.length) {
    return emptyState('trending-up', 'No top products yet', 'Start selling to see your best products for this month.', '', true);
  }
  return `<div class="top-products">
    ${products.map((p, i) => `<div class="top-product">
      <span class="rank">${i + 1}</span>
      <div class="top-product-info">
        <strong>${escapeHtml(p.product_name)}</strong>
        <span>${p.qty} unit${Number(p.qty) === 1 ? '' : 's'} sold</span>
      </div>
      <div class="amount">${money(p.sales)}<span>${money(p.profit)} profit</span></div>
    </div>`).join('')}
  </div>`;
}

export async function renderDashboard(container) {
  setHeader('Dashboard', 'Business overview');
  container.innerHTML = '<div class="page-loading"><span class="spinner"></span><p>Building your business overview…</p></div>';
  let data;
  try {
    data = await api('/api/dashboard');
  } catch (error) {
    container.innerHTML = errorPage(error.message);
    return;
  }

  const today = data.today;
  const month = data.month;
  const chartMonth = monthNames[(parseLocalDate(data.server_date).getMonth())];
  const low = data.low_stock || [];
  const lowStockLink = low.length
    ? `<div class="dashboard-alert">
        <span class="alert-icon">${icon('alert')}</span>
        <div><strong>${low.length} low-stock item${low.length === 1 ? ' needs' : 's need'} attention.</strong> ${low.slice(0, 3).map((p) => escapeHtml(p.model ? `${p.name} (${p.model})` : p.name)).join(', ')}${low.length > 3 ? ' and more' : ''}.</div>
        <a class="btn btn-secondary btn-sm" href="#/inventory">Open inventory ${icon('arrow-right')}</a>
      </div>`
    : '';

  container.innerHTML = `
    <div class="page-intro">
      <div>
        <div class="eyebrow">Shop overview</div>
        <h2>${greeting(data.server_date)}, M.R Computers</h2>
        <p>${escapeHtml(fmtDateLong(data.server_date))} — here is how your shop is doing today.</p>
      </div>
      <div class="page-actions">
        <a class="btn btn-secondary" href="#/quotations">${icon('file')} New quotation</a>
        <a class="btn btn-primary" href="#/daily">${icon('plus')} New sale</a>
      </div>
    </div>

    ${lowStockLink}

    <div class="stats-grid">
      <div class="stat-card" style="--stat-glow:rgba(34,139,245,.15)">
        <div class="stat-top"><span class="stat-label">Today's sales</span><span class="stat-icon">${icon('receipt')}</span></div>
        <div class="stat-value"><span class="currency">Rs</span>${Number(today.total_sales).toLocaleString('en-US', { maximumFractionDigits: 0 })}</div>
        <div class="stat-bottom"><span>${today.total_products} item${today.total_products === 1 ? '' : 's'} sold</span><span class="stat-note">•</span><span class="stat-note">Cost ${money(today.total_cost)}</span></div>
      </div>
      <div class="stat-card" style="--stat-glow:rgba(45,212,162,.12)">
        <div class="stat-top"><span class="stat-label">Today's profit</span><span class="stat-icon green">${icon('trending-up')}</span></div>
        <div class="stat-value text-green"><span class="currency">Rs</span>${Number(today.total_profit).toLocaleString('en-US', { maximumFractionDigits: 0 })}</div>
        <div class="stat-bottom"><span class="stat-trend">${today.total_sales > 0 ? `${((today.total_profit / today.total_sales) * 100).toFixed(1)}% margin` : 'No sales yet'}</span></div>
      </div>
      <div class="stat-card" style="--stat-glow:rgba(154,134,255,.11)">
        <div class="stat-top"><span class="stat-label">${escapeHtml(chartMonth)} sales</span><span class="stat-icon purple">${icon('chart')}</span></div>
        <div class="stat-value"><span class="currency">Rs</span>${Number(month.total_sales).toLocaleString('en-US', { maximumFractionDigits: 0 })}</div>
        <div class="stat-bottom"><span class="text-green">${money(month.total_profit)} profit</span><span class="stat-note">•</span><span class="stat-note">${month.total_products} items sold</span></div>
      </div>
      <div class="stat-card" style="--stat-glow:rgba(244,185,66,.1)">
        <div class="stat-top"><span class="stat-label">Udhaar receivable</span><span class="stat-icon amber">${icon('wallet')}</span></div>
        <div class="stat-value ${data.receivable.remaining > 0 ? 'text-amber' : 'text-green'}"><span class="currency">Rs</span>${Number(data.receivable.remaining).toLocaleString('en-US', { maximumFractionDigits: 0 })}</div>
        <div class="stat-bottom"><span>${data.receivable.pending} customer${data.receivable.pending === 1 ? '' : 's'} with balance</span><span class="stat-note">•</span><a href="#/credits" class="link-btn">View</a></div>
      </div>
    </div>

    <div class="dashboard-main">
      <section class="panel">
        <div class="panel-head">
          <div><h3 class="panel-title">${icon('chart')} Sales performance</h3><p class="panel-subtitle">Sales and profit over the last six months</p></div>
          <div class="chart-legend"><span><i class="legend-dot blue"></i>Sales</span><span><i class="legend-dot green"></i>Profit</span></div>
        </div>
        <div class="chart-wrap">${chartMarkup(data.chart)}</div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <div><h3 class="panel-title">${icon('sparkle')} Business at a glance</h3><p class="panel-subtitle">Live shop health</p></div>
        </div>
        <div class="side-metrics">
          <div class="side-metric">
            <div class="side-metric-icon">${icon('package')}</div>
            <div><span>Products sold this month</span><strong>${month.total_products} units</strong></div>
          </div>
          <div class="side-metric">
            <div class="side-metric-icon amber">${icon('alert')}</div>
            <div><span>Low-stock items</span><strong class="${low.length ? 'text-amber' : 'text-green'}">${low.length} item${low.length === 1 ? '' : 's'}</strong></div>
            <a class="arrow" href="#/inventory">${icon('chevron-right')}</a>
          </div>
          <div class="side-metric">
            <div class="side-metric-icon purple">${icon('credit-card')}</div>
            <div><span>Pending credit customers</span><strong>${data.receivable.pending}</strong></div>
            <a class="arrow" href="#/credits">${icon('chevron-right')}</a>
          </div>
          <div class="side-metric">
            <div class="side-metric-icon green">${icon('bell')}</div>
            <div><span>Unread notifications</span><strong>${data.unread_notifications}</strong></div>
            <a class="arrow" href="#/notifications">${icon('chevron-right')}</a>
          </div>
        </div>
        <div class="quick-actions">
          <a class="quick-action" href="#/daily"><span class="q-icon">${icon('receipt')}</span><span>Daily entry</span><small>Record today's sales</small></a>
          <a class="quick-action" href="#/inventory"><span class="q-icon">${icon('box')}</span><span>Inventory</span><small>Add or restock items</small></a>
          <a class="quick-action" href="#/quotations"><span class="q-icon">${icon('file')}</span><span>Quotation</span><small>Create a customer quote</small></a>
          <a class="quick-action" href="#/credits"><span class="q-icon">${icon('wallet')}</span><span>Credit book</span><small>Track udhaar payments</small></a>
        </div>
      </section>
    </div>

    <div class="dashboard-lower">
      <section class="panel">
        <div class="panel-head">
          <div><h3 class="panel-title">${icon('receipt')} Recent sales</h3><p class="panel-subtitle">Latest entries across all days</p></div>
          <a href="#/daily" class="link-btn">Open daily entry →</a>
        </div>
        ${renderRecent(data.recent_sales)}
      </section>
      <section class="panel">
        <div class="panel-head">
          <div><h3 class="panel-title">${icon('trending-up')} Top products</h3><p class="panel-subtitle">Best sellers this month</p></div>
        </div>
        ${renderTop(data.top_products)}
      </section>
    </div>
  `;
}
