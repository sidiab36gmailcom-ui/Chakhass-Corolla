import 'package:flutter/material.dart';
import 'screens/home_grid_screen.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  runApp(const DiagHassApp());
}

class DiagHassApp extends StatelessWidget {
  const DiagHassApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'DiagHass Scanner',
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        useMaterial3: true,
        colorSchemeSeed: Colors.blue,
        brightness: Brightness.dark,
      ),
      home: const HomeGridScreen(
        backendBaseUrl: 'https://chakhass-corolla-1.onrender.com',
      ),
    );
  }
}