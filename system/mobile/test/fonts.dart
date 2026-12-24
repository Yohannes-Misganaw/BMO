import 'dart:convert';

import 'package:flutter/services.dart';

Future<void> loadFonts() async {
  final families = jsonDecode(await rootBundle.loadString('FontManifest.json')) as List<dynamic>;
  for (final family in families.cast<Map<String, dynamic>>()) {
    final loader = FontLoader(family['family'] as String);
    for (final font in (family['fonts'] as List<dynamic>).cast<Map<String, dynamic>>()) {
      loader.addFont(rootBundle.load(font['asset'] as String));
    }
    await loader.load();
  }
}
