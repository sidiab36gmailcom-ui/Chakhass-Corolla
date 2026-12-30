let dtcDatabase = [];

async function loadToyotaDTCs() {
  const res = await fetch("./catalogs/toyota.json");
  if (!res.ok) throw new Error("تعذر تحميل ملف catalogs/toyota.json");
  const data = await res.json();
  dtcDatabase = Array.isArray(data.codes) ? data.codes : [];
  return dtcDatabase;
}

function findDTC(codeInput) {
  const normalized = String(codeInput || "").trim().toUpperCase();
  return dtcDatabase.find((item) => item.code === normalized) || null;
}