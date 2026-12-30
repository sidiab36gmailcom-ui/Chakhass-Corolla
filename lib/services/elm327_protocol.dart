import 'dart:async';

abstract class ObdTransport {
  Future<void> connect();
  Future<void> disconnect();
  Future<String> sendCommand(String command, {Duration timeout});
  bool get isConnected;
  String get transportLabel;
}

class Elm327Protocol {
  final ObdTransport transport;

  Elm327Protocol(this.transport);

  Future<bool> initialize() async {
    const initCmds = ['ATZ', 'ATE0', 'ATL0', 'ATS0', 'ATH1', 'ATSP0'];
    for (final cmd in initCmds) {
      await transport.sendCommand(cmd, timeout: const Duration(seconds: 3));
    }
    final dp = await transport.sendCommand('ATDPN');
    return dp.isNotEmpty && !dp.toUpperCase().contains('ERROR');
  }

  Future<String> readProtocolName() async {
    final res = await transport.sendCommand('ATDP');
    return res.trim().isEmpty ? 'Auto' : res.trim();
  }

  Future<String> readBatteryVoltage() async {
    final res = await transport.sendCommand('ATRV');
    return res.trim().isEmpty ? '-- V' : res.trim();
  }

  Future<String> readVin() async {
    final raw = await transport.sendCommand('0902');
    final hex = raw.replaceAll(RegExp(r'[^0-9A-Fa-f]'), '');
    if (hex.length < 10) return 'غير متاح';
    final buf = StringBuffer();
    for (int i = 0; i + 1 < hex.length; i += 2) {
      final code = int.tryParse(hex.substring(i, i + 2), radix: 16) ?? 0;
      if (code >= 32 && code <= 126) {
        buf.writeCharCode(code);
      }
    }
    final vin = buf.toString().replaceAll(RegExp(r'[^A-HJ-NPR-Z0-9]'), '');
    return vin.length >= 11 ? vin : 'غير متاح';
  }

  Future<List<String>> readStoredDtcs() async {
    final raw = await transport.sendCommand('03');
    return _parseDtcLines(raw, modePrefix: '43');
  }

  Future<List<String>> readPendingDtcs() async {
    final raw = await transport.sendCommand('07');
    return _parseDtcLines(raw, modePrefix: '47');
  }

  Future<List<String>> readPermanentDtcs() async {
    final raw = await transport.sendCommand('0A');
    return _parseDtcLines(raw, modePrefix: '4A');
  }

  Future<String> clearDtcs() async {
    final raw = await transport.sendCommand('04', timeout: const Duration(seconds: 5));
    return raw.trim();
  }

  Future> readLiveSnapshot() async {
    final rpm = await _readPid('010C', '410C', (b) => '${((b[0] * 256) + b[1]) ~/ 4} rpm');
    final speed = await _readPid('010D', '410D', (b) => '${b[0]} km/h');
    final coolant = await _readPid('0105', '4105', (b) => '${b[0] - 40} °C');
    final load = await _readPid('0104', '4104', (b) => '${((b[0] * 100) / 255).toStringAsFixed(0)} %');
    final voltage = await readBatteryVoltage();
    return {
      'RPM': rpm,
      'Speed': speed,
      'Coolant': coolant,
      'Engine Load': load,
      '12V Battery': voltage,
    };
  }

  Future<String> _readPid(
    String pid,
    String expectedHeader,
    String Function(List<int> bytes) formatter,
  ) async {
    try {
      final raw = await transport.sendCommand(pid);
      final bytes = _extractHexBytes(raw, expectedHeader: expectedHeader);
      if (bytes.isEmpty) return '--';
      return formatter(bytes);
    } catch (_) {
      return '--';
    }
  }

  List<int> _extractHexBytes(String raw, {required String expectedHeader}) {
    final clean = raw.replaceAll(RegExp(r'[^0-9A-Fa-f]'), '').toUpperCase();
    final idx = clean.indexOf(expectedHeader);
    if (idx == -1) return [];
    final payload = clean.substring(idx + expectedHeader.length);
    final out = <int>[];
    for (int i = 0; i + 1 < payload.length && out.length < 4; i += 2) {
      out.add(int.parse(payload.substring(i, i + 2), radix: 16));
    }
    return out;
  }

  List<String> _parseDtcLines(String raw, {required String modePrefix}) {
    final tokens = raw
        .toUpperCase()
        .replaceAll(modePrefix, ' ')
        .split(RegExp(r'[^0-9A-F]+'))
        .where((t) => t.length == 4)
        .toList();
    final codes = <String>[];
    for (final hex in tokens) {
      if (hex == '0000') continue;
      final val = int.parse(hex, radix: 16);
      final sysChar = const ['P', 'C', 'B', 'U'][(val >> 14) & 0x3];
      final d1 = (val >> 12) & 0x3;
      final d2 = (val >> 8) & 0xF;
      final d3 = (val >> 4) & 0xF;
      final d4 = val & 0xF;
      codes.add(
        '$sysChar$d1${d2.toRadixString(16)}${d3.toRadixString(16)}${d4.toRadixString(16)}'
            .toUpperCase(),
      );
    }
    return codes.toSet().toList();
  }
}