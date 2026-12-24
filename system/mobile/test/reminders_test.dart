import 'dart:async';

import 'package:flutter_test/flutter_test.dart';
import 'package:taps/data/changes.dart';
import 'package:taps/data/api.dart';
import 'package:taps/data/database.dart';
import 'package:taps/data/models.dart';
import 'package:taps/data/reminders.dart';
import 'package:taps/data/store.dart';
import 'package:timezone/data/latest_all.dart' as zones;

import 'fake_server.dart';

final _now = DateTime.now().toUtc();
String _in(Duration time) => isoTime(_now.add(time));
final _due = _in(const Duration(days: 5));

Json _planned(String id, Duration after, [Json change = const {}]) => {
  'id': id,
  'taskId': 't',
  'title': 'Report',
  'dueAt': _due,
  'scheduledAt': _in(after),
  'status': 'scheduled',
  'push': true,
  'message': 'Soon',
  ...change,
};

Json _notification(String id, {String? readAt, bool push = true, Duration ago = const Duration(minutes: 1)}) => {
  'id': '${id.hashCode.toRadixString(16).padLeft(8, '0')}-0000-4000-8000-000000000000',
  'task': {'id': 't', 'title': id, 'dueAt': _due, 'isCompleted': false},
  'message': 'Soon',
  'deliveredAt': _in(-ago),
  'readAt': readAt,
  'channels': {'inApp': true, 'push': push, 'browser': false},
};

void main() {
  setUpAll(zones.initializeTimeZones);

  group('choosing what the device announces', () {
    List<String> chosen(
      List<Json> planned, {
      Json task = const {},
      int perDay = 10,
      int delivered = 0,
      bool deleted = false,
    }) => [
      for (final r in remindersToSchedule(
        [for (final p in planned) PlannedReminder(p)],
        deleted
            ? const {}
            : {
                't': makeTask('t', {'dueAt': _due, ...task}),
              },
        now: _now,
        timezone: 'UTC',
        maxPerDay: perDay,
        deliveredToday: delivered,
      ))
        r.id,
    ];
    final plan = [
      _planned('b', const Duration(hours: 49)),
      _planned('a', const Duration(hours: 25)),
      _planned('past', const Duration(minutes: -1)),
      _planned('silent', const Duration(hours: 1), {'push': false}),
      _planned('unwritten', const Duration(hours: 1), {'message': null}),
    ];

    test('takes future push reminders in order', () => expect(chosen(plan), ['a', 'b']));

    test('leaves out tasks that were finished, moved or deleted on this device', () {
      expect(chosen(plan, task: {'isCompleted': true}), isEmpty);
      expect(chosen(plan, task: {'dueAt': _in(const Duration(days: 9))}), isEmpty);
      expect(chosen(plan, deleted: true), isEmpty);
    });

    test('counts what the server already delivered today and what goes to other channels', () {
      final today = _planned('today', const Duration(seconds: 1));
      expect(chosen([today], perDay: 2, delivered: 1), ['today']);
      expect(chosen([today], perDay: 2, delivered: 2), isEmpty);
      final day = DateTime.utc(_now.year, _now.month, _now.day + 2);
      Json at(int minute, {bool push = true}) => _planned('$minute', Duration.zero, {
        'scheduledAt': isoTime(day.add(Duration(minutes: minute))),
        'push': push,
      });
      expect(chosen([at(1, push: false), at(2), at(3)], perDay: 2, delivered: 9), ['2']);
    });

    test('respects the daily limit and the limit of the operating system', () {
      final day = DateTime.utc(_now.year, _now.month, _now.day + 2);
      Json at(int minute) =>
          _planned('$minute', Duration.zero, {'scheduledAt': isoTime(day.add(Duration(minutes: minute)))});
      expect(chosen([at(1), at(2), at(3), at(24 * 60 + 1)], perDay: 2), ['1', '2', '${24 * 60 + 1}']);
      expect(chosen([for (var i = 0; i < 100; i += 1) at(i)], perDay: 100), hasLength(maxPlanned));
    });
  });

  group('the reminder center', () {
    late FakeServer server;
    late LocalStore store;
    late ReminderCenter center;

    Future<FakeNotifier> open({required bool canSchedule}) async {
      server = FakeServer()..tasks['t'] = taskJson('t', {'dueAt': _due});
      store = LocalStore(db: LocalDatabase.inMemory(), api: server.api(), onUser: (_) {}, onSignedOut: () {});
      await store.sync();
      final notifier = FakeNotifier(canSchedule: canSchedule);
      center = ReminderCenter(store: store, notifier: notifier, timezone: () => 'UTC');
      return notifier;
    }

    tearDown(() {
      center.dispose();
      store.close();
    });

    test('schedules the plan once, asks for permission then, and removes a finished task', () async {
      final notifier = await open(canSchedule: true);
      await center.refresh();
      expect((notifier.plans.length, notifier.permissionRequests), (1, 0));
      server.routes['GET /api/reminders'] = (_) => {
        'reminders': [_planned('a', const Duration(hours: 2))],
        'maxDailyReminders': 10,
      };
      await center.refresh();
      await center.refresh();
      expect(
        [notifier.plans.last, notifier.plans.length, notifier.permissionRequests],
        [
          ['a'],
          2,
          1,
        ],
      );

      server.failure = Failure.unreachable;
      store.edit([
        Edit.update('t', {'isCompleted': true}),
      ]);
      await center.refresh();
      expect(notifier.plans.last, isEmpty);
    });

    test('announces a reminder again when the first attempt failed', () async {
      final notifier = await open(canSchedule: false);
      var delivered = <Json>[];
      server.routes['GET /api/notifications'] = (_) => {
        'notifications': delivered,
        'unreadCount': delivered.length,
        'hasMore': false,
      };
      await center.refresh();
      delivered = [_notification('new')];
      notifier.isBroken = true;
      await center.refresh();
      notifier.isBroken = false;
      await center.refresh();
      await center.refresh();
      expect(notifier.shown, ['new']);
    });

    test('does not announce older reminders again after loading them', () async {
      final notifier = await open(canSchedule: false);
      var page = [_notification('latest')];
      server.routes['GET /api/notifications'] = (_) => {'notifications': page, 'unreadCount': 2, 'hasMore': true};
      await center.refresh();
      page = [_notification('older', ago: const Duration(hours: 1))];
      await center.loadOlder();
      page = [_notification('latest')];
      await center.refresh();
      expect((notifier.shown.length, center.notifications.length), (0, 2));
    });

    test('keeps older reminders when it refreshes, and marks new ones read while they are shown', () async {
      await open(canSchedule: true);
      final (latest, older) = (_notification('latest'), _notification('older', ago: const Duration(hours: 1)));
      server.routes['GET /api/notifications'] = (_) => {
        'notifications': [server.calls.length == 2 ? older : latest],
        'unreadCount': 1,
        'hasMore': server.calls.length != 2,
      };
      server.calls.clear();
      await center.refresh();
      server.calls.length = 1;
      await center.loadOlder();
      expect([for (final n in center.notifications) n.title], ['latest', 'older']);
      center.show(isShown: true);
      await Future<void>.delayed(const Duration(milliseconds: 10));
      await center.refresh();
      expect([for (final n in center.notifications) n.title], ['latest', 'older']);
      expect(server.calls.where((c) => c == 'POST /api/notifications/read').length, greaterThan(1));
    });

    test('schedules nothing when the user signed out while being asked for permission', () async {
      final notifier = await open(canSchedule: true);
      server.routes['GET /api/reminders'] = (_) => {
        'reminders': [_planned('a', const Duration(hours: 2))],
        'maxDailyReminders': 10,
      };
      final asked = Completer<void>();
      notifier.answer = asked.future;
      final refreshing = center.refresh();
      while (notifier.permissionRequests == 0) {
        await Future<void>.delayed(Duration.zero);
      }
      center.dispose();
      asked.complete();
      await refreshing;
      expect(notifier.plans, isEmpty);
      center = ReminderCenter(store: store, notifier: notifier, timezone: () => 'UTC');
    });

    test('announces new reminders itself only where the system cannot plan them', () async {
      for (final canSchedule in [true, false]) {
        final notifier = await open(canSchedule: canSchedule);
        var delivered = [_notification('old')];
        server.routes['GET /api/notifications'] = (_) => {
          'notifications': delivered,
          'unreadCount': delivered.length,
          'hasMore': false,
        };
        await center.refresh();
        delivered = [_notification('new'), _notification('quiet', push: false), ...delivered];
        await center.refresh();
        await center.refresh();
        expect(notifier.shown, canSchedule ? isEmpty : ['new']);
        expect(center.unread, 3);
        if (canSchedule) {
          center.dispose();
          store.close();
        }
      }
    });

    test('clears every page, but not what arrived meanwhile, and stops when the server fails', () async {
      await open(canSchedule: true);
      var kept = [
        for (final (i, id) in ['a', 'b', 'c', 'd', 'e'].indexed) _notification(id, ago: Duration(minutes: i + 1)),
      ];
      server.routes['GET /api/notifications'] = (_) {
        final before = server.urls.last.queryParameters['before'];
        final found = [
          for (final n in kept)
            if (before == null || (n['deliveredAt'] as String).compareTo(before) < 0) n,
        ];
        return {'notifications': found.take(2).toList(), 'unreadCount': kept.length, 'hasMore': found.length > 2};
      };
      for (final n in [...kept]) {
        server.routes['POST /api/notifications/${n['id']}/dismiss'] = (_) {
          kept = [
            if (n['task']['title'] == 'c') {..._notification('new'), 'deliveredAt': '2126-01-01T00:00:00.000Z'},
            for (final k in kept)
              if (k != n) k,
          ];
          return const {};
        };
      }
      await center.refresh();
      await center.dismissAll();
      expect([for (final n in center.notifications) n.title], ['new']);

      server.routes['POST /api/notifications/${kept.single['id']}/dismiss'] = (_) =>
          throw const ApiException(500, 'broken', 'Not now');
      await center.dismissAll();
      expect((center.notifications.length, center.error), (1, 'Not now'));
    });

    test('loads again when the connection returns or the list is opened', () async {
      await open(canSchedule: true);
      Future<void> recovery() async {
        for (var i = 0; i < 200 && center.error != null; i += 1) {
          await Future<void>.delayed(const Duration(milliseconds: 10));
        }
        expect(center.error, isNull);
      }

      Future<void> fail() async {
        server.failure = Failure.unreachable;
        await center.refresh();
        expect(center.error, isNotNull);
      }

      await fail();
      await store.sync();
      server.failure = Failure.none;
      await store.sync();
      await recovery();

      await fail();
      server.failure = Failure.none;
      center.show(isShown: true);
      await recovery();
    });

    test('ignores an answer that arrives after a newer one', () async {
      await open(canSchedule: true);
      final slow = Completer<void>();
      server.beforeRoute = (path) => path == '/api/notifications' && !slow.isCompleted ? slow.future : null;
      server.routes['GET /api/notifications'] = (_) => throw const ApiException(500, 'broken', 'Old answer');
      final first = center.refresh();
      await Future<void>.delayed(Duration.zero);
      server.beforeRoute = null;
      server.routes['GET /api/notifications'] = (_) => {
        'notifications': [_notification('fresh')],
        'unreadCount': 1,
        'hasMore': false,
      };
      await center.refresh();
      server.routes['GET /api/notifications'] = (_) => throw const ApiException(500, 'broken', 'Old answer');
      slow.complete();
      await first;
      expect((center.error, center.notifications.single.title), (null, 'fresh'));
    });

    test('drops a reminder that was already handled elsewhere', () async {
      await open(canSchedule: false);
      server.routes['GET /api/notifications'] = (_) => {
        'notifications': [if (!server.calls.any((c) => c.endsWith('/dismiss'))) _notification('n')],
        'unreadCount': 0,
        'hasMore': false,
      };
      await center.refresh();
      expect(await center.dismiss(center.notifications.single), isTrue);
      expect(center.notifications, isEmpty);
    });
  });
}
