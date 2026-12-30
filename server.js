const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const ROOT = __dirname;

app.use(express.json({ limit: "1mb" }));

// السماح بالوصول من الواجهة الأمامية على Render أو محلياً
app.use((req, res, next) => {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "GET,POST,OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "Content-Type");
  if (req.method === "OPTIONS") return res.sendStatus(204);
  next();
});

function findToyotaCatalog() {
  const candidates = [
    path.join(ROOT, "catalogue", "toyota.json"),
    path.join(ROOT, "catalogs", "toyota.json"),
    path.join(ROOT, "catalogue.toyota.json"),
    path.join(ROOT, "toyota.json"),
  ];

  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath) && fs.statSync(filePath).isFile()) {
        return filePath;
      }
    } catch (_) {}
  }
  return null;
}

function loadCatalogData() {
  const catalogPath = findToyotaCatalog();
  if (!catalogPath) {
    return { error: "ملف كتالوج تويوتا غير موجود", status: 404, path: null, codes: [] };
  }

  try {
    const raw = fs.readFileSync(catalogPath, "utf8");
    const parsed = JSON.parse(raw);
    const codes = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed.codes)
      ? parsed.codes
      : [];
    return { error: null, status: 200, path: catalogPath, rawData: parsed, codes };
  } catch (err) {
    return {
      error: "صيغة JSON في ملف الكتالوج غير سليمة",
      status: 500,
      path: catalogPath,
      codes: [],
    };
  }
}

function normalizeYear(year) {
  const y = String(year || "").trim();
  return y || "2017";
}

function isHybridEngine(engine) {
  return String(engine || "").toLowerCase().includes("hybrid");
}

function evaluateCompatibility(item, year, engine) {
  const y = normalizeYear(year);
  const hybrid = isHybridEngine(engine);
  const code = String(item.code || "").toUpperCase();
  const isHybridCode =
    code.startsWith("P0A") ||
    code.startsWith("P30") ||
    Boolean(item.hybrid_only);

  const years = Array.isArray(item.years) ? item.years.map(String) : null;
  const yearMatch = !years || years.includes(y);

  let compatible = yearMatch;
  let note = `متوافق مع Toyota Corolla ${y} (${engine || "غير محدد"})`;

  if (isHybridCode && !hybrid) {
    compatible = false;
    note = `هذا الكود خاص بنظام Hybrid ولا يطابق محرك البنزين/الديزل المختار`;
  } else if (!yearMatch) {
    compatible = false;
    note = `الكود مسجل لسنوات أخرى (${years.join(", ")}) وليس بالضرورة لـ ${y}`;
  } else if (hybrid && isHybridCode) {
    note = `متوافق مباشرة مع Toyota Corolla ${y} Hybrid`;
  }

  return { compatible_with_vehicle: compatible, compatibility_note: note };
}

// فحص جاهزية الخادم على Render
app.get("/health", (req, res) => {
  const cat = loadCatalogData();
  res.status(200).json({
    ok: true,
    catalogFound: !cat.error,
    catalogCount: cat.codes.length,
  });
});

// إرجاع ملف الكتالوج الخام (متوافق مع أي استدعاء قديم أو جديد)
function sendRawCatalog(res) {
  const cat = loadCatalogData();
  if (cat.error) {
    return res.status(cat.status).json({ error: cat.error });
  }
  res.setHeader("Cache-Control", "no-store");
  if (Array.isArray(cat.rawData)) {
    return res.status(200).json({ codes: cat.rawData });
  }
  return res.status(200).json(cat.rawData);
}

app.get("/api/catalogue/toyota", (req, res) => sendRawCatalog(res));
app.get("/catalogue/toyota.json", (req, res) => sendRawCatalog(res));
app.get("/catalogs/toyota.json", (req, res) => sendRawCatalog(res));
app.get("/catalogue.toyota.json", (req, res) => sendRawCatalog(res));

// نقطة الكتالوج المفلترة التي تستدعيها الواجهة
app.get("/api/catalog", (req, res) => {
  const cat = loadCatalogData();
  if (cat.error) {
    return res.status(cat.status).json({ error: cat.error, codes: [] });
  }

  const year = normalizeYear(req.query.year);
  const engine = String(req.query.engine || "Hybrid");

  const filtered = cat.codes.map((item) => {
    const compat = evaluateCompatibility(item, year, engine);
    return {
      ...item,
      code: String(item.code || "").toUpperCase(),
      ...compat,
    };
  });

  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json({
    make: "Toyota",
    model: "Corolla",
    year,
    engine,
    codes: filtered,
  });
});

// تشخيص قائمة أكواد حسب السنة ونوع المحرك
app.post("/api/diagnose", (req, res) => {
  const cat = loadCatalogData();
  if (cat.error) {
    return res.status(cat.status).json({ error: cat.error, items: [] });
  }

  const year = normalizeYear(req.body && req.body.year);
  const engine = String((req.body && req.body.engine) || "Hybrid");
  const inputCodes = Array.isArray(req.body && req.body.codes) ? req.body.codes : [];

  const normalizedCodes = [...new Set(
    inputCodes.map((c) => String(c || "").trim().toUpperCase()).filter(Boolean)
  )];

  const items = normalizedCodes.map((code) => {
    const found = cat.codes.find(
      (c) => String(c.code || "").trim().toUpperCase() === code
    );

    if (!found) {
      return {
        code,
        found_in_catalog: false,
        compatible_with_vehicle: false,
        compatibility_note: "غير موجود في الكتالوج الحالي",
        severity: "medium",
        problem: `الكود ${code} غير مدرج في الكتالوج الحالي`,
        causes: [],
        fix_steps: ["يلزم فحص بجهاز تشخيص متخصص"],
      };
    }

    const compat = evaluateCompatibility(found, year, engine);
    return {
      code: String(found.code || code).toUpperCase(),
      found_in_catalog: true,
      ...compat,
      severity: found.severity || "medium",
      problem: found.problem || found.title || "عطل مسجل",
      causes: Array.isArray(found.causes) ? found.causes : [],
      fix_steps: Array.isArray(found.fix_steps)
        ? found.fix_steps
        : Array.isArray(found.check_steps)
        ? found.check_steps
        : [],
    };
  });

  res.setHeader("Cache-Control", "no-store");
  return res.status(200).json({
    make: "Toyota",
    model: "Corolla",
    year,
    engine,
    items,
  });
});

// خدمة ملفات الواجهة الثابتة (index.html, script.js, sw.js, CSS, الصور)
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

process.on("uncaughtException", (err) => {
  console.error("Uncaught Exception:", err);
});

process.on("unhandledRejection", (reason) => {
  console.error("Unhandled Rejection:", reason);
});

app.listen(PORT, "0.0.0.0", () => {
  console.log(`diaghass-toyota-server running on port ${PORT}`);
});