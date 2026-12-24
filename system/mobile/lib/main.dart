import 'package:flutter/material.dart';
import 'package:path_provider/path_provider.dart';
import 'package:timezone/data/latest_all.dart' as zones;

import 'data/api.dart';
import 'data/reminders.dart';
import 'data/session.dart';
import 'ui/app.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  zones.initializeTimeZones();
  final directory = await getApplicationSupportDirectory();
  final session = Session(api: ApiClient(), vault: SecureVault(), directory: directory.path);
  runApp(TapsApp(session: session, notifier: SystemNotifier()));
  await session.restore();
}
