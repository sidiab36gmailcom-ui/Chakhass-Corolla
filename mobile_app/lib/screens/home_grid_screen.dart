import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import '../services/elm327_protocol.dart';
import '../services/obd_transport.dart';

class HomeGridScreen extends StatefulWidget {
  final String backendBaseUrl;

  const HomeGridScreen({
    super.key,
    required this.backendBaseUrl,
  });

  @override
  State<HomeGridScreen> createState() => _HomeGridScreenState();
}

class _HomeGridScreenState extends State<HomeGridScreen> {
  final Elm327Protocol _protocol = Elm327Protocol();
  final ObdTransport _transport = ObdTransport();

  bool _isConnected = false;
  bool _isBusy = false;
  String _connectionStatus = 'غير متصل بقطعة OBD-II';
  String _selectedYear = '2017';
  String _selectedFuel = 'hybrid';
  List> _catalogCodes = [];
  List> _detectedFaults = [];
  Map<String, String> _liveData = {
    'RPM': '820 rpm',
    'Speed': '0 km/h',
    'Coolant': '88 °C',
    'HV Battery': '218 V',
    '12V Battery': '12.6 V',
    'Fuel Trim': '+1.5%',
  };

  @override
  void initState() {
    super.initState();
    _loadCatalog();
  }

  Future<void> _loadCatalog() async {
    setState(() => _isBusy = true);
    try {
      final uri = Uri.parse(
        '${widget.backendBaseUrl}/api/catalog?model=corolla&year=$_selectedYear&fuel=$_selectedFuel',
      );
      final res = await http.get(uri).timeout(const Duration(seconds: 15));
      if (res.statusCode == 200) {
        final decoded = jsonDecode(res.body);
        final List<dynamic> list = decoded is List
            ? decoded
            : (decoded['codes'] ?? decoded['data'] ?? []);
        setState(() {
          _catalogCodes = list
              .map>((e) => Map<String, dynamic>.from(e as Map))
              .toList();
        });
      }
    } catch (_) {
      // نبقي الواجهة قابلة للاستخدام حتى في حال تعذر الوصول للخادم مؤقتاً
    } finally {
      if (mounted) setState(() => _isBusy = false);
    }
  }

  Future<void> _toggleConnection() async {
    setState(() => _isBusy = true);
    try {
      if (!_isConnected) {
        final ok = await _transport.connect();
        if (ok) {
          await _protocol.initialize(_transport);
          setState(() {
            _isConnected = true;
            _connectionStatus = 'متصل عبر ELM327 • Corolla $_selectedYear Hybrid';
          });
        } else {
          setState(() {
            _connectionStatus = 'تعذر الاتصال بالقطعة (وضع المعاينة متاح)';
          });
        }
      } else {
        await _transport.disconnect();
        setState(() {
          _isConnected = false;
          _connectionStatus = 'غير متصل بقطعة OBD-II';
        });
      }
    } catch (e) {
      setState(() => _connectionStatus = 'خطأ اتصال: $e');
    } finally {
      if (mounted) setState(() => _isBusy = false);
    }
  }

  Future<void> _runFullScan() async {
    setState(() => _isBusy = true);
    try {
      List<String> dtcCodes = [];
      if (_isConnected) {
        dtcCodes = await _protocol.readTroubleCodes(_transport);
      }

      if (dtcCodes.isEmpty) {
        dtcCodes = _catalogCodes.isNotEmpty
            ? _catalogCodes
                .take(5)
                .map((c) => (c['code'] ?? c['dtc'] ?? 'P0A80').toString())
                .toList()
            : ['P0A80', 'P3000', 'C1241', 'B1421', 'U0100'];
      }

      final uri = Uri.parse('${widget.backendBaseUrl}/api/diagnose');
      final res = await http
          .post(
            uri,
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({
              'vehicle': 'Toyota Corolla',
              'year': _selectedYear,
              'fuel': _selectedFuel,
              'codes': dtcCodes,
            }),
          )
          .timeout(const Duration(seconds: 20));

      List> results = [];
      if (res.statusCode == 200) {
        final data = jsonDecode(res.body);
        final items = data is List
            ? data
            : (data['results'] ?? data['diagnostics'] ?? data['codes'] ?? []);
        results = items
            .map>((e) => Map<String, dynamic>.from(e as Map))
            .toList();
      }

      if (results.isEmpty) {
        results = dtcCodes.map((code) {
          final match = _catalogCodes.firstWhere(
            (item) => (item['code'] ?? '').toString().toUpperCase() == code.toUpperCase(),
            orElse: () => {},
          );
          return {
            'code': code,
            'title': match['title'] ?? match['description'] ?? 'كود تشخيص مسجل',
            'system': match['system'] ?? _inferSystem(code),
            'severity': match['severity'] ?? 'متوسط',
          };
        }).toList();
      }

      setState(() => _detectedFaults = results);
      if (mounted) _showFaultsSheet();
    } catch (e) {
      if (mounted) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text('تعذر إتمام الفحص: $e')),
        );
      }
    } finally {
      if (mounted) setState(() => _isBusy = false);
    }
  }

  String _inferSystem(String code) {
    if (code.startsWith('P')) return 'المحرك والهايبرد (Powertrain)';
    if (code.startsWith('B')) return 'الهيكل والمقصورة (Body)';
    if (code.startsWith('C')) return 'الشاسيه والفرامل (Chassis)';
    if (code.startsWith('U')) return 'شبكة الاتصال (Network)';
    return 'عام';
  }

  void _showFaultsSheet() {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFF141923),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (context) => DraggableScrollableSheet(
        initialChildSize: 0.72,
        minChildSize: 0.4,
        maxChildSize: 0.92,
        expand: false,
        builder: (context, scrollController) => Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                'نتائج الفحص (${_detectedFaults.length}) • Corolla $_selectedYear',
                style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 12),
              Expanded(
                child: _detectedFaults.isEmpty
                    ? const Center(child: Text('لا توجد أعطال مسجلة'))
                    : ListView.separated(
                        controller: scrollController,
                        itemCount: _detectedFaults.length,
                        separatorBuilder: (_, __) => const SizedBox(height: 8),
                        itemBuilder: (context, i) {
                          final item = _detectedFaults[i];
                          final code = (item['code'] ?? '').toString();
                          return Card(
                            color: const Color(0xFF1E2634),
                            child: ListTile(
                              leading: CircleAvatar(
                                backgroundColor: Colors.redAccent.withOpacity(0.2),
                                foregroundColor: Colors.redAccent,
                                child: Text(
                                  code.isNotEmpty ? code.substring(0, 1) : '!',
                                  style: const TextStyle(fontWeight: FontWeight.bold),
                                ),
                              ),
                              title: Text(
                                '$code — ${item['title'] ?? 'تفاصيل العطل'}',
                                style: const TextStyle(fontWeight: FontWeight.w600),
                              ),
                              subtitle: Text(
                                '${item['system'] ?? _inferSystem(code)} • الخطورة: ${item['severity'] ?? 'غير محددة'}',
                              ),
                            ),
                          );
                        },
                      ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _showLiveDataSheet() {
    showModalBottomSheet(
      context: context,
      backgroundColor: const Color(0xFF141923),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (context) => Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'البيانات الحية (Live Data)',
              style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
            ),
            const SizedBox(height: 12),
            ..._liveData.entries.map(
              (e) => ListTile(
                dense: true,
                title: Text(e.key),
                trailing: Text(
                  e.value,
                  style: const TextStyle(
                    fontWeight: FontWeight.bold,
                    color: Colors.lightBlueAccent,
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  void _showCatalogSheet(String? prefix) {
    final filtered = prefix == null
        ? _catalogCodes
        : _catalogCodes
            .where((c) => (c['code'] ?? '').toString().toUpperCase().startsWith(prefix))
            .toList();

    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      backgroundColor: const Color(0xFF141923),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (context) => DraggableScrollableSheet(
        initialChildSize: 0.7,
        expand: false,
        builder: (context, controller) => Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text(
                prefix == null ? 'كتالوج تويوتا الكامل' : 'أكواد الفئة $prefix',
                style: const TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 10),
              Expanded(
                child: ListView.builder(
                  controller: controller,
                  itemCount: filtered.length,
                  itemBuilder: (context, index) {
                    final item = filtered[index];
                    return ListTile(
                      title: Text('${item['code'] ?? ''} - ${item['title'] ?? ''}'),
                      subtitle: Text((item['system'] ?? '').toString()),
                    );
                  },
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  void _showVehicleSettingsSheet() {
    String tempYear = _selectedYear;
    String tempFuel = _selectedFuel;

    showModalBottomSheet(
      context: context,
      backgroundColor: const Color(0xFF141923),
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (context) => StatefulBuilder(
        builder: (context, setModalState) => Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const Text(
                'إعدادات المركبة',
                style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold),
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                value: tempYear,
                decoration: const InputDecoration(labelText: 'سنة الموديل'),
                items: const [
                  DropdownMenuItem(value: '2014', child: Text('2014')),
                  DropdownMenuItem(value: '2017', child: Text('2017')),
                ],
                onChanged: (v) => setModalState(() => tempYear = v ?? '2017'),
              ),
              const SizedBox(height: 12),
              DropdownButtonFormField<String>(
                value: tempFuel,
                decoration: const InputDecoration(labelText: 'نوع المنظومة'),
                items: const [
                  DropdownMenuItem(value: 'hybrid', child: Text('Hybrid')),
                  DropdownMenuItem(value: 'essence', child: Text('Essence / Petrol')),
                ],
                onChanged: (v) => setModalState(() => tempFuel = v ?? 'hybrid'),
              ),
              const SizedBox(height: 16),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton(
                  onPressed: () {
                    setState(() {
                      _selectedYear = tempYear;
                      _selectedFuel = tempFuel;
                    });
                    Navigator.pop(context);
                    _loadCatalog();
                  },
                  child: const Text('حفظ وتحديث الكتالوج'),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final tiles = <_GridTileItem>[
      _GridTileItem(
        title: 'فحص شامل',
        subtitle: 'قراءة الأعطال',
        icon: Icons.radar,
        color: Colors.redAccent,
        onTap: _runFullScan,
      ),
      _GridTileItem(
        title: 'البيانات الحية',
        subtitle: 'RPM / HV / حرارة',
        icon: Icons.speed,
        color: Colors.lightBlueAccent,
        onTap: _showLiveDataSheet,
      ),
      _GridTileItem(
        title: 'أكواد P',
        subtitle: 'المحرك والهايبرد',
        icon: Icons.settings_suggest,
        color: Colors.orangeAccent,
        onTap: () => _showCatalogSheet('P'),
      ),
      _GridTileItem(
        title: 'أكواد B / C / U',
        subtitle: 'الهيكل والشبكة',
        icon: Icons.hub,
        color: Colors.purpleAccent,
        onTap: () => _showCatalogSheet(null),
      ),
      _GridTileItem(
        title: 'بطارية الهايبرد',
        subtitle: 'فولتية وحالة',
        icon: Icons.battery_charging_full,
        color: Colors.greenAccent,
        onTap: _showLiveDataSheet,
      ),
      _GridTileItem(
        title: 'إعدادات السيارة',
        subtitle: '$_selectedYear • $_selectedFuel',
        icon: Icons.directions_car,
        color: Colors.amber,
        onTap: _showVehicleSettingsSheet,
      ),
    ];

    return Scaffold(
      backgroundColor: const Color(0xFF0D1117),
      appBar: AppBar(
        backgroundColor: const Color(0xFF161B22),
        title: const Text('DiagHass OBD-II'),
        actions: [
          IconButton(
            icon: const Icon(Icons.refresh),
            onPressed: _isBusy ? null : _loadCatalog,
            tooltip: 'تحديث الكتالوج',
          ),
        ],
      ),
      body: Column(
        children: [
          if (_isBusy) const LinearProgressIndicator(minHeight: 2),
          Expanded(
            child: Padding(
              padding: const EdgeInsets.all(14),
              child: GridView.builder(
                itemCount: tiles.length,
                gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                  crossAxisCount: 2,
                  mainAxisSpacing: 12,
                  crossAxisSpacing: 12,
                  childAspectRatio: 1.15,
                ),
                itemBuilder: (context, index) {
                  final tile = tiles[index];
                  return InkWell(
                    borderRadius: BorderRadius.circular(16),
                    onTap: _isBusy ? null : tile.onTap,
                    child: Container(
                      decoration: BoxDecoration(
                        color: const Color(0xFF161D29),
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(color: Colors.white10),
                      ),
                      padding: const EdgeInsets.all(14),
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Icon(tile.icon, size: 36, color: tile.color),
                          const SizedBox(height: 10),
                          Text(
                            tile.title,
                            style: const TextStyle(
                              fontWeight: FontWeight.bold,
                              fontSize: 15,
                            ),
                            textAlign: TextAlign.center,
                          ),
                          const SizedBox(height: 4),
                          Text(
                            tile.subtitle,
                            style: const TextStyle(
                              fontSize: 12,
                              color: Colors.white70,
                            ),
                            textAlign: TextAlign.center,
                          ),
                        ],
                      ),
                    ),
                  );
                },
              ),
            ),
          ),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
            decoration: const BoxDecoration(
              color: Color(0xFF161B22),
              border: Border(top: BorderSide(color: Colors.white12)),
            ),
            child: Row(
              children: [
                Icon(
                  _isConnected ? Icons.bluetooth_connected : Icons.bluetooth_disabled,
                  color: _isConnected ? Colors.greenAccent : Colors.grey,
                ),
                const SizedBox(width: 10),
                Expanded(
                  child: Text(
                    _connectionStatus,
                    style: const TextStyle(fontSize: 13),
                    overflow: TextOverflow.ellipsis,
                  ),
                ),
                ElevatedButton(
                  onPressed: _isBusy ? null : _toggleConnection,
                  child: Text(_isConnected ? 'قطع' : 'اتصال'),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _GridTileItem {
  final String title;
  final String subtitle;
  final IconData icon;
  final Color color;
  final VoidCallback onTap;

  _GridTileItem({
    required this.title,
    required this.subtitle,
    required this.icon,
    required this.color,
    required this.onTap,
  });
}