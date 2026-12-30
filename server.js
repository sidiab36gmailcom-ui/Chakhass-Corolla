const fs = require("fs");
const path = require("path");

const DEFAULT_CATALOG_PATH = path.join(__dirname, "catalogs", "toyota.json");

const SEVERITY_LABELS = {
  critical: "خطير جداً — يجب الفحص والتوقف الفوري",
  high: "مرتفع — يحتاج فحصاً عاجلاً",
  medium: "متوسط — يفضل الفحص قريباً",
  low: "منخفض — غير خطير حالياً"
};

function normalizeEngine(engine) {
  const val = String(engine || "").toLowerCase();
  if (val.includes("hybrid")) return "hybrid";
  if (val.includes("diesel") || val.includes("d-4d")) return "diesel";
  return "essence";
}

function loadToyotaCatalog(catalogPath = DEFAULT_CATALOG_PATH) {
  const raw = fs.readFileSync(catalogPath, "utf8");
  const parsed = JSON.parse(raw);
  const codes = Array.isArray(parsed)
    ? parsed
    : Array.isArray(parsed.codes)
    ? parsed.codes
    : [];

  return {
    metadata: parsed.metadata || { make: "Toyota", model_years: [2014, 2017] },
    codes
  };
}

function isCodeCompatibleWithVehicle(item, yearNum, engineKey) {
  const years = Array.isArray(item.model_years) ? item.model_years : [2014, 2017];
  const yearMatch = !yearNum || years.includes(yearNum);
  if (!yearMatch) return false;

  const systemText = `${item.system || ""} ${item.title || ""}`.toLowerCase();
  const isHybridOnly = systemText.includes("hybrid");

  if (engineKey === "diesel" && isHybridOnly) return false;
  if (engineKey === "essence" && isHybridOnly) return false;
  return true;
}

function buildMechanicReport({ year = "2014", engine = "Essence (1.6L / 1.8L)", codes = [], catalogPath }) {
  const yearNum = Number(year) === 2017 ? 2017 : 2014;
  const engineKey = normalizeEngine(engine);
  const { metadata, codes: catalog } = loadToyotaCatalog(catalogPath);

  const requested = (Array.isArray(codes) ? codes : [])
    .map((c) => String(c || "").trim().toUpperCase())
    .filter(Boolean);

  const items = requested.map((code) => {
    const found = catalog.find((item) => String(item.code || "").toUpperCase() === code);
    if (!found) {
      return {
        code,
        found_in_catalog: false,
        compatible_with_vehicle: false,
        severity: "medium",
        severity_label: SEVERITY_LABELS.medium,
        problem: `الكود ${code} غير موجود في كتالوج تويوتا (2014/2017) الحالي.`,
        causes: ["كود خاص بفئة أو سوق غير مدرج في الملف المحلي"],
        fix_steps: ["يلزم فحص بجهاز Techstream أو مراجعة دليل الصيانة الخاص بالمركبة"]
      };
    }

    const compatible = isCodeCompatibleWithVehicle(found, yearNum, engineKey);
    const severity = found.severity || "medium";

    return {
      code: found.code,
      class: found.class || code[0] || "P",
      system: found.system || "General",
      found_in_catalog: true,
      compatible_with_vehicle: compatible,
      compatibility_note: compatible
        ? `متوافق مع Toyota Corolla ${yearNum} (${engine})`
        : `تنبيه: هذا الكود يخص أنظمة Hybrid ولا ينطبق عادةً على فئة ${engine} في موديل ${yearNum}.`,
      severity,
      severity_label: SEVERITY_LABELS[severity] || SEVERITY_LABELS.medium,
      problem: found.title || "عطل مسجل في وحدة التحكم",
      symptoms: found.symptoms || [],
      causes: found.causes || [],
      fix_steps: found.check_steps || []
    };
  });

  return {
    vehicle: {
      make: "Toyota",
      model: "Corolla",
      year: yearNum,
      engine,
      engine_key: engineKey
    },
    catalog_total: catalog.length,
    generated_at: new Date().toISOString(),
    metadata,
    count: items.length,
    items
  };
}

module.exports = {
  loadToyotaCatalog,
  buildMechanicReport
};