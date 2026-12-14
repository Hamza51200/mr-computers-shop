import { api, errorPage, fmtDate, refreshBell, setActiveNav, setHeader, toast } from './core.js';
import { renderDashboard } from './pages/dashboard.js';
import { renderDaily } from './pages/daily.js';
import { renderMonthly } from './pages/monthly.js';
import { renderInventory } from './pages/inventory.js';
import { renderNotifications } from './pages/notifications.js';
import { renderQuotations } from './pages/quotations.js';
import { renderCredits } from './pages/credits.js';

const content = document.getElementById('content');
const sidebar = document.getElementById('sidebar');
const scrim = document.getElementById('sidebar-scrim');

const routeTitles = {
  dashboard: ['Dashboard', 'Business overview'],
  daily: ['Daily Entry', 'Excel-style sales register'],
  monthly: ['Monthly Records', 'Your 12-month sales archive'],
  inventory: ['Product Inventory', 'Products, models & stock'],
  notifications: ['Notifications', 'Saved low-stock alerts'],
  quotations: ['Quotations', 'Create & download customer quotes'],
  credits: ['Customer Credit', 'Udhaar & payment records'],
};

function parseRoute() {
  const raw = location.hash.replace(/^#\/?/, '') || 'dashboard';
  const parts = raw.split('/').filter(Boolean);
  const section = parts[0] || 'dashboard';
  return { section, parts };
}

function closeSidebar() {
  sidebar?.classList.remove('open');
  scrim?.classList.remove('show');
}

function openSidebar() {
  sidebar?.classList.add('open');
  scrim?.classList.add('show');
}

async function route() {
  const { section, parts } = parseRoute();
  const key = routeTitles[section] ? section : 'dashboard';
  if (key !== section) {
    location.hash = '#/dashboard';
    return;
  }
  closeSidebar();
  setActiveNav(key);
  setHeader(...routeTitles[key]);
  document.title = `${routeTitles[key][0]} — M.R Computers`;
  content.innerHTML = '<div class="page-loading"><span class="spinner"></span><p>Loading your shop…</p></div>';
  window.scrollTo({ top: 0, behavior: 'instant' });

  try {
    if (key === 'dashboard') await renderDashboard(content);
    else if (key === 'daily') await renderDaily(content, { date: parts[1] || '' });
    else if (key === 'monthly') await renderMonthly(content, { year: parts[1] || '', month: parts[2] || '' });
    else if (key === 'inventory') await renderInventory(content);
    else if (key === 'notifications') await renderNotifications(content);
    else if (key === 'quotations') await renderQuotations(content);
    else if (key === 'credits') await renderCredits(content);
    refreshBell();
  } catch (error) {
    console.error(error);
    content.innerHTML = errorPage(error.message);
  }
}

async function loadMeta() {
  try {
    const meta = await api('/api/meta');
    const dateNode = document.querySelector('#server-date span');
    if (dateNode) dateNode.textContent = fmtDate(meta.server_date);
    window.SHOP_SERVER_DATE = meta.server_date;
  } catch {
    const dateNode = document.querySelector('#server-date span');
    if (dateNode) dateNode.textContent = fmtDate(new Date().toISOString().slice(0, 10));
  }
  refreshBell();
}

async function downloadBackup() {
  const button = document.getElementById('backup-btn');
  if (button) button.disabled = true;
  try {
    const response = await fetch('/api/backup');
    if (!response.ok) throw new Error('The backup could not be prepared.');
    const blob = await response.blob();
    const disposition = response.headers.get('Content-Disposition') || '';
    const match = disposition.match(/filename="?([^";]+)"?/i);
    const filename = match?.[1] || `MR-Computers-Backup-${new Date().toISOString().slice(0, 10)}.json`;
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    toast('Backup downloaded. Keep it somewhere safe.');
  } catch (error) {
    toast(error.message || 'Backup failed.', 'error');
  } finally {
    if (button) button.disabled = false;
  }
}

document.getElementById('menu-btn')?.addEventListener('click', openSidebar);
document.getElementById('sidebar-close')?.addEventListener('click', closeSidebar);
scrim?.addEventListener('click', closeSidebar);
document.getElementById('notif-btn')?.addEventListener('click', () => { location.hash = '#/notifications'; });
document.getElementById('backup-btn')?.addEventListener('click', downloadBackup);
document.querySelectorAll('.nav-link').forEach((link) => link.addEventListener('click', closeSidebar));
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeSidebar();
});
window.addEventListener('hashchange', route);

loadMeta();
if (!location.hash) location.hash = '#/dashboard';
else route();
