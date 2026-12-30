const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const catalogPath = path.join(__dirname, "catalogs", "toyota.json");

app.use(express.json({ limit: "1mb" }));

// السماح لـ index.html أو تطبيق APK بالاتصال بـ Render
app.use((req, res, next) => {
  res.header("Access-Control-Allow-Origin", "*");
  res.header("Access-Control-Allow-Methods", "GET, POST, OPTIONS");
  res.header("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

// خدمة الملفات الثابتة للمشروع
app.use(express.static(__dirname));

function readCatalog() {
  const raw = fs.readFileSync(catalogPath, "utf8");
  const data = JSON.parse(raw);
  return Array.isArray(data) ? data : (Array.isArray(data.codes) ? data.codes : []);
}

// فحص صحة الخادم والكتالوج
app.get("/api/health", (req, res) => {
  try {
    const catalog = readCatalog();
    res.json({ status: "ok", codesCount: catalog.length });
  } catch (err) {
    res.status(500).json({ status: "error", message: "تعذر قراءة الكتالوج" });
  }
});

// فحص كود واحد
app.get("/api/dtc/:code", (req, res) => {
  try {
    const catalog = readCatalog();
    const target = String(req.params.code || "").trim().toUpperCase();
    const found = catalog.find((item) => String(item.code || "").toUpperCase() === target);
    if (!found) {
      return res.status(404).json({ error: "Code not found", code: target });
    }
    return res.json(found);
  } catch (err) {
    return res.status(500).json({ error: "Failed to read catalog" });
  }
});

// استقبال مصفوفة أكواد دفعة واحدة (المسار المقابل لـ POST في index.html)
app.post("/api/diagnose", (req, res) => {
  try {
    const catalog = readCatalog();
    const incoming = Array.isArray(req.body?.codes) ? req.body.codes : [];

    const results = incoming.map((code) => {
      const upper = String(code || "").trim().toUpperCase();
      const found = catalog.find((item) => String(item.code || "").toUpperCase() === upper);
      return (
        found || {
          code: upper,
          severity: "medium",
          title: "كود غير موجود في الكتالوج الحالي",
          causes: [],
          check_steps: ["يلزم فحص بجهاز تشخيص متخصص أو تحديث الكتالوج"]
        }
      );
    });

    return res.json({
      year: req.body?.year || "2014",
      engine: req.body?.engine || "Essence (1.6L / 1.8L)",
      count: results.length,
      results
    });
  } catch (err) {
    return res.status(500).json({ error: "Diagnose failed" });
  }
});

app.listen(PORT, () => {
  console.log(`DiagHass server running on port ${PORT}`);
});