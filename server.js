const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const storage = require('./storage');

const PORT = process.env.PORT || 3000;
const ROOT_DIR = __dirname;
const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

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

async function saveDataUrlToStorage(dataUrl, folder, prefix, allowedExts) {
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
  const buffer = Buffer.from(base64Data, 'base64');
  if (folder === 'screenshots' && buffer.length > 2 * 1024 * 1024) {
    throw new Error('Payment screenshot must be 2MB or smaller.');
  }
  const publicUrl = await storage.saveUploadedBuffer(buffer, folder, safeName, mime);
  return { filename: safeName, publicUrl };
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
    // Lightweight health check for keep-alive pings (does not hit Supabase)
    if (req.method === 'GET' && pathname === '/health') {
      return sendJson(res, 200, { ok: true });
    }

    // Public API: Track page/product/checkout views
    if (req.method === 'POST' && pathname === '/api/track') {
      const body = await parseJsonBody(req);
      const allowed = ['page_view', 'product_view', 'qr_open', 'free_download'];
      if (!allowed.includes(body.event)) {
        return sendJson(res, 400, { error: 'Invalid event' });
      }
      await storage.trackEvent(
        body.event,
        String(body.productId || ''),
        String(body.productTitle || '')
      );
      return sendJson(res, 200, { ok: true });
    }

    // Public API: Storefront data
    if (req.method === 'GET' && pathname === '/api/store') {
      const config = await storage.getConfig();
      const products = (await storage.getProducts()).map(sanitizeProductForPublic);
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

      const product = await storage.getProduct(productId);
      if (!product) {
        return sendJson(res, 404, { error: 'Selected product was not found.' });
      }

      const isFreeProduct = Boolean(product.isFree) || Number(product.price) <= 0;
      if (isFreeProduct) {
        return sendJson(res, 200, {
          order: {
            id: 'FREE',
            productId: product.id,
            productTitle: product.title,
            status: 'approved',
            isFree: true,
          },
          downloadUrl: `/api/free-download/${encodeURIComponent(product.id)}`,
        });
      }

      if (!screenshotDataUrl) {
        return sendJson(res, 400, { error: 'Please upload your payment screenshot.' });
      }

      const saved = await saveDataUrlToStorage(
        screenshotDataUrl,
        'screenshots',
        'pay',
        ['.png', '.jpg', '.webp']
      );

      const config = await storage.getConfig();
      const orderId = 'ORD-' + crypto.randomBytes(3).toString('hex').toUpperCase();
      const status = config.autoApprove ? 'approved' : 'pending';

      const newOrder = {
        id: orderId,
        productId: product.id,
        productTitle: product.title,
        amount: product.price,
        currency: product.currency || '₹',
        isFree: false,
        name: String(name).trim(),
        email: String(email).trim(),
        phone: String(phone || '').trim(),
        utr: String(utr || '').trim(),
        screenshotUrl: saved.publicUrl,
        status,
        createdAt: new Date().toISOString(),
      };

      await storage.createOrder(newOrder);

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
      const orders = await storage.getOrders();
      const matches = orders
        .filter((o) => o.id.toLowerCase() === query || (o.email || '').toLowerCase() === query)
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

    // Public API: Direct download for Free PDF products (no order stored)
    if (req.method === 'GET' && pathname.startsWith('/api/free-download/')) {
      const productId = pathname.replace('/api/free-download/', '').trim();
      const product = await storage.getProduct(productId);
      if (!product || !product.pdfFileName) {
        return sendJson(res, 404, { error: 'PDF file not found for this product.' });
      }
      if (!product.isFree && Number(product.price) > 0) {
        return sendJson(res, 403, { error: 'This product requires payment.' });
      }
      const fileObj = await storage.readUploadedFile(`pdfs/${path.basename(product.pdfFileName)}`);
      if (!fileObj) {
        return sendJson(res, 404, { error: 'PDF file not found in storage.' });
      }
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${path.basename(product.pdfFileName)}"`,
        'Content-Length': fileObj.buffer.length,
      });
      return res.end(fileObj.buffer);
    }

    // Public API: Download PDF for approved order
    if (req.method === 'GET' && pathname.startsWith('/api/download/')) {
      const orderId = pathname.replace('/api/download/', '').trim();
      const order = await storage.getOrder(orderId);
      if (!order) {
        return sendJson(res, 404, { error: 'Order not found.' });
      }
      if (order.status !== 'approved') {
        return sendJson(res, 403, { error: 'Payment is not approved yet.' });
      }
      const product = await storage.getProduct(order.productId);
      if (!product || !product.pdfFileName) {
        return sendJson(res, 404, { error: 'PDF file not found for this product.' });
      }

      const fileObj = await storage.readUploadedFile(`pdfs/${path.basename(product.pdfFileName)}`);
      if (!fileObj) {
        return sendJson(res, 404, { error: 'PDF file not found in storage.' });
      }
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="${path.basename(product.pdfFileName)}"`,
        'Content-Length': fileObj.buffer.length,
      });
      return res.end(fileObj.buffer);
    }

    // Admin API: Get all data
    if (req.method === 'GET' && pathname === '/api/admin/data') {
      const config = await storage.getConfig();
      if (!checkAdminPin(req, config)) {
        return sendJson(res, 401, { error: 'Invalid admin PIN.' });
      }
      const [products, orders, analytics] = await Promise.all([
        storage.getProducts(),
        storage.getOrders(),
        storage.getAnalytics(),
      ]);
      return sendJson(res, 200, { config, products, orders, analytics });
    }

    // Admin API: Reset analytics
    if (req.method === 'POST' && pathname === '/api/admin/analytics/reset') {
      const config = await storage.getConfig();
      if (!checkAdminPin(req, config)) {
        return sendJson(res, 401, { error: 'Invalid admin PIN.' });
      }
      const analytics = await storage.resetAnalytics();
      return sendJson(res, 200, { analytics });
    }

    // Admin API: Update Settings & QR Code
    if (req.method === 'POST' && pathname === '/api/admin/settings') {
      const config = await storage.getConfig();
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
        const saved = await saveDataUrlToStorage(
          body.qrDataUrl,
          'qr',
          'qr',
          ['.png', '.jpg', '.webp', '.svg']
        );
        updated.qrImageUrl = saved.publicUrl;
      } else if (body.clearQr) {
        updated.qrImageUrl = '';
      }

      await storage.saveConfig(updated);
      return sendJson(res, 200, { config: updated });
    }

    // Admin API: Add or Update Product
    if (req.method === 'POST' && pathname === '/api/admin/products') {
      const config = await storage.getConfig();
      if (!checkAdminPin(req, config)) {
        return sendJson(res, 401, { error: 'Invalid admin PIN.' });
      }
      const body = await parseJsonBody(req);

      let productId = body.id ? String(body.id).trim() : '';
      if (!productId) {
        productId =
          String(body.title || 'product')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/(^-|-$)/g, '') || 'pdf-' + Date.now();
      }

      const existing = (await storage.getProduct(productId)) || {};

      let pdfFileName = existing.pdfFileName || 'capgemini-direct-apply-guide.pdf';
      if (body.pdfDataUrl) {
        const savedPdf = await saveDataUrlToStorage(body.pdfDataUrl, 'pdfs', productId, ['.pdf']);
        pdfFileName = savedPdf.filename;
      }

      let coverImageUrl = existing.coverImageUrl || '';
      if (body.coverDataUrl) {
        const savedCover = await saveDataUrlToStorage(
          body.coverDataUrl,
          'covers',
          productId,
          ['.png', '.jpg', '.webp', '.svg']
        );
        coverImageUrl = savedCover.publicUrl;
      }

      const isFree =
        body.isFree !== undefined
          ? Boolean(body.isFree)
          : Number(body.price ?? existing.price ?? 19) <= 0;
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
        coverFit: ['cover', 'contain', 'fill'].includes(body.coverFit)
          ? body.coverFit
          : existing.coverFit || 'cover',
        coverPosition: ['center', 'top', 'bottom'].includes(body.coverPosition)
          ? body.coverPosition
          : existing.coverPosition || 'center',
        coverBadge: String(body.coverBadge || existing.coverBadge || 'PDF DOWNLOAD').trim(),
        coverBrandText: String(
          body.coverBrandText || existing.coverBrandText || body.title || 'Digital PDF'
        ).trim(),
        pdfFileName,
        pagesCount: String(body.pagesCount || existing.pagesCount || 'Digital PDF').trim(),
        faqs:
          Array.isArray(body.faqs) && body.faqs.length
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

      await storage.upsertProduct(nextProduct);
      return sendJson(res, 200, { product: nextProduct });
    }

    // Admin API: Delete Product
    if (req.method === 'DELETE' && pathname.startsWith('/api/admin/products/')) {
      const config = await storage.getConfig();
      if (!checkAdminPin(req, config)) {
        return sendJson(res, 401, { error: 'Invalid admin PIN.' });
      }
      const id = pathname.replace('/api/admin/products/', '').trim();
      await storage.deleteProduct(id);
      return sendJson(res, 200, { ok: true });
    }

    // Admin API: Approve or Reject Order
    if (req.method === 'POST' && pathname.startsWith('/api/admin/orders/') && pathname.endsWith('/status')) {
      const config = await storage.getConfig();
      if (!checkAdminPin(req, config)) {
        return sendJson(res, 401, { error: 'Invalid admin PIN.' });
      }
      const orderId = pathname.replace('/api/admin/orders/', '').replace('/status', '').trim();
      const body = await parseJsonBody(req);
      if (!['approved', 'rejected', 'pending'].includes(body.status)) {
        return sendJson(res, 400, { error: 'Invalid status.' });
      }
      const order = await storage.updateOrderStatus(orderId, body.status);
      if (!order) {
        return sendJson(res, 404, { error: 'Order not found.' });
      }
      return sendJson(res, 200, { order });
    }

    // Serve uploaded images (screenshots, qr, covers) — never raw pdfs directly!
    if (req.method === 'GET' && pathname.startsWith('/uploads/')) {
      const relPath = pathname.replace(/^\/uploads\//, '');
      if (relPath.startsWith('pdfs/')) {
        return sendJson(res, 403, { error: 'Direct PDF access is forbidden.' });
      }
      const fileObj = await storage.readUploadedFile(relPath);
      if (!fileObj) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        return res.end('Not found');
      }
      res.writeHead(200, {
        'Content-Type': fileObj.contentType,
        'Content-Length': fileObj.buffer.length,
      });
      return res.end(fileObj.buffer);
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

    return serveStaticFile(res, path.join(PUBLIC_DIR, 'index.html'));
  } catch (err) {
    console.error('Server error:', err);
    return sendJson(res, 500, { error: err.message || 'Internal Server Error' });
  }
});

storage.initStorage().then(() => {
  server.listen(PORT, () => {
    console.log(`Digital PDF Store running at http://localhost:${PORT}`);
    console.log(`Seller Admin Dashboard at http://localhost:${PORT}/admin`);
  });
});
