import 'dart:io';
import 'dart:ui' as ui;

import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:integration_test/integration_test.dart';
import 'package:taps/data/api.dart';
import 'package:taps/data/models.dart';
import 'package:taps/data/reminders.dart';
import 'package:taps/data/session.dart';
import 'package:taps/ui/app.dart';
import 'package:taps/ui/task_tile.dart';
import 'package:timezone/data/latest_all.dart' as zones;

const _screenshots = String.fromEnvironment('SCREENSHOTS');
const _password = 'live-test-1';

class Cable extends http.BaseClient {
  final _inner = http.Client();
  bool unplugged = false;

  @override
  Future<http.StreamedResponse> send(http.BaseRequest request) {
    if (unplugged) throw const SocketException('unplugged');
    return _inner.send(request);
  }
}

void main() {
  IntegrationTestWidgetsFlutterBinding.ensureInitialized();
  zones.initializeTimeZones();

  Finder field(String label) => find.widgetWithText(TextField, label);

  Future<void> capture(WidgetTester tester, String name) async {
    if (_screenshots.isEmpty) return;
    final view = tester.binding.renderViews.first;
    final image = await (view.debugLayer! as OffsetLayer).toImage(view.paintBounds);
    final bytes = await image.toByteData(format: ui.ImageByteFormat.png);
    File('$_screenshots/$name.png').writeAsBytesSync(bytes!.buffer.asUint8List());
  }

  Future<void> until(WidgetTester tester, String what, bool Function() isDone) async {
    for (var i = 0; i < 150 && !isDone(); i += 1) {
      await tester.pump(const Duration(milliseconds: 100));
    }
    if (!isDone()) await capture(tester, 'failure');
    expect(isDone(), isTrue, reason: what);
    await tester.pump(const Duration(milliseconds: 400));
  }

  Future<void> see(WidgetTester tester, String text) =>
      until(tester, 'shows “$text”', () => find.textContaining(text).evaluate().isNotEmpty);

  Future<void> tap(WidgetTester tester, Finder finder) async {
    await until(tester, 'shows $finder', () => finder.evaluate().isNotEmpty);
    await tester.ensureVisible(finder.first);
    await tester.pump(const Duration(milliseconds: 400));
    await tester.tap(finder.first);
    await tester.pump(const Duration(milliseconds: 400));
  }

  Future<void> type(WidgetTester tester, String label, String text) async {
    await until(tester, 'shows the field $label', () => field(label).evaluate().isNotEmpty);
    final controller = tester.widget<TextField>(field(label)).controller!;
    for (var i = 0; i < 3 && controller.text != text; i += 1) {
      await tester.enterText(field(label), text);
      await tester.pump(const Duration(milliseconds: 400));
    }
    expect(controller.text, text);
  }

  testWidgets('works against a running server, offline and after a restart', (tester) async {
    tester.testTextInput.register();
    final directory = Directory.systemTemp.createTempSync('taps-live');
    final cable = Cable();
    final vault = SecureVault();
    addTearDown(() async {
      await vault.write(null);
      if (directory.existsSync()) directory.deleteSync(recursive: true);
    });
    final username = 'live${DateTime.now().millisecondsSinceEpoch}';

    Future<Session> open() async {
      final session = Session(
        api: ApiClient(client: cable),
        vault: vault,
        directory: directory.path,
      );
      await tester.pumpWidget(TapsApp(key: UniqueKey(), session: session, notifier: SystemNotifier()));
      await session.restore();
      await tester.pump(const Duration(milliseconds: 400));
      return session;
    }

    var session = await open();
    await tap(tester, find.text('New here? Create an account'));
    await type(tester, 'Email', '$username@example.com');
    await type(tester, 'Username', username);
    await type(tester, 'Password', _password);
    await tap(tester, find.widgetWithText(FilledButton, 'Create account'));

    await until(tester, 'opens the task list', () => field('Describe a task').evaluate().isNotEmpty);
    await type(tester, 'Describe a task', 'Submit the thesis draft tomorrow 5pm urgent');
    await tap(tester, find.byTooltip('Add'));
    await tap(tester, find.widgetWithText(FilledButton, 'Save'));
    final store = session.store!;
    await until(tester, 'sends the task', () => store.pending == 0 && store.tasks.length == 1);
    await capture(tester, 'tasks');
    final task = store.tasks.values.single;
    expect(task.dueAt, isNotNull);

    cable.unplugged = true;
    await tap(tester, find.widgetWithText(ChoiceChip, 'All open'));
    await tap(tester, find.descendant(of: find.byType(TaskTile), matching: find.textContaining('hesis')));
    await tap(tester, find.text('Edit'));
    await type(tester, 'Title', 'Thesis from the app');
    await tap(tester, find.widgetWithText(FilledButton, 'Save'));
    await see(tester, 'Offline · 1 change waiting');
    await capture(tester, 'offline');

    final other = ApiClient();
    final signedIn = await other.post('/api/auth/login', {'identifier': username, 'password': _password});
    other.tokens = Tokens(signedIn['accessToken'] as String, signedIn['refreshToken'] as String);
    await other.patch('/api/tasks/${task.id}', {'title': 'Thesis from the web', 'estimatedMinutes': 45});

    session.store!.close();
    await tester.pumpWidget(const SizedBox());
    session = await open();
    await see(tester, 'Offline · 1 change waiting');
    cable.unplugged = false;
    await tap(tester, find.text('Try now'));
    await until(tester, 'sends the edit', () => session.store!.pending == 0 && session.store!.online);
    await see(tester, 'Thesis from the web');
    await capture(tester, 'conflict');

    final saved = Task((await other.get('/api/tasks/${task.id}'))['task'] as Json);
    expect(saved.title, 'Thesis from the web');
    expect(saved.estimatedMinutes, 45);
    expect(session.store!.tasks.values.single.title, saved.title);

    for (final (name, icon) in [
      ('insights', Icons.insights),
      ('reminders', Icons.notifications_outlined),
      ('settings', Icons.settings_outlined),
    ]) {
      await tap(tester, find.byIcon(icon));
      await tester.pump(const Duration(seconds: 2));
      expect(tester.takeException(), isNull);
      await capture(tester, name);
    }

    await other.delete('/api/auth/me', {'password': _password});
    await session.forget(discardChanges: true);
    await see(tester, 'Welcome back');
    expect(await vault.read(), isNull);
  });
}
