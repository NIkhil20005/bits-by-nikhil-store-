const fs = require('fs');
const path = require('path');

const ROOT_DIR = __dirname;
const STORAGE_DIR = process.env.STORAGE_DIR || ROOT_DIR;
const LOCAL_DATA_DIR = path.join(STORAGE_DIR, 'data');
const LOCAL_UPLOADS_DIR = path.join(STORAGE_DIR, 'uploads');

const RAW_SUPABASE_URL = (process.env.SUPABASE_URL || '').trim().replace(/\/+$/, '');
const SUPABASE_URL =
  RAW_SUPABASE_URL && !/^https?:\/\//i.test(RAW_SUPABASE_URL)
    ? `https://${RAW_SUPABASE_URL}`
    : RAW_SUPABASE_URL;
const SUPABASE_KEY = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const BUCKET = process.env.SUPABASE_BUCKET || 'store-assets';
const USE_SUPABASE = Boolean(SUPABASE_URL && SUPABASE_KEY);

const MIME_MAP = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
};

function readLocalJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeLocalJson(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

function supabaseHeaders(extra = {}) {
  return {
    apikey: SUPABASE_KEY,
    Authorization: `Bearer ${SUPABASE_KEY}`,
    ...extra,
  };
}

async function sbRest(pathname, options = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${pathname}`, {
    ...options,
    headers: supabaseHeaders({
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    }),
  });
  const text = await res.text();
  if (!res.ok) {
    throw new Error(`Supabase REST ${res.status}: ${text}`);
  }
  return text ? JSON.parse(text) : null;
}

async function sbUpload(objectPath, buffer, contentType) {
  const cleanPath = objectPath.replace(/^\/+/, '');
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${cleanPath}`, {
    method: 'POST',
    headers: supabaseHeaders({
      'Content-Type': contentType || 'application/octet-stream',
      'x-upsert': 'true',
    }),
    body: buffer,
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`Supabase Storage upload ${res.status}: ${text}`);
  }
}

async function sbDownload(objectPath) {
  const cleanPath = objectPath.replace(/^\/+/, '');
  const res = await fetch(`${SUPABASE_URL}/storage/v1/object/${BUCKET}/${cleanPath}`, {
    headers: supabaseHeaders(),
  });
  if (res.status === 404 || res.status === 400) return null;
  if (!res.ok) {
    throw new Error(`Supabase Storage download ${res.status}`);
  }
  const arrayBuf = await res.arrayBuffer();
  return {
    buffer: Buffer.from(arrayBuf),
    contentType: res.headers.get('content-type') || 'application/octet-stream',
  };
}

async function ensureBucket() {
  try {
    const res = await fetch(`${SUPABASE_URL}/storage/v1/bucket`, {
      method: 'POST',
      headers: supabaseHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ id: BUCKET, name: BUCKET, public: false }),
    });
    if (!res.ok && res.status !== 409) {
      const txt = await res.text();
      if (!txt.includes('already exists')) {
        console.warn('Bucket check note:', txt);
      }
    }
  } catch (err) {
    const detail = err.cause ? ` (${err.cause.code || err.cause.message || err.cause})` : '';
    console.warn('Supabase bucket check warning:', err.message + detail);
  }
}

async function seedFileToSupabase(relPath) {
  if (!relPath) return;
  const cleanRel = relPath.replace(/^\/?uploads\//, '');
  const localFile = path.join(ROOT_DIR, 'uploads', cleanRel);
  if (!fs.existsSync(localFile) || !fs.statSync(localFile).isFile()) return;
  const ext = path.extname(localFile).toLowerCase();
  const buffer = fs.readFileSync(localFile);
  await sbUpload(cleanRel, buffer, MIME_MAP[ext] || 'application/octet-stream');
}

async function initStorage() {
  if (!USE_SUPABASE) {
    ['screenshots', 'pdfs', 'qr', 'covers'].forEach((sub) => {
      fs.mkdirSync(path.join(LOCAL_UPLOADS_DIR, sub), { recursive: true });
    });
    fs.mkdirSync(LOCAL_DATA_DIR, { recursive: true });
    console.log('Storage mode: Local Filesystem');
    return;
  }

  console.log('Storage mode: Supabase (persistent)');
  await ensureBucket();

  try {
    // Seed config if empty
    const cfgRows = await sbRest('store_config?id=eq.main&select=id,data');
    if (!cfgRows || cfgRows.length === 0) {
      const localCfg = readLocalJson(path.join(ROOT_DIR, 'data', 'config.json'), {
        creatorName: 'nikhil suryawanshi',
        creatorTagline: 'Digital PDF Store',
        upiId: '',
        qrImageUrl: '',
        autoApprove: false,
        adminPin: 'Nikhil@2005',
      });
      await sbRest('store_config', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates' },
        body: JSON.stringify({ id: 'main', data: localCfg }),
      });
      if (localCfg.qrImageUrl) await seedFileToSupabase(localCfg.qrImageUrl);
    }

    // Seed products if empty
    const prodRows = await sbRest('products?select=id&limit=1');
    if (!prodRows || prodRows.length === 0) {
      const localProducts = readLocalJson(path.join(ROOT_DIR, 'data', 'products.json'), []);
      for (const p of localProducts) {
        await sbRest('products', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates' },
          body: JSON.stringify({ id: p.id, data: p }),
        });
        if (p.coverImageUrl) await seedFileToSupabase(p.coverImageUrl);
        if (p.pdfFileName) await seedFileToSupabase(`pdfs/${path.basename(p.pdfFileName)}`);
      }
    }

    // Seed orders if empty
    const orderRows = await sbRest('orders?select=id&limit=1');
    if (!orderRows || orderRows.length === 0) {
      const localOrders = readLocalJson(path.join(ROOT_DIR, 'data', 'orders.json'), []);
      for (const o of localOrders) {
        await sbRest('orders', {
          method: 'POST',
          headers: { Prefer: 'resolution=merge-duplicates' },
          body: JSON.stringify({ id: o.id, data: o, created_at: o.createdAt || new Date().toISOString() }),
        });
        if (o.screenshotUrl) await seedFileToSupabase(o.screenshotUrl);
      }
    }
  } catch (err) {
    const detail = err.cause ? ` (${err.cause.code || err.cause.message || err.cause})` : '';
    console.error('Supabase init/seed error (did you run supabase_setup.sql?):', err.message + detail);
  }
}

async function getConfig() {
  if (!USE_SUPABASE) {
    return readLocalJson(path.join(LOCAL_DATA_DIR, 'config.json'), {});
  }
  const rows = await sbRest('store_config?id=eq.main&select=data');
  return rows && rows[0] ? rows[0].data : {};
}

async function saveConfig(cfg) {
  if (!USE_SUPABASE) {
    writeLocalJson(path.join(LOCAL_DATA_DIR, 'config.json'), cfg);
    return cfg;
  }
  await sbRest('store_config', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify({ id: 'main', data: cfg }),
  });
  return cfg;
}

async function getProducts() {
  if (!USE_SUPABASE) {
    return readLocalJson(path.join(LOCAL_DATA_DIR, 'products.json'), []);
  }
  const rows = await sbRest('products?select=data&order=created_at.desc');
  return (rows || []).map((r) => r.data);
}

async function getProduct(id) {
  if (!USE_SUPABASE) {
    const list = await getProducts();
    return list.find((p) => p.id === id) || null;
  }
  const rows = await sbRest(`products?id=eq.${encodeURIComponent(id)}&select=data`);
  return rows && rows[0] ? rows[0].data : null;
}

async function upsertProduct(product) {
  if (!USE_SUPABASE) {
    const list = await getProducts();
    const idx = list.findIndex((p) => p.id === product.id);
    if (idx >= 0) list[idx] = product;
    else list.unshift(product);
    writeLocalJson(path.join(LOCAL_DATA_DIR, 'products.json'), list);
    return product;
  }
  await sbRest('products', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify({ id: product.id, data: product }),
  });
  return product;
}

async function deleteProduct(id) {
  if (!USE_SUPABASE) {
    const list = (await getProducts()).filter((p) => p.id !== id);
    writeLocalJson(path.join(LOCAL_DATA_DIR, 'products.json'), list);
    return;
  }
  await sbRest(`products?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
}

async function getOrders() {
  if (!USE_SUPABASE) {
    return readLocalJson(path.join(LOCAL_DATA_DIR, 'orders.json'), []);
  }
  const rows = await sbRest('orders?select=data&order=created_at.desc');
  return (rows || []).map((r) => r.data);
}

async function getOrder(id) {
  if (!USE_SUPABASE) {
    const list = await getOrders();
    return list.find((o) => o.id === id) || null;
  }
  const rows = await sbRest(`orders?id=eq.${encodeURIComponent(id)}&select=data`);
  return rows && rows[0] ? rows[0].data : null;
}

async function createOrder(order) {
  if (!USE_SUPABASE) {
    const list = await getOrders();
    list.unshift(order);
    writeLocalJson(path.join(LOCAL_DATA_DIR, 'orders.json'), list);
    return order;
  }
  await sbRest('orders', {
    method: 'POST',
    body: JSON.stringify({ id: order.id, data: order, created_at: order.createdAt }),
  });
  return order;
}

async function updateOrderStatus(id, status) {
  if (!USE_SUPABASE) {
    const list = await getOrders();
    const order = list.find((o) => o.id === id);
    if (!order) return null;
    order.status = status;
    writeLocalJson(path.join(LOCAL_DATA_DIR, 'orders.json'), list);
    return order;
  }
  const existing = await getOrder(id);
  if (!existing) return null;
  existing.status = status;
  await sbRest(`orders?id=eq.${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify({ data: existing }),
  });
  return existing;
}

async function saveUploadedBuffer(buffer, folder, filename, contentType) {
  const relPath = `${folder}/${filename}`;
  if (!USE_SUPABASE) {
    const fullPath = path.join(LOCAL_UPLOADS_DIR, folder, filename);
    fs.mkdirSync(path.dirname(fullPath), { recursive: true });
    fs.writeFileSync(fullPath, buffer);
    return `/uploads/${relPath}`;
  }
  await sbUpload(relPath, buffer, contentType);
  return `/uploads/${relPath}`;
}

async function readUploadedFile(relPath) {
  const cleanRel = relPath.replace(/^\/?uploads\//, '');
  if (!USE_SUPABASE) {
    const safeTarget = path.normalize(path.join(LOCAL_UPLOADS_DIR, cleanRel));
    if (!safeTarget.startsWith(LOCAL_UPLOADS_DIR)) return null;
    if (!fs.existsSync(safeTarget) || !fs.statSync(safeTarget).isFile()) return null;
    const ext = path.extname(safeTarget).toLowerCase();
    return {
      buffer: fs.readFileSync(safeTarget),
      contentType: MIME_MAP[ext] || 'application/octet-stream',
    };
  }
  return await sbDownload(cleanRel);
}

function emptyAnalytics() {
  return {
    pageViews: 0,
    productViews: 0,
    qrOpens: 0,
    freeDownloads: 0,
    byProduct: {},
    byDay: {},
    updatedAt: new Date().toISOString(),
  };
}

async function getAnalytics() {
  if (!USE_SUPABASE) {
    return readLocalJson(path.join(LOCAL_DATA_DIR, 'analytics.json'), emptyAnalytics());
  }
  try {
    const rows = await sbRest('store_config?id=eq.analytics&select=data');
    return rows && rows[0] && rows[0].data ? rows[0].data : emptyAnalytics();
  } catch {
    return emptyAnalytics();
  }
}

async function saveAnalytics(analytics) {
  analytics.updatedAt = new Date().toISOString();
  if (!USE_SUPABASE) {
    writeLocalJson(path.join(LOCAL_DATA_DIR, 'analytics.json'), analytics);
    return analytics;
  }
  await sbRest('store_config', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates' },
    body: JSON.stringify({ id: 'analytics', data: analytics }),
  });
  return analytics;
}

async function trackEvent(event, productId = '', productTitle = '') {
  const data = await getAnalytics();
  const today = new Date().toISOString().slice(0, 10);
  if (!data.byDay) data.byDay = {};
  if (!data.byDay[today]) data.byDay[today] = { views: 0, qrOpens: 0 };
  if (!data.byProduct) data.byProduct = {};

  if (event === 'page_view') {
    data.pageViews = (data.pageViews || 0) + 1;
    data.byDay[today].views = (data.byDay[today].views || 0) + 1;
  } else if (event === 'product_view') {
    data.productViews = (data.productViews || 0) + 1;
    if (productId) {
      if (!data.byProduct[productId]) {
        data.byProduct[productId] = { title: productTitle || productId, views: 0, qrOpens: 0 };
      }
      if (productTitle) data.byProduct[productId].title = productTitle;
      data.byProduct[productId].views = (data.byProduct[productId].views || 0) + 1;
    }
  } else if (event === 'qr_open' || event === 'free_download') {
    if (event === 'qr_open') {
      data.qrOpens = (data.qrOpens || 0) + 1;
      data.byDay[today].qrOpens = (data.byDay[today].qrOpens || 0) + 1;
    } else {
      data.freeDownloads = (data.freeDownloads || 0) + 1;
    }
    if (productId) {
      if (!data.byProduct[productId]) {
        data.byProduct[productId] = { title: productTitle || productId, views: 0, qrOpens: 0 };
      }
      data.byProduct[productId].qrOpens = (data.byProduct[productId].qrOpens || 0) + 1;
    }
  }

  // Keep only last 30 days in byDay
  const days = Object.keys(data.byDay).sort();
  if (days.length > 30) {
    for (const oldDay of days.slice(0, days.length - 30)) {
      delete data.byDay[oldDay];
    }
  }

  return saveAnalytics(data);
}

async function resetAnalytics() {
  return saveAnalytics(emptyAnalytics());
}

module.exports = {
  USE_SUPABASE,
  initStorage,
  getConfig,
  saveConfig,
  getProducts,
  getProduct,
  upsertProduct,
  deleteProduct,
  getOrders,
  getOrder,
  createOrder,
  updateOrderStatus,
  saveUploadedBuffer,
  readUploadedFile,
  getAnalytics,
  trackEvent,
  resetAnalytics,
};
