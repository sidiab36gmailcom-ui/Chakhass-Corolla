const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const ROOT = __dirname;

app.use(express.json());

function findToyotaCatalog() {
  const candidates = [
    path.join(ROOT, "catalogue", "toyota.json"),
    path.join(ROOT, "catalogue.toyota.json"),
    path.join(ROOT, "catalogs", "toyota.json"),
  ];

  for (const filePath of candidates) {
    if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
      return filePath;
    }
  }
  return null;
}

function readToyotaCatalog(res) {
  const catalogPath = findToyotaCatalog();
  if (!catalogPath) {
    return res.status(404).json({ error: "ملف كتالوج تويوتا غير موجود" });
  }

  fs.readFile(catalogPath, "utf8", (err, raw) => {
    if (err) {
      return res.status(500).json({ error: "تعذر قراءة ملف الكتالوج" });
    }
    try {
      const data = JSON.parse(raw);
      return res.status(200).json(data);
    } catch (parseErr) {
      return res.status(500).json({ error: "صيغة JSON في ملف الكتالوج غير سليمة" });
    }
  });
}

// فحص جاهزية الخادم على Render
app.get("/health", (req, res) => {
  res.status(200).json({ ok: true });
});

// مسارات الكتالوج لتوافق أي استدعاء من script.js
app.get("/api/catalogue/toyota", (req, res) => readToyotaCatalog(res));
app.get("/catalogue/toyota.json", (req, res) => readToyotaCatalog(res));
app.get("/catalogue.toyota.json", (req, res) => readToyotaCatalog(res));

// خدمة ملفات الواجهة الثابتة (index.html, script.js, CSS, الصور)
app.use(express.static(ROOT, { index: false }));

// الصفحة الرئيسية
app.get("/", (req, res) => {
  const indexPath = path.join(ROOT, "index.html");
  if (!fs.existsSync(indexPath)) {
    return res.status(404).send("index.html غير موجود");
  }
  res.sendFile(indexPath);
});

// معالجة المسارات غير الموجودة للواجهة الأمامية
app.use((req, res) => {
  const indexPath = path.join(ROOT, "index.html");
  if (fs.existsSync(indexPath)) {
    return res.sendFile(indexPath);
  }
  res.status(404).json({ error: "غير موجود" });
});

// منع إيقاف العملية بسبب أخطاء غير متوقعة
process.on("uncaughtException", (err) => {
  console.error("Uncaught Exception:", err);
});

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled Rejection:", reason);
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`diaghass-toyota-server running on port ${PORT}`);
});