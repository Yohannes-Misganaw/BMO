import 'package:flutter_test/flutter_test.dart';
import 'package:bmo/data/models.dart';
import 'package:bmo/data/reasons.dart';
import 'package:bmo/data/views.dart';
import 'package:bmo/format.dart';
import 'package:timezone/data/latest_all.dart' as zones;

import 'fake_server.dart';

void main() {
  setUpAll(zones.initializeTimeZones);

  const timezone = 'Africa/Addis_Ababa';
  final now = DateTime.parse('2026-12-24T09:00:00Z');
  DateTime hours(num n) => now.add(Duration(milliseconds: (n * 3600000).round()));
  Task due(String id, num n) => makeTask(id, {'dueAt': isoTime(hours(n))});
  Task done(String id, num n) => makeTask(id, {'isCompleted': true, 'completedAt': isoTime(hours(n))});
  List<String> groups(List<Task> tasks, TaskView view) => [
    for (final g in groupTasks(tasks, view: view, timezone: timezone, now: now))
      '${g.label}: ${[for (final t in g.tasks) t.id].join(' ')}',
  ];

  test('splits today into overdue and due today, leaving empty groups out', () {
    expect(groups([due('a', 1), due('late', -1), due('b', 2)], TaskView.today), ['Overdue: late', 'Due today: a b']);
    expect(groups([due('a', 1)], TaskView.today), ['Due today: a']);
  });

  test('puts upcoming tasks under their day in the profile time zone, soonest first', () {
    expect(groups([due('later', 40), due('friday', 30), due('midnight', 12)], TaskView.upcoming), [
      'Friday, Dec 25: midnight friday',
      'Saturday, Dec 26: later',
    ]);
  });

  test('keeps the order of the other views in one group', () {
    expect(groups([due('b', 5), due('a', -5)], TaskView.all), [': b a']);
    expect(groups([], TaskView.all), isEmpty);
  });

  test('lists what was finished since midnight, latest first', () {
    final tasks = [done('early', -11.9), done('yesterday', -12.1), done('late', -1), due('open', 1)];
    expect([for (final t in doneToday(tasks, timezone, now)) t.id], ['late', 'early']);
  });

  test('names the day in the profile time zone', () {
    expect(today(DateTime.parse('2026-12-24T21:30:00Z'), timezone), 'Friday 25 December');
  });

  test('greets by the hour in the profile time zone', () {
    expect(
      [
        for (final time in ['08:59', '09:00', '14:59', '15:00', '21:00'])
          greeting(DateTime.parse('2026-12-24T$time:00Z'), timezone),
      ],
      ['Good morning', 'Good afternoon', 'Good afternoon', 'Good evening', 'Good morning'],
    );
  });

  test('explains a score by its deadline, importance and length', () {
    String reason(num? due, int importance, int? minutes) =>
        priorityReason(dueAt: due == null ? null : hours(due), importance: importance, minutes: minutes, now: now);
    expect(
      reason(8, 5, 90),
      'Due in 8 hours, and it climbs until then. Marked critical, which pushes it up. '
      'It takes about 1 h 30, a large part of the time left.',
    );
    expect(
      reason(24 * 8, 1, 60),
      'Due in 8 days, and it climbs as the day gets closer. Marked trivial, which holds it down. '
      'It takes about 1 h, which fits before it is due.',
    );
    expect(
      reason(-1, 3, 20),
      'The due date has passed, which pushes it up the most. Marked normal. It takes about 20 min.',
    );
    expect(reason(1 / 120, 3, null), 'Due within the hour or so. Marked normal.');
    expect(reason(null, 3, null), 'No due date, so time does not push it up. Marked normal.');
  });

  test('plans half an hour for a task without a length', () {
    expect(
      plannedMinutes([
        makeTask('a'),
        makeTask('b', {'estimatedMinutes': 45}),
      ]),
      75,
    );
  });

  test('writes lengths and due times briefly', () {
    expect(
      [
        for (final m in [null, 0, 45, 60, 65, 150]) formatMinutes(m),
      ],
      [null, null, '45 min', '1 h', '1 h 05', '2 h 30'],
    );
    final noon = DateTime(2026, 12, 24, 12);
    String short(int day, int hour) => formatShortDue(DateTime(2026, 12, day, hour), noon).replaceAll('\u202f', ' ');
    expect(
      [short(24, 17), short(23, 9), short(28, 9), short(31, 9)],
      ['Today 5:00 PM', 'Wed 9:00 AM', 'Mon 9:00 AM', 'Dec 31 9:00 AM'],
    );
  });

  test('names the app on a device, including sessions from before it was renamed', () {
    expect(describeDevice('BMO/0.1 (Android 16)'), 'BMO app on Android');
    expect(describeDevice('TaPS/0.1 (Android 16)'), 'BMO app on Android');
    expect(describeDevice('curl/8.0'), 'curl/8.0');
  });
}
