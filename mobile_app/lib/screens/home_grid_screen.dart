import 'dart:convert';
import 'package:flutter/material.dart';
import 'package:http/http.dart' as http;
import '../services/elm327_protocol.dart';
import '../services/obd_transport.dart';

class HomeGridScreen extends StatefulWidget {
  final String backendBaseUrl;

  const HomeGridScreen({
    super.key,
    this.backendBaseUrl = 'https://chakhass-corolla-1.onrender.com',
  });

  @override
  State<HomeGridScreen> createState() => _HomeGridScreenState();
}

class _HomeGridScreenState extends State<HomeGridScreen> {
  ObdConnectionType _connType = ObdConnectionType.wifi;
  final TextEditingController _wifiHostCtrl = TextEditingController(text: '192.168.0.10');
  final TextEditingController _wifiPortCtrl = TextEditingController(text: '35000');
  final TextEditingController _btAddrCtrl = TextEditingController(text: '00:1D:A5:68:98:8A');

  ObdTransport? _transport;
  Elm327Protocol? _protocol;

  bool _elmConnected = false;
  bool _ecuConnected = false;
  bool _busy = false;
  String _statusText = 'جاهز للاتصال بقطعة OBD2';
  String _vehicleYear = '2017';
  String _vehicleEngine = 'Hybrid';
  Map<String, String> _liveData = {};
  List<String> _dtcs = [];
  List> _diagnosedItems = [];

  final List<_TileSpec> _tiles = const [
    _TileSpec('لوحة القيادة', Icons.speed, 'dashboard'),
    _TileSpec('البيانات الحية', Icons.show_chart, 'live'),
    _TileSpec('جميع المستشعرات', Icons.list_alt, 'sensors'),
    _TileSpec('الأعطال (DTC)', Icons.warning_amber_rounded, 'dtc'),
    _TileSpec('الإطار المجمّد', Icons.camera_alt_outlined, 'freeze'),
    _TileSpec('فحص الوحدات', Icons.hub_outlined, 'ecu_scan'),
    _TileSpec('مركباتي', Icons.directions_car, 'vehicles'),
    _TileSpec('الإعدادات', Icons.settings, 'settings'),
    _TileSpec('الإحصاءات', Icons.local_gas_station, 'stats'),
    _TileSpec('معلومات ECU', Icons.info_outline, 'ecu_info'),
    _TileSpec('تسجيل البيانات', Icons.save_alt, 'logs'),
    _TileSpec('قياس التسارع', Icons.timer, 'accel'),
    _TileSpec('اختبار الانبعاثات', Icons.eco_outlined, 'emissions'),
  ];

  @override
  void dispose() {
    _wifiHostCtrl.dispose();
    _wifiPortCtrl.dispose();
    _btAddrCtrl.dispose();
    _transport?.disconnect();
    super.dispose();
  }

  Future<void> _toggleConnection() async {
    if (_elmConnected) {
      await _transport?.disconnect();
      setState(() {
        _elmConnected = false;
        _ecuConnected = false;
        _statusText = 'تم قطع الاتصال';
      });
      return;
    }

    setState(() {
      _busy = true;
      _statusText = 'جاري الاتصال بقطعة ELM327...';
    });

    try {
      ObdTransport transport;
      if (_connType == ObdConnectionType.wifi) {
        final port = int.tryParse(_wifiPortCtrl.text.trim()) ?? 35000;
        transport = WifiElmTransport(host: _wifiHostCtrl.text.trim(), port: port);
      } else {
        transport = BridgedBluetoothTransport(
          type: _connType,
          deviceName: 'OBDII-ELM327',
          deviceAddress: _btAddrCtrl.text.trim(),
          onConnect: (_, __) async =>
              throw UnsupportedError('اربط حزمة flutter_bluetooth_serial أو flutter_blue_plus هنا'),
          onDisconnect: () async {},
          onSend: (_) async => '',
        );
      }

      await transport.connect();
      final proto = Elm327Protocol(transport);
      final ecuOk = await proto.initialize();

      setState(() {
        _transport = transport;
        _protocol = proto;
        _elmConnected = true;
        _ecuConnected = ecuOk;
        _statusText = ecuOk ? 'متصل بـ ELM327 ووحدة ECU' : 'متصل بـ ELM327 (بانتظار استجابة ECU)';
      });
    } catch (e) {
      setState(() {
        _elmConnected = false;
        _ecuConnected = false;
        _statusText = 'فشل الاتصال: $e';
      });
    } finally {
      setState(() => _busy = false);
    }
  }

  Future<void> _diagnoseOnRender(List<String> codes) async {
    if (codes.isEmpty) return;
    final res = await http.post(
      Uri.parse('${widget.backendBaseUrl}/api/diagnose'),
      headers: {'Content-Type': 'application/json'},
      body: jsonEncode({
        'year': _vehicleYear,
        'engine': _vehicleEngine,
        'codes': codes,
      }),
    );
    if (res.statusCode == 200) {
      final data = jsonDecode(res.body) as Map<String, dynamic>;
      final items = (data['items'] as List?)?.cast>() ?? [];
      setState(() => _diagnosedItems = items);
    }
  }

  Future<void> _handleTileTap(String key) async {
    if (key == 'settings' || key == 'vehicles') {
      _openConnectionSheet();
      return;
    }
    if (_protocol == null || !_elmConnected) {
      _openConnectionSheet();
      return;
    }

    setState(() => _busy = true);
    try {
      if (key == 'dashboard' || key == 'live' || key == 'sensors') {
        final snap = await _protocol!.readLiveSnapshot();
        setState(() => _liveData = snap);
        _showInfoDialog('البيانات الحية', snap.entries.map((e) => '${e.key}: ${e.value}').join('\n'));
      } else if (key == 'dtc' || key == 'ecu_scan') {
        final stored = await _protocol!.readStoredDtcs();
        final pending = await _protocol!.readPendingDtcs();
        final all = {...stored, ...pending}.toList();
        setState(() => _dtcs = all);
        await _diagnoseOnRender(all);
        _showDtcDialog();
      } else if (key == 'ecu_info') {
        final vin = await _protocol!.readVin();
        final protoName = await _protocol!.readProtocolName();
        _showInfoDialog('معلومات ECU', 'VIN: $vin\nProtocol: $protoName');
      } else {
        _showInfoDialog('قيد الفحص', 'تم تفعيل وحدة $key على الاتصال النشط.');
      }
    } catch (e) {
      _showInfoDialog('تنبيه', 'تعذر إتمام العملية: $e');
    } finally {
      setState(() => _busy = false);
    }
  }

  void _openConnectionSheet() {
    showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      builder: (_) => Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            const Text('إعدادات الاتصال والمركبة', style: TextStyle(fontSize: 18, fontWeight: FontWeight.bold)),
            const SizedBox(height: 12),
            DropdownButtonFormField<ObdConnectionType>(
              value: _connType,
              items: const [
                DropdownMenuItem(value: ObdConnectionType.wifi, child: Text('Wi-Fi (ELM327 TCP)')),
                DropdownMenuItem(value: ObdConnectionType.bluetoothClassic, child: Text('Bluetooth Classic (SPP)')),
                DropdownMenuItem(value: ObdConnectionType.ble, child: Text('Bluetooth LE (BLE)')),
              ],
              onChanged: (v) => setState(() => _connType = v ?? ObdConnectionType.wifi),
            ),
            const SizedBox(height: 10),
            if (_connType == ObdConnectionType.wifi) ...[
              TextField(controller: _wifiHostCtrl, decoration: const InputDecoration(labelText: 'IP القطعة')),
              TextField(controller: _wifiPortCtrl, decoration: const InputDecoration(labelText: 'المنفذ (Port)')),
            ] else
              TextField(controller: _btAddrCtrl, decoration: const InputDecoration(labelText: 'عنوان MAC للبلوتوث')),
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: DropdownButtonFormField<String>(
                    value: _vehicleYear,
                    items: const [
                      DropdownMenuItem(value: '2017', child: Text('2017')),
                      DropdownMenuItem(value: '2014', child: Text('2014')),
                    ],
                    onChanged: (v) => setState(() => _vehicleYear = v ?? '2017'),
                  ),
                ),
                const SizedBox(width: 8),
                Expanded(
                  child: DropdownButtonFormField<String>(
                    value: _vehicleEngine,
                    items: const [
                      DropdownMenuItem(value: 'Hybrid', child: Text('Hybrid')),
                      DropdownMenuItem(value: 'Essence (1.6L / 1.8L)', child: Text('Essence')),
                    ],
                    onChanged: (v) => setState(() => _vehicleEngine = v ?? 'Hybrid'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 14),
            ElevatedButton(
              onPressed: () {
                Navigator.pop(context);
                _toggleConnection();
              },
              child: Text(_elmConnected ? 'قطع الاتصال' : 'اتصال الآن'),
            ),
          ],
        ),
      ),
    );
  }

  void _showInfoDialog(String title, String body) {
    showDialog(
      context: context,
      builder: (_) => AlertDialog(
        title: Text(title),
        content: Text(body),
        actions: [TextButton(onPressed: () => Navigator.pop(context), child: const Text('إغلاق'))],
      ),
    );
  }

  void _showDtcDialog() {
    final text = _diagnosedItems.isNotEmpty
        ? _diagnosedItems
            .map((e) => '${e['code']}: ${e['problem'] ?? ''}')
            .join('\n\n')
        : (_dtcs.isEmpty ? 'لا توجد أعطال مسجلة' : _dtcs.join(', '));
    _showInfoDialog('تقرير الأعطال (DTC)', text);
  }

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        appBar: AppBar(
          title: const Text('DiagHass Scanner'),
          actions: [
            IconButton(icon: const Icon(Icons.bluetooth_searching), onPressed: _openConnectionSheet),
          ],
        ),
        body: Column(
          children: [
            Expanded(
              child: GridView.builder(
                padding: const EdgeInsets.all(12),
                gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
                  crossAxisCount: 3,
                  crossAxisSpacing: 10,
                  mainAxisSpacing: 10,
                  childAspectRatio: 0.95,
                ),
                itemCount: _tiles.length,
                itemBuilder: (_, i) {
                  final t = _tiles[i];
                  return InkWell(
                    onTap: _busy ? null : () => _handleTileTap(t.key),
                    borderRadius: BorderRadius.circular(14),
                    child: Card(
                      child: Column(
                        mainAxisAlignment: MainAxisAlignment.center,
                        children: [
                          Icon(t.icon, size: 30),
                          const SizedBox(height: 8),
                          Text(t.title, textAlign: TextAlign.center, style: const TextStyle(fontSize: 12)),
                        ],
                      ),
                    ),
                  );
                },
              ),
            ),
            Container(
              padding: const EdgeInsets.all(12),
              color: Theme.of(context).colorScheme.surfaceContainerHighest,
              child: Column(
                children: [
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text('الاتصال بـ ELM327'),
                      Text(_elmConnected ? 'متصل' : 'غير متصل'),
                    ],
                  ),
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      const Text('الاتصال بـ ECU'),
                      Text(_ecuConnected ? 'متصل' : 'غير متصل'),
                    ],
                  ),
                  const SizedBox(height: 8),
                  SizedBox(
                    width: double.infinity,
                    child: ElevatedButton(
                      style: ElevatedButton.styleFrom(
                        backgroundColor: _elmConnected ? Colors.red : Colors.blue,
                        foregroundColor: Colors.white,
                      ),
                      onPressed: _busy ? null : _toggleConnection,
                      child: Text(_elmConnected ? 'قطع الاتصال' : 'اتصال (Wi-Fi / Bluetooth)'),
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(_statusText, style: const TextStyle(fontSize: 12)),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _TileSpec {
  final String title;
  final IconData icon;
  final String key;
  const _TileSpec(this.title, this.icon, this.key);
}