const express = require('express');
const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');
const PDFDocument = require('pdfkit');

const ROOT = __dirname;
const ON_VERCEL = Boolean(process.env.VERCEL);
const DATA_DIR = ON_VERCEL ? '/tmp' : path.join(ROOT, 'data');
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const db = new DatabaseSync(process.env.SHOP_DB || path.join(DATA_DIR, 'mr-computers.db'));
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

db.exec(`
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  cost REAL NOT NULL DEFAULT 0,
  price REAL NOT NULL DEFAULT 0,
  qty INTEGER NOT NULL DEFAULT 0,
  description TEXT NOT NULL DEFAULT '',
  image TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  product_id INTEGER,
  product_name TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  cost REAL NOT NULL DEFAULT 0,
  sale_price REAL NOT NULL DEFAULT 0,
  profit REAL NOT NULL DEFAULT 0,
  kind TEXT NOT NULL DEFAULT 'sale',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE SET NULL
);

CREATE TABLE IF NOT EXISTS returns (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  sale_id INTEGER,
  product_id INTEGER,
  product_name TEXT NOT NULL,
  quantity INTEGER NOT NULL,
  amount REAL NOT NULL DEFAULT 0,
  return_date TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS day_closures (
  date TEXT PRIMARY KEY,
  total_cost REAL NOT NULL DEFAULT 0,
  total_sales REAL NOT NULL DEFAULT 0,
  total_profit REAL NOT NULL DEFAULT 0,
  total_products INTEGER NOT NULL DEFAULT 0,
  completed_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER,
  product_name TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  qty INTEGER NOT NULL,
  message TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  read_at TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS quotations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  quote_no TEXT NOT NULL UNIQUE,
  customer_name TEXT NOT NULL,
  customer_phone TEXT NOT NULL DEFAULT '',
  quote_date TEXT NOT NULL,
  subtotal REAL NOT NULL DEFAULT 0,
  discount REAL NOT NULL DEFAULT 0,
  grand_total REAL NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  items_json TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS credits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL DEFAULT '',
  product_name TEXT NOT NULL,
  quantity INTEGER NOT NULL DEFAULT 1,
  total_amount REAL NOT NULL DEFAULT 0,
  paid_amount REAL NOT NULL DEFAULT 0,
  purchase_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'unpaid',
  notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  credit_id INTEGER NOT NULL,
  amount REAL NOT NULL,
  payment_date TEXT NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (credit_id) REFERENCES credits(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(date);
CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
CREATE INDEX IF NOT EXISTS idx_returns_date ON returns(return_date);
CREATE INDEX IF NOT EXISTS idx_payments_credit ON payments(credit_id);
`);

const app = express();
app.use(express.json({ limit: '30mb' }));
app.use(express.static(path.join(ROOT, 'public')));

const round2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const num = (v, fallback = 0) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : fallback;
};
const str = (v, fallback = '') => (v === undefined || v === null ? fallback : String(v).trim());
const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const now = () => new Date().toISOString().replace('T', ' ').slice(0, 19);
const addDays = (dateStr, days) => {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d + days, 12);
  return localDate(dt);
};
const isValidDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(new Date(`${s}T12:00:00`).getTime());
const today = () => localDate();

function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function wrap(handler) {
  return (req, res) => {
    try {
      handler(req, res);
    } catch (err) {
      console.error(err);
      res.status(err.status || 500).json({ error: err.status ? err.message : 'Something went wrong on the server.' });
    }
  };
}

function getProduct(id) {
  if (id === null || id === undefined || id === '') return null;
  return db.prepare('SELECT * FROM products WHERE id = ?').get(Number(id)) || null;
}

function addLowStockNotification(product) {
  if (!product || Number(product.qty) > 2) return;
  const label = product.model ? `${product.name} (${product.model})` : product.name;
  const message = `Low stock: ${label} has only ${product.qty} unit${product.qty === 1 ? '' : 's'} left.`;
  db.prepare(
    `INSERT INTO notifications (product_id, product_name, model, qty, message, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(product.id, product.name, product.model || '', product.qty, message, now());
}

function maybeNotifyStockChange(before, after) {
  if (!after || Number(after.qty) > 2) return;
  if (!before || Number(before.qty) > 2) addLowStockNotification(after);
}

function saleTotals(date) {
  const row = db
    .prepare(
      `SELECT COALESCE(SUM(cost * quantity), 0) AS total_cost,
              COALESCE(SUM(sale_price * quantity), 0) AS total_sales,
              COALESCE(SUM(profit), 0) AS total_profit,
              COALESCE(SUM(quantity), 0) AS total_products,
              COUNT(*) AS rows
       FROM sales WHERE date = ?`
    )
    .get(date);
  return {
    total_cost: round2(row.total_cost),
    total_sales: round2(row.total_sales),
    total_profit: round2(row.total_profit),
    total_products: Number(row.total_products),
    rows: Number(row.rows),
  };
}

function refreshClosure(date) {
  const existing = db.prepare('SELECT date FROM day_closures WHERE date = ?').get(date);
  if (!existing) return;
  const t = saleTotals(date);
  db.prepare(
    `UPDATE day_closures SET total_cost = ?, total_sales = ?, total_profit = ?, total_products = ?
     WHERE date = ?`
  ).run(t.total_cost, t.total_sales, t.total_profit, t.total_products, date);
}

function ensureDayOpen(date) {
  if (!isValidDate(date)) throw httpError(400, 'Please choose a valid date.');
  if (date > today()) {
    const closure = db.prepare('SELECT date FROM day_closures WHERE date = ?').get(date);
    if (closure) throw httpError(400, 'This day is completed and closed.');
  } else {
    const closure = db.prepare('SELECT date FROM day_closures WHERE date = ?').get(date);
    if (closure) throw httpError(400, 'This day is completed and closed.');
  }
}

function restock(productId, quantity) {
  if (!productId) return;
  db.prepare('UPDATE products SET qty = qty + ?, updated_at = ? WHERE id = ?').run(quantity, now(), productId);
}

function normalizeQuantity(value) {
  const q = Math.floor(num(value, 1));
  if (q < 1) throw httpError(400, 'Quantity must be at least 1.');
  return q;
}

function normalizeSaleItem(body, existing = null) {
  const quantity = normalizeQuantity(body.quantity ?? existing?.quantity ?? 1);
  const productId = body.product_id === null || body.product_id === '' || body.product_id === undefined
    ? null
    : Number(body.product_id);
  const product = getProduct(productId);
  const name = str(body.product_name ?? existing?.product_name);
  if (!name) throw httpError(400, 'Product or service name is required.');
  const cost = Math.max(0, num(body.cost ?? existing?.cost, 0));
  const salePrice = Math.max(0, num(body.sale_price ?? existing?.sale_price, 0));
  return {
    quantity,
    productId: product ? product.id : null,
    product,
    product_name: name,
    cost: round2(cost),
    sale_price: round2(salePrice),
    profit: round2((salePrice - cost) * quantity),
    kind: str(body.kind ?? existing?.kind ?? (productId ? 'product' : 'custom')) || 'custom',
    note: str(body.note ?? existing?.note ?? ''),
  };
}

function applyStockForEdit(existing, next, date) {
  const updates = [];
  if (next.productId && existing?.product_id === next.productId) {
    // Handled by the delta below.
  }
  if (existing?.product_id) {
    restock(existing.product_id, existing.quantity);
  }
  if (next.productId) {
    const fresh = getProduct(next.productId);
    if (!fresh) throw httpError(404, 'Product not found.');
    if (fresh.qty < next.quantity) {
      // Restore old stock before throwing so the failed edit changes nothing.
      if (existing?.product_id) {
        db.prepare('UPDATE products SET qty = qty - ? WHERE id = ?').run(existing.quantity, existing.product_id);
      }
      throw httpError(400, `Only ${fresh.qty} unit${fresh.qty === 1 ? '' : 's'} of ${fresh.name} are in stock.`);
    }
    db.prepare('UPDATE products SET qty = qty - ?, updated_at = ? WHERE id = ?').run(next.quantity, now(), next.productId);
    updates.push({ id: next.productId, before: fresh, after: getProduct(next.productId) });
  }
  if (existing?.product_id && !next.productId) {
    updates.push({ id: existing.product_id, before: getProduct(existing.product_id), after: getProduct(existing.product_id) });
  }
  return updates;
}

/* ---------------------------------- Meta --------------------------------- */
app.get('/api/meta', wrap((req, res) => {
  res.json({ server_date: today(), server_time: now(), shop_name: 'M.R Computers' });
}));

/* ------------------------------- Dashboard ------------------------------- */
app.get('/api/dashboard', wrap((req, res) => {
  const t = today();
  const month = t.slice(0, 7);
  const todayStats = saleTotals(t);
  const monthRow = db.prepare(
    `SELECT COALESCE(SUM(cost * quantity), 0) AS total_cost,
            COALESCE(SUM(sale_price * quantity), 0) AS total_sales,
            COALESCE(SUM(profit), 0) AS total_profit,
            COALESCE(SUM(quantity), 0) AS total_products
     FROM sales WHERE substr(date, 1, 7) = ?`
  ).get(month);
  const receivable = db.prepare(
    `SELECT COALESCE(SUM(total_amount - paid_amount), 0) AS remaining,
            COUNT(*) AS customers,
            SUM(CASE WHEN total_amount - paid_amount > 0 THEN 1 ELSE 0 END) AS pending
     FROM credits`
  ).get();
  const lowStock = db.prepare('SELECT * FROM products WHERE qty <= 2 ORDER BY qty ASC, name ASC LIMIT 6').all();
  const unread = db.prepare('SELECT COUNT(*) AS count FROM notifications WHERE is_read = 0').get().count;
  const recent = db.prepare('SELECT * FROM sales ORDER BY id DESC LIMIT 6').all();
  const topProducts = db.prepare(
    `SELECT product_name, SUM(quantity) AS qty, SUM(profit) AS profit, SUM(sale_price * quantity) AS sales
     FROM sales WHERE substr(date, 1, 7) = ?
     GROUP BY product_name ORDER BY qty DESC, profit DESC LIMIT 5`
  ).all(month);

  const months = [];
  for (let i = 5; i >= 0; i -= 1) {
    const d = new Date();
    d.setDate(1);
    d.setMonth(d.getMonth() - i);
    const key = `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
    const totals = db.prepare(
      `SELECT COALESCE(SUM(sale_price * quantity), 0) AS sales,
              COALESCE(SUM(profit), 0) AS profit
       FROM sales WHERE substr(date, 1, 7) = ?`
    ).get(key);
    months.push({
      key,
      label: d.toLocaleString('en-US', { month: 'short' }),
      sales: round2(totals.sales),
      profit: round2(totals.profit),
    });
  }

  res.json({
    server_date: t,
    today: todayStats,
    month: {
      total_cost: round2(monthRow.total_cost),
      total_sales: round2(monthRow.total_sales),
      total_profit: round2(monthRow.total_profit),
      total_products: Number(monthRow.total_products),
    },
    receivable: {
      remaining: round2(receivable.remaining),
      customers: Number(receivable.customers),
      pending: Number(receivable.pending),
    },
    low_stock: lowStock,
    unread_notifications: Number(unread),
    recent_sales: recent,
    top_products: topProducts,
    chart: months,
  });
}));

/* -------------------------------- Products -------------------------------- */
app.get('/api/products', wrap((req, res) => {
  const search = str(req.query.search);
  let rows;
  if (search) {
    const q = `%${search}%`;
    rows = db.prepare(
      `SELECT * FROM products
       WHERE name LIKE ? OR model LIKE ? OR category LIKE ? OR description LIKE ?
       ORDER BY name COLLATE NOCASE, model COLLATE NOCASE`
    ).all(q, q, q, q);
  } else {
    rows = db.prepare('SELECT * FROM products ORDER BY name COLLATE NOCASE, model COLLATE NOCASE').all();
  }
  res.json(rows);
}));

app.get('/api/products/:id', wrap((req, res) => {
  const product = getProduct(req.params.id);
  if (!product) throw httpError(404, 'Product not found.');
  res.json(product);
}));

app.post('/api/products', wrap((req, res) => {
  const b = req.body || {};
  const name = str(b.name);
  if (!name) throw httpError(400, 'Product name is required.');
  const info = db.prepare(
    `INSERT INTO products (name, category, model, cost, price, qty, description, image, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    name,
    str(b.category),
    str(b.model),
    round2(Math.max(0, num(b.cost))),
    round2(Math.max(0, num(b.price))),
    Math.max(0, Math.floor(num(b.qty))),
    str(b.description),
    b.image ? String(b.image) : null,
    now()
  );
  const product = getProduct(info.lastInsertRowid);
  maybeNotifyStockChange(null, product);
  res.status(201).json(product);
}));

app.put('/api/products/:id', wrap((req, res) => {
  const before = getProduct(req.params.id);
  if (!before) throw httpError(404, 'Product not found.');
  const b = req.body || {};
  const name = str(b.name, before.name);
  if (!name) throw httpError(400, 'Product name is required.');
  const qty = Math.max(0, Math.floor(num(b.qty, before.qty)));
  db.prepare(
    `UPDATE products SET name = ?, category = ?, model = ?, cost = ?, price = ?, qty = ?,
      description = ?, image = ?, updated_at = ? WHERE id = ?`
  ).run(
    name,
    str(b.category, before.category),
    str(b.model, before.model),
    round2(Math.max(0, num(b.cost, before.cost))),
    round2(Math.max(0, num(b.price, before.price))),
    qty,
    str(b.description, before.description),
    b.image === undefined ? before.image : (b.image ? String(b.image) : null),
    now(),
    before.id
  );
  const after = getProduct(before.id);
  maybeNotifyStockChange(before, after);
  res.json(after);
}));

app.delete('/api/products/:id', wrap((req, res) => {
  const product = getProduct(req.params.id);
  if (!product) throw httpError(404, 'Product not found.');
  db.prepare('UPDATE notifications SET product_id = NULL WHERE product_id = ?').run(product.id);
  db.prepare('DELETE FROM products WHERE id = ?').run(product.id);
  res.json({ success: true });
}));

/* --------------------------------- Sales ---------------------------------- */
app.get('/api/sales', wrap((req, res) => {
  const date = str(req.query.date) || today();
  if (!isValidDate(date)) throw httpError(400, 'Invalid date.');
  const search = str(req.query.search);
  let rows;
  if (search) {
    const q = `%${search}%`;
    rows = db.prepare('SELECT * FROM sales WHERE date = ? AND product_name LIKE ? ORDER BY id ASC').all(date, q);
  } else {
    rows = db.prepare('SELECT * FROM sales WHERE date = ? ORDER BY id ASC').all(date);
  }
  res.json({ date, entries: rows, totals: saleTotals(date), closed: !!db.prepare('SELECT date FROM day_closures WHERE date = ?').get(date) });
}));

app.post('/api/sales', wrap((req, res) => {
  const date = str(req.body.date) || today();
  ensureDayOpen(date);
  const item = normalizeSaleItem(req.body);
  let updates = [];
  if (item.product) {
    if (item.product.qty < item.quantity) {
      throw httpError(400, `Only ${item.product.qty} unit${item.product.qty === 1 ? '' : 's'} of ${item.product.name} are in stock.`);
    }
    db.exec('BEGIN');
    try {
      db.prepare('UPDATE products SET qty = qty - ?, updated_at = ? WHERE id = ?').run(item.quantity, now(), item.productId);
      const info = db.prepare(
        `INSERT INTO sales (date, product_id, product_name, quantity, cost, sale_price, profit, kind, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(date, item.productId, item.product_name, item.quantity, item.cost, item.sale_price, item.profit, item.kind, item.note, now());
      const after = getProduct(item.productId);
      maybeNotifyStockChange(item.product, after);
      refreshClosure(date);
      db.exec('COMMIT');
      updates.push({ product: after, before: item.product });
      const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(info.lastInsertRowid);
      res.status(201).json({ sale, totals: saleTotals(date) });
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  } else {
    const info = db.prepare(
      `INSERT INTO sales (date, product_id, product_name, quantity, cost, sale_price, profit, kind, note, created_at)
       VALUES (?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(date, item.product_name, item.quantity, item.cost, item.sale_price, item.profit, item.kind, item.note, now());
    refreshClosure(date);
    const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json({ sale, totals: saleTotals(date) });
  }
}));

app.put('/api/sales/:id', wrap((req, res) => {
  const existing = db.prepare('SELECT * FROM sales WHERE id = ?').get(req.params.id);
  if (!existing) throw httpError(404, 'Sale entry not found.');
  ensureDayOpen(existing.date);
  const next = normalizeSaleItem(req.body, existing);
  db.exec('BEGIN');
  try {
    const stockUpdates = applyStockForEdit(existing, next, existing.date);
    db.prepare(
      `UPDATE sales SET product_id = ?, product_name = ?, quantity = ?, cost = ?, sale_price = ?,
        profit = ?, kind = ?, note = ? WHERE id = ?`
    ).run(next.productId, next.product_name, next.quantity, next.cost, next.sale_price, next.profit, next.kind, next.note, existing.id);
    for (const update of stockUpdates) {
      const after = getProduct(update.id);
      maybeNotifyStockChange(update.before, after);
    }
    refreshClosure(existing.date);
    db.exec('COMMIT');
    res.json({ sale: db.prepare('SELECT * FROM sales WHERE id = ?').get(existing.id), totals: saleTotals(existing.date) });
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}));

app.delete('/api/sales/:id', wrap((req, res) => {
  const existing = db.prepare('SELECT * FROM sales WHERE id = ?').get(req.params.id);
  if (!existing) throw httpError(404, 'Sale entry not found.');
  ensureDayOpen(existing.date);
  db.exec('BEGIN');
  try {
    restock(existing.product_id, existing.quantity);
    db.prepare('DELETE FROM sales WHERE id = ?').run(existing.id);
    refreshClosure(existing.date);
    db.exec('COMMIT');
    res.json({ success: true, totals: saleTotals(existing.date) });
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}));

app.post('/api/sales/:id/return', wrap((req, res) => {
  const sale = db.prepare('SELECT * FROM sales WHERE id = ?').get(req.params.id);
  if (!sale) throw httpError(404, 'Sale entry not found.');
  const quantity = normalizeQuantity(req.body.quantity);
  if (quantity > sale.quantity) throw httpError(400, `You can return at most ${sale.quantity} unit${sale.quantity === 1 ? '' : 's'}.`);
  const amount = round2(sale.sale_price * quantity);
  db.exec('BEGIN');
  try {
    restock(sale.product_id, quantity);
    db.prepare(
      `INSERT INTO returns (sale_id, product_id, product_name, quantity, amount, return_date, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(sale.id, sale.product_id, sale.product_name, quantity, amount, today(), str(req.body.note), now());
    if (quantity === sale.quantity) {
      db.prepare('DELETE FROM sales WHERE id = ?').run(sale.id);
    } else {
      const newQty = sale.quantity - quantity;
      const profit = round2((sale.sale_price - sale.cost) * newQty);
      db.prepare('UPDATE sales SET quantity = ?, profit = ? WHERE id = ?').run(newQty, profit, sale.id);
    }
    refreshClosure(sale.date);
    db.exec('COMMIT');
    res.json({ success: true, totals: saleTotals(sale.date) });
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}));

app.get('/api/returns', wrap((req, res) => {
  const month = str(req.query.month);
  let rows;
  if (month) {
    rows = db.prepare("SELECT * FROM returns WHERE substr(return_date, 1, 7) = ? ORDER BY id DESC").all(month);
  } else {
    rows = db.prepare('SELECT * FROM returns ORDER BY id DESC LIMIT 200').all();
  }
  res.json(rows);
}));

/* --------------------------------- Daily ---------------------------------- */
app.get('/api/daily/:date', wrap((req, res) => {
  const date = req.params.date;
  if (!isValidDate(date)) throw httpError(400, 'Invalid date.');
  const entries = db.prepare('SELECT * FROM sales WHERE date = ? ORDER BY id ASC').all(date);
  const saleIds = entries.map((e) => e.id);
  let returns = [];
  if (saleIds.length) {
    const placeholders = saleIds.map(() => '?').join(',');
    returns = db.prepare(`SELECT * FROM returns WHERE sale_id IN (${placeholders}) ORDER BY id DESC`).all(...saleIds);
  }
  const closure = db.prepare('SELECT * FROM day_closures WHERE date = ?').get(date) || null;
  res.json({
    date,
    server_date: today(),
    entries,
    totals: saleTotals(date),
    closed: !!closure,
    closure,
    returns,
    next_date: addDays(date, 1),
  });
}));

app.post('/api/days/:date/complete', wrap((req, res) => {
  const date = req.params.date;
  if (!isValidDate(date)) throw httpError(400, 'Invalid date.');
  if (date > today()) throw httpError(400, 'You cannot complete a future day.');
  const totals = saleTotals(date);
  if (!totals.rows) throw httpError(400, 'Add at least one sale entry before completing the day.');
  db.prepare(
    `INSERT INTO day_closures (date, total_cost, total_sales, total_profit, total_products, completed_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(date) DO UPDATE SET total_cost = excluded.total_cost, total_sales = excluded.total_sales,
       total_profit = excluded.total_profit, total_products = excluded.total_products, completed_at = excluded.completed_at`
  ).run(date, totals.total_cost, totals.total_sales, totals.total_profit, totals.total_products, now());
  res.json({ success: true, date, totals, next_date: addDays(date, 1) });
}));

/* -------------------------------- Monthly --------------------------------- */
app.get('/api/months', wrap((req, res) => {
  const year = Number(req.query.year) || new Date().getFullYear();
  const rows = db.prepare(
    `SELECT CAST(substr(date, 6, 2) AS INTEGER) AS month,
            COALESCE(SUM(cost * quantity), 0) AS total_cost,
            COALESCE(SUM(sale_price * quantity), 0) AS total_sales,
            COALESCE(SUM(profit), 0) AS total_profit,
            COALESCE(SUM(quantity), 0) AS total_products,
            COUNT(*) AS entries,
            COUNT(DISTINCT date) AS active_days
     FROM sales WHERE substr(date, 1, 4) = ?
     GROUP BY substr(date, 1, 7)`
  ).all(String(year));
  const concentrations = db.prepare(
    `SELECT CAST(substr(return_date, 6, 2) AS INTEGER) AS month, COUNT(*) AS returns
     FROM returns WHERE substr(return_date, 1, 4) = ? GROUP BY substr(return_date, 1, 7)`
  ).all(String(year));
  const returnMap = new Map(concentrations.map((r) => [r.month, r.returns]));
  const byMonth = new Map(rows.map((r) => [r.month, r]));
  const names = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const months = names.map((name, index) => {
    const m = index + 1;
    const r = byMonth.get(m);
    return {
      month: m,
      name,
      short: name.slice(0, 3),
      total_cost: round2(r?.total_cost || 0),
      total_sales: round2(r?.total_sales || 0),
      total_profit: round2(r?.total_profit || 0),
      total_products: Number(r?.total_products || 0),
      entries: Number(r?.entries || 0),
      active_days: Number(r?.active_days || 0),
      returns: Number(returnMap.get(m) || 0),
    };
  });
  res.json({ year, months });
}));

app.get('/api/months/:year/:month', wrap((req, res) => {
  const year = Number(req.params.year);
  const month = Number(req.params.month);
  if (!year || month < 1 || month > 12) throw httpError(400, 'Invalid month.');
  const key = `${year}-${pad(month)}`;
  const days = db.prepare(
    `SELECT date,
            COALESCE(SUM(cost * quantity), 0) AS total_cost,
            COALESCE(SUM(sale_price * quantity), 0) AS total_sales,
            COALESCE(SUM(profit), 0) AS total_profit,
            COALESCE(SUM(quantity), 0) AS total_products,
            COUNT(*) AS entries
     FROM sales WHERE substr(date, 1, 7) = ?
     GROUP BY date ORDER BY date DESC`
  ).all(key);
  const totals = db.prepare(
    `SELECT COALESCE(SUM(cost * quantity), 0) AS total_cost,
            COALESCE(SUM(sale_price * quantity), 0) AS total_sales,
            COALESCE(SUM(profit), 0) AS total_profit,
            COALESCE(SUM(quantity), 0) AS total_products,
            COUNT(*) AS entries
     FROM sales WHERE substr(date, 1, 7) = ?`
  ).get(key);
  const returns = db.prepare('SELECT * FROM returns WHERE substr(return_date, 1, 7) = ? ORDER BY id DESC').all(key);
  const entries = db.prepare('SELECT * FROM sales WHERE substr(date, 1, 7) = ? ORDER BY date DESC, id DESC').all(key);
  const closureDates = db.prepare('SELECT date FROM day_closures WHERE substr(date, 1, 7) = ?').all(key).map((r) => r.date);
  const monthNames = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  res.json({
    year,
    month,
    name: monthNames[month - 1],
    key,
    days: days.map((d) => ({ ...d, total_cost: round2(d.total_cost), total_sales: round2(d.total_sales), total_profit: round2(d.total_profit), closed: closureDates.includes(d.date) })),
    totals: {
      total_cost: round2(totals.total_cost),
      total_sales: round2(totals.total_sales),
      total_profit: round2(totals.total_profit),
      total_products: Number(totals.total_products),
      entries: Number(totals.entries),
    },
    returns,
    entries,
  });
}));

/* ------------------------------ Notifications ----------------------------- */
app.get('/api/notifications', wrap((req, res) => {
  const filter = str(req.query.filter);
  let rows;
  if (filter === 'unread') rows = db.prepare('SELECT * FROM notifications WHERE is_read = 0 ORDER BY id DESC').all();
  else if (filter === 'read') rows = db.prepare('SELECT * FROM notifications WHERE is_read = 1 ORDER BY id DESC').all();
  else rows = db.prepare('SELECT * FROM notifications ORDER BY id DESC').all();
  const unread = db.prepare('SELECT COUNT(*) AS count FROM notifications WHERE is_read = 0').get().count;
  res.json({ notifications: rows, unread: Number(unread) });
}));

app.post('/api/notifications/:id/read', wrap((req, res) => {
  const n = db.prepare('SELECT * FROM notifications WHERE id = ?').get(req.params.id);
  if (!n) throw httpError(404, 'Notification not found.');
  db.prepare('UPDATE notifications SET is_read = 1, read_at = ? WHERE id = ?').run(now(), n.id);
  res.json({ success: true });
}));

app.post('/api/notifications/read-all', wrap((req, res) => {
  db.prepare('UPDATE notifications SET is_read = 1, read_at = ? WHERE is_read = 0').run(now());
  res.json({ success: true });
}));

app.delete('/api/notifications/:id', wrap((req, res) => {
  const n = db.prepare('SELECT * FROM notifications WHERE id = ?').get(req.params.id);
  if (!n) throw httpError(404, 'Notification not found.');
  db.prepare('DELETE FROM notifications WHERE id = ?').run(n.id);
  res.json({ success: true });
}));

/* ------------------------------- Quotations ------------------------------- */
function quoteNumber() {
  const year = new Date().getFullYear();
  const last = db.prepare("SELECT quote_no FROM quotations WHERE quote_no LIKE ? ORDER BY id DESC LIMIT 1").get(`MRC-${year}-%`);
  let seq = 1;
  if (last) {
    const part = Number(last.quote_no.split('-').pop());
    if (Number.isFinite(part)) seq = part + 1;
  }
  return `MRC-${year}-${String(seq).padStart(4, '0')}`;
}

function parseQuoteItems(items) {
  if (!Array.isArray(items) || !items.length) throw httpError(400, 'Add at least one product to the quotation.');
  return items.map((item) => {
    const name = str(item.name);
    const qty = Math.max(1, Math.floor(num(item.qty ?? item.quantity, 1)));
    const price = Math.max(0, num(item.price));
    if (!name) throw httpError(400, 'Every quotation item needs a product name.');
    return { name, qty, price: round2(price), total: round2(qty * price) };
  });
}

app.get('/api/quotations', wrap((req, res) => {
  const rows = db.prepare('SELECT * FROM quotations ORDER BY id DESC').all().map((q) => ({ ...q, items: JSON.parse(q.items_json) }));
  res.json(rows);
}));

app.post('/api/quotations', wrap((req, res) => {
  const customer = str(req.body.customer_name);
  if (!customer) throw httpError(400, 'Customer name is required.');
  const items = parseQuoteItems(req.body.items);
  const subtotal = round2(items.reduce((sum, item) => sum + item.total, 0));
  const discount = Math.min(subtotal, Math.max(0, num(req.body.discount)));
  const grandTotal = round2(subtotal - discount);
  const qno = quoteNumber();
  const info = db.prepare(
    `INSERT INTO quotations (quote_no, customer_name, customer_phone, quote_date, subtotal, discount, grand_total, notes, items_json, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(qno, customer, str(req.body.customer_phone), today(), subtotal, round2(discount), grandTotal, str(req.body.notes), JSON.stringify(items), now());
  res.status(201).json({ id: info.lastInsertRowid, quote_no: qno, grand_total: grandTotal });
}));

app.delete('/api/quotations/:id', wrap((req, res) => {
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
  if (!q) throw httpError(404, 'Quotation not found.');
  db.prepare('DELETE FROM quotations WHERE id = ?').run(q.id);
  res.json({ success: true });
}));

app.get('/api/quotations/:id/pdf', wrap((req, res) => {
  const q = db.prepare('SELECT * FROM quotations WHERE id = ?').get(req.params.id);
  if (!q) throw httpError(404, 'Quotation not found.');
  const items = JSON.parse(q.items_json);
  const doc = new PDFDocument({ size: 'A4', margin: 42, bufferPages: true });
  res.setHeader('Content-Type', 'application/pdf');
  const disposition = req.query.inline === '1' ? 'inline' : 'attachment';
  res.setHeader('Content-Disposition', `${disposition}; filename="M-R-Computers-${q.quote_no}.pdf"`);
  doc.pipe(res);

  const navy = '#0b1f3a';
  const blue = '#1463b8';
  const gray = '#637083';
  const light = '#eef3f9';
  const ink = '#17212f';
  const money = (n) => `Rs. ${Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

  doc.rect(0, 0, 595.28, 118).fill(navy);
  doc.circle(68, 58, 25).fill('#0d74d1');
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(19).text('MR', 52, 48, { width: 34, align: 'center' });
  doc.fontSize(23).text('M.R COMPUTERS', 106, 37);
  doc.font('Helvetica').fontSize(9.5).fillColor('#b8d4f4').text('SALES  •  SERVICE  •  ACCESSORIES', 107, 66, { characterSpacing: 1.8 });
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(17).text('QUOTATION', 400, 40, { width: 150, align: 'right' });
  doc.font('Helvetica').fontSize(9).fillColor('#b8d4f4').text(`No. ${q.quote_no}`, 390, 66, { width: 160, align: 'right' });

  doc.fillColor(ink).font('Helvetica-Bold').fontSize(10).text('PREPARED FOR', 42, 146);
  doc.font('Helvetica-Bold').fontSize(13).text(q.customer_name, 42, 163);
  doc.font('Helvetica').fontSize(10).fillColor(gray);
  let infoY = 181;
  if (q.customer_phone) {
    doc.text(`Phone: ${q.customer_phone}`, 42, infoY);
    infoY += 15;
  }
  doc.text(`Date: ${q.quote_date}`, 42, infoY);

  doc.fillColor(gray).font('Helvetica').fontSize(9).text('This quotation is an estimate. Stock and prices are confirmed at the time of sale.', 330, 146, { width: 220, align: 'right' });
  doc.fillColor(ink).font('Helvetica-Bold').fontSize(9).text('VALID FOR', 330, 177, { width: 220, align: 'right' });
  doc.font('Helvetica').fillColor(gray).text('7 days from the quotation date', 330, 191, { width: 220, align: 'right' });

  const tableX = 42;
  const tableY = 235;
  const colNo = 34;
  const colDesc = 280;
  const colQty = 62;
  const colPrice = 90;
  const colTotal = 86;

  doc.roundedRect(tableX, tableY, 511, 28, 3).fill(navy);
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(9);
  doc.text('#', tableX + 10, tableY + 9, { width: colNo - 12 });
  doc.text('PRODUCT / SERVICE', tableX + colNo, tableY + 9, { width: colDesc - 10 });
  doc.text('QTY', tableX + colNo + colDesc, tableY + 9, { width: colQty - 8, align: 'right' });
  doc.text('UNIT PRICE', tableX + colNo + colDesc + colQty, tableY + 9, { width: colPrice - 8, align: 'right' });
  doc.text('AMOUNT', tableX + 511 - colTotal - 8, tableY + 9, { width: colTotal - 2, align: 'right' });

  let y = tableY + 28;
  items.forEach((item, index) => {
    const rowHeight = 32;
    if (y + rowHeight > 700) {
      doc.addPage();
      y = 56;
    }
    if (index % 2 === 1) doc.rect(tableX, y, 511, rowHeight).fill('#f6f8fb');
    doc.fillColor(ink).font('Helvetica').fontSize(9.5);
    doc.text(String(index + 1), tableX + 10, y + 10, { width: colNo - 12 });
    doc.font('Helvetica-Bold').text(item.name, tableX + colNo, y + 10, { width: colDesc - 14, ellipsis: true });
    doc.font('Helvetica').text(String(item.qty), tableX + colNo + colDesc, y + 10, { width: colQty - 8, align: 'right' });
    doc.text(money(item.price), tableX + colNo + colDesc + colQty, y + 10, { width: colPrice - 8, align: 'right' });
    doc.font('Helvetica-Bold').text(money(item.total), tableX + 511 - colTotal - 8, y + 10, { width: colTotal - 2, align: 'right' });
    doc.moveTo(tableX, y + rowHeight).lineTo(tableX + 511, y + rowHeight).strokeColor('#dde4ee').lineWidth(0.7).stroke();
    y += rowHeight;
  });

  y += 16;
  const totalsX = 342;
  doc.fillColor(gray).font('Helvetica').fontSize(9.5);
  doc.text('Subtotal', totalsX, y, { width: 100 });
  doc.fillColor(ink).text(money(q.subtotal), totalsX + 100, y, { width: 111, align: 'right' });
  y += 19;
  doc.fillColor(gray).text('Discount', totalsX, y, { width: 100 });
  doc.fillColor(ink).text(`- ${money(q.discount)}`, totalsX + 100, y, { width: 111, align: 'right' });
  y += 15;
  doc.rect(totalsX, y, 211, 38).fill(blue);
  doc.fillColor('#ffffff').font('Helvetica-Bold').fontSize(10).text('GRAND TOTAL', totalsX + 12, y + 14);
  doc.fontSize(13).text(money(q.grand_total), totalsX + 80, y + 12, { width: 119, align: 'right' });

  if (q.notes) {
    doc.fillColor(ink).font('Helvetica-Bold').fontSize(9).text('NOTES', 42, y - 2);
    doc.fillColor(gray).font('Helvetica').fontSize(9).text(q.notes, 42, y + 14, { width: 280 });
  }

  doc.fillColor(gray).font('Helvetica').fontSize(8).text('Thank you for choosing M.R Computers.', 42, 760, { width: 511, align: 'center' });
  doc.fontSize(7.5).text('Computer generated quotation • M.R Computers', 42, 775, { width: 511, align: 'center' });
  doc.end();
}));

/* ------------------------------ Credit / Udhaar ---------------------------- */
function creditStatus(total, paid) {
  if (paid <= 0) return 'unpaid';
  if (paid >= total) return 'paid';
  return 'partial';
}

function withCreditMeta(row) {
  return {
    ...row,
    remaining: round2(row.total_amount - row.paid_amount),
    status: creditStatus(row.total_amount, row.paid_amount),
  };
}

app.get('/api/credits', wrap((req, res) => {
  const search = str(req.query.search);
  let rows;
  if (search) {
    const q = `%${search}%`;
    rows = db.prepare(
      `SELECT * FROM credits WHERE customer_name LIKE ? OR phone LIKE ? OR product_name LIKE ?
       ORDER BY (total_amount - paid_amount) > 0 DESC, id DESC`
    ).all(q, q, q);
  } else {
    rows = db.prepare('SELECT * FROM credits ORDER BY (total_amount - paid_amount) > 0 DESC, id DESC').all();
  }
  const stats = db.prepare(
    `SELECT COALESCE(SUM(total_amount), 0) AS total,
            COALESCE(SUM(paid_amount), 0) AS paid,
            COALESCE(SUM(total_amount - paid_amount), 0) AS remaining,
            SUM(CASE WHEN total_amount - paid_amount > 0 THEN 1 ELSE 0 END) AS pending
     FROM credits`
  ).get();
  res.json({
    credits: rows.map(withCreditMeta),
    stats: {
      total: round2(stats.total),
      paid: round2(stats.paid),
      remaining: round2(stats.remaining),
      pending: Number(stats.pending || 0),
    },
  });
}));

app.post('/api/credits', wrap((req, res) => {
  const name = str(req.body.customer_name);
  const product = str(req.body.product_name);
  if (!name) throw httpError(400, 'Customer name is required.');
  if (!product) throw httpError(400, 'Product name is required.');
  const total = Math.max(0, num(req.body.total_amount));
  if (total <= 0) throw httpError(400, 'Total amount must be more than zero.');
  const initialPaid = Math.min(total, Math.max(0, num(req.body.paid_amount)));
  const qty = Math.max(1, Math.floor(num(req.body.quantity, 1)));
  const date = today();
  db.exec('BEGIN');
  try {
    const info = db.prepare(
      `INSERT INTO credits (customer_name, phone, product_name, quantity, total_amount, paid_amount, purchase_date, status, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(name, str(req.body.phone), product, qty, round2(total), round2(initialPaid), date, creditStatus(total, initialPaid), str(req.body.notes), now());
    if (initialPaid > 0) {
      db.prepare('INSERT INTO payments (credit_id, amount, payment_date, note, created_at) VALUES (?, ?, ?, ?, ?)')
        .run(info.lastInsertRowid, round2(initialPaid), date, 'Initial payment', now());
    }
    db.exec('COMMIT');
    const row = db.prepare('SELECT * FROM credits WHERE id = ?').get(info.lastInsertRowid);
    res.status(201).json(withCreditMeta(row));
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}));

app.put('/api/credits/:id', wrap((req, res) => {
  const credit = db.prepare('SELECT * FROM credits WHERE id = ?').get(req.params.id);
  if (!credit) throw httpError(404, 'Credit record not found.');
  const total = Math.max(credit.paid_amount, num(req.body.total_amount, credit.total_amount));
  db.prepare(
    `UPDATE credits SET customer_name = ?, phone = ?, product_name = ?, quantity = ?, total_amount = ?, notes = ?, status = ?
     WHERE id = ?`
  ).run(
    str(req.body.customer_name, credit.customer_name),
    str(req.body.phone, credit.phone),
    str(req.body.product_name, credit.product_name),
    Math.max(1, Math.floor(num(req.body.quantity, credit.quantity))),
    round2(total),
    str(req.body.notes, credit.notes),
    creditStatus(total, credit.paid_amount),
    credit.id
  );
  res.json(withCreditMeta(db.prepare('SELECT * FROM credits WHERE id = ?').get(credit.id)));
}));

app.post('/api/credits/:id/payments', wrap((req, res) => {
  const credit = db.prepare('SELECT * FROM credits WHERE id = ?').get(req.params.id);
  if (!credit) throw httpError(404, 'Credit record not found.');
  const amount = round2(num(req.body.amount));
  if (amount <= 0) throw httpError(400, 'Payment amount must be more than zero.');
  const remaining = round2(credit.total_amount - credit.paid_amount);
  if (amount > remaining) throw httpError(400, `The remaining balance is only Rs. ${remaining.toFixed(2)}.`);
  db.exec('BEGIN');
  try {
    db.prepare('INSERT INTO payments (credit_id, amount, payment_date, note, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(credit.id, amount, today(), str(req.body.note), now());
    const newPaid = round2(credit.paid_amount + amount);
    db.prepare('UPDATE credits SET paid_amount = ?, status = ? WHERE id = ?')
      .run(newPaid, creditStatus(credit.total_amount, newPaid), credit.id);
    db.exec('COMMIT');
    res.json({ success: true, credit: withCreditMeta(db.prepare('SELECT * FROM credits WHERE id = ?').get(credit.id)) });
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}));

app.get('/api/credits/:id/payments', wrap((req, res) => {
  const credit = db.prepare('SELECT * FROM credits WHERE id = ?').get(req.params.id);
  if (!credit) throw httpError(404, 'Credit record not found.');
  const payments = db.prepare('SELECT * FROM payments WHERE credit_id = ? ORDER BY id DESC').all(credit.id);
  res.json({ credit: withCreditMeta(credit), payments });
}));

app.delete('/api/credits/:id', wrap((req, res) => {
  const credit = db.prepare('SELECT * FROM credits WHERE id = ?').get(req.params.id);
  if (!credit) throw httpError(404, 'Credit record not found.');
  db.prepare('DELETE FROM credits WHERE id = ?').run(credit.id);
  res.json({ success: true });
}));

/* --------------------------------- Backup --------------------------------- */
app.get('/api/backup', wrap((req, res) => {
  const tables = ['products', 'sales', 'returns', 'day_closures', 'notifications', 'quotations', 'credits', 'payments'];
  const data = {};
  for (const table of tables) data[table] = db.prepare(`SELECT * FROM ${table}`).all();
  const payload = {
    app: 'M.R Computers Shop Management System',
    version: 1,
    exported_at: new Date().toISOString(),
    data,
  };
  const filename = `MR-Computers-Backup-${today()}.json`;
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.send(JSON.stringify(payload, null, 2));
}));

app.get('/favicon.ico', (req, res) => res.redirect(301, '/favicon.svg'));
app.use('/api', (req, res) => res.status(404).json({ error: 'API route not found.' }));
app.use(express.static(path.join(ROOT, 'public')));

module.exports = app;

if (require.main === module) {
  const PORT = Number(process.env.PORT) || 3000;
  app.listen(PORT, '127.0.0.1', () => {
    console.log(`M.R Computers running at http://127.0.0.1:${PORT}`);
  });
}
