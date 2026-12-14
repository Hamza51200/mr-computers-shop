import { api, escapeHtml, icon, money } from './core.js';

const popover = () => document.getElementById('product-popover');
let activeInput = null;
let activeHandler = null;
let results = [];
let activeIndex = -1;
let requestToken = 0;
let blurTimer = null;

function productLabel(product) {
  return product.model ? `${product.name} — ${product.model}` : product.name;
}

function position(input) {
  const pop = popover();
  if (!pop) return;
  const rect = input.getBoundingClientRect();
  const width = Math.max(330, rect.width);
  const estimatedHeight = Math.min(275, 95 + results.length * 45);
  let left = rect.left;
  if (left + width > window.innerWidth - 10) left = window.innerWidth - width - 10;
  let top = rect.bottom + 4;
  if (top + estimatedHeight > window.innerHeight - 10) {
    top = Math.max(10, rect.top - estimatedHeight - 4);
  }
  pop.style.width = `${width}px`;
  pop.style.left = `${Math.max(8, left)}px`;
  pop.style.top = `${top}px`;
}

export function hideProductPopover() {
  const pop = popover();
  if (!pop) return;
  pop.hidden = true;
  pop.innerHTML = '';
  activeInput = null;
  activeHandler = null;
  results = [];
  activeIndex = -1;
}

function renderPopover(input, text) {
  const pop = popover();
  if (!pop) return;
  if (!results.length) {
    pop.innerHTML = `
      <div class="popover-empty">No inventory item matches “${escapeHtml(text)}”.</div>
      ${text ? `<button class="product-option" data-custom="1" type="button">
        <span class="product-option-thumb">${icon('service')}</span>
        <span class="product-option-info"><strong>Use “${escapeHtml(text)}” as a custom entry</strong><span>Repair service or item not in inventory</span></span>
      </button>` : ''}
      <div class="popover-hint">Add products in Product Inventory to link stock.</div>`;
  } else {
    pop.innerHTML = `
      <div class="product-popover-head">Inventory matches</div>
      ${results.map((product, index) => `
        <button class="product-option ${index === activeIndex ? 'active' : ''}" data-index="${index}" type="button">
          ${product.image ? `<img class="product-option-thumb" src="${product.image}" alt="">` : `<span class="product-option-thumb">${icon('box')}</span>`}
          <span class="product-option-info">
            <strong>${escapeHtml(productLabel(product))}</strong>
            <span>${escapeHtml(product.category || 'Uncategorised')} • Stock: ${product.qty}</span>
          </span>
          <span class="product-option-meta">
            <strong>${money(product.price, false)}</strong>
            <span>Cost ${money(product.cost, false)}</span>
          </span>
        </button>`).join('')}
      <div class="popover-hint">↑ ↓ to move • Enter to select • Type a name for a custom item</div>`;
  }
  pop.hidden = false;
  position(input);

  pop.querySelectorAll('[data-index]').forEach((button) => {
    button.addEventListener('mousedown', (event) => {
      event.preventDefault();
      selectProduct(results[Number(button.dataset.index)], input);
    });
  });
  pop.querySelector('[data-custom]')?.addEventListener('mousedown', (event) => {
    event.preventDefault();
    input.dataset.productId = '';
    input.value = text;
    if (activeHandler) activeHandler(null, { text });
    hideProductPopover();
    input.focus();
  });
}

async function searchProducts(input, query) {
  const token = ++requestToken;
  const pop = popover();
  if (!pop) return;
  activeInput = input;
  pop.innerHTML = '<div class="popover-loading">Searching inventory…</div>';
  pop.hidden = false;
  position(input);
  try {
    const rows = await api(`/api/products?search=${encodeURIComponent(query || '')}`);
    if (token !== requestToken || activeInput !== input) return;
    results = rows;
    activeIndex = -1;
    renderPopover(input, query);
  } catch (error) {
    if (token !== requestToken) return;
    pop.innerHTML = `<div class="popover-empty">${escapeHtml(error.message)}</div>`;
    pop.hidden = false;
  }
}

function selectProduct(product, input) {
  if (!product) return;
  activeIndex = -1;
  input.dataset.productId = String(product.id);
  input.value = productLabel(product);
  const handler = activeHandler;
  hideProductPopover();
  if (handler) handler(product);
  input.focus();
}

const searchDebounced = (input, query) => {
  clearTimeout(input._pickerTimer);
  input._pickerTimer = setTimeout(() => searchProducts(input, query), 160);
};

/**
 * Attach an inventory search dropdown to an input.
 * onSelect(product) is called with the chosen product, or null when custom text is used.
 */
export function attachProductPicker(input, onSelect) {
  if (!input || input.dataset.pickerAttached) return;
  input.dataset.pickerAttached = '1';
  input.autocomplete = 'off';
  input.spellcheck = false;

  input.addEventListener('focus', () => {
    clearTimeout(blurTimer);
    activeInput = input;
    activeHandler = onSelect;
    searchProducts(input, input.value.replace(/\s—\s.*$/, '').trim());
  });

  input.addEventListener('input', () => {
    clearTimeout(blurTimer);
    activeInput = input;
    activeHandler = onSelect;
    input.dataset.productId = '';
    searchDebounced(input, input.value.trim());
  });

  input.addEventListener('keydown', (event) => {
    const pop = popover();
    if (!pop || pop.hidden || activeInput !== input) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      activeIndex = Math.min(results.length - 1, activeIndex + 1);
      renderPopover(input, input.value.trim());
      pop.querySelector('.product-option.active')?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      activeIndex = Math.max(0, activeIndex - 1);
      renderPopover(input, input.value.trim());
      pop.querySelector('.product-option.active')?.scrollIntoView({ block: 'nearest' });
    } else if (event.key === 'Enter' && activeIndex >= 0) {
      event.preventDefault();
      event.stopImmediatePropagation();
      selectProduct(results[activeIndex], input);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      hideProductPopover();
    }
  });

  input.addEventListener('blur', () => {
    blurTimer = setTimeout(() => {
      if (document.activeElement !== input) hideProductPopover();
    }, 130);
  });
}

document.addEventListener('mousedown', (event) => {
  const pop = popover();
  if (!pop || pop.hidden) return;
  if (pop.contains(event.target) || event.target === activeInput) return;
  hideProductPopover();
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') hideProductPopover();
});

window.addEventListener('resize', hideProductPopover);
window.addEventListener('scroll', hideProductPopover, true);

export { productLabel };
