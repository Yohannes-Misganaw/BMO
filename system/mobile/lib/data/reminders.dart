import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_local_notifications/flutter_local_notifications.dart';
import 'package:timezone/timezone.dart' as tz;

import 'api.dart';
import 'models.dart';
import 'store.dart';
import 'zoned.dart';

const maxPlanned = 60;

List<PlannedReminder> remindersToSchedule(
  Iterable<PlannedReminder> planned,
  Map<String, Task> tasks, {
  required DateTime now,
  required String timezone,
  required int maxPerDay,
  int deliveredToday = 0,
}) {
  final perDay = {startOfDay(now, timezone, 0): deliveredToday};
  final chosen = <PlannedReminder>[];
  final ordered = planned.toList()..sort((a, b) => a.scheduledAt.compareTo(b.scheduledAt));
  for (final reminder in ordered) {
    final task = tasks[reminder.taskId];
    if (!reminder.scheduledAt.isAfter(now)) continue;
    if (task == null || task.isCompleted || task.dueAt != reminder.dueAt) continue;
    final day = startOfDay(reminder.scheduledAt, timezone, 0);
    final count = perDay[day] ?? 0;
    if (count >= maxPerDay) continue;
    perDay[day] = count + 1;
    if (!reminder.push || reminder.message == null) continue;
    chosen.add(reminder);
    if (chosen.length == maxPlanned) break;
  }
  return chosen;
}

int notificationId(String uuid) => int.parse(uuid.replaceAll('-', '').substring(0, 7), radix: 16);

abstract interface class Notifier {
  bool get canSchedule;
  Future<void> prepare();
  Future<bool> requestPermission();
  Future<void> show(int id, String title, String body);
  Future<void> replaceScheduled(List<PlannedReminder> reminders);
  Future<void> clear();
}

class SystemNotifier implements Notifier {
  final _plugin = FlutterLocalNotificationsPlugin();
  Future<void>? _ready;
  Future<void> _lastReplacement = Future.value();

  static const _details = NotificationDetails(
    android: AndroidNotificationDetails(
      'reminders',
      'Reminders',
      channelDescription: 'Reminders about tasks that are due',
      importance: Importance.high,
      priority: Priority.high,
    ),
    iOS: DarwinNotificationDetails(),
    macOS: DarwinNotificationDetails(),
    linux: LinuxNotificationDetails(),
    windows: WindowsNotificationDetails(),
  );

  static const _darwin = DarwinInitializationSettings(
    requestAlertPermission: false,
    requestBadgePermission: false,
    requestSoundPermission: false,
  );

  @override
  bool get canSchedule => !Platform.isLinux;

  @override
  Future<void> prepare() => _ready ??= _plugin.initialize(
    settings: const InitializationSettings(
      android: AndroidInitializationSettings('@mipmap/ic_launcher'),
      iOS: _darwin,
      macOS: _darwin,
      linux: LinuxInitializationSettings(defaultActionName: 'Open TaPS'),
      windows: WindowsInitializationSettings(
        appName: 'TaPS',
        appUserModelId: 'App.TaPS',
        guid: '5f0f7d0c-6d2b-4a0e-9a55-0f6f3c1f7b1e',
      ),
    ),
  );

  @override
  Future<bool> requestPermission() async {
    await prepare();
    if (Platform.isAndroid) {
      return await _plugin
              .resolvePlatformSpecificImplementation<AndroidFlutterLocalNotificationsPlugin>()
              ?.requestNotificationsPermission() ??
          false;
    }
    if (Platform.isIOS) {
      return await _plugin
              .resolvePlatformSpecificImplementation<IOSFlutterLocalNotificationsPlugin>()
              ?.requestPermissions(alert: true, badge: true, sound: true) ??
          false;
    }
    if (Platform.isMacOS) {
      return await _plugin
              .resolvePlatformSpecificImplementation<MacOSFlutterLocalNotificationsPlugin>()
              ?.requestPermissions(alert: true, badge: true, sound: true) ??
          false;
    }
    return true;
  }

  @override
  Future<void> show(int id, String title, String body) async {
    await prepare();
    await _plugin.show(id: id, title: title, body: body, notificationDetails: _details);
  }

  @override
  Future<void> replaceScheduled(List<PlannedReminder> reminders) => _inTurn(() => _replaceScheduled(reminders));

  @override
  Future<void> clear() => _inTurn(() async {
    await prepare();
    await _plugin.cancelAll();
  });

  Future<void> _inTurn(Future<void> Function() work) {
    final done = _lastReplacement.then((_) => work());
    _lastReplacement = done.catchError((Object _) {});
    return done;
  }

  Future<void> _replaceScheduled(List<PlannedReminder> reminders) async {
    await prepare();
    await (Platform.isWindows ? _plugin.cancelAll() : _plugin.cancelAllPendingNotifications());
    for (final r in reminders) {
      await _plugin.zonedSchedule(
        id: notificationId(r.id),
        title: r.title,
        body: r.message,
        scheduledDate: tz.TZDateTime.from(r.scheduledAt, tz.UTC),
        notificationDetails: _details,
        androidScheduleMode: AndroidScheduleMode.inexactAllowWhileIdle,
      );
    }
  }
}

class ReminderCenter extends ChangeNotifier {
  ReminderCenter({required this.store, required this.notifier, required this.timezone}) {
    _wasOnline = store.online;
    store
      ..addListener(_tasksChanged)
      ..addListener(_connectionChanged);
  }

  static const _pollEvery = Duration(minutes: 1);
  static const _planKey = 'cache:reminder-plan';

  final LocalStore store;
  final Notifier notifier;
  final String Function() timezone;

  List<AppNotification> notifications = const [];
  int unread = 0;
  bool hasMore = false;
  String? error;

  Set<String>? _seen;
  Map<String, Task>? _scheduledFrom;
  String _scheduled = '';
  bool _asked = false;
  bool _isShown = false;
  late bool _wasOnline;
  Timer? _poll;
  Timer? _debounce;
  bool _closed = false;
  int _loads = 0;

  void start() {
    if (_closed) return;
    _poll ??= Timer.periodic(_pollEvery, (_) => refresh());
    unawaited(refresh());
  }

  void pause() {
    _poll?.cancel();
    _poll = null;
  }

  @override
  void dispose() {
    _closed = true;
    pause();
    _debounce?.cancel();
    store
      ..removeListener(_tasksChanged)
      ..removeListener(_connectionChanged);
    super.dispose();
  }

  void _tasksChanged() {
    if (identical(_scheduledFrom, store.tasks) || _closed) return;
    _debounce?.cancel();
    _debounce = Timer(const Duration(seconds: 2), () => unawaited(_schedule()));
  }

  void _connectionChanged() {
    final isBack = store.online && !_wasOnline;
    _wasOnline = store.online;
    if (isBack && !_closed) unawaited(refresh());
  }

  Future<bool> allowNotifications() async {
    try {
      return await notifier.requestPermission();
    } catch (e) {
      debugPrint('Notification permission could not be requested: $e');
      return false;
    }
  }

  Future<void> refresh() async {
    await _load();
    if (_isShown) await markRead();
    await _fetchPlan();
    await _schedule();
  }

  Future<void> _load() async {
    final load = _loads += 1;
    try {
      final body = await store.api.get('/api/notifications');
      if (_closed || load != _loads) return;
      final latest = [for (final n in objects(body['notifications'])) AppNotification(n)];
      final older = body['hasMore'] == true ? _olderThan(latest) : const <AppNotification>[];
      notifications = [...latest, ...older];
      unread = body['unreadCount'] as int;
      if (older.isEmpty) hasMore = body['hasMore'] as bool;
      error = null;
      await _announceNew();
    } on ApiException catch (e) {
      if (load != _loads) return;
      error = e.message;
    }
    if (!_closed) notifyListeners();
  }

  List<AppNotification> _olderThan(List<AppNotification> latest) {
    final ids = {for (final n in latest) n.id};
    final oldest = latest.last.deliveredAt;
    return [
      for (final n in notifications)
        if (n.deliveredAt.isBefore(oldest) && !ids.contains(n.id)) n,
    ];
  }

  Future<void> _announceNew() async {
    final known = _seen;
    if (known == null || notifier.canSchedule) {
      _seen = {for (final n in notifications) n.deliveryKey};
      return;
    }
    for (final n in notifications) {
      if (known.contains(n.deliveryKey)) continue;
      final wanted = !n.isRead && n.channels.push;
      if (!wanted || await _quietly(() => notifier.show(notificationId(n.id), n.title, n.message))) {
        known.add(n.deliveryKey);
      }
    }
  }

  void show({required bool isShown}) {
    _isShown = isShown;
    if (isShown) unawaited(refresh());
  }

  Future<void> _fetchPlan() async {
    if (!notifier.canSchedule || store.isClosed) return;
    try {
      final plan = await store.api.get('/api/reminders');
      if (!store.isClosed) store.db.write(_planKey, plan);
    } on ApiException catch (e) {
      debugPrint('The reminder plan was not refreshed: $e');
    }
  }

  Future<void> _schedule() async {
    if (!notifier.canSchedule || _closed || store.isClosed) return;
    final plan = store.db.read(_planKey);
    if (plan is! Map) return;
    _scheduledFrom = store.tasks;
    final chosen = remindersToSchedule(
      [for (final r in objects(plan['reminders'])) PlannedReminder(r)],
      store.tasks,
      now: DateTime.now(),
      timezone: timezone(),
      maxPerDay: plan['maxDailyReminders'] as int,
      deliveredToday: plan['deliveredToday'] as int? ?? 0,
    );
    final signature = jsonEncode([for (final r in chosen) r.json]);
    if (signature == _scheduled) return;
    if (chosen.isNotEmpty && !_asked) {
      _asked = true;
      await allowNotifications();
      if (_closed) return;
    }
    if (await _quietly(() => notifier.replaceScheduled(chosen))) _scheduled = signature;
  }

  Future<bool> _quietly(Future<void> Function() work) async {
    try {
      await work();
      return true;
    } catch (e) {
      debugPrint('This device could not handle a reminder: $e');
      return false;
    }
  }

  Future<void> markRead() async {
    final ids = [
      for (final n in notifications)
        if (n.channels.inApp && !n.isRead) n.id,
    ];
    if (ids.isEmpty) return;
    try {
      await store.api.post('/api/notifications/read', {'ids': ids});
      await _load();
    } on ApiException catch (e) {
      error = e.message;
      if (!_closed) notifyListeners();
    }
  }

  Future<void> loadOlder() async {
    final last = notifications.lastOrNull;
    if (last == null) return;
    try {
      final before = Uri.encodeQueryComponent(last.json['deliveredAt'] as String);
      final body = await store.api.get('/api/notifications?before=$before');
      if (_closed) return;
      final known = {for (final n in notifications) n.id};
      notifications = [
        ...notifications,
        for (final n in objects(body['notifications']))
          if (!known.contains(n['id'])) AppNotification(n),
      ];
      _seen?.addAll([for (final n in notifications) n.deliveryKey]);
      hasMore = body['hasMore'] as bool;
      error = null;
    } on ApiException catch (e) {
      error = e.message;
    }
    if (!_closed) notifyListeners();
  }

  Future<bool> snooze(AppNotification item, Json until) =>
      _act(item, () => store.api.post('/api/notifications/${item.id}/snooze', until));

  Future<bool> dismiss(AppNotification item) => _act(item, () => _dismissOnServer(item));

  Future<void> dismissAll() async {
    final newest = notifications.where((n) => n.channels.inApp).firstOrNull?.deliveredAt;
    if (newest == null) return;
    try {
      while (!_closed) {
        final shown = [
          for (final n in notifications)
            if (n.channels.inApp && !n.deliveredAt.isAfter(newest)) n,
        ];
        if (shown.isEmpty) {
          if (!hasMore) break;
          final before = notifications.length;
          await (notifications.isEmpty ? _load() : loadOlder());
          if (notifications.length == before) break;
        }
        for (final item in shown) {
          await _dismissOnServer(item);
          if (_closed) return;
          _remove(item);
        }
      }
    } on ApiException catch (e) {
      error = e.message;
      if (!_closed) notifyListeners();
      return;
    }
    if (!_closed) await refresh();
  }

  Future<void> _dismissOnServer(AppNotification item) async {
    try {
      await store.api.post('/api/notifications/${item.id}/dismiss');
    } on ApiException catch (e) {
      if (e.status != 404) rethrow;
    }
  }

  void _remove(AppNotification item) {
    notifications = [
      for (final n in notifications)
        if (n.id != item.id) n,
    ];
    notifyListeners();
  }

  Future<bool> _act(AppNotification item, Future<void> Function() request) async {
    try {
      await request();
    } on ApiException catch (e) {
      if (e.status != 404) {
        error = e.message;
        if (!_closed) notifyListeners();
        return false;
      }
    }
    if (_closed) return true;
    _remove(item);
    await refresh();
    return true;
  }
}
