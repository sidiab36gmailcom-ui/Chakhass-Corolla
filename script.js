let dtcDatabase = [];

const TOYOTA_STATE = {
  year: "2017",
  engine: "Hybrid",
  catalogUrl: "/catalogue/toyota.json",
  apiCatalogUrl: "/api/catalog",
  apiDiagnoseUrl: "/api/diagnose",
};

function buildCatalogQuery(year = TOYOTA_STATE.year, engine = TOYOTA_STATE.engine) {
  const params = new URLSearchParams({
    year: String(year || "2017"),
    engine: String(engine || "Hybrid"),
  });
  return `?${params.toString()}`;
}

async function loadToyotaDTCs(options = {}) {
  const year = options.year ?? TOYOTA_STATE.year;
  const engine = options.engine ?? TOYOTA_STATE.engine;
  TOYOTA_STATE.year = String(year);
  TOYOTA_STATE.engine = String(engine);

  const fetchOpts = {
    cache: "no-store",
    headers: {
      "Cache-Control": "no-cache, no-store, must-revalidate",
      Pragma: "no-cache",
    },
  };

  // 1) المحاولة الأساسية: مسار الخادم المفلتر حسب السنة والمحرك
  try {
    const apiRes = await fetch(
      `${TOYOTA_STATE.apiCatalogUrl}${buildCatalogQuery(year, engine)}`,
      fetchOpts
    );
    if (apiRes.ok) {
      const apiData = await apiRes.json();
      if (Array.isArray(apiData.codes) && apiData.codes.length > 0) {
        dtcDatabase = apiData.codes;
        return dtcDatabase;
      }
    }
  } catch (_) {}

  // 2) المسار المباشر المعتمد في server.js
  const endpoints = [
    "/catalogue/toyota.json",
    "/api/catalogue/toyota",
    "./catalogs/toyota.json",
  ];

  let lastError = null;

  for (const endpoint of endpoints) {
    try {
      const res = await fetch(endpoint, fetchOpts);
      if (!res.ok) {
        lastError = new Error(`HTTP ${res.status} من ${endpoint}`);
        continue;
      }
      const data = await res.json();
      const codes = Array.isArray(data)
        ? data
        : Array.isArray(data.codes)
        ? data.codes
        : [];

      if (codes.length > 0) {
        dtcDatabase = codes;
        TOYOTA_STATE.catalogUrl = endpoint;
        return dtcDatabase;
      }
    } catch (err) {
      lastError = err;
    }
  }

  throw lastError || new Error("تعذر تحميل ملف كتالوج تويوتا من الخادم");
}

function findDTC(codeInput) {
  const normalized = String(codeInput || "").trim().toUpperCase();
  if (!normalized) return null;

  const found =
    dtcDatabase.find(
      (item) => String(item.code || "").trim().toUpperCase() === normalized
    ) || null;

  if (!found) return null;

  const isHybrid = TOYOTA_STATE.engine.toLowerCase().includes("hybrid");
  const isHybridOnly = Boolean(found.hybrid_only);

  return {
    ...found,
    code: normalized,
    fix_steps: Array.isArray(found.fix_steps)
      ? found.fix_steps
      : Array.isArray(found.check_steps)
      ? found.check_steps
      : [],
    compatible_with_vehicle: isHybridOnly ? isHybrid : true,
  };
}

async function diagnoseToyotaCodes(codes = [], options = {}) {
  const year = String(options.year ?? TOYOTA_STATE.year);
  const engine = String(options.engine ?? TOYOTA_STATE.engine);
  const normalizedCodes = [
    ...new Set(
      (Array.isArray(codes) ? codes : [])
        .map((c) => String(c || "").trim().toUpperCase())
        .filter(Boolean)
    ),
  ];

  if (!normalizedCodes.length) return [];

  try {
    const res = await fetch(TOYOTA_STATE.apiDiagnoseUrl, {
      method: "POST",
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ year, engine, codes: normalizedCodes }),
    });
    if (res.ok) {
      const report = await res.json();
      if (Array.isArray(report.items)) {
        return report.items;
      }
    }
  } catch (_) {}

  if (!dtcDatabase.length) {
    await loadToyotaDTCs({ year, engine });
  }

  return normalizedCodes.map((code) => {
    const found = findDTC(code);
    if (found) {
      return {
        code: found.code,
        found_in_catalog: true,
        compatible_with_vehicle: found.compatible_with_vehicle,
        severity: found.severity || "medium",
        problem: found.problem || found.title || "عطل مسجل",
        causes: Array.isArray(found.causes) ? found.causes : [],
        fix_steps: found.fix_steps,
      };
    }
    return {
      code,
      found_in_catalog: false,
      compatible_with_vehicle: false,
      severity: "medium",
      problem: `الكود ${code} غير مدرج في الكتالوج الحالي`,
      causes: [],
      fix_steps: ["يلزم فحص بجهاز تشخيص متخصص"],
    };
  });
}

async function clearToyotaClientCache() {
  if ("serviceWorker" in navigator) {
    const regs = await navigator.serviceWorker.getRegistrations();
    await Promise.all(regs.map((r) => r.unregister()));
  }
  if ("caches" in window) {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
  }
}

if (typeof window !== "undefined") {
  window.TOYOTA_STATE = TOYOTA_STATE;
  window.loadToyotaDTCs = loadToyotaDTCs;
  window.findDTC = findDTC;
  window.diagnoseToyotaCodes = diagnoseToyotaCodes;
  window.clearToyotaClientCache = clearToyotaClientCache;
}