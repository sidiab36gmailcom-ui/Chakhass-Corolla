document.addEventListener('DOMContentLoaded', () => {
  const FALLBACK_CATALOG = [
    { code: 'P0A80', title: 'استبدال مجموعة بطارية الهايبرد', system: 'Hybrid Battery', severity: 'مرتفع' },
    { code: 'P3000', title: 'عطل في نظام التحكم ببطارية الهايبرد', system: 'Hybrid Control', severity: 'مرتفع' },
    { code: 'P0010', title: 'دائرة مشغل توقيت الصمامات (Bank 1)', system: 'Engine / VVT', severity: 'متوسط' },
    { code: 'C1241', title: 'انخفاض جهد مصدر الطاقة في نظام ABS/Hybrid', system: 'Chassis / Brake', severity: 'متوسط' },
    { code: 'B1421', title: 'عطل في مستشعر الإشعاع الشمسي للمكيف', system: 'Body / HVAC', severity: 'منخفض' },
    { code: 'U0100', title: 'فقدان الاتصال مع وحدة ECM/PCM', system: 'Network / CAN', severity: 'مرتفع' }
  ];

  let selectedYear = '2017';
  let selectedFuel = 'hybrid';
  let isConnected = false;
  let catalogData = [...FALLBACK_CATALOG];

  const liveData = {
    'RPM': '820 rpm',
    'Speed': '0 km/h',
    'Coolant': '88 °C',
    'HV Battery': '218 V',
    '12V Battery': '12.6 V',
    'Fuel Trim': '+1.5%'
  };

  const modalBackdrop = document.getElementById('modalBackdrop');
  const closeModalBtn = document.getElementById('closeModalBtn');
  const toggleConnectionBtn = document.getElementById('toggleConnectionBtn');
  const refreshCatalogBtn = document.getElementById('refreshCatalogBtn');

  updateVehicleBadge();
  loadCatalog();

  document.querySelectorAll('.grid-tile').forEach((tile) => {
    tile.addEventListener('click', () => {
      const action = tile.getAttribute('data-action');
      handleTileAction(action);
    });
  });

  toggleConnectionBtn.addEventListener('click', toggleConnection);
  refreshCatalogBtn.addEventListener('click', loadCatalog);
  closeModalBtn.addEventListener('click', hideModal);

  modalBackdrop.addEventListener('click', (e) => {
    if (e.target === modalBackdrop) hideModal();
  });

  function updateVehicleBadge() {
    const badge = document.getElementById('vehicleBadge');
    if (badge) {
      badge.textContent = `${selectedYear} • ${selectedFuel.toUpperCase()}`;
    }
  }

  function showLoading(active) {
    const bar = document.getElementById('loadingBar');
    if (!bar) return;
    bar.classList.toggle('active', Boolean(active));
  }

  async function loadCatalog() {
    showLoading(true);
    try {
      const url = `/api/catalog?model=corolla&year=${encodeURIComponent(selectedYear)}&fuel=${encodeURIComponent(selectedFuel)}`;
      const res = await fetch(url);
      if (res.ok) {
        const data = await res.json();
        const list = Array.isArray(data) ? data : (data.codes || data.data || []);
        if (list.length > 0) {
          catalogData = list;
        }
      }
    } catch (err) {
      console.warn('تعذر جلب الكتالوج من الخادم، استخدام القائمة الافتراضية:', err);
    } finally {
      showLoading(false);
    }
  }

  async function handleTileAction(action) {
    switch (action) {
      case 'scan':
        await runFullScan();
        break;
      case 'live':
        showLiveDataModal();
        break;
      case 'battery':
        showBatteryModal();
        break;
      case 'code-p':
        showCatalogModal('P');
        break;
      case 'code-bcu':
        showCatalogModal('BCU');
        break;
      case 'settings':
        showSettingsModal();
        break;
      default:
        break;
    }
  }

  async function runFullScan() {
    showLoading(true);
    const codes = catalogData.slice(0, 5).map((c) => c.code || 'P0A80');
    let results = [];

    try {
      const res = await fetch('/api/diagnose', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          vehicle: 'Toyota Corolla',
          year: selectedYear,
          fuel: selectedFuel,
          codes
        })
      });
      if (res.ok) {
        const data = await res.json();
        results = Array.isArray(data) ? data : (data.results || data.diagnostics || data.codes || []);
      }
    } catch (err) {
      console.warn('تعذر الاتصال بـ /api/diagnose، عرض مطابقة الكتالوج:', err);
    } finally {
      showLoading(false);
    }

    if (!results.length) {
      results = codes.map((code) => {
        const match = catalogData.find((item) => (item.code || '').toUpperCase() === String(code).toUpperCase()) || {};
        return {
          code,
          title: match.title || match.description || 'كود تشخيص مسجل',
          system: match.system || inferSystem(code),
          severity: match.severity || 'متوسط'
        };
      });
    }

    const html = results.map((item) => `
      <div class="fault-item">
        <h4>${escapeHtml(item.code || '')} — ${escapeHtml(item.title || 'تفاصيل العطل')}</h4>
        <p>النظام: ${escapeHtml(item.system || inferSystem(item.code || ''))} | الخطورة: ${escapeHtml(item.severity || 'غير محددة')}</p>
      </div>
    `).join('');

    showModal(`نتائج الفحص (${results.length}) • Corolla ${selectedYear}`, html || '<p>لا توجد أعطال مسجلة.</p>');
  }

  function inferSystem(code) {
    const first = String(code).trim().toUpperCase().charAt(0);
    if (first === 'P') return 'المحرك والهايبرد (Powertrain)';
    if (first === 'B') return 'الهيكل والمقصورة (Body)';
    if (first === 'C') return 'الشاسيه والفرامل (Chassis)';
    if (first === 'U') return 'شبكة الاتصال (Network)';
    return 'عام';
  }

  function showLiveDataModal() {
    const html = `<ul class="list-data">${
      Object.entries(liveData)
        .map(([k, v]) => `<li><strong>${escapeHtml(k)}</strong><span>${escapeHtml(v)}</span></li>`)
        .join('')
    }</ul>`;
    showModal('البيانات الحية (Live Data)', html);
  }

  function showBatteryModal() {
    const isHybrid = selectedFuel === 'hybrid';
    const html = `<ul class="list-data">
      <li><strong>جهد البطارية الرئيسية (HV)</strong><span>${isHybrid ? liveData['HV Battery'] : 'غير متوفر (Essence)'}</span></li>
      <li><strong>بطارية 12V</strong><span>${liveData['12V Battery']}</span></li>
      <li><strong>حالة المنظومة</strong><span>${isConnected ? 'قراءة مباشرة' : 'وضع معاينة'}</span></li>
    </ul>`;
    showModal('بطارية الهايبرد والجهد', html);
  }

  function showCatalogModal(filterMode) {
    let filtered = catalogData;
    if (filterMode === 'P') {
      filtered = catalogData.filter((c) => String(c.code || '').toUpperCase().startsWith('P'));
    } else if (filterMode === 'BCU') {
      filtered = catalogData.filter((c) => /^[BCU]/i.test(String(c.code || '')));
    }

    const html = filtered.length
      ? `<ul class="catalog-list">${
          filtered
            .map((item) => `<li><strong>${escapeHtml(item.code || '')}</strong><span>${escapeHtml(item.title || item.description || '')}</span></li>`)
            .join('')
        }</ul>`
      : '<p>لا توجد أكواد مطابقة في الكتالوج الحالي.</p>';

    const title = filterMode === 'P'
      ? 'أكواد الفئة P'
      : filterMode === 'BCU'
        ? 'أكواد الفئات B / C / U'
        : 'الكتالوج الكامل';
    showModal(title, html);
  }

  function showSettingsModal() {
    const html = `
      <div class="settings-form">
        <label for="selectYear">سنة الموديل:</label>
        <select id="selectYear">
          <option value="2014" ${selectedYear === '2014' ? 'selected' : ''}>2014</option>
          <option value="2017" ${selectedYear === '2017' ? 'selected' : ''}>2017</option>
        </select>

        <label for="selectFuel">نوع المنظومة:</label>
        <select id="selectFuel">
          <option value="hybrid" ${selectedFuel === 'hybrid' ? 'selected' : ''}>Hybrid</option>
          <option value="essence" ${selectedFuel === 'essence' ? 'selected' : ''}>Essence</option>
        </select>

        <button id="saveSettingsBtn" class="action-btn" type="button">حفظ وتحديث الكتالوج</button>
      </div>
    `;
    showModal('إعدادات المركبة', html);

    document.getElementById('saveSettingsBtn').addEventListener('click', () => {
      selectedYear = document.getElementById('selectYear').value;
      selectedFuel = document.getElementById('selectFuel').value;
      updateVehicleBadge();
      if (isConnected) {
        document.getElementById('connectionStatus').textContent = `متصل عبر ELM327 • Corolla ${selectedYear}`;
      }
      hideModal();
      loadCatalog();
    });
  }

  function toggleConnection() {
    const statusEl = document.getElementById('connectionStatus');
    const iconEl = document.getElementById('connectionIcon');
    const btnEl = document.getElementById('toggleConnectionBtn');

    if (!isConnected) {
      isConnected = true;
      statusEl.textContent = `متصل عبر ELM327 • Corolla ${selectedYear}`;
      iconEl.style.color = '#69f0ae';
      btnEl.textContent = 'قطع';
    } else {
      isConnected = false;
      statusEl.textContent = 'غير متصل بقطعة OBD-II';
      iconEl.style.color = '#808080';
      btnEl.textContent = 'اتصال';
    }
  }

  function showModal(title, bodyHtml) {
    document.getElementById('modalTitle').textContent = title;
    document.getElementById('modalBody').innerHTML = bodyHtml;
    modalBackdrop.classList.remove('hidden');
  }

  function hideModal() {
    modalBackdrop.classList.add('hidden');
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }
});