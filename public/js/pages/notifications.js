import {
  $, $$, api, confirmDialog, emptyState, errorPage, escapeHtml, icon, refreshBell, relativeTime, setHeader, toast,
} from '../core.js';

export async function renderNotifications(container) {
  setHeader('Notifications', 'Saved low-stock alerts');
  let data = { notifications: [], unread: 0 };
  let filter = 'all';

  async function load(showSpinner = true) {
    if (showSpinner) container.innerHTML = '<div class="page-loading"><span class="spinner"></span><p>Loading saved notifications…</p></div>';
    try {
      data = await api('/api/notifications');
    } catch (error) {
      container.innerHTML = errorPage(error.message);
      return;
    }
    paint();
  }

  function paint() {
    const all = data.notifications || [];
    const unread = all.filter((n) => !n.is_read);
    const read = all.filter((n) => n.is_read);
    const shown = filter === 'unread' ? unread : filter === 'read' ? read : all;

    container.innerHTML = `
      <div class="page-intro">
        <div>
          <div class="eyebrow">Inventory alerts</div>
          <h2>Notifications</h2>
          <p>Low-stock alerts are saved permanently. They stay here until you acknowledge or delete them — nothing disappears automatically.</p>
        </div>
        <div class="page-actions">
          ${unread.length ? `<button class="btn btn-primary" id="read-all">${icon('check')} Mark all as read</button>` : ''}
          <a class="btn btn-secondary" href="#/inventory">${icon('box')} Open inventory</a>
        </div>
      </div>

      <div class="notif-toolbar">
        <div class="filter-tabs" role="tablist">
          <button type="button" data-filter="all" class="${filter === 'all' ? 'active' : ''}">All <span class="count">${all.length}</span></button>
          <button type="button" data-filter="unread" class="${filter === 'unread' ? 'active' : ''}">Unread <span class="count">${unread.length}</span></button>
          <button type="button" data-filter="read" class="${filter === 'read' ? 'active' : ''}">Acknowledged <span class="count">${read.length}</span></button>
        </div>
        <span class="pill ${unread.length ? 'pill-amber' : 'pill-green'} no-dot">${unread.length ? `${unread.length} waiting for you` : 'All caught up'}</span>
      </div>

      ${shown.length ? `<div class="notif-list">
        ${shown.map((n) => `<article class="notif-item ${n.is_read ? '' : 'unread'}">
          <span class="notif-icon ${n.is_read ? 'read' : ''}">${icon('alert')}</span>
          <div class="notif-body">
            <strong>${escapeHtml(n.product_name)}${n.model ? ` <span class="text-muted">— ${escapeHtml(n.model)}</span>` : ''} ${n.is_read ? '' : '<span class="badge badge-red">Unread</span>'}</strong>
            <p>${escapeHtml(n.message)}</p>
            <span class="notif-time">${icon('clock')} ${escapeHtml(relativeTime(n.created_at))}${n.is_read && n.read_at ? ` • acknowledged ${escapeHtml(relativeTime(n.read_at))}` : ''}</span>
          </div>
          <div class="notif-actions">
            ${n.is_read ? '<span class="badge badge-green">Acknowledged</span>' : `<button class="btn btn-secondary btn-sm" data-read="${n.id}">${icon('check')} Acknowledge</button>`}
            <button class="mini-btn danger" data-delete="${n.id}" title="Delete notification">${icon('trash')}</button>
          </div>
        </article>`).join('')}
      </div>` : `<section class="panel notification-empty">${emptyState(
        filter === 'unread' ? 'check-circle' : 'bell',
        filter === 'unread' ? 'No unread alerts' : filter === 'read' ? 'No acknowledged alerts yet' : 'No notifications yet',
        filter === 'unread' ? 'Every low-stock alert has been acknowledged. New alerts will appear here automatically.' : filter === 'read' ? 'Alerts you acknowledge will be kept here for your records.' : 'When a product reaches 2 units or less, a permanent low-stock alert will appear here.',
        filter === 'all' ? '<a class="btn btn-secondary" href="#/inventory">' + icon('box') + ' Check inventory</a>' : '',
      )}</section>`}

      <div class="daily-note">${icon('lock')} Notifications are never removed automatically. Only you can acknowledge or delete them.</div>
    `;

    $$('[data-filter]').forEach((button) => {
      button.addEventListener('click', () => {
        filter = button.dataset.filter;
        paint();
      });
    });

    $('#read-all')?.addEventListener('click', async () => {
      try {
        await api('/api/notifications/read-all', { method: 'POST' });
        toast('All notifications acknowledged.');
        await refreshBell();
        await load(false);
      } catch (error) {
        toast(error.message, 'error');
      }
    });

    $$('[data-read]').forEach((button) => {
      button.addEventListener('click', async () => {
        button.disabled = true;
        try {
          await api(`/api/notifications/${button.dataset.read}/read`, { method: 'POST' });
          toast('Notification acknowledged.');
          await refreshBell();
          await load(false);
        } catch (error) {
          toast(error.message, 'error');
          button.disabled = false;
        }
      });
    });

    $$('[data-delete]').forEach((button) => {
      button.addEventListener('click', async () => {
        const notification = all.find((n) => String(n.id) === button.dataset.delete);
        if (!notification) return;
        const ok = await confirmDialog({
          title: 'Delete this notification?',
          message: `Delete the saved alert for “${notification.product_name}”?`,
          detail: 'This does not change inventory. It only removes this notification from your alert history.',
          confirmText: 'Delete alert',
          iconName: 'trash',
        });
        if (!ok) return;
        try {
          await api(`/api/notifications/${button.dataset.delete}`, { method: 'DELETE' });
          toast('Notification deleted.');
          await refreshBell();
          await load(false);
        } catch (error) {
          toast(error.message, 'error');
        }
      });
    });
  }

  await load(true);
}
