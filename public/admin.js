let adminPin = sessionStorage.getItem('adminPin') || '';
let qrDataUrl = '';
let clearQrFlag = false;
let adminProducts = [];
let currentCoverPreviewUrl = '';

const el = (id) => document.getElementById(id);

function showToast(msg) {
  const t = el('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(showToast._timer);
  showToast._timer = setTimeout(() => t.classList.add('hidden'), 2600);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => resolve(e.target.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

async function apiFetch(url, options = {}) {
  const headers = {
    'Content-Type': 'application/json',
    'x-admin-pin': adminPin,
    ...(options.headers || {}),
  };
  const res = await fetch(url, { ...options, headers });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}

async function loadDashboard() {
  const data = await apiFetch('/api/admin/data');
  el('pinGate').classList.add('hidden');
  el('adminDashboard').classList.remove('hidden');

  // Populate settings
  const cfg = data.config || {};
  el('setCreatorName').value = cfg.creatorName || '';
  el('setTagline').value = cfg.creatorTagline || '';
  el('setUpiId').value = cfg.upiId || '';
  el('setAutoApprove').checked = Boolean(cfg.autoApprove);
  el('setNewPin').value = '';
  qrDataUrl = '';
  clearQrFlag = false;

  if (cfg.qrImageUrl) {
    el('qrAdminPreview').src = cfg.qrImageUrl;
    el('qrAdminPreview').classList.remove('hidden');
    el('qrUploadText').textContent = 'Click to replace uploaded QR image';
  } else {
    el('qrAdminPreview').classList.add('hidden');
    el('qrUploadText').textContent = 'Click to upload GPay / PhonePe / Paytm QR image';
  }

  renderAnalytics(data.analytics || {}, data.orders || []);
  renderOrders(data.orders || []);
  adminProducts = data.products || [];
  renderProducts(adminProducts);
}

function renderAnalytics(analytics, orders) {
  const summaryEl = el('analyticsSummary');
  const breakdownEl = el('analyticsBreakdown');
  if (!summaryEl || !breakdownEl) return;

  const pageViews = analytics.pageViews || 0;
  const productViews = analytics.productViews || 0;
  const qrOpens = analytics.qrOpens || 0;
  const totalOrders = orders.length;
  const approvedOrders = orders.filter((o) => o.status === 'approved');
  const revenue = approvedOrders.reduce((sum, o) => sum + Number(o.amount || 0), 0);
  const convRate = productViews > 0 ? ((totalOrders / productViews) * 100).toFixed(1) : '0.0';

  const cardStyle =
    'background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;padding:14px;';
  summaryEl.innerHTML = `
    <div style="${cardStyle}">
      <div style="font-size:12px;color:#6b7280;">Total Page Views</div>
      <div style="font-size:24px;font-weight:800;color:#111827;">${pageViews}</div>
    </div>
    <div style="${cardStyle}">
      <div style="font-size:12px;color:#6b7280;">Product Views</div>
      <div style="font-size:24px;font-weight:800;color:#111827;">${productViews}</div>
    </div>
    <div style="${cardStyle}">
      <div style="font-size:12px;color:#6b7280;">QR / Checkout Opens</div>
      <div style="font-size:24px;font-weight:800;color:#111827;">${qrOpens}</div>
    </div>
    <div style="${cardStyle}">
      <div style="font-size:12px;color:#6b7280;">Orders (${convRate}% conv.)</div>
      <div style="font-size:24px;font-weight:800;color:#065f46;">${totalOrders} <span style="font-size:14px;font-weight:600;">(₹${revenue})</span></div>
    </div>
  `;

  const prodEntries = Object.entries(analytics.byProduct || {});
  const prodHtml = prodEntries.length
    ? prodEntries
        .map(
          ([, info]) => `
        <div style="display:flex;justify-content:space-between;font-size:13px;padding:6px 0;border-bottom:1px solid #f3f4f6;">
          <span style="font-weight:600;color:#111827;">${escapeHtml(info.title)}</span>
          <span style="color:#4b5563;">${info.views || 0} views • ${info.qrOpens || 0} QR opens</span>
        </div>`
        )
        .join('')
    : '<div style="font-size:13px;color:#6b7280;">No product views recorded yet.</div>';

  const dayEntries = Object.entries(analytics.byDay || {})
    .sort((a, b) => b[0].localeCompare(a[0]))
    .slice(0, 7);
  const dayHtml = dayEntries.length
    ? dayEntries
        .map(
          ([day, d]) => `
        <div style="display:flex;justify-content:space-between;font-size:13px;padding:6px 0;border-bottom:1px solid #f3f4f6;">
          <span style="font-weight:600;color:#111827;">${escapeHtml(day)}</span>
          <span style="color:#4b5563;">${d.views || 0} views • ${d.qrOpens || 0} QR opens</span>
        </div>`
        )
        .join('')
    : '<div style="font-size:13px;color:#6b7280;">No daily traffic recorded yet.</div>';

  breakdownEl.innerHTML = `
    <div style="${cardStyle}">
      <div style="font-size:13px;font-weight:700;margin-bottom:8px;color:#111827;">By Product</div>
      ${prodHtml}
    </div>
    <div style="${cardStyle}">
      <div style="font-size:13px;font-weight:700;margin-bottom:8px;color:#111827;">Last 7 Days</div>
      ${dayHtml}
    </div>
  `;
}

function renderOrders(orders) {
  const list = el('ordersList');
  if (!orders.length) {
    list.innerHTML = '<p style="font-size:13.5px;color:#6b7280;">No orders yet. Orders and payment screenshots will appear here.</p>';
    return;
  }

  list.innerHTML = orders
    .map((o) => {
      const cls =
        o.status === 'approved'
          ? 'status-approved'
          : o.status === 'rejected'
          ? 'status-rejected'
          : 'status-pending';
      const thumbHtml = o.screenshotUrl
        ? `<img
            src="${escapeHtml(o.screenshotUrl)}"
            alt="Payment screenshot"
            class="order-shot"
            onclick="openShot('${escapeHtml(o.screenshotUrl)}')"
            title="Click to zoom screenshot"
          />`
        : `<div class="order-shot" style="display:grid;place-items:center;background:#ecfdf5;color:#065f46;font-weight:700;font-size:13px;cursor:default;">FREE PDF</div>`;

      return `
        <div class="order-card">
          ${thumbHtml}
          <div>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:4px;">
              <strong>${escapeHtml(o.id)}</strong>
              <span class="status-badge ${cls}">${escapeHtml(o.status)}</span>
              <span style="font-size:12px;color:#6b7280;">${new Date(o.createdAt).toLocaleString()}</span>
            </div>
            <div style="font-size:13.5px;font-weight:600;color:#111827;">
              ${escapeHtml(o.productTitle)} — ${o.isFree || Number(o.amount) <= 0 ? 'FREE' : `${escapeHtml(o.currency)}${o.amount}`}
            </div>
            <div style="font-size:12.5px;color:#4b5563;margin-top:3px;">
              ${o.name ? `Name: <strong>${escapeHtml(o.name)}</strong> | ` : ''}Email: <strong>${escapeHtml(o.email)}</strong>
              ${o.phone ? ` | Phone: <strong>${escapeHtml(o.phone)}</strong>` : ''}
              ${o.utr ? ` | UTR: <strong>${escapeHtml(o.utr)}</strong>` : ''}
            </div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn-sm btn-approve" onclick="setOrderStatus('${escapeHtml(o.id)}', 'approved')">
              Approve PDF
            </button>
            <button type="button" class="btn-sm btn-reject" onclick="setOrderStatus('${escapeHtml(o.id)}', 'rejected')">
              Reject
            </button>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderProducts(products) {
  const container = el('adminProductsList');
  if (!products.length) {
    container.innerHTML = '<p style="font-size:13px;color:#6b7280;">No products yet.</p>';
    return;
  }
  container.innerHTML = products
    .map(
      (p) => `
      <div style="border:1px solid #e5e7eb;border-radius:10px;padding:12px;margin-bottom:10px;display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;">
        <div>
          <strong style="font-size:14.5px;">${escapeHtml(p.title)}</strong>
          <div style="font-size:12.5px;color:#4b5563;">
            ${
              p.isFree || Number(p.price) <= 0
                ? 'Price: <strong style="color:#065f46;">FREE (Instant Download)</strong>'
                : `Price: ${escapeHtml(p.currency || '₹')}${p.price} (MRP ${escapeHtml(p.currency || '₹')}${p.originalPrice})`
            } • PDF: ${escapeHtml(p.pdfFileName)}
          </div>
        </div>
        <div style="display:flex;gap:8px;">
          <a href="/?product=${encodeURIComponent(p.id)}" target="_blank" class="btn-sm btn-secondary" style="text-decoration:none;">Open Page</a>
          <button type="button" class="btn-sm btn-secondary" onclick="editProduct('${escapeHtml(p.id)}')">Edit</button>
          <button type="button" class="btn-sm btn-reject" onclick="deleteProduct('${escapeHtml(p.id)}')">Delete</button>
        </div>
      </div>
    `
    )
    .join('');
}

window.openShot = (url) => {
  el('shotModalImg').src = url;
  el('shotModal').classList.remove('hidden');
};

window.setOrderStatus = async (orderId, status) => {
  try {
    await apiFetch(`/api/admin/orders/${encodeURIComponent(orderId)}/status`, {
      method: 'POST',
      body: JSON.stringify({ status }),
    });
    showToast(`Order ${orderId} marked as ${status}`);
    await loadDashboard();
  } catch (err) {
    showToast(err.message);
  }
};

function updateCoverPreview() {
  const box = el('coverPreviewBox');
  if (!box) return;
  const h = Number(el('prodCoverHeight')?.value || 260);
  const fit = el('prodCoverFit')?.value || 'cover';
  const pos = el('prodCoverPosition')?.value || 'center';
  if (el('coverHeightVal')) el('coverHeightVal').textContent = h;
  box.style.height = `${h}px`;

  if (!currentCoverPreviewUrl) {
    box.innerHTML = '<span style="font-size:12.5px;color:#9ca3af;">Upload or edit a product to preview cover image</span>';
    return;
  }
  box.innerHTML = `<img src="${escapeHtml(currentCoverPreviewUrl)}" alt="Cover preview" style="width:100%;height:100%;object-fit:${fit};object-position:${pos};" />`;
}

function syncPricingTypeUi() {
  const isFree = el('prodPricingType')?.value === 'free';
  const priceInput = el('prodPrice');
  if (!priceInput) return;
  if (isFree) {
    priceInput.value = 0;
    priceInput.disabled = true;
  } else {
    priceInput.disabled = false;
    if (Number(priceInput.value) <= 0) priceInput.value = 19;
  }
}

window.editProduct = (id) => {
  const p = adminProducts.find((item) => item.id === id);
  if (!p) return;
  el('prodId').value = p.id;
  el('prodTitle').value = p.title || '';
  el('prodSummary').value = p.shortSummary || '';
  el('prodDesc').value = p.description || '';
  el('prodOriginalPrice').value = p.originalPrice ?? 99;
  el('prodPrice').value = p.price ?? 19;
  if (el('prodPricingType')) {
    el('prodPricingType').value = p.isFree || Number(p.price) <= 0 ? 'free' : 'paid';
    syncPricingTypeUi();
  }
  el('prodPages').value = p.pagesCount || '';
  if (el('prodCoverHeight')) el('prodCoverHeight').value = p.coverHeight || 260;
  if (el('prodCoverFit')) el('prodCoverFit').value = p.coverFit || 'cover';
  if (el('prodCoverPosition')) el('prodCoverPosition').value = p.coverPosition || 'center';
  currentCoverPreviewUrl = p.coverImageUrl || '';
  updateCoverPreview();
  el('prodTitle').focus();
  showToast('Loaded product into form');
};

window.deleteProduct = async (id) => {
  if (!confirm('Delete this digital product?')) return;
  try {
    await apiFetch(`/api/admin/products/${encodeURIComponent(id)}`, { method: 'DELETE' });
    showToast('Product deleted');
    await loadDashboard();
  } catch (err) {
    showToast(err.message);
  }
};

async function unlockAdmin() {
  const pin = el('pinInput').value.trim();
  const errEl = el('pinError');
  if (!pin) {
    errEl.textContent = 'Enter your PIN.';
    errEl.classList.remove('hidden');
    return;
  }
  adminPin = pin;
  try {
    await loadDashboard();
    sessionStorage.setItem('adminPin', adminPin);
    errEl.classList.add('hidden');
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove('hidden');
  }
}

el('unlockBtn').addEventListener('click', unlockAdmin);
el('pinInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') unlockAdmin();
});

el('refreshAdminBtn').addEventListener('click', loadDashboard);
el('refreshAnalyticsBtn')?.addEventListener('click', loadDashboard);
el('resetAnalyticsBtn')?.addEventListener('click', async () => {
  if (!confirm('Reset all traffic counters to zero?')) return;
  try {
    await apiFetch('/api/admin/analytics/reset', { method: 'POST', body: '{}' });
    showToast('Traffic counters reset');
    await loadDashboard();
  } catch (err) {
    showToast(err.message);
  }
});
el('closeShotModal').addEventListener('click', () => el('shotModal').classList.add('hidden'));

el('qrDropzone').addEventListener('click', () => el('qrFileInput').click());
el('qrFileInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  qrDataUrl = await readFileAsDataUrl(file);
  clearQrFlag = false;
  el('qrAdminPreview').src = qrDataUrl;
  el('qrAdminPreview').classList.remove('hidden');
});

el('clearQrBtn').addEventListener('click', () => {
  qrDataUrl = '';
  clearQrFlag = true;
  el('qrAdminPreview').classList.add('hidden');
  el('qrUploadText').textContent = 'Dynamic UPI QR selected (click Save Settings)';
});

el('saveSettingsBtn').addEventListener('click', async () => {
  try {
    const newPin = el('setNewPin').value.trim();
    await apiFetch('/api/admin/settings', {
      method: 'POST',
      body: JSON.stringify({
        creatorName: el('setCreatorName').value.trim(),
        creatorTagline: el('setTagline').value.trim(),
        upiId: el('setUpiId').value.trim(),
        autoApprove: el('setAutoApprove').checked,
        newPin: newPin || undefined,
        qrDataUrl: qrDataUrl || undefined,
        clearQr: clearQrFlag,
      }),
    });
    if (newPin) {
      adminPin = newPin;
      sessionStorage.setItem('adminPin', adminPin);
    }
    showToast('Settings & QR saved!');
    await loadDashboard();
  } catch (err) {
    showToast(err.message);
  }
});

el('saveProductBtn').addEventListener('click', async () => {
  const title = el('prodTitle').value.trim();
  if (!title) {
    showToast('Product title is required');
    return;
  }
  try {
    const pdfFile = el('prodPdfFile').files[0];
    const coverFile = el('prodCoverFile').files[0];
    const pdfDataUrl = pdfFile ? await readFileAsDataUrl(pdfFile) : undefined;
    const coverDataUrl = coverFile ? await readFileAsDataUrl(coverFile) : undefined;

    await apiFetch('/api/admin/products', {
      method: 'POST',
      body: JSON.stringify({
        id: el('prodId').value.trim() || undefined,
        title,
        shortSummary: el('prodSummary').value.trim(),
        description: el('prodDesc').value.trim(),
        isFree: el('prodPricingType')?.value === 'free',
        originalPrice: Number(el('prodOriginalPrice').value || 0),
        price: el('prodPricingType')?.value === 'free' ? 0 : Number(el('prodPrice').value || 0),
        pagesCount: el('prodPages').value.trim() || 'Digital PDF',
        coverHeight: Number(el('prodCoverHeight')?.value || 260),
        coverFit: el('prodCoverFit')?.value || 'cover',
        coverPosition: el('prodCoverPosition')?.value || 'center',
        pdfDataUrl,
        coverDataUrl,
      }),
    });

    el('prodId').value = '';
    el('prodTitle').value = '';
    el('prodSummary').value = '';
    el('prodDesc').value = '';
    el('prodPdfFile').value = '';
    el('prodCoverFile').value = '';
    if (el('prodPricingType')) {
      el('prodPricingType').value = 'paid';
      syncPricingTypeUi();
    }
    currentCoverPreviewUrl = '';
    if (el('prodCoverHeight')) el('prodCoverHeight').value = 260;
    if (el('prodCoverFit')) el('prodCoverFit').value = 'cover';
    if (el('prodCoverPosition')) el('prodCoverPosition').value = 'center';
    updateCoverPreview();
    showToast('PDF product saved!');
    await loadDashboard();
  } catch (err) {
    showToast(err.message);
  }
});

el('prodCoverFile')?.addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  currentCoverPreviewUrl = await readFileAsDataUrl(file);
  updateCoverPreview();
});

el('prodCoverHeight')?.addEventListener('input', updateCoverPreview);
el('prodCoverFit')?.addEventListener('change', updateCoverPreview);
el('prodCoverPosition')?.addEventListener('change', updateCoverPreview);

el('prodPricingType')?.addEventListener('change', syncPricingTypeUi);

el('resetProductFormBtn').addEventListener('click', () => {
  el('prodId').value = '';
  el('prodTitle').value = '';
  el('prodSummary').value = '';
  el('prodDesc').value = '';
  el('prodOriginalPrice').value = 99;
  el('prodPrice').value = 19;
  if (el('prodPricingType')) {
    el('prodPricingType').value = 'paid';
    syncPricingTypeUi();
  }
  el('prodPages').value = '';
  el('prodPdfFile').value = '';
  el('prodCoverFile').value = '';
  currentCoverPreviewUrl = '';
  if (el('prodCoverHeight')) el('prodCoverHeight').value = 260;
  if (el('prodCoverFit')) el('prodCoverFit').value = 'cover';
  if (el('prodCoverPosition')) el('prodCoverPosition').value = 'center';
  updateCoverPreview();
});

if (adminPin) {
  loadDashboard().catch(() => {
    adminPin = '';
    sessionStorage.removeItem('adminPin');
  });
}
