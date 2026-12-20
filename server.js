const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ROOT_DIR = __dirname;
const STORAGE_DIR = process.env.STORAGE_DIR || ROOT_DIR;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');
const DATA_DIR = path.join(STORAGE_DIR, 'data');
const UPLOADS_DIR = path.join(STORAGE_DIR, 'uploads');
const SCREENSHOTS_DIR = path.join(UPLOADS_DIR, 'screenshots');
const PDFS_DIR = path.join(UPLOADS_DIR, 'pdfs');
const QR_DIR = path.join(UPLOADS_DIR, 'qr');
const COVERS_DIR = path.join(UPLOADS_DIR, 'covers');

const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const PRODUCTS_FILE = path.join(DATA_DIR, 'products.json');
const ORDERS_FILE = path.join(DATA_DIR, 'orders.json');

// Ensure directories exist
[PUBLIC_DIR, DATA_DIR, UPLOADS_DIR, SCREENSHOTS_DIR, PDFS_DIR, QR_DIR, COVERS_DIR].forEach((dir) => {
  fs.mkdirSync(dir, { recursive: true });
});

function readJson(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

function writeJson(filePath, data) {
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
}

// Create a minimal valid PDF file so buyers can test downloading immediately
function createSamplePdf(filePath, title) {
  if (fs.existsSync(filePath)) return;
  const safeTitle = String(title || 'Digital PDF Product').replace(/[()\\]/g, '');
  const streamContent = `BT\n/F1 20 Tf\n50 750 Td\n(${safeTitle}) Tj\n0 -35 Td\n/F1 12 Tf\n(Thank you for your purchase!) Tj\n0 -22 Td\n(This is your digital PDF product delivered after QR payment verification.) Tj\n0 -22 Td\n(Replace this file in Seller Admin -> Products -> Upload PDF.) Tj\nET`;
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(streamContent, 'utf8')} >>\nstream\n${streamContent}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  fs.writeFileSync(filePath, pdf, 'utf8');
}

function seedInitialData() {
  if (!fs.existsSync(CONFIG_FILE)) {
    writeJson(CONFIG_FILE, {
      creatorName: 'nikhil suryawanshi',
      creatorTagline: 'Digital PDF Store',
      upiId: 'nikhil@upi',
      qrImageUrl: '',
      autoApprove: false,
      adminPin: 'Nikhil@2005',
    });
  }

  const samplePdf1 = path.join(PDFS_DIR, 'capgemini-direct-apply-guide.pdf');
  const samplePdf2 = path.join(PDFS_DIR, 'interview-prep-handbook.pdf');
  createSamplePdf(samplePdf1, 'Capgemini Direct Apply Link & Guide PDF');
  createSamplePdf(samplePdf2, 'Complete Tech Interview Prep PDF');

  if (!fs.existsSync(PRODUCTS_FILE)) {
    writeJson(PRODUCTS_FILE, [
      {
        id: 'capgemini-direct-apply',
        title: 'Capgemini Direct Apply Link & Guide (PDF)',
        shortSummary: 'Instant PDF with direct apply links, referral template, and step-by-step application checklist.',
        description:
          'Get the direct apply link, verified portal steps, resume keywords, and email referral template delivered straight to you as a downloadable PDF.',
        originalPrice: 99,
        price: 19,
        currency: '₹',
        coverImageUrl: '',
        coverBadge: 'PDF GUIDE',
        coverBrandText: 'Capgemini',
        pdfFileName: 'capgemini-direct-apply-guide.pdf',
        pagesCount: '14 Pages • PDF',
        faqs: [
          {
            q: 'What do I get?',
            a: 'You receive a high-resolution PDF containing the direct application links, step-by-step registration guide, and resume tips.',
          },
          {
            q: 'How do I get access?',
            a: 'Click "Get it now", scan the payment QR code, and upload your payment screenshot. Once verified, your PDF download unlocks immediately.',
          },
        ],
      },
      {
        id: 'tech-interview-handbook',
        title: 'Full-Stack Interview Prep Handbook (PDF)',
        shortSummary: 'Curated DSA, System Design, and HR questions with clean answers in a printable PDF.',
        description:
          'A concise 40-page digital PDF handbook covering top coding patterns, SQL queries, OOP concepts, and HR answers for freshers and experienced devs.',
        originalPrice: 299,
        price: 49,
        currency: '₹',
        coverImageUrl: '',
        coverBadge: 'E-BOOK PDF',
        coverBrandText: 'Interview Prep',
        pdfFileName: 'interview-prep-handbook.pdf',
        pagesCount: '40 Pages • PDF',
        faqs: [
          {
            q: 'What do I get?',
            a: 'A 40-page downloadable PDF handbook with structured questions, code snippets, and revision sheets.',
          },
          {
            q: 'How do I get access?',
            a: 'Pay via the QR code, upload your payment screenshot, and download your PDF using your Order ID or Email.',
          },
        ],
      },
    ]);
  }

  if (!fs.existsSync(ORDERS_FILE)) {
    writeJson(ORDERS_FILE, []);
  }
}

seedInitialData();

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
};

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function parseJsonBody(req, maxBytes = 15 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(new Error('Payload too large (max 15MB)'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function saveDataUrl(dataUrl, targetDir, prefix, allowedExts) {
  const match = /^data:([^;]+);base64,(.+)$/.exec(String(dataUrl || ''));
  if (!match) return null;
  const mime = match[1].toLowerCase();
  const base64Data = match[2];

  const extMap = {
    'image/png': '.png',
    'image/jpeg': '.jpg',
    'image/jpg': '.jpg',
    'image/webp': '.webp',
    'image/svg+xml': '.svg',
    'application/pdf': '.pdf',
  };
  const ext = extMap[mime];
  if (!ext || !allowedExts.includes(ext)) {
    throw new Error(`Unsupported file type: ${mime}`);
  }

  const safeName = `${prefix}-${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`;
  const fullPath = path.join(targetDir, safeName);
  fs.writeFileSync(fullPath, Buffer.from(base64Data, 'base64'));
  return safeName;
}

function checkAdminPin(req, config) {
  const pin = req.headers['x-admin-pin'];
  return String(pin || '') === String(config.adminPin || 'Nikhil@2005');
}

function sanitizeProductForPublic(product) {
  const { pdfFileName, ...rest } = product;
  return {
    ...rest,
    hasPdf: Boolean(pdfFileName),
  };
}

function serveStaticFile(res, filePath, downloadName = null) {
  if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  const ext = path.extname(filePath).toLowerCase();
  const headers = {
    'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
  };
  if (['.html', '.js', '.css'].includes(ext)) {
    headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
  }
  if (downloadName) {
    headers['Content-Disposition'] = `attachment; filename="${downloadName}"`;
  }
  res.writeHead(200, headers);
  fs.createReadStream(filePath).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const parsedUrl = new URL(req.url, `http://localhost:${PORT}`);
  const pathname = decodeURIComponent(parsedUrl.pathname);

  try {
    // Public API: Storefront data
    if (req.method === 'GET' && pathname === '/api/store') {
      const config = readJson(CONFIG_FILE, {});
      const products = readJson(PRODUCTS_FILE, []).map(sanitizeProductForPublic);
      return sendJson(res, 200, {
        creatorName: config.creatorName || 'Creator',
        creatorTagline: config.creatorTagline || 'Digital PDF Store',
        upiId: config.upiId || '',
        qrImageUrl: config.qrImageUrl || '',
        autoApprove: Boolean(config.autoApprove),
        products,
      });
    }

    // Public API: Submit Order + Payment Screenshot (or instant Free PDF)
    if (req.method === 'POST' && pathname === '/api/orders') {
      const body = await parseJsonBody(req);
      const { productId, name, email, phone, utr, screenshotDataUrl } = body;

      if (!productId || !name || !email) {
        return sendJson(res, 400, { error: 'Product, full name, and email are required.' });
      }

      const products = readJson(PRODUCTS_FILE, []);
      const product = products.find((p) => p.id === productId);
      if (!product) {
        return sendJson(res, 404, { error: 'Selected product was not found.' });
      }

      const isFreeProduct = Boolean(product.isFree) || Number(product.price) <= 0;
      if (!isFreeProduct && !screenshotDataUrl) {
        return sendJson(res, 400, { error: 'Please upload your payment screenshot.' });
      }

      let screenshotUrl = '';
      if (!isFreeProduct && screenshotDataUrl) {
        const screenshotFile = saveDataUrl(
          screenshotDataUrl,
          SCREENSHOTS_DIR,
          'pay',
          ['.png', '.jpg', '.webp']
        );
        screenshotUrl = `/uploads/screenshots/${screenshotFile}`;
      }

      const config = readJson(CONFIG_FILE, {});
      const orders = readJson(ORDERS_FILE, []);
      const orderId = 'ORD-' + crypto.randomBytes(3).toString('hex').toUpperCase();
      const status = isFreeProduct || config.autoApprove ? 'approved' : 'pending';

      const newOrder = {
        id: orderId,
        productId: product.id,
        productTitle: product.title,
        amount: isFreeProduct ? 0 : product.price,
        currency: product.currency || '₹',
        isFree: isFreeProduct,
        name: String(name).trim(),
        email: String(email).trim(),
        phone: String(phone || '').trim(),
        utr: String(utr || '').trim(),
        screenshotUrl,
        status,
        createdAt: new Date().toISOString(),
      };

      orders.unshift(newOrder);
      writeJson(ORDERS_FILE, orders);

      return sendJson(res, 201, {
        order: newOrder,
        downloadUrl: status === 'approved' ? `/api/download/${orderId}` : null,
      });
    }

    // Public API: Lookup Order Status by Order ID or Email
    if (req.method === 'GET' && pathname === '/api/orders/lookup') {
      const query = String(parsedUrl.searchParams.get('query') || '').trim().toLowerCase();
      if (!query) {
        return sendJson(res, 400, { error: 'Enter an Order ID or Email address.' });
      }
      const orders = readJson(ORDERS_FILE, []);
      const matches = orders
        .filter((o) => o.id.toLowerCase() === query || o.email.toLowerCase() === query)
        .map((o) => ({
          id: o.id,
          productTitle: o.productTitle,
          amount: o.amount,
          currency: o.currency,
          email: o.email,
          status: o.status,
          createdAt: o.createdAt,
          downloadUrl: o.status === 'approved' ? `/api/download/${o.id}` : null,
        }));
      return sendJson(res, 200, { orders: matches });
    }

    // Public API: Download PDF for approved order
    if (req.method === 'GET' && pathname.startsWith('/api/download/')) {
      const orderId = pathname.replace('/api/download/', '').trim();
      const orders = readJson(ORDERS_FILE, []);
      const order = orders.find((o) => o.id === orderId);
      if (!order) {
        return sendJson(res, 404, { error: 'Order not found.' });
      }
      if (order.status !== 'approved') {
        return sendJson(res, 403, { error: 'Payment is not approved yet.' });
      }
      const products = readJson(PRODUCTS_FILE, []);
      const product = products.find((p) => p.id === order.productId);
      if (!product || !product.pdfFileName) {
        return sendJson(res, 404, { error: 'PDF file not found for this product.' });
      }
      const pdfPath = path.join(PDFS_DIR, path.basename(product.pdfFileName));
      return serveStaticFile(res, pdfPath, product.pdfFileName);
    }

    // Admin API: Get all data
    if (req.method === 'GET' && pathname === '/api/admin/data') {
      const config = readJson(CONFIG_FILE, {});
      if (!checkAdminPin(req, config)) {
        return sendJson(res, 401, { error: 'Invalid admin PIN.' });
      }
      const products = readJson(PRODUCTS_FILE, []);
      const orders = readJson(ORDERS_FILE, []);
      return sendJson(res, 200, { config, products, orders });
    }

    // Admin API: Update Settings & QR Code
    if (req.method === 'POST' && pathname === '/api/admin/settings') {
      const config = readJson(CONFIG_FILE, {});
      if (!checkAdminPin(req, config)) {
        return sendJson(res, 401, { error: 'Invalid admin PIN.' });
      }
      const body = await parseJsonBody(req);
      const updated = {
        ...config,
        creatorName: body.creatorName !== undefined ? String(body.creatorName).trim() : config.creatorName,
        creatorTagline: body.creatorTagline !== undefined ? String(body.creatorTagline).trim() : config.creatorTagline,
        upiId: body.upiId !== undefined ? String(body.upiId).trim() : config.upiId,
        autoApprove: body.autoApprove !== undefined ? Boolean(body.autoApprove) : config.autoApprove,
        adminPin: body.newPin ? String(body.newPin).trim() : config.adminPin,
      };

      if (body.qrDataUrl) {
        const qrFile = saveDataUrl(body.qrDataUrl, QR_DIR, 'qr', ['.png', '.jpg', '.webp', '.svg']);
        updated.qrImageUrl = `/uploads/qr/${qrFile}`;
      } else if (body.clearQr) {
        updated.qrImageUrl = '';
      }

      writeJson(CONFIG_FILE, updated);
      return sendJson(res, 200, { config: updated });
    }

    // Admin API: Add or Update Product
    if (req.method === 'POST' && pathname === '/api/admin/products') {
      const config = readJson(CONFIG_FILE, {});
      if (!checkAdminPin(req, config)) {
        return sendJson(res, 401, { error: 'Invalid admin PIN.' });
      }
      const body = await parseJsonBody(req);
      const products = readJson(PRODUCTS_FILE, []);

      let productId = body.id ? String(body.id).trim() : '';
      if (!productId) {
        productId = String(body.title || 'product')
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '') || 'pdf-' + Date.now();
      }

      const existingIdx = products.findIndex((p) => p.id === productId);
      const existing = existingIdx >= 0 ? products[existingIdx] : {};

      let pdfFileName = existing.pdfFileName || 'capgemini-direct-apply-guide.pdf';
      if (body.pdfDataUrl) {
        pdfFileName = saveDataUrl(body.pdfDataUrl, PDFS_DIR, productId, ['.pdf']);
      }

      let coverImageUrl = existing.coverImageUrl || '';
      if (body.coverDataUrl) {
        const coverFile = saveDataUrl(body.coverDataUrl, COVERS_DIR, productId, ['.png', '.jpg', '.webp', '.svg']);
        coverImageUrl = `/uploads/covers/${coverFile}`;
      }

      const isFree = body.isFree !== undefined ? Boolean(body.isFree) : Number(body.price ?? existing.price ?? 19) <= 0;
      const nextPrice = isFree ? 0 : Number(body.price ?? existing.price ?? 19);

      const nextProduct = {
        id: productId,
        title: String(body.title || existing.title || 'Digital PDF').trim(),
        shortSummary: String(body.shortSummary || existing.shortSummary || '').trim(),
        description: String(body.description || existing.description || '').trim(),
        isFree,
        originalPrice: Number(body.originalPrice ?? existing.originalPrice ?? 99),
        price: nextPrice,
        currency: String(body.currency || existing.currency || '₹'),
        coverImageUrl,
        coverHeight: Math.min(500, Math.max(140, Number(body.coverHeight ?? existing.coverHeight ?? 260))),
        coverFit: ['cover', 'contain', 'fill'].includes(body.coverFit) ? body.coverFit : existing.coverFit || 'cover',
        coverPosition: ['center', 'top', 'bottom'].includes(body.coverPosition)
          ? body.coverPosition
          : existing.coverPosition || 'center',
        coverBadge: String(body.coverBadge || existing.coverBadge || 'PDF DOWNLOAD').trim(),
        coverBrandText: String(body.coverBrandText || existing.coverBrandText || body.title || 'Digital PDF').trim(),
        pdfFileName,
        pagesCount: String(body.pagesCount || existing.pagesCount || 'Digital PDF').trim(),
        faqs: Array.isArray(body.faqs) && body.faqs.length
          ? body.faqs
          : existing.faqs || [
              {
                q: 'What do I get?',
                a: 'Instant access to download the digital PDF file.',
              },
              {
                q: 'How do I get access?',
                a: 'Scan the QR code, upload your payment screenshot, and download once approved.',
              },
            ],
      };

      if (existingIdx >= 0) {
        products[existingIdx] = nextProduct;
      } else {
        products.unshift(nextProduct);
      }
      writeJson(PRODUCTS_FILE, products);
      return sendJson(res, 200, { product: nextProduct });
    }

    // Admin API: Delete Product
    if (req.method === 'DELETE' && pathname.startsWith('/api/admin/products/')) {
      const config = readJson(CONFIG_FILE, {});
      if (!checkAdminPin(req, config)) {
        return sendJson(res, 401, { error: 'Invalid admin PIN.' });
      }
      const id = pathname.replace('/api/admin/products/', '').trim();
      const products = readJson(PRODUCTS_FILE, []).filter((p) => p.id !== id);
      writeJson(PRODUCTS_FILE, products);
      return sendJson(res, 200, { ok: true });
    }

    // Admin API: Approve or Reject Order
    if (req.method === 'POST' && pathname.startsWith('/api/admin/orders/') && pathname.endsWith('/status')) {
      const config = readJson(CONFIG_FILE, {});
      if (!checkAdminPin(req, config)) {
        return sendJson(res, 401, { error: 'Invalid admin PIN.' });
      }
      const orderId = pathname.replace('/api/admin/orders/', '').replace('/status', '').trim();
      const body = await parseJsonBody(req);
      if (!['approved', 'rejected', 'pending'].includes(body.status)) {
        return sendJson(res, 400, { error: 'Invalid status.' });
      }
      const orders = readJson(ORDERS_FILE, []);
      const order = orders.find((o) => o.id === orderId);
      if (!order) {
        return sendJson(res, 404, { error: 'Order not found.' });
      }
      order.status = body.status;
      writeJson(ORDERS_FILE, orders);
      return sendJson(res, 200, { order });
    }

    // Serve uploaded images (screenshots, qr, covers) — never raw pdfs directly!
    if (req.method === 'GET' && pathname.startsWith('/uploads/')) {
      const relPath = pathname.replace(/^\/uploads\//, '');
      if (relPath.startsWith('pdfs/')) {
        return sendJson(res, 403, { error: 'Direct PDF access is forbidden.' });
      }
      const safeTarget = path.normalize(path.join(UPLOADS_DIR, relPath));
      if (!safeTarget.startsWith(UPLOADS_DIR)) {
        return sendJson(res, 403, { error: 'Forbidden' });
      }
      return serveStaticFile(res, safeTarget);
    }

    // Serve public static files
    let staticPath = pathname === '/' ? '/index.html' : pathname;
    if (pathname === '/admin') staticPath = '/admin.html';
    const fullStaticPath = path.normalize(path.join(PUBLIC_DIR, staticPath));
    if (!fullStaticPath.startsWith(PUBLIC_DIR)) {
      return sendJson(res, 403, { error: 'Forbidden' });
    }
    if (fs.existsSync(fullStaticPath) && fs.statSync(fullStaticPath).isFile()) {
      return serveStaticFile(res, fullStaticPath);
    }

    // Fallback to index.html for SPA-like product URLs
    return serveStaticFile(res, path.join(PUBLIC_DIR, 'index.html'));
  } catch (err) {
    console.error('Server error:', err);
    return sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
});

server.listen(PORT, () => {
  console.log(`Digital PDF Store running at http://localhost:${PORT}`);
  console.log(`Seller Admin Dashboard at http://localhost:${PORT}/admin (default PIN: 1234)`);
});
