async function searchDTC(dtcCode) {
  try {
    const response = await fetch('catalogs/toyota.json');
    const data = await response.json();

    // البحث في عناصر النظام (ECUs)
    const found = data.ecus.flatMap(ecu => ecu.dids || []).find(item => item.did === dtcCode || item.name === dtcCode);

    if (found) {
      return `العطل: ${found.name}
الوصف: ${found.description}`;
    } else {
      return "عذراً، لم يتم العثور على الكود.";
    }
  }
  catch (error) {
    return "تعذر قراءة ملف البيانات.";
  }
}