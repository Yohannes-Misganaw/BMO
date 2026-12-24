import 'dart:convert';

import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:taps/data/api.dart';
import 'package:taps/data/models.dart';
import 'package:taps/data/reminders.dart';
import 'package:taps/data/session.dart';

final List<Json> categories = [
  {'id': 'c-academic', 'name': 'Academic', 'isDefault': true, 'taskCount': 0},
  {'id': 'c-personal', 'name': 'Personal', 'isDefault': true, 'taskCount': 0},
];

const Json user = {
  'id': 'user-1',
  'username': 'sam',
  'email': 'sam@example.com',
  'displayName': null,
  'timezone': 'Africa/Addis_Ababa',
  'role': 'user',
  'workStart': null,
  'workEnd': null,
  'avatarUpdatedAt': null,
  'createdAt': '2026-01-01T00:00:00.000Z',
};

Json taskJson(String id, [Json change = const {}]) => {
  'id': id,
  'title': id,
  'description': null,
  'dueAt': null,
  'estimatedMinutes': null,
  'importance': 3,
  'priorityScore': 50,
  'priorityOverridden': false,
  'categoryId': 'c-personal',
  'categoryName': change['categoryId'] == 'c-academic' ? 'Academic' : 'Personal',
  'categoryOverridden': false,
  'isCompleted': false,
  'completedAt': null,
  'tags': const <String>[],
  'recurrence': null,
  'seriesId': null,
  'occurrenceIndex': 0,
  'subtasks': const <Json>[],
  'aiPending': false,
  'fieldTimes': const <String, String>{},
  'createdAt': '2026-01-01T00:00:00.000Z',
  'updatedAt': '2026-01-01T00:00:00.000Z',
  ...change,
};

Task makeTask(String id, [Json change = const {}]) => Task(taskJson(id, change));

enum Failure { none, unreachable, lostAnswer, signedOut, broken }

typedef Page = ({List<Json> tasks, bool reset});

const Json defaultPreferences = {
  'dailyRecommendationTime': '07:00',
  'dailyFocusMinutes': 240,
  'weeklyReviewDay': 0,
  'weeklyReviewTime': '18:00',
  'windowStart': '08:00',
  'windowEnd': '21:00',
  'maxRemindersPerTask': 3,
  'maxDailyReminders': 10,
  'channels': {'inApp': true, 'push': true, 'browser': false},
};

class FakeServer {
  final tasks = <String, Json>{};
  final received = <Json>[];
  final requests = <Json>[];
  final calls = <String>[];
  final urls = <Uri>[];
  Future<void>? Function(String path)? beforeRoute;
  final answers = <String, Json>{};
  final pages = <Page>[];
  final deleted = <String>{};
  Failure failure = Failure.none;
  Future<void> Function()? beforeAnswer;
  final routes = <String, Json Function(Json body)>{};

  late final http.Client client = MockClient(_answer);

  ApiClient api() => ApiClient(client: client, baseUrl: 'http://server')..tokens = const Tokens('a', 'r');

  static http.Response json(Object body, [int status = 200]) =>
      http.Response.bytes(utf8.encode(jsonEncode(body)), status);

  static http.Response refused(int status, String message, [String code = 'error', Object? details]) => json({
    'error': {'code': code, 'message': message, 'details': details},
  }, status);

  Future<http.Response> _answer(http.Request request) async {
    if (failure == Failure.unreachable) throw http.ClientException('Unreachable');
    if (failure == Failure.signedOut) return refused(401, 'Session has been revoked');
    if (failure == Failure.broken) return json(const {}, 500);
    final path = request.url.path;
    calls.add('${request.method} $path');
    urls.add(request.url);
    final body = request.body.isEmpty ? <String, dynamic>{} : jsonDecode(request.body) as Json;
    if (path == '/api/sync') return _sync(body);
    await beforeRoute?.call(path);
    final route = routes['${request.method} $path'];
    try {
      return json(route != null ? route(body) : _default(request.method, path));
    } on ApiException catch (error) {
      return refused(error.status, error.message, error.code, error.details);
    }
  }

  Json _default(String method, String path) => switch ('$method $path') {
    'POST /api/auth/login' ||
    'POST /api/auth/register' => {'user': user, 'accessToken': 'a', 'refreshToken': 'r', 'expiresIn': 900},
    'GET /api/dashboard' => {'recommendation': null, 'recommendationDue': false, 'weeklyReview': null},
    'GET /api/notifications' => {'notifications': const <Json>[], 'unreadCount': 0, 'hasMore': false},
    'GET /api/reminders' => {'reminders': const <Json>[], 'maxDailyReminders': 10, 'deliveredToday': 0},
    'GET /api/preferences' => {'preferences': defaultPreferences, 'categoryOverrides': const <Json>[]},
    'GET /api/insights/weekly-review' => {'review': null},
    'GET /api/insights/stats' => {
      'stats': {
        'period': 'week',
        'totals': {'completed': 5, 'previousCompleted': 3, 'deferred': 1, 'averageLeadHours': 30.5},
        'days': [
          for (var day = 18; day <= 24; day += 1) {'date': '2026-12-$day', 'completed': day % 3},
        ],
        'categories': [
          {'id': 'c-academic', 'name': 'Academic', 'completed': 3, 'total': 4, 'rate': 0.75},
        ],
        'enoughHistory': true,
      },
    },
    'GET /api/auth/sessions' => {
      'sessions': [
        {
          'id': 's1',
          'deviceInfo': 'TaPS/0.1 (Linux)',
          'ipAddress': '127.0.0.1',
          'lastActiveAt': '2026-12-24T08:00:00.000Z',
          'current': true,
        },
      ],
    },
    _ => const {},
  };

  Future<http.Response> _sync(Json body) async {
    requests.add(body);
    final changes = objects(body['changes']);
    for (final change in changes) {
      final repeated = received.any((c) => c['id'] == change['id']);
      received.add(change);
      if (repeated) continue;
      final id = change['taskId'] as String;
      if (change['type'] == 'task.delete') {
        tasks.remove(id);
        deleted.add(id);
      } else {
        tasks[id] = {...tasks[id] ?? taskJson(id), ...?change['fields'] as Json?};
      }
    }
    await beforeAnswer?.call();
    if (failure == Failure.lostAnswer) throw http.ClientException('Lost');
    final page = pages.isEmpty ? null : pages.removeAt(0);
    return json({
      'results': [
        for (final c in changes) {'id': c['id'], 'status': 'applied', ...?answers[c['type']]},
      ],
      'tasks': page?.tasks ?? tasks.values.toList(),
      'deleted': deleted.toList(),
      'categories': categories,
      'user': user,
      'reset': page?.reset ?? body['cursor'] == null,
      'cursor': '${requests.length}',
      'hasMore': pages.isNotEmpty,
    });
  }
}

class FakeVault implements Vault {
  String? saved;

  @override
  Future<String?> read() async => saved;

  @override
  Future<void> write(String? value) async => saved = value;
}

class FakeNotifier implements Notifier {
  FakeNotifier({this.canSchedule = true});

  @override
  final bool canSchedule;
  final shown = <String>[];
  final plans = <List<String>>[];
  int permissionRequests = 0;
  Future<void> answer = Future.value();

  @override
  Future<void> prepare() async {}

  @override
  Future<bool> requestPermission() async {
    permissionRequests += 1;
    await answer;
    return true;
  }

  bool isBroken = false;
  int cleared = 0;

  @override
  Future<void> clear() async => cleared += 1;

  @override
  Future<void> show(int id, String title, String body) async {
    if (isBroken) throw StateError('No notification service');
    shown.add(title);
  }

  @override
  Future<void> replaceScheduled(List<PlannedReminder> reminders) async => plans.add([for (final r in reminders) r.id]);
}
