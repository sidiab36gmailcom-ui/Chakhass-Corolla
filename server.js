const http = require("http");
const fs = require("fs");
const path = require("path");

const PORT = process.env.PORT || 3000;
const ROOT = __dirname;

const MIME_TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
};

function findToyotaCatalog() {
  const candidates = [
    path.join(ROOT, "catalogue.toyota.json"),
    path.join(ROOT, "catalogs", "toyota.json"),
    path.join(ROOT, "catalogue", "toyota.json"),
  ];

  for (const filePath of candidates) {
    if (fs.existsSync(filePath)) {
      return filePath;
    }
  }
  return null;
}

function sendJson(res, statusCode, payload) {
  res.writeHead(statusCode, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(payload));
}

function serveFile(res, filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] || "application/octet-stream";

  fs.readFile(filePath, (err, data) => {
    if (err) {
      sendJson(res, 500, { error: "تعذر قراءة الملف" });
      return;
    }
    res.writeHead(200, { "Content-Type": contentType });
    res.end(data);
  });
}

const server = http.createServer((req, res) => {
  const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);

  // نقطة فحص جاهزية الخادم على Render
  if (urlPath === "/health") {
    return sendJson(res, 200, { ok: true });
  }

  // مسار API لقراءة كتالوج تويوتا
  if (urlPath === "/api/catalogue/toyota" || urlPath === "/api/catalogs/toyota") {
    const catalogPath = findToyotaCatalog();
    if (!catalogPath) {
      return sendJson(res, 404, { error: "ملف كتالوج تويوتا غير موجود" });
    }

    try {
      const raw = fs.readFileSync(catalogPath, "utf8");
      const parsed = JSON.parse(raw);
      return sendJson(res, 200, parsed);
    } catch (err) {
      return sendJson(res, 500, { error: "صيغة JSON في ملف الكتالوج غير سليمة" });
    }
  }

  // تحديد الملف المطلوب من الجذر
  const safeRelative = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
  const fullPath = path.resolve(ROOT, safeRelative);

  // منع الخروج خارج مجلد المشروع
  if (!fullPath.startsWith(ROOT)) {
    return sendJson(res, 403, { error: "وصول غير مسموح" });
  }

  if (fs.existsSync(fullPath) && fs.statSync(fullPath).isFile()) {
    return serveFile(res, fullPath);
  }

  // دعم مسار بديل إذا كان الكتالوج يُطلب مباشرة كملف
  if (urlPath.endsWith("toyota.json")) {
    const catalogPath = findToyotaCatalog();
    if (catalogPath) {
      return serveFile(res, catalogPath);
    }
  }

  // الرجوع إلى index.html للواجهات
  const indexPath = path.join(ROOT, "index.html");
  if (fs.existsSync(indexPath)) {
    return serveFile(res, indexPath);
  }

  sendJson(res, 404, { error: "الصفحة غير موجودة" });
});

server.listen(PORT, "0.0.0.0", () => {
  console.log(`Server running on port ${PORT}`);
});