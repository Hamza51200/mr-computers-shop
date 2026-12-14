import {
  $, $$, api, confirmDialog, emptyState, errorPage, escapeAttr, escapeHtml, fileToImage, icon, money,
  openModal, refreshBell, setHeader, toast,
} from '../core.js';

function productImage(product, size = '') {
  if (product.image) return `<img class="product-thumb ${size}" src="${product.image}" alt="${escapeAttr(product.name)}">`;
  return `<span class="product-thumb-fallback ${size}">${icon(product.category?.toLowerCase().includes('keyboard') ? 'keyboard' : product.category?.toLowerCase().includes('mouse') ? 'mouse' : 'monitor')}</span>`;
}

function stockMarkup(qty) {
  if (Number(qty) <= 0) return '<span class="stock out">Out of stock</span>';
  if (Number(qty) <= 2) return `<span class="stock low">${qty} left · Low</span>`;
  return `<span class="stock">${qty} in stock</span>`;
}

function imagePreviewMarkup(image) {
  return image ? `<img src="${image}" alt="Product preview">` : icon('image');
}

export async function renderInventory(container) {
  setHeader('Product Inventory', 'Products, models & stock');
  let products = [];

  async function load(showSpinner = true) {
    if (showSpinner) container.innerHTML = '<div class="page-loading"><span class="spinner"></span><p>Loading your inventory…</p></div>';
    try {
      products = await api('/api/products');
    } catch (error) {
      container.innerHTML = errorPage(error.message);
      return;
    }
    paint();
  }

  function paint() {
    const totalUnits = products.reduce((sum, product) => sum + Number(product.qty), 0);
    const lowStock = products.filter((p) => Number(p.qty) <= 2).length;
    const categories = new Set(products.map((p) => p.category).filter(Boolean)).size;

    container.innerHTML = `
      <div class="page-intro">
        <div>
          <div class="eyebrow">Inventory control</div>
          <h2>Product inventory & quantity</h2>
          <p>Manage every model, cost, selling price and stock level. Sales reduce stock automatically; returns restore it.</p>
        </div>
        <div class="page-actions">
          <button class="btn btn-primary" id="add-product">${icon('plus')} Add product</button>
        </div>
      </div>

      <div class="inventory-toolbar">
        <div class="inventory-summary">
          <span class="summary-chip"><span class="dot"></span><strong>${products.length}</strong> product models</span>
          <span class="summary-chip"><span class="dot green"></span><strong>${totalUnits}</strong> total units</span>
          <span class="summary-chip"><span class="dot red"></span><strong>${lowStock}</strong> low stock</span>
          <span class="summary-chip">${icon('layers')}<strong>${categories}</strong> categories</span>
        </div>
        <div class="toolbar-group">
          <div class="search-box">
            ${icon('search')}
            <input type="search" id="product-search" placeholder="Search name, model or category…" autocomplete="off">
            <button class="search-clear" type="button" aria-label="Clear search">${icon('x')}</button>
          </div>
        </div>
      </div>

      ${products.length ? `<section class="panel">
        <div class="table-wrap">
          <table class="inventory-table">
            <thead><tr><th>Product & model</th><th>Category</th><th>Purchase cost</th><th>Selling price</th><th>Available</th><th>Updated</th><th style="text-align:right">Actions</th></tr></thead>
            <tbody id="product-body">
              ${products.map((product) => `<tr data-product-row data-search="${escapeAttr(`${product.name} ${product.model} ${product.category} ${product.description}`.toLowerCase())}">
                <td><div class="product-info">${productImage(product)}<div class="product-info-text"><strong>${escapeHtml(product.name)}</strong><span>${product.model ? escapeHtml(product.model) : 'No model specified'}${product.description ? ` • ${escapeHtml(product.description.slice(0, 52))}${product.description.length > 52 ? '…' : ''}` : ''}</span></div></div></td>
                <td>${product.category ? `<span class="cat-pill">${escapeHtml(product.category)}</span>` : '<span class="text-muted">—</span>'}</td>
                <td class="nowrap">${money(product.cost)}</td>
                <td><div class="price-main">${money(product.price)}</div><div class="price-sub">${product.price > product.cost ? `${money(product.price - product.cost)} margin` : 'No margin'}</div></td>
                <td>${stockMarkup(product.qty)}</td>
                <td class="muted nowrap">${escapeHtml(product.updated_at ? String(product.updated_at).slice(0, 10) : '—')}</td>
                <td class="actions"><div class="row-actions">
                  <button class="mini-btn" data-edit="${product.id}" title="Edit product">${icon('edit')}</button>
                  <button class="mini-btn danger" data-delete="${product.id}" title="Delete product">${icon('trash')}</button>
                </div></td>
              </tr>`).join('')}
              <tr id="no-product-match" hidden><td colspan="7">${emptyState('search', 'No matching products', 'Try another name, model or category.', '', true)}</td></tr>
            </tbody>
          </table>
        </div>
        <div class="table-footer">
          <span>Showing <strong id="product-count">${products.length}</strong> of ${products.length} models</span>
          <span>Stock updates automatically from Daily Entry and returns.</span>
        </div>
      </section>` : `<section class="panel"><div class="inventory-empty">${emptyState('box', 'Your inventory is empty', 'Add your first product with its image, model, purchase cost, selling price and stock quantity.', `<button class="btn btn-primary" id="empty-add">${icon('plus')} Add first product</button>`)}</div></section>`}

      <div class="daily-note">${icon('info')} Each model is a separate product. This lets you keep separate images and costs for different mice, keyboards or monitors.</div>
    `;

    $('#add-product')?.addEventListener('click', () => openProductForm());
    $('#empty-add')?.addEventListener('click', () => openProductForm());
    $$('[data-edit]').forEach((button) => {
      button.addEventListener('click', () => {
        const product = products.find((item) => String(item.id) === button.dataset.edit);
        if (product) openProductForm(product);
      });
    });
    $$('[data-delete]').forEach((button) => {
      button.addEventListener('click', () => deleteProduct(button.dataset.delete));
    });

    const search = $('#product-search');
    search?.addEventListener('input', () => {
      const q = search.value.trim().toLowerCase();
      search.closest('.search-box')?.classList.toggle('has-value', !!q);
      let visible = 0;
      $$('[data-product-row]').forEach((row) => {
        const show = !q || row.dataset.search.includes(q);
        row.hidden = !show;
        if (show) visible += 1;
      });
      const empty = $('#no-product-match');
      if (empty) empty.hidden = visible !== 0;
      const count = $('#product-count');
      if (count) count.textContent = visible;
    });
    $('.search-clear')?.addEventListener('click', () => {
      if (!search) return;
      search.value = '';
      search.dispatchEvent(new Event('input'));
      search.focus();
    });
  }

  function openProductForm(product = null) {
    const editing = !!product;
    let image = product?.image || '';
    let cameraStream = null;
    let saving = false;

    const content = `
      <form id="product-form">
        <div class="uploader">
          <div class="upload-preview" id="image-preview">${imagePreviewMarkup(image)}</div>
          <div class="upload-actions">
            <div class="upload-btns">
              <button type="button" class="btn btn-secondary btn-sm" id="pick-image">${icon('upload')} Upload image</button>
              <button type="button" class="btn btn-secondary btn-sm" id="open-camera">${icon('camera')} Use camera</button>
              <button type="button" class="btn btn-ghost btn-sm" id="clear-image" ${image ? '' : 'hidden'}>Remove</button>
            </div>
            <small>JPG, PNG or WEBP. Images are saved into your local database and compressed automatically.</small>
            <input type="file" id="image-file" accept="image/*" hidden>
          </div>
        </div>
        <div class="camera-panel" id="camera-panel" hidden>
          <video id="camera-video" autoplay playsinline muted></video>
          <p class="camera-error" id="camera-error" hidden></p>
          <div class="camera-controls">
            <button type="button" class="btn btn-primary btn-sm" id="capture-photo">${icon('camera')} Capture photo</button>
            <button type="button" class="btn btn-secondary btn-sm" id="cancel-camera">Cancel camera</button>
          </div>
        </div>

        <div class="form-section" style="margin-top:17px">
          <div class="form-section-title">Product details</div>
          <div class="form-grid">
            <label class="field"><span>Product name <b class="req">*</b></span><input name="name" value="${escapeAttr(product?.name || '')}" placeholder="e.g. Wireless Mouse" required maxlength="120"></label>
            <label class="field"><span>Category</span><input name="category" value="${escapeAttr(product?.category || '')}" placeholder="Mouse, Keyboard, Monitor…" list="category-list" maxlength="80">
              <datalist id="category-list">${[...new Set(products.map((p) => p.category).filter(Boolean))].map((c) => `<option value="${escapeAttr(c)}">`).join('')}</datalist>
            </label>
            <label class="field"><span>Model / variant</span><input name="model" value="${escapeAttr(product?.model || '')}" placeholder="e.g. Logitech M170" maxlength="120"></label>
            <label class="field"><span>Available quantity <b class="req">*</b></span><input type="number" name="qty" min="0" step="1" value="${product?.qty ?? 0}" required></label>
            <label class="field"><span>Purchase cost</span><div class="input-money"><input type="number" name="cost" min="0" step="0.01" value="${product?.cost ?? 0}" required></div></label>
            <label class="field"><span>Selling price</span><div class="input-money"><input type="number" name="price" min="0" step="0.01" value="${product?.price ?? 0}" required></div></label>
            <label class="field full"><span>Description</span><textarea name="description" rows="2" placeholder="Colour, warranty, condition, specifications…" maxlength="800">${escapeHtml(product?.description || '')}</textarea></label>
          </div>
        </div>
      </form>`;

    const close = openModal({
      title: editing ? 'Edit product' : 'Add a new product',
      subtitle: editing ? 'Update details, price, image or stock.' : 'Add one model at a time. Add the same product again for another model.',
      size: 'modal-lg',
      content,
      footer: `
        <button class="btn btn-secondary" type="button" data-cancel>Cancel</button>
        <button class="btn btn-primary" type="submit" form="product-form">${icon('save')} ${editing ? 'Save changes' : 'Add product'}</button>`,
      onMount(root, closeModal) {
        const form = root.querySelector('#product-form');
        const preview = root.querySelector('#image-preview');
        const pick = root.querySelector('#pick-image');
        const file = root.querySelector('#image-file');
        const clear = root.querySelector('#clear-image');
        const cameraBtn = root.querySelector('#open-camera');
        const cameraPanel = root.querySelector('#camera-panel');
        const video = root.querySelector('#camera-video');
        const cameraError = root.querySelector('#camera-error');

        function updatePreview() {
          preview.innerHTML = imagePreviewMarkup(image);
          clear.hidden = !image;
        }
        function stopCamera() {
          if (cameraStream) {
            cameraStream.getTracks().forEach((track) => track.stop());
            cameraStream = null;
          }
          if (video) video.srcObject = null;
          cameraPanel.hidden = true;
          cameraBtn.disabled = false;
        }

        pick.addEventListener('click', () => file.click());
        file.addEventListener('change', async () => {
          const selected = file.files?.[0];
          if (!selected) return;
          pick.disabled = true;
          try {
            image = await fileToImage(selected);
            updatePreview();
            toast('Image ready to save.');
          } catch (error) {
            toast(error.message, 'error');
          } finally {
            pick.disabled = false;
            file.value = '';
          }
        });
        clear.addEventListener('click', () => {
          image = '';
          updatePreview();
        });

        cameraBtn.addEventListener('click', async () => {
          if (!navigator.mediaDevices?.getUserMedia) {
            toast('This browser cannot open a camera. Use image upload instead.', 'error');
            return;
          }
          cameraError.hidden = true;
          cameraBtn.disabled = true;
          try {
            cameraStream = await navigator.mediaDevices.getUserMedia({
              video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 960 } },
              audio: false,
            });
            video.srcObject = cameraStream;
            await video.play();
            cameraPanel.hidden = false;
          } catch (error) {
            cameraBtn.disabled = false;
            cameraPanel.hidden = false;
            cameraError.textContent = 'Camera access was blocked. Allow camera permission or upload an image instead.';
            cameraError.hidden = false;
            toast('Could not open the camera.', 'error');
          }
        });

        root.querySelector('#capture-photo').addEventListener('click', () => {
          if (!video.videoWidth) {
            toast('The camera is not ready yet.', 'error');
            return;
          }
          const maxSize = 900;
          const scale = Math.min(1, maxSize / Math.max(video.videoWidth, video.videoHeight));
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(video.videoWidth * scale);
          canvas.height = Math.round(video.videoHeight * scale);
          const ctx = canvas.getContext('2d');
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          image = canvas.toDataURL('image/jpeg', 0.84);
          updatePreview();
          stopCamera();
          toast('Photo captured.');
        });
        root.querySelector('#cancel-camera').addEventListener('click', stopCamera);
        root.querySelector('[data-cancel]').addEventListener('click', () => closeModal());

        form.addEventListener('submit', async (event) => {
          event.preventDefault();
          if (saving) return;
          if (!form.reportValidity()) return;
          const fd = new FormData(form);
          const payload = {
            name: String(fd.get('name') || '').trim(),
            category: String(fd.get('category') || '').trim(),
            model: String(fd.get('model') || '').trim(),
            qty: Math.max(0, Math.floor(Number(fd.get('qty')) || 0)),
            cost: Math.max(0, Number(fd.get('cost')) || 0),
            price: Math.max(0, Number(fd.get('price')) || 0),
            description: String(fd.get('description') || '').trim(),
            image,
          };
          const submit = root.querySelector('[type="submit"]');
          saving = true;
          submit.disabled = true;
          try {
            await api(editing ? `/api/products/${product.id}` : '/api/products', {
              method: editing ? 'PUT' : 'POST',
              body: payload,
            });
            closeModal();
            toast(editing ? 'Product updated.' : 'Product added to inventory.');
            await refreshBell();
            await load(false);
          } catch (error) {
            toast(error.message, 'error');
            submit.disabled = false;
            saving = false;
          }
        });
      },
      onClose() {
        if (cameraStream) {
          cameraStream.getTracks().forEach((track) => track.stop());
          cameraStream = null;
        }
      },
    });
    return close;
  }

  async function deleteProduct(id) {
    const product = products.find((p) => String(p.id) === String(id));
    if (!product) return;
    const ok = await confirmDialog({
      title: 'Delete this product?',
      message: `Remove “${product.name}${product.model ? ` (${product.model})` : ''}” from inventory?`,
      detail: 'Past sales and returns stay in your records. This inventory model and its image will be removed permanently.',
      confirmText: 'Delete product',
      iconName: 'trash',
    });
    if (!ok) return;
    try {
      await api(`/api/products/${id}`, { method: 'DELETE' });
      toast('Product deleted from inventory.');
      await load(false);
    } catch (error) {
      toast(error.message, 'error');
    }
  }

  await load(true);
}
