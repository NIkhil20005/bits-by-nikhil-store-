let storeData = {
  creatorName: 'nikhil suryawanshi',
  creatorTagline: 'Digital PDF Store',
  upiId: 'nikhil@upi',
  qrImageUrl: '',
  autoApprove: false,
  products: [],
};

let activeProduct = null;
let screenshotDataUrl = '';
let lastOrderId = '';

const el = (id) => document.getElementById(id);

function trackEvent(event, product = null) {
  try {
    fetch('/api/track', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        event,
        productId: product?.id || '',
        productTitle: product?.title || '',
      }),
    }).catch(() => {});
  } catch {
    // ignore analytics errors
  }
}

function showToast(message) {
  const toast = el('toast');
  toast.textContent = message;
  toast.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => toast.classList.add('hidden'), 2600);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderCoverContent(product) {
  if (product.coverImageUrl) {
    const fit = escapeHtml(product.coverFit || 'contain');
    const pos = escapeHtml(product.coverPosition || 'center');
    return `<img src="${escapeHtml(product.coverImageUrl)}" alt="${escapeHtml(product.title)}" style="width:100%;height:100%;object-fit:${fit};object-position:${pos};" />`;
  }
  const brand = escapeHtml(product.coverBrandText || product.title);
  const badge = escapeHtml(product.coverBadge || 'PDF');
  return `
    <span class="pdf-chip">${badge}</span>
    <div class="brand-wordmark">${brand}</div>
  `;
}

function showCatalogView() {
  el('catalogView').classList.remove('hidden');
  el('productView').classList.add('hidden');
  el('navCatalogBtn').classList.add('active');
  const url = new URL(window.location.href);
  url.searchParams.delete('product');
  window.history.replaceState({}, '', url.toString());
}

function openProductPage(productId) {
  const product = storeData.products.find((p) => p.id === productId) || storeData.products[0];
  if (!product) return;
  activeProduct = product;

  el('catalogView').classList.add('hidden');
  el('productView').classList.remove('hidden');
  el('navCatalogBtn').classList.remove('active');

  const url = new URL(window.location.href);
  url.searchParams.set('product', product.id);
  window.history.replaceState({}, '', url.toString());
  trackEvent('product_view', product);

  const cur = product.currency || '₹';
  const coverBox = el('productCover');
  coverBox.style.height = `${Number(product.coverHeight || 260)}px`;
  coverBox.innerHTML = renderCoverContent(product);
  el('productTitle').textContent = product.title;
  el('productPagesBadge').textContent = product.pagesCount || 'Digital PDF';
  const desc = (product.description || product.shortSummary || '').trim();
  const aboutLabel = document.querySelector('.about-label');
  if (desc) {
    el('productDescription').textContent = desc;
    el('productDescription').classList.remove('hidden');
    if (aboutLabel) aboutLabel.classList.remove('hidden');
  } else {
    el('productDescription').textContent = '';
    el('productDescription').classList.add('hidden');
    if (aboutLabel) aboutLabel.classList.add('hidden');
  }

  const isFree = Boolean(product.isFree) || Number(product.price) <= 0;
  const hasDiscount = Number(product.originalPrice) > Number(product.price);
  const priceLabel = isFree ? 'FREE' : `${cur}${product.price}`;
  el('subOriginal').textContent = hasDiscount ? `${cur}${product.originalPrice}` : '';
  el('subPrice').textContent = priceLabel;
  el('totalPrice').textContent = priceLabel;
  el('amountOriginal').textContent = hasDiscount ? `${cur}${product.originalPrice}` : '';
  el('amountFinal').textContent = priceLabel;

  const saveBadge = el('saveBadge');
  const checkoutUrgency = el('checkoutUrgency');
  if (!isFree && hasDiscount && Number(product.originalPrice) > 0) {
    const pct = Math.round(((Number(product.originalPrice) - Number(product.price)) / Number(product.originalPrice)) * 100);
    saveBadge.textContent = `SAVE ${pct}%`;
    saveBadge.classList.remove('hidden');
  } else {
    saveBadge.classList.add('hidden');
  }
  if (checkoutUrgency) {
    checkoutUrgency.classList.toggle('hidden', isFree);
  }

  el('getItNowBtn').innerHTML = isFree
    ? '<span>Download Free PDF</span><span>⬇</span>'
    : '<span>Get it now</span><span>→</span>';
  el('checkoutError').classList.add('hidden');

  // Render FAQs
  const faqList = el('faqList');
  faqList.innerHTML = '';
  (product.faqs || []).forEach((item, idx) => {
    const wrapper = document.createElement('div');
    wrapper.className = 'faq-item';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'faq-trigger';
    btn.textContent = item.q;
    const ans = document.createElement('div');
    ans.className = 'faq-answer hidden';
    ans.textContent = item.a;
    btn.addEventListener('click', () => ans.classList.toggle('hidden'));
    if (idx === 0) ans.classList.remove('hidden');
    wrapper.appendChild(btn);
    wrapper.appendChild(ans);
    faqList.appendChild(wrapper);
  });
}

function renderCatalog() {
  const grid = el('catalogGrid');
  grid.innerHTML = '';
  storeData.products.forEach((product) => {
    const cur = product.currency || '₹';
    const isFree = Boolean(product.isFree) || Number(product.price) <= 0;
    const hasDiscount = Number(product.originalPrice) > Number(product.price);
    const pct =
      !isFree && hasDiscount && Number(product.originalPrice) > 0
        ? Math.round(((Number(product.originalPrice) - Number(product.price)) / Number(product.originalPrice)) * 100)
        : 0;
    const card = document.createElement('div');
    card.className = 'catalog-card';
    card.innerHTML = `
      <div>
        <div class="catalog-thumb">${renderCoverContent(product)}</div>
        <h2 class="catalog-title">${escapeHtml(product.title)}</h2>
        <p class="catalog-summary">${escapeHtml(product.shortSummary || product.description)}</p>
      </div>
      <div class="catalog-footer">
        <div class="price-inline">
          ${hasDiscount ? `<span class="price-strike">${cur}${product.originalPrice}</span>` : ''}
          <span class="price-now" style="${isFree ? 'color:#065f46;' : ''}">${isFree ? 'FREE' : `${cur}${product.price}`}</span>
          ${pct > 0 ? `<span class="save-pill">${pct}% OFF</span>` : ''}
        </div>
        <button type="button" class="open-btn">${isFree ? 'Download Free →' : 'Open Page →'}</button>
      </div>
    `;
    card.addEventListener('click', () => openProductPage(product.id));
    grid.appendChild(card);
  });
}

function renderQrCode() {
  const box = el('qrDisplayBox');
  const upiId = (storeData.upiId || '').trim();
  const copyUpiBtn = el('copyUpiBtn');

  if (upiId) {
    el('upiIdText').textContent = upiId;
    copyUpiBtn.classList.remove('hidden');
  } else {
    el('upiIdText').textContent = '';
    copyUpiBtn.classList.add('hidden');
  }

  if (storeData.qrImageUrl) {
    box.innerHTML = `<img src="${escapeHtml(storeData.qrImageUrl)}" alt="Seller Payment QR Code" />`;
    return;
  }

  const effectiveUpi = upiId || 'seller@upi';
  // Fallback: dynamic scannable UPI QR image with inline SVG fallback if offline
  const upiUri = `upi://pay?pa=${encodeURIComponent(effectiveUpi)}&pn=${encodeURIComponent(
    storeData.creatorName || 'Seller'
  )}&am=${encodeURIComponent(activeProduct.price)}&cu=INR&tn=${encodeURIComponent(activeProduct.title)}`;
  const qrApiUrl = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&data=${encodeURIComponent(upiUri)}`;

  box.innerHTML = `
    <img
      src="${qrApiUrl}"
      alt="UPI Payment QR"
      onerror="this.outerHTML='<div style=\\'font-size:12px;color:#4b5563;padding:12px;\\'><strong>UPI ID:</strong><br/>${escapeHtml(
        effectiveUpi
      )}<br/><br/><span style=\\'font-size:11px;color:#6b7280;\\'>Upload your custom QR in Seller Admin</span></div>'"
    />
  `;
}

async function openPaymentModal() {
  const name = el('buyerName').value.trim();
  const email = el('buyerEmail').value.trim();
  const errEl = el('checkoutError');

  if (!name || name.length < 2) {
    errEl.textContent = 'Please enter your full name.';
    errEl.classList.remove('hidden');
    el('buyerName').focus();
    return;
  }
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errEl.textContent = 'Please enter a valid email address.';
    errEl.classList.remove('hidden');
    el('buyerEmail').focus();
    return;
  }
  errEl.classList.add('hidden');

  const isFree = Boolean(activeProduct.isFree) || Number(activeProduct.price) <= 0;
  if (isFree) {
    const btn = el('getItNowBtn');
    btn.disabled = true;
    btn.style.opacity = '0.7';
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productId: activeProduct.id,
          name,
          email,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Could not start free download');

      lastOrderId = data.order.id;
      trackEvent('free_download', activeProduct);
      el('paymentModalTitle').textContent = 'Your Free PDF is Ready';
      renderOrderStatusView(data.order, data.downloadUrl);
      el('paymentModal').classList.remove('hidden');
      if (data.downloadUrl) {
        const a = document.createElement('a');
        a.href = data.downloadUrl;
        a.download = '';
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
    } catch (err) {
      errEl.textContent = err.message;
      errEl.classList.remove('hidden');
    } finally {
      btn.disabled = false;
      btn.style.opacity = '1';
    }
    return;
  }

  el('paymentModalTitle').textContent = 'Scan QR & Submit Payment';
  trackEvent('qr_open', activeProduct);
  const cur = activeProduct.currency || '₹';
  el('modalPayAmount').textContent = `${cur}${activeProduct.price}`;
  el('modalProductName').textContent = `Pay for ${activeProduct.title}`;
  renderQrCode();

  // Reset modal state
  screenshotDataUrl = '';
  el('screenshotFile').value = '';
  el('utrInput').value = '';
  el('screenshotPreview').classList.add('hidden');
  el('uploadPrompt').classList.remove('hidden');
  el('modalError').classList.add('hidden');
  el('paymentStepForm').classList.remove('hidden');
  el('paymentStepSuccess').classList.add('hidden');
  el('paymentModal').classList.remove('hidden');
}

function handleScreenshotFile(file) {
  if (!file) return;
  if (!file.type.startsWith('image/')) {
    el('modalError').textContent = 'Please select an image file (PNG, JPG, or WEBP).';
    el('modalError').classList.remove('hidden');
    return;
  }
  if (file.size > 2 * 1024 * 1024) {
    el('modalError').textContent = 'Screenshot must be smaller than 2MB.';
    el('modalError').classList.remove('hidden');
    return;
  }

  const reader = new FileReader();
  reader.onload = (e) => {
    screenshotDataUrl = e.target.result;
    el('screenshotPreview').src = screenshotDataUrl;
    el('screenshotPreview').classList.remove('hidden');
    el('uploadPrompt').classList.add('hidden');
    el('modalError').classList.add('hidden');
  };
  reader.readAsDataURL(file);
}

async function submitPaymentProof() {
  const errEl = el('modalError');
  if (!screenshotDataUrl) {
    errEl.textContent = 'Please upload your payment screenshot before submitting.';
    errEl.classList.remove('hidden');
    return;
  }

  const btn = el('submitPaymentBtn');
  btn.disabled = true;
  btn.style.opacity = '0.7';
  errEl.classList.add('hidden');

  try {
    const res = await fetch('/api/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productId: activeProduct.id,
        name: el('buyerName').value.trim(),
        email: el('buyerEmail').value.trim(),
        utr: el('utrInput').value.trim(),
        screenshotDataUrl,
      }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Submission failed');

    lastOrderId = data.order.id;
    renderOrderStatusView(data.order, data.downloadUrl);
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  } finally {
    btn.disabled = false;
    btn.style.opacity = '1';
  }
}

function renderOrderStatusView(order, downloadUrl) {
  el('paymentStepForm').classList.add('hidden');
  el('paymentStepSuccess').classList.remove('hidden');
  el('createdOrderId').textContent = order.id;

  const badge = el('createdOrderStatus');
  const dlBtn = el('instantDownloadBtn');
  const refreshBtn = el('refreshOrderStatusBtn');
  badge.className = 'status-badge';

  if (order.isFree) {
    refreshBtn.classList.add('hidden');
  } else {
    refreshBtn.classList.remove('hidden');
  }

  if (order.status === 'approved') {
    badge.classList.add('status-approved');
    badge.textContent = 'Approved — Ready to Download';
    el('successIcon').textContent = '🎉';
    el('successHeading').textContent = 'Payment Verified!';
    el('successMessage').textContent = 'Your digital PDF is unlocked and ready to download.';
    dlBtn.href = downloadUrl || `/api/download/${order.id}`;
    dlBtn.classList.remove('hidden');
  } else if (order.status === 'rejected') {
    badge.classList.add('status-rejected');
    badge.textContent = 'Payment Rejected';
    el('successIcon').textContent = '⚠️';
    el('successHeading').textContent = 'Verification Issue';
    el('successMessage').textContent = 'The seller could not verify this screenshot. Please contact the seller or submit a clear screenshot.';
    dlBtn.classList.add('hidden');
  } else {
    badge.classList.add('status-pending');
    badge.textContent = 'Pending Verification';
    el('successIcon').textContent = '⏳';
    el('successHeading').textContent = 'Payment Screenshot Submitted!';
    el('successMessage').textContent =
      'Save your Order ID. Once the seller verifies your screenshot, click "Check Approval Status" or open "My Downloads" to download your PDF.';
    dlBtn.classList.add('hidden');
  }
}

async function refreshLastOrderStatus() {
  if (!lastOrderId) return;
  const res = await fetch(`/api/orders/lookup?query=${encodeURIComponent(lastOrderId)}`);
  const data = await res.json();
  if (data.orders && data.orders[0]) {
    renderOrderStatusView(data.orders[0], data.orders[0].downloadUrl);
    showToast(`Order status: ${data.orders[0].status.toUpperCase()}`);
  }
}

async function searchOrders() {
  const q = el('lookupInput').value.trim();
  const container = el('lookupResults');
  if (!q) {
    container.innerHTML = '<div class="error-text">Enter an Order ID or Email address.</div>';
    return;
  }
  container.innerHTML = '<div style="font-size:13px;color:#6b7280;">Searching...</div>';
  const res = await fetch(`/api/orders/lookup?query=${encodeURIComponent(q)}`);
  const data = await res.json();
  if (!res.ok) {
    container.innerHTML = `<div class="error-text">${escapeHtml(data.error)}</div>`;
    return;
  }
  if (!data.orders.length) {
    container.innerHTML = '<div style="font-size:13px;color:#6b7280;">No matching orders found.</div>';
    return;
  }

  container.innerHTML = data.orders
    .map((o) => {
      const cls =
        o.status === 'approved'
          ? 'status-approved'
          : o.status === 'rejected'
          ? 'status-rejected'
          : 'status-pending';
      return `
        <div style="border:1px solid #e5e7eb;border-radius:10px;padding:12px;margin-bottom:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px;">
            <strong style="font-size:14px;">${escapeHtml(o.id)}</strong>
            <span class="status-badge ${cls}">${escapeHtml(o.status)}</span>
          </div>
          <div style="font-size:13px;color:#374151;margin-bottom:8px;">${escapeHtml(o.productTitle)} (${escapeHtml(
            o.currency
          )}${o.amount})</div>
          ${
            o.downloadUrl
              ? `<a href="${escapeHtml(
                  o.downloadUrl
                )}" class="open-btn" style="display:inline-block;text-decoration:none;">Download PDF ⬇</a>`
              : `<span style="font-size:12px;color:#6b7280;">PDF unlocks once seller approves payment.</span>`
          }
        </div>
      `;
    })
    .join('');
}

async function init() {
  const res = await fetch('/api/store');
  storeData = await res.json();
  trackEvent('page_view');

  const name = storeData.creatorName || 'Creator';
  el('creatorName').textContent = name;
  el('creatorAvatar').textContent = name.charAt(0).toUpperCase();
  el('storeHeading').textContent = `${name} — ${storeData.creatorTagline || 'Digital PDF Store'}`;

  renderCatalog();

  const params = new URLSearchParams(window.location.search);
  const requestedProduct = params.get('product');
  const viewMode = params.get('view');

  if (viewMode === 'catalog') {
    showCatalogView();
  } else if (requestedProduct) {
    openProductPage(requestedProduct);
  } else if (storeData.products.length > 0) {
    // Open the primary product page directly (matches SuperProfile preview)
    openProductPage(storeData.products[0].id);
  } else {
    showCatalogView();
  }
}

// Event bindings
el('brandHomeBtn').addEventListener('click', showCatalogView);
el('navCatalogBtn').addEventListener('click', showCatalogView);
el('backToCatalogBtn').addEventListener('click', showCatalogView);

el('getItNowBtn').addEventListener('click', openPaymentModal);
el('closePaymentModal').addEventListener('click', () => el('paymentModal').classList.add('hidden'));

el('copyLinkBtn').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(window.location.href);
    showToast('Product link copied!');
  } catch {
    showToast('Copy URL from your browser address bar.');
  }
});

el('copyUpiBtn').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(storeData.upiId || '');
    showToast('UPI ID copied!');
  } catch {
    showToast(`UPI ID: ${storeData.upiId}`);
  }
});

const dropzone = el('screenshotDropzone');
const fileInput = el('screenshotFile');
dropzone.addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', (e) => handleScreenshotFile(e.target.files[0]));
dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzone.classList.add('dragover');
});
dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.classList.remove('dragover');
  handleScreenshotFile(e.dataTransfer.files[0]);
});

el('submitPaymentBtn').addEventListener('click', submitPaymentProof);
el('refreshOrderStatusBtn').addEventListener('click', refreshLastOrderStatus);

el('navLookupBtn').addEventListener('click', () => {
  el('lookupModal').classList.remove('hidden');
  el('lookupInput').focus();
});
el('closeLookupModal').addEventListener('click', () => el('lookupModal').classList.add('hidden'));
el('lookupSearchBtn').addEventListener('click', searchOrders);
el('lookupInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') searchOrders();
});

function startRollingSaleTimer() {
  const EIGHT_HOURS_MS = 8 * 60 * 60 * 1000;
  const STORAGE_KEY = 'sale_cycle_end_ms';

  function getOrResetEndTime() {
    let end = Number(localStorage.getItem(STORAGE_KEY) || 0);
    const now = Date.now();
    if (!end || end <= now || end - now > EIGHT_HOURS_MS) {
      end = now + EIGHT_HOURS_MS;
      localStorage.setItem(STORAGE_KEY, String(end));
    }
    return end;
  }

  function tick() {
    const now = Date.now();
    let end = getOrResetEndTime();
    let remaining = end - now;
    if (remaining <= 0) {
      end = now + EIGHT_HOURS_MS;
      localStorage.setItem(STORAGE_KEY, String(end));
      remaining = EIGHT_HOURS_MS;
    }

    const totalSec = Math.min(8 * 3600, Math.max(0, Math.ceil(remaining / 1000)));
    const hrs = String(Math.floor(totalSec / 3600)).padStart(2, '0');
    const mins = String(Math.floor((totalSec % 3600) / 60)).padStart(2, '0');
    const secs = String(totalSec % 60).padStart(2, '0');
    const formatted = `${hrs}:${mins}:${secs}`;

    const globalEl = el('globalSaleTimer');
    const checkoutEl = el('checkoutSaleTimer');
    if (globalEl) globalEl.textContent = formatted;
    if (checkoutEl) checkoutEl.textContent = formatted;
  }

  tick();
  setInterval(tick, 1000);

  // Subtle live viewer count update
  const viewerEl = el('liveViewersBadge');
  if (viewerEl) {
    let count = 12 + Math.floor(Math.random() * 8);
    viewerEl.textContent = `🔥 ${count} people viewing now`;
    setInterval(() => {
      const delta = Math.random() > 0.5 ? 1 : -1;
      count = Math.min(24, Math.max(9, count + delta));
      viewerEl.textContent = `🔥 ${count} people viewing now`;
    }, 12000);
  }
}

startRollingSaleTimer();
init();
