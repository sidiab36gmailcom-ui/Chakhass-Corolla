import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'elm327_protocol.dart';

enum ObdConnectionType { wifi, bluetoothClassic, ble }

class WifiElmTransport implements ObdTransport {
  final String host;
  final int port;
  Socket? _socket;
  final StringBuffer _buffer = StringBuffer();
  Completer<String>? _pending;
  bool _connected = false;

  WifiElmTransport({this.host = '192.168.0.10', this.port = 35000});

  @override
  bool get isConnected => _connected;

  @override
  String get transportLabel => 'Wi-Fi ($host:$port)';

  @override
  Future<void> connect() async {
    _socket = await Socket.connect(host, port, timeout: const Duration(seconds: 6));
    _connected = true;
    _socket!.listen(
      (data) {
        final chunk = ascii.decode(data, allowInvalid: true);
        _buffer.write(chunk);
        final text = _buffer.toString();
        if (text.contains('>') && _pending != null && !_pending!.isCompleted) {
          final cleaned = text.replaceAll('>', '').trim();
          _buffer.clear();
          _pending!.complete(cleaned);
        }
      },
      onError: (err) {
        if (_pending != null && !_pending!.isCompleted) {
          _pending!.completeError(err);
        }
      },
      onDone: () {
        _connected = false;
      },
    );
  }

  @override
  Future<void> disconnect() async {
    _connected = false;
    await _socket?.close();
    _socket = null;
  }

  @override
  Future<String> sendCommand(
    String command, {
    Duration timeout = const Duration(seconds: 4),
  }) async {
    if (!_connected || _socket == null) {
      throw StateError('غير متصل بقطعة Wi-Fi ELM327');
    }
    _buffer.clear();
    _pending = Completer<String>();
    _socket!.write('${command.trim()}\r');
    return _pending!.future.timeout(timeout, onTimeout: () => '');
  }
}

/// غلاف جاهز لربط Bluetooth Classic (SPP) أو BLE عبر قنوات/حزم Flutter
class BridgedBluetoothTransport implements ObdTransport {
  final ObdConnectionType type;
  final String deviceName;
  final String deviceAddress;
  final Future<void> Function(String address, ObdConnectionType type) onConnect;
  final Future<void> Function() onDisconnect;
  final Future<String> Function(String command) onSend;

  bool _connected = false;

  BridgedBluetoothTransport({
    required this.type,
    required this.deviceName,
    required this.deviceAddress,
    required this.onConnect,
    required this.onDisconnect,
    required this.onSend,
  });

  @override
  bool get isConnected => _connected;

  @override
  String get transportLabel => type == ObdConnectionType.ble
      ? 'BLE ($deviceName)'
      : 'Bluetooth SPP ($deviceName)';

  @override
  Future<void> connect() async {
    await onConnect(deviceAddress, type);
    _connected = true;
  }

  @override
  Future<void> disconnect() async {
    _connected = false;
    await onDisconnect();
  }

  @override
  Future<String> sendCommand(
    String command, {
    Duration timeout = const Duration(seconds: 4),
  }) async {
    if (!_connected) {
      throw StateError('غير متصل بجهاز البلوتوث');
    }
    return onSend(command.trim()).timeout(timeout, onTimeout: () => '');
  }
}