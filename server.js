(() => {
  const CATALOG_FALLBACK = [
    { code: 'P0A80', title: 'استبدال مجموعة بطارية الهايبرد', system: 'Hybrid Battery', severity: 'مرتفع' },
    { code: 'P3000', title: 'عطل في نظام التحكم بالبطارية', system: 'Hybrid Control', severity: 'مرتفع' },
    { code: 'P0010', title: 'دائرة مشغل توقيت الصمامات (Bank 1)', system: 'Engine / VVT', severity: 'متوسط' },
    { code: 'C1241', title: 'انخفاض جهد مصدر الطاقة في نظام الفرامل/الهايبرد', system: 'Chassis', severity: 'متوسط' },
    { code: 'B1421', title: 'مستشعر الإشعاع الشمسي للمكيف', system: 'Body', severity: 'منخفض' },
    { code: 'U0100', title: 'فقدان الاتصال مع وحدة ECM/PCM', system: 'Network', severity: 'مرتفع' }
  ];

  const state = {
    year: '2017',
    fuel: 'hybrid',
    connected: false,
    catalog: [...CATALOG_FALLBACK],
    live: {
      'RPM': '820 rpm',
      'السرعة': '0 km/h',
      'حرارة التبريد': '88 °C',
      'بطارية HV': '218 V',
      'بطارية 12V': '12.6 V',
      'Fuel Trim': '+1.5%',
      'Load': '18%',
      'MAP': '34 kPa'
    }
  };

  const $ = (id) => document.getElementById(id);

  function esc(v) {
    return String(v ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function setBusy(busy) {
    const bar = $('progressBar');
    if (bar) bar.classList.toggle('busy', Boolean(busy));
  }

  function openSheet(title, html) {
    $('sheetTitle').textContent = title;
    $('sheetBody').innerHTML = html;
    $('sheetBackdrop').classList.add('open');
  }

  function closeSheet() {
    $('sheetBackdrop').classList.remove('open');
  }

  function syncVehicleMeta() {
    const meta = $('vehicleMeta');
    if (meta) meta.textContent = `Corolla • ${state.year} • ${state.fuel.toUpperCase()}`;
  }

  function syncConnectionUI() {
    const btn = $('connectBtn');
    const dockText = $('dockText');
    const btIcon = $('btIcon');
    const elmState = $('elmState');
    const ecuState = $('ecuState');

    if (state.connected) {
      btn.textContent = 'قطع الاتصال';
      btn.classList.add('danger');
      dockText.textContent = `متصل (معاينة/ELM) • Corolla ${state.year}`;
      btIcon.style.color = '#3fb950';
      elmState.textContent = 'متصل';
      elmState.style.color = '#3fb950';
      ecuState.textContent = 'جاهز';
      ecuState.style.color = '#3fb950';
    } else {
      btn.textContent = 'اتصال';
      btn.classList.remove('danger');
      dockText.textContent = 'غير متصل بقطعة OBD-II';
      btIcon.style.color = '#8b949e';
      elmState.textContent = 'غير متصل';
      elmState.style.color = '#9ba3b4';
      ecuState.textContent = 'غير متصل';
      ecuState.style.color = '#9ba3b4';
    }
  }

  async function fetchCatalog() {
    setBusy(true);
    try {
      const url = `/api/catalog?model=corolla&year=${encodeURIComponent(state.year)}&fuel=${encodeURIComponent(state.fuel)}`;
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data) ? data : (data.codes || data.data || []);
        if (list.length) state.catalog = list;
      }
    } catch (_) {
      // يبقى الكتالوج المحلي متاحاً
    } finally {
      setBusy(false);
    }
  }

  async function runDtcScan() {
    const codes = state.catalog.slice(0, 5).map((c) => c.code || 'P0A80');
    let items = [];

    // افتح نافذة فورية ثم حدّثها عند وصول رد الخادم
    openSheet(
      `فحص الأعطال • Corolla ${state.year}`,
      '<p style="color:#9ba3b4;">جاري تحليل الأكواد...</p>'
    );

    setBusy(true);
    try {
      const res = await fetch('/api/diagnose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vehicle: 'Toyota Corolla',
          year: state.year,
          fuel: state.fuel,
          codes
        })
      });
      if (res.ok) {
        const data = await res.json();
        items = Array.isArray(data) ? data : (data.results || data.diagnostics || data.codes || []);
      }
    } catch (_) {
      // fallback below
    } finally {
      setBusy(false);
    }

    if (!items.length) {
      items = codes.map((code) => {
        const found = state.catalog.find((x) => String(x.code || '').toUpperCase() === code) || {};
        return {
          code,
          title: found.title || found.description || 'كود تشخيص مسجل',
          system: found.system || 'OBD-II',
          severity: found.severity || 'متوسط'
        };
      });
    }

    const html = items.map((item) => `
      <div class="dtc-card">
        <h3>${esc(item.code)} — ${esc(item.title)}</h3>
        <p>النظام: ${esc(item.system)} | الخطورة: ${esc(item.severity)}</p>
      </div>
    `).join('');

    openSheet(`نتائج الفحص (${items.length})`, html);
  }

  function renderKeyValueSheet(title, obj) {
    const html = Object.entries(obj)
      .map(([k, v]) => `<div class="row-item"><span>${esc(k)}</span><strong>${esc(v)}</strong></div>`)
      .join('');
    openSheet(title, html);
  }

  function renderCatalogSheet(title, filterFn) {
    const list = filterFn ? state.catalog.filter(filterFn) : state.catalog;
    const html = list.length
      ? list.map((c) => `
          <div class="row-item">
            <div>
              <strong>${esc(c.code)}</strong>
              <div style="color:#9ba3b4;font-size:12px;">${esc(c.system || '')}</div>
            </div>
            <span>${esc(c.title || c.description || '')}</span>
          </div>
        `).join('')
      : '<p style="color:#9ba3b4;">لا توجد أكواد في هذه الفئة.</p>';
    openSheet(title, html);
  }

  function openVehicleSettings() {
    openSheet('إعدادات السيارة', `
      <div class="form-col">
        <label for="cfgYear">سنة الموديل</label>
        <select id="cfgYear">
          <option value="2014" ${state.year === '2014' ? 'selected' : ''}>2014</option>
          <option value="2017" ${state.year === '2017' ? 'selected' : ''}>2017</option>
        </select>
        <label for="cfgFuel">نوع المنظومة</label>
        <select id="cfgFuel">
          <option value="hybrid" ${state.fuel === 'hybrid' ? 'selected' : ''}>Hybrid</option>
          <option value="essence" ${state.fuel === 'essence' ? 'selected' : ''}>Essence</option>
        </select>
        <button id="saveCfgBtn" class="btn" type="button">حفظ وتحديث</button>
      </div>
    `);

    $('saveCfgBtn').addEventListener('click', () => {
      state.year = $('cfgYear').value;
      state.fuel = $('cfgFuel').value;
      syncVehicleMeta();
      syncConnectionUI();
      closeSheet();
      fetchCatalog();
    });
  }

  function handleAction(action) {
    switch (action) {
      case 'dashboard':
        renderKeyValueSheet('لوحة القيادة', {
          'RPM': state.live['RPM'],
          'السرعة': state.live['السرعة'],
          'حرارة التبريد': state.live['حرارة التبريد'],
          'بطارية HV': state.fuel === 'hybrid' ? state.live['بطارية HV'] : 'غير متوفر'
        });
        break;
      case 'dtc':
        runDtcScan();
        break;
      case 'live':
      case 'sensors':
        renderKeyValueSheet(action === 'sensors' ? 'جميع الحساسات' : 'البيانات الحية', state.live);
        break;
      case 'freeze':
        renderKeyValueSheet('اللقطة المجمدة (Freeze Frame)', {
          'الحالة': 'لا توجد لقطة مخزنة حالياً',
          'المركبة': `Toyota Corolla ${state.year}`
        });
        break;
      case 'ecu':
        renderKeyValueSheet('معلومات ECU', {
          'الطراز': 'Toyota Corolla',
          'السنة': state.year,
          'المنظومة': state.fuel.toUpperCase(),
          'البروتوكول': 'ISO 15765-4 CAN'
        });
        break;
      case 'battery':
        renderKeyValueSheet('بطارية الهايبرد والجهد', {
          'بطارية HV': state.fuel === 'hybrid' ? state.live['بطارية HV'] : 'غير متوفر (Essence)',
          'بطارية 12V': state.live['بطارية 12V'],
          'الوضع': state.connected ? 'متصل' : 'معاينة'
        });
        break;
      case 'codes-p':
        renderCatalogSheet('أكواد P (المحرك والهايبرد)', (c) => String(c.code || '').toUpperCase().startsWith('P'));
        break;
      case 'codes-bcu':
        renderCatalogSheet('أكواد B / C / U', (c) => /^[BCU]/i.test(String(c.code || '')));
        break;
      case 'vehicle':
        openVehicleSettings();
        break;
      default:
        break;
    }
  }

  document.addEventListener('DOMContentLoaded', () => {
    syncVehicleMeta();
    syncConnectionUI();

    document.querySelectorAll('.tile[data-action]').forEach((btn) => {
      btn.addEventListener('click', () => handleAction(btn.dataset.action));
    });

    $('connectBtn').addEventListener('click', () => {
      state.connected = !state.connected;
      syncConnectionUI();
    });

    $('refreshBtn').addEventListener('click', fetchCatalog);
    $('sheetClose').addEventListener('click', closeSheet);
    $('sheetBackdrop').addEventListener('click', (e) => {
      if (e.target === $('sheetBackdrop')) closeSheet();
    });

    fetchCatalog();
  });
})();