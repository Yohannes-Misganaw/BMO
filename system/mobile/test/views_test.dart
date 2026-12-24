import 'package:flutter_test/flutter_test.dart';
import 'package:taps/data/models.dart';
import 'package:taps/data/views.dart';
import 'package:taps/data/zoned.dart';
import 'package:timezone/data/latest_all.dart' as zones;

import 'fake_server.dart';

void main() {
  setUpAll(zones.initializeTimeZones);

  test('days start at midnight in the profile time zone, also around clock changes', () {
    const cases = [
      ('2026-12-24T22:30:00Z', 'Africa/Addis_Ababa', 0, '2026-12-24T21:00:00.000Z'),
      ('2026-12-24T20:30:00Z', 'Africa/Addis_Ababa', 1, '2026-12-24T21:00:00.000Z'),
      ('2026-03-07T15:00:00Z', 'America/New_York', 1, '2026-03-08T05:00:00.000Z'),
      ('2026-03-07T15:00:00Z', 'America/New_York', 2, '2026-03-09T04:00:00.000Z'),
      ('2026-10-31T15:00:00Z', 'America/New_York', 2, '2026-11-02T05:00:00.000Z'),
      ('2026-10-03T15:00:00Z', 'Australia/Sydney', 0, '2026-10-03T14:00:00.000Z'),
      ('2026-09-05T15:00:00Z', 'America/Santiago', 1, '2026-09-06T04:00:00.000Z'),
      ('2026-06-10T00:00:00Z', 'Pacific/Kiritimati', 0, '2026-06-09T10:00:00.000Z'),
    ];
    for (final (now, zone, ahead, expected) in cases) {
      expect(isoTime(startOfDay(DateTime.parse(now), zone, ahead)), expected, reason: '$now $zone +$ahead');
    }
  });

  group('choosing tasks', () {
    final now = DateTime.parse('2026-12-24T09:00:00Z');
    String hours(int n) => isoTime(now.add(Duration(hours: n)));
    final tasks = [
      makeTask('late', {
        'dueAt': hours(-5),
        'priorityScore': 90,
        'tags': ['Exam'],
      }),
      makeTask('tonight', {'dueAt': hours(11), 'priorityScore': 60}),
      makeTask('midnight', {'dueAt': hours(12), 'priorityScore': 30, 'description': 'Calculator needed'}),
      makeTask('far', {'dueAt': hours(24 * 9), 'priorityScore': 10, 'categoryId': 'c-academic'}),
      makeTask('someday', {'title': 'Buy exam pens', 'priorityScore': 20}),
      makeTask('older', {'isCompleted': true, 'completedAt': hours(-30)}),
      makeTask('newer', {'isCompleted': true, 'completedAt': hours(-2)}),
    ];
    List<String> pick(TaskView view, {Filters filters = const Filters(), String search = ''}) => [
      for (final t in selectTasks(
        tasks,
        view: view,
        timezone: 'Africa/Addis_Ababa',
        now: now,
        search: search,
        filters: filters,
      ))
        t.id,
    ];

    test('splits them into views', () {
      expect(pick(TaskView.today), ['late', 'tonight']);
      expect(pick(TaskView.upcoming), ['midnight']);
      expect(pick(TaskView.overdue), ['late']);
      expect(pick(TaskView.all), ['late', 'tonight', 'midnight', 'someday', 'far']);
      expect(pick(TaskView.completed), ['newer', 'older']);
      expect(countTasks(tasks, 'Africa/Addis_Ababa', now), (pending: 5, completedToday: 1, overdue: 1, upcoming: 1));
      expect([for (final t in nextDeadlines(tasks, now, 2)) t.id], ['tonight', 'midnight']);
    });

    test('combines filters and sorts, with undated tasks last', () {
      List<String> all(Filters filters) => pick(TaskView.all, filters: filters);
      expect(all(const Filters(categoryId: 'c-academic')), ['far']);
      expect(all(const Filters(tag: 'exam')), ['late']);
      expect(all(const Filters(priority: PriorityLevel.medium)), ['tonight']);
      expect(all(Filters(priority: PriorityLevel.low, dueFrom: DateTime(2026, 12, 25))), ['midnight', 'far']);
      expect(all(Filters(dueTo: DateTime(2026, 12, 24))), ['late', 'tonight']);
      expect(all(const Filters(sort: TaskSort.due)), ['late', 'tonight', 'midnight', 'far', 'someday']);
      expect(all(const Filters(sort: TaskSort.due, descending: true)), [
        'far',
        'midnight',
        'tonight',
        'late',
        'someday',
      ]);
      expect(all(const Filters(sort: TaskSort.title)).first, 'someday');
    });

    test('searches titles, tags and descriptions, best match first', () {
      expect(pick(TaskView.all, search: 'EXAM'), ['someday', 'late']);
      expect(pick(TaskView.all, search: '#exam pens'), ['someday']);
      expect(pick(TaskView.all, search: 'calculator'), ['midnight']);
      expect(pick(TaskView.all, search: 'nothing'), isEmpty);
    });

    test('knows whether anything open is due within a week', () {
      bool due(String? at, {bool done = false}) => isAnyDueWithinWeek([
        makeTask('t', {'dueAt': at, 'isCompleted': done}),
      ], now);
      expect(
        [due(hours(-5)), due(hours(167)), due(hours(169)), due(null), due(hours(5), done: true)],
        [true, true, false, false, false],
      );
    });

    test('orders tags by use', () {
      Task tagged(String id, List<String> tags) => makeTask(id, {'tags': tags});
      expect(
        tagsByUse([
          tagged('1', ['b', 'a']),
          tagged('2', ['B']),
          tagged('3', ['c']),
        ]),
        ['b', 'a', 'c'],
      );
    });
  });
}
