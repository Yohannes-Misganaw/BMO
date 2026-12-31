import 'dart:io';

import 'package:flutter/gestures.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:intl/intl.dart';
import 'package:bmo/data/api.dart';
import 'package:bmo/data/models.dart';
import 'package:bmo/data/session.dart';
import 'package:bmo/ui/app.dart';
import 'package:bmo/ui/glow.dart';
import 'package:bmo/ui/home_screen.dart';
import 'package:bmo/ui/task_tile.dart';
import 'package:timezone/data/latest_all.dart' as zones;

import 'fake_server.dart';
import 'fonts.dart';

void main() {
  setUpAll(zones.initializeTimeZones);

  late FakeServer server;
  late Directory directory;
  late Session session;

  setUp(() {
    server = FakeServer();
    directory = Directory.systemTemp.createTempSync('taps-app');
  });
  tearDown(() => directory.deleteSync(recursive: true));

  Future<void> settle(WidgetTester tester) async {
    for (var i = 0; i < 12; i += 1) {
      await tester.pump(const Duration(milliseconds: 100));
    }
  }

  Future<void> start(
    WidgetTester tester, {
    bool signedIn = true,
    Size size = const Size(390, 844),
    double text = 1,
  }) async {
    tester.view
      ..physicalSize = size
      ..devicePixelRatio = 1;
    tester.platformDispatcher.textScaleFactorTestValue = text;
    session = Session(api: server.api()..tokens = null, vault: FakeVault(), directory: directory.path);
    await tester.pumpWidget(BmoApp(session: session, notifier: FakeNotifier()));
    await session.restore();
    if (signedIn) await session.login('sam', 'secret');
    await settle(tester);
    addTearDown(() {
      tester.view.reset();
      tester.platformDispatcher.clearAllTestValues();
    });
  }

  Future<void> stop(WidgetTester tester) async {
    await tester.pumpWidget(const SizedBox());
    session.store?.close();
    await tester.pump(const Duration(seconds: 5));
  }

  Future<void> tap(WidgetTester tester, Finder finder) async {
    bool isBuilt() {
      try {
        return finder.evaluate().isNotEmpty;
      } on StateError {
        return false;
      }
    }

    final scrollables = find.byWidgetPredicate((w) => w is Scrollable && w.axisDirection == AxisDirection.down);
    if (!isBuilt()) await tester.drag(scrollables.first, const Offset(0, 20000), warnIfMissed: false);
    await tester.pump(const Duration(seconds: 1));
    for (var i = 0; i < 40 && !isBuilt(); i += 1) {
      await tester.drag(scrollables.first, const Offset(0, -250), warnIfMissed: false);
      await tester.pump(const Duration(seconds: 1));
    }
    await tester.ensureVisible(finder);
    await settle(tester);
    await tester.tapAt(
      tester.getSize(finder).height > 500 ? tester.getTopLeft(finder) + const Offset(20, 20) : tester.getCenter(finder),
    );
    await settle(tester);
  }

  Finder field(String label) => find.widgetWithText(TextField, label);
  Finder menu(String label) =>
      find.ancestor(of: find.text(label), matching: find.byWidgetPredicate((w) => w is DropdownButtonFormField));
  final filledMark = find.byWidgetPredicate((w) => w is Icon && w.semanticLabel == 'Filled in by BMO');
  Finder page(String label) =>
      find.descendant(of: find.byKey(const ValueKey('pages')), matching: find.byTooltip(label));
  final signIn = find.widgetWithText(FilledButton, 'Sign in');

  Future<void> openAll(WidgetTester tester) async {
    await tap(tester, page('Tasks'));
    await tap(tester, find.widgetWithText(ChoiceChip, 'All open'));
  }

  testWidgets('signs in, explains a wrong password and offers to restore a deleted account', (tester) async {
    server.routes['POST /api/auth/login'] = (body) {
      if (body['password'] == 'wrong') throw const ApiException(401, 'invalid', 'Wrong email or password');
      if (body['restore'] != true) {
        throw const ApiException(403, 'deletion_scheduled', 'Scheduled', {
          'deletionScheduledAt': '2027-01-20T10:00:00.000Z',
        });
      }
      return {'user': user, 'accessToken': 'a', 'refreshToken': 'r'};
    };
    await start(tester, signedIn: false);
    await tap(tester, signIn);
    expect(find.text('This is needed'), findsNWidgets(2));

    await tester.enterText(field('Email or username'), 'sam');
    await tester.enterText(field('Password'), 'wrong');
    await tap(tester, signIn);
    expect(find.text('Wrong email or password'), findsOneWidget);

    await tester.enterText(field('Password'), 'right');
    await tap(tester, signIn);
    expect(find.textContaining('will be deleted on January 20, 2027'), findsOneWidget);
    await tap(tester, find.text('Keep my account and sign in'));
    expect(find.text('Today’s focus'), findsOneWidget);
    await stop(tester);
  });

  testWidgets('adds a task offline and sends it once the connection is back', (tester) async {
    await start(tester);
    server.failure = Failure.unreachable;
    await tap(tester, find.byTooltip('Add a task'));
    await tap(tester, find.text('Or fill in the form'));
    await tester.enterText(field('Title'), 'Write the report');
    await tap(tester, find.text('Save task'));
    await openAll(tester);
    expect(find.descendant(of: find.byType(SliverList), matching: find.text('Write the report')), findsOneWidget);
    expect(find.text('Offline · 2 changes waiting'), findsOneWidget);
    expect(server.received, isEmpty);

    server.failure = Failure.none;
    await tap(tester, find.text('Try now'));
    expect(find.textContaining('Offline'), findsNothing);
    expect([for (final c in server.received) c['type']], ['task.create', 'task.evaluate']);
    await stop(tester);
  });

  testWidgets('offers to save a sentence as written when AI cannot read it', (tester) async {
    server.routes['POST /api/ai/parse'] = (_) => throw const ApiException(503, 'ai', 'Unavailable');
    await start(tester);
    await tap(tester, find.byTooltip('Add a task'));
    await tester.enterText(field('Describe a task'), 'call mum tomorrow');
    await tap(tester, find.text('Read my task'));
    await tap(tester, find.text('Save as written'));
    expect(server.received.single['interpret'], 'call mum tomorrow');
    await stop(tester);
  });

  testWidgets('shows what AI understood before saving it', (tester) async {
    server.routes['POST /api/ai/parse'] = (_) => {
      'suggestion': {
        'title': 'Call mum',
        'description': null,
        'dueAt': null,
        'estimatedMinutes': 15,
        'importance': 4,
        'tags': ['family'],
        'categoryId': 'c-personal',
        'categoryName': 'Personal',
        'priorityScore': 40,
        'source': 'openai',
      },
    };
    await start(tester);
    await tap(tester, find.byTooltip('Add a task'));
    await tester.enterText(field('Describe a task'), 'call mum');
    await tap(tester, find.text('Read my task'));
    expect(find.text('Here is what I understood'), findsOneWidget);
    expect(find.text('call mum'), findsOneWidget);
    expect(find.text('Expected priority: medium'), findsOneWidget);
    expect(find.bySemanticsLabel(RegExp('Expected priority: medium, 40 of 100. No due date')), findsOneWidget);
    expect(find.bySemanticsLabel(RegExp('Filled in by BMO')), findsWidgets);
    for (final label in ['Title', 'Length in minutes']) {
      expect(
        find.descendant(of: field(label), matching: filledMark),
        findsOneWidget,
        reason: label,
      );
    }
    for (final label in ['Category', 'Importance']) {
      expect(
        find.descendant(of: menu(label), matching: filledMark),
        findsOneWidget,
        reason: label,
      );
    }
    expect(field('Tags, separated by commas'), findsNothing);
    await tap(tester, find.text('More fields'));
    await tap(tester, field('Tags, separated by commas'));
    expect(tester.widget<TextField>(field('Tags, separated by commas')).controller!.text, 'family');
    await tap(tester, field('Length in minutes'));
    await tester.enterText(field('Length in minutes'), '20');
    await settle(tester);
    expect(find.textContaining('You changed the details'), findsOneWidget);
    await tap(tester, find.text('Save task'));
    final fields = server.received.single['fields'] as Json;
    expect(fields, containsPair('title', 'Call mum'));
    expect(fields, containsPair('estimatedMinutes', 20));
    expect(fields, containsPair('tags', ['family']));
    await stop(tester);
  });

  testWidgets('an edit sends only what changed, with the version the form was opened on', (tester) async {
    server.tasks['t'] = taskJson('t', {
      'title': 'Report',
      'tags': ['one'],
      'fieldTimes': {'title': 'v1'},
    });
    await start(tester);
    await openAll(tester);
    await tap(tester, find.text('Report'));
    await tap(tester, find.byTooltip('Edit'));
    server.tasks['t'] = {
      ...server.tasks['t']!,
      'title': 'Changed elsewhere',
      'fieldTimes': {'title': 'v2'},
    };
    await session.store!.sync();
    await tester.enterText(field('Length in minutes'), '45');
    await tap(tester, find.text('Save task'));
    expect(server.received.single['fields'], {'estimatedMinutes': 45});
    expect(server.received.single['seen'], {'title': 'v1'});
    expect(find.text('Changed elsewhere'), findsWidgets);
    await stop(tester);
  });

  testWidgets('refuses an empty title that is scrolled out of view', (tester) async {
    server.tasks['t'] = taskJson('t', {'title': 'Report'});
    await start(tester, size: const Size(390, 500));
    await openAll(tester);
    await tap(tester, find.text('Report'));
    await tap(tester, find.byTooltip('Edit'));
    await tester.enterText(field('Title'), ' ');
    await tap(tester, field('Tags, separated by commas'));
    await tap(tester, find.text('Save task'));
    expect(find.text('Some details need another look.').hitTestable(), findsOneWidget);
    expect(find.text('Give the task a title').hitTestable(), findsOneWidget);
    expect(server.received, isEmpty);
    await stop(tester);
  });

  testWidgets('a repeating task needs a due date', (tester) async {
    await start(tester);
    await tap(tester, find.byTooltip('Add a task'));
    await tap(tester, find.text('Or fill in the form'));
    await tester.enterText(field('Title'), 'Water plants');
    await tap(tester, find.text('Does not repeat'));
    await tap(tester, find.text('Weekly').last);
    await tap(tester, find.text('Save task'));
    expect(find.textContaining('Set a due date so'), findsOneWidget);
    expect(server.received, isEmpty);
    await stop(tester);
  });

  testWidgets('deletes a task only after confirmation', (tester) async {
    server.tasks['t'] = taskJson('t', {'title': 'Report'});
    await start(tester);
    await openAll(tester);
    await tap(tester, find.text('Report'));
    await tap(tester, find.byTooltip('Delete'));
    await tap(tester, find.text('Cancel'));
    expect(server.received, isEmpty);
    await tap(tester, find.byTooltip('Delete'));
    await tap(tester, find.text('Delete'));
    expect(server.received.single['type'], 'task.delete');
    expect(find.text('Report'), findsNothing);
    await stop(tester);
  });

  testWidgets('keeps the search while visiting another tab', (tester) async {
    server.tasks['t'] = taskJson('t', {'title': 'Essay'});
    await start(tester);
    await tap(tester, page('Tasks'));
    await tap(tester, find.byTooltip('Search'));
    await tester.enterText(field('Search'), 'essay');
    await tap(tester, page('You'));
    expect(field('Search'), findsNothing);
    await tap(tester, page('Tasks'));
    expect(tester.widget<TextField>(field('Search')).controller!.text, 'essay');
    await stop(tester);
  });

  testWidgets('shows the day a task was finished, and one list once a sort is chosen', (tester) async {
    final finished = DateTime.now().subtract(const Duration(days: 30));
    server.tasks['old'] = taskJson('old', {'isCompleted': true, 'completedAt': isoTime(finished)});
    for (final (id, title, days) in [('z', 'Zebra', 2), ('a', 'Apple', 3)]) {
      server.tasks[id] = taskJson(id, {'title': title, 'dueAt': isoTime(DateTime.now().add(Duration(days: days)))});
    }
    await start(tester);
    await tap(tester, page('Tasks'));
    await tap(tester, find.widgetWithText(ChoiceChip, 'Completed'));
    expect(find.textContaining(DateFormat.MMMd().format(finished)), findsOneWidget);

    await tap(tester, find.widgetWithText(ChoiceChip, 'Upcoming'));
    double top(String title) => tester.getTopLeft(find.text(title)).dy;
    expect(top('Zebra'), lessThan(top('Apple')));
    final dayTitles = find.byWidgetPredicate((w) => w.key is ValueKey<String> && '${w.key}'.contains('group '));
    expect(dayTitles, findsNWidgets(2));
    await tap(tester, find.byTooltip('Filter and sort'));
    await tap(tester, find.text('Best match'));
    await tap(tester, find.text('Title').last);
    await tap(tester, find.widgetWithText(FilledButton, 'Apply'));
    expect(top('Apple'), lessThan(top('Zebra')));
    expect(dayTitles, findsNothing);
    await stop(tester);
  });

  Json planOf(List<String> ids) => {
    'recommendation': {
      'notice': null,
      'budgetMinutes': 240,
      'items': [
        for (final id in ids) {'task': server.tasks[id], 'rationale': 'Reason for $id'},
      ],
    },
    'recommendationDue': false,
    'weeklyReview': null,
  };

  testWidgets('Home puts the first open task of the plan forward and moves on once it is done', (tester) async {
    server.tasks['a'] = taskJson('a', {'title': 'Lab report'});
    server.tasks['b'] = taskJson('b', {'title': 'Essay'});
    server.routes['GET /api/dashboard'] = (_) => planOf(['a', 'b']);
    await start(tester);
    expect(find.text('First today'), findsOneWidget);
    expect(find.bySemanticsLabel('Open task “Lab report”'), findsOneWidget);
    expect(find.descendant(of: find.byType(SkyCard), matching: find.text('Lab report')), findsOneWidget);
    expect(find.descendant(of: find.byType(FocusCard), matching: find.text('Lab report')), findsNothing);
    expect(find.descendant(of: find.byType(FocusCard), matching: find.text('Essay')), findsOneWidget);
    await tap(tester, find.byTooltip('Mark “Lab report” as done'));
    expect(find.text('Next today'), findsOneWidget);
    expect(find.descendant(of: find.byType(SkyCard), matching: find.text('Essay')), findsOneWidget);
    expect(find.descendant(of: find.byType(FocusCard), matching: find.text('Lab report')), findsOneWidget);
    await tap(tester, find.byTooltip('Mark “Essay” as done'));
    expect(find.text('Nothing on your list.'), findsOneWidget);
    await stop(tester);
  });

  testWidgets('a group of tasks closes and opens again without losing its count', (tester) async {
    final now = DateTime.now();
    server.tasks['late'] = taskJson('late', {'title': 'Late', 'dueAt': isoTime(now.subtract(const Duration(days: 2)))});
    server.tasks['done'] = taskJson('done', {
      'title': 'Finished',
      'isCompleted': true,
      'completedAt': isoTime(now.subtract(const Duration(seconds: 1))),
    });
    await start(tester);
    await tap(tester, page('Tasks'));
    expect(find.text('1 of 2 done today'), findsOneWidget);
    final title = find.byKey(const ValueKey('group Overdue'));
    await tap(tester, title);
    expect(find.text('Late'), findsNothing);
    expect(find.text('Finished'), findsOneWidget);
    expect(find.descendant(of: title, matching: find.textContaining('1')), findsOneWidget);
    await tap(tester, title);
    expect(find.text('Late'), findsOneWidget);
    await stop(tester);
  });

  testWidgets('the completion rate adds the categories up', (tester) async {
    server.routes['GET /api/insights/stats'] = (_) => {
      'stats': {
        'totals': {'completed': 4, 'previousCompleted': 5, 'deferred': 0, 'averageLeadHours': null},
        'days': [
          for (var day = 18; day <= 24; day += 1) {'date': '2026-12-$day', 'completed': 0},
        ],
        'categories': [
          {'name': 'Academic', 'completed': 1, 'total': 4, 'rate': 0.25},
          {'name': 'Personal', 'completed': 3, 'total': 4, 'rate': 0.75},
        ],
        'enoughHistory': true,
      },
    };
    await start(tester);
    await tap(tester, page('Insights'));
    expect(find.text('4 of 8 finished or due'), findsOneWidget);
    expect(find.text('50%'), findsOneWidget);
    expect(find.text('1 of 4'), findsOneWidget);
    expect(find.text('1 fewer than the 7 days before'), findsOneWidget);
    await stop(tester);
  });

  testWidgets('new reminders stay under New after the page marks them as read', (tester) async {
    Json reminder(int id, String title, {required bool isRead}) => {
      'id': '00000000-0000-4000-8000-00000000000$id',
      'task': {'id': 't$id', 'title': title, 'dueAt': null, 'isCompleted': false},
      'message': 'Soon',
      'deliveredAt': '2026-12-24T0$id:00:00.000Z',
      'readAt': isRead ? '2026-12-24T09:00:00.000Z' : null,
      'channels': {'inApp': true, 'push': true, 'browser': false},
    };
    var isRead = false;
    server.routes['GET /api/notifications'] = (_) => {
      'notifications': [reminder(2, 'Fresh', isRead: isRead), reminder(1, 'Old', isRead: true)],
      'unreadCount': isRead ? 0 : 1,
      'hasMore': false,
    };
    server.routes['POST /api/notifications/read'] = (body) {
      expect(body['ids'], ['00000000-0000-4000-8000-000000000002']);
      isRead = true;
      return const {};
    };
    await start(tester);
    await tap(tester, find.byTooltip('Reminders, 1 unread'));
    expect(isRead, isTrue);
    await tester.pump(const Duration(minutes: 2));
    await settle(tester);
    double top(String text) => tester.getTopLeft(find.textContaining(text)).dy;
    expect([top('New'), top('Fresh'), top('Earlier'), top('Old')], isSorted);
    await stop(tester);
  });

  testWidgets('keyboard focus shows on the dark navigation', (tester) async {
    await start(tester, size: const Size(1280, 800));
    final item = page('Tasks');
    final icon = tester.element(find.descendant(of: item, matching: find.byType(Icon)));
    for (var i = 0; i < 30 && !Focus.of(icon).hasPrimaryFocus; i += 1) {
      await tester.sendKeyEvent(LogicalKeyboardKey.tab);
      await tester.pump();
    }
    expect(Focus.of(icon).hasPrimaryFocus, isTrue);
    await settle(tester);

    final bar = (tester.widget<DecoratedBox>(find.byKey(const ValueKey('pages'))).decoration as BoxDecoration).color!;
    double shade(Color color) => color.computeLuminance() + 0.05;
    expect(
      Material.of(icon),
      paints..something((method, arguments) {
        if (method != #drawRect && method != #drawRRect) return false;
        final painted = Color.alphaBlend((arguments.last as Paint).color, bar);
        return shade(painted) / shade(bar) > 1.8;
      }),
    );

    await tester.sendKeyEvent(LogicalKeyboardKey.enter);
    await settle(tester);
    expect(find.widgetWithText(ChoiceChip, 'All open'), findsOneWidget);
    await stop(tester);
  });

  testWidgets('counts only tasks when a long list is cut short', (tester) async {
    for (var i = 0; i < 100; i += 1) {
      server.tasks['t$i'] = taskJson('t$i', {'dueAt': isoTime(DateTime.now().subtract(Duration(days: 2, minutes: i)))});
    }
    await start(tester);
    await tap(tester, page('Tasks'));
    expect(find.text('Showing the first 99 of 100 tasks'), findsOneWidget);
    await stop(tester);
  });

  testWidgets('a closed group can be opened again after a long list is cut short', (tester) async {
    for (var i = 0; i < 99; i += 1) {
      server.tasks['t$i'] = taskJson('t$i', {'dueAt': isoTime(DateTime.now().subtract(Duration(days: 2, minutes: i)))});
    }
    server.tasks['done'] = taskJson('done', {
      'title': 'Finished',
      'isCompleted': true,
      'completedAt': isoTime(DateTime.now()),
    });
    await start(tester);
    await tap(tester, page('Tasks'));
    await tap(tester, find.text('Show more'));
    final title = find.byKey(const ValueKey('group Done today'));
    await tap(tester, title);
    expect(find.text('Finished'), findsNothing);
    await tap(tester, find.widgetWithText(ChoiceChip, 'All open'));
    await tap(tester, find.widgetWithText(ChoiceChip, 'Today'));
    await tap(tester, title);
    await tap(tester, find.text('Show more'));
    await tap(tester, find.text('Finished'));
    await stop(tester);
  });

  testWidgets('pages opened offline fill in once the connection is back', (tester) async {
    await start(tester);
    for (final (name, content) in [('You', 'Focus time'), ('Insights', 'Completed per day')]) {
      server.failure = Failure.unreachable;
      await session.store!.sync();
      await tap(tester, page(name));
      expect(find.text(content), findsNothing);
      expect(find.textContaining('Cannot reach the server'), findsWidgets);
      server.failure = Failure.none;
      await session.store!.sync();
      await settle(tester);
      expect(find.text(content), findsOneWidget);
      expect(find.textContaining('Cannot reach the server'), findsNothing);
    }
    await stop(tester);
  });

  testWidgets('says the plan settings were saved even when planning again fails', (tester) async {
    server.routes['PATCH /api/preferences'] = (body) => {
      'preferences': {...defaultPreferences, ...body},
    };
    await start(tester);
    server.routes['POST /api/recommendations/daily'] = (_) => throw const ApiException(429, 'limited', 'Too many');
    await tap(tester, page('You'));
    await tap(tester, find.text('Daily plan and weekly review'));
    await tester.enterText(field('Focus time a day, in hours'), '3');
    await tap(tester, find.widgetWithText(FilledButton, 'Save'));
    expect(find.textContaining('Saved.'), findsOneWidget);
    expect(find.text('Too many'), findsNothing);
    await stop(tester);
  });

  testWidgets('returns to the sign-in screen when the session is ended elsewhere', (tester) async {
    await start(tester);
    await tap(tester, page('You'));
    await tap(tester, find.text('Signed-in devices'));
    server.failure = Failure.signedOut;
    await tester.pump(const Duration(seconds: 9));
    await settle(tester);
    expect(signIn, findsOneWidget);
    expect(find.textContaining('You were signed out'), findsOneWidget);
    await stop(tester);
  });

  void fillWithWorstCase() {
    final long = 'A very long title about the thesis ' * 5;
    final soon = isoTime(DateTime.now().add(const Duration(hours: 3)));
    for (var i = 0; i < 3; i += 1) {
      server.tasks['t$i'] = taskJson('t$i', {
        'title': '$i $long',
        'dueAt': soon,
        'priorityScore': 90 - 35 * i,
        'tags': ['Unbreakablelongtagwithoutspacesinitatallreally', 'exam'],
        'recurrence': {'unit': 'week', 'interval': 12},
        'estimatedMinutes': 95,
        'subtasks': [
          {'id': 's$i', 'title': long, 'isCompleted': false, 'completedAt': null, 'sortOrder': 0},
          {'id': 'r$i', 'title': 'Short', 'isCompleted': true, 'completedAt': soon, 'sortOrder': 1},
        ],
      });
    }
    server.routes['GET /api/dashboard'] = (_) => {
      'recommendation': {
        'generatedAt': soon,
        'notice': null,
        'budgetMinutes': 240,
        'plannedMinutes': 285,
        'overBudget': true,
        'items': [
          for (final t in server.tasks.values) {'task': t, 'rationale': long},
        ],
      },
      'recommendationDue': false,
      'weeklyReview': {'readAt': null, 'summary': long, 'notice': null},
    };
    server.routes['POST /api/ai/parse'] = (_) => {
      'suggestion': {
        'title': long,
        'description': long,
        'dueAt': soon,
        'estimatedMinutes': 95,
        'importance': 5,
        'tags': ['Unbreakablelongtagwithoutspacesinitatallreally'],
        'categoryId': 'c-academic',
        'categoryName': 'Academic',
        'priorityScore': 100,
        'source': 'rules',
      },
    };
    server.routes['GET /api/insights/weekly-review'] = (_) => {
      'review': {
        'id': 'w',
        'periodStart': '2026-12-14T00:00:00.000Z',
        'periodEnd': '2026-12-20T00:00:00.000Z',
        'summary': long,
        'notice': long,
        'suggestions': [long, 'Short'],
        'source': 'openai',
        'readAt': soon,
        'counts': {'completed': 12, 'deferred': 1, 'overdue': 0},
        'completed': [
          for (var i = 0; i < 5; i += 1) {'title': long},
        ],
        'deferred': [
          {'title': long},
        ],
        'overdue': <Json>[],
      },
    };
    server.routes['GET /api/notifications'] = (_) => {
      'notifications': [
        {
          'id': '00000000-0000-4000-8000-000000000000',
          'task': {'id': 't0', 'title': long, 'dueAt': soon, 'isCompleted': false},
          'message': long,
          'deliveredAt': '2026-12-24T08:00:00.000Z',
          'readAt': null,
          'channels': {'inApp': true, 'push': true, 'browser': false},
        },
      ],
      'unreadCount': 12,
      'hasMore': true,
    };
  }

  Future<void> visitEverything(WidgetTester tester, Future<void> Function(String screen) check) async {
    Future<void> back() async {
      final finder = find.byTooltip('Back').evaluate().isEmpty ? find.byTooltip('Close') : find.byTooltip('Back');
      await tester.tap(finder.last);
      await settle(tester);
    }

    await check('Home');
    await tap(tester, find.byTooltip('Reminders, 12 unread'));
    await check('Reminders');
    await back();
    await openAll(tester);
    await check('Tasks');
    await tap(tester, find.byTooltip('Search'));
    await check('Search');
    await tap(tester, find.byTooltip('Close search'));
    await tap(tester, find.byTooltip('Filter and sort'));
    await check('Filters');
    await tap(tester, find.text('Apply'));
    await tap(tester, find.descendant(of: find.byType(TaskTile), matching: find.textContaining('0 A very long')).first);
    await check('Opened task');
    await tap(tester, find.byTooltip('Edit'));
    await check('Task form');
    await back();
    await back();
    await tap(tester, find.byTooltip('Add a task'));
    await check('Add a task');
    await tester.enterText(field('Describe a task'), 'A very long sentence about everything I have to do ' * 6);
    await tap(tester, find.text('Read my task'));
    await check('What BMO understood');
    await tap(tester, find.text('More fields'));
    await check('Every field of a new task');
    await back();
    await back();
    await tap(tester, page('Insights'));
    await check('Insights');
    await tap(tester, page('You'));
    await check('You');
    for (final name in [
      'Reminder rules',
      'Daily plan and weekly review',
      'Categories',
      'Working hours and time zone',
      'Signed-in devices',
      'Your data and account',
    ]) {
      await tap(tester, find.widgetWithText(ListTile, name));
      await check(name);
      await back();
    }
  }

  bool isReadableText(Element element) =>
      element.widget is Text && !_isHidden(element) && !_belongsToDisabledControl(element);

  for (final brightness in Brightness.values) {
    testWidgets('every screen is accessible in ${brightness.name} mode', (tester) async {
      tester.platformDispatcher.platformBrightnessTestValue = brightness;
      final semantics = tester.ensureSemantics();
      fillWithWorstCase();
      await start(tester, size: const Size(390, 3600));
      await visitEverything(tester, (screen) async {
        await expectLater(tester, meetsGuideline(textContrastGuideline), reason: screen);
        await expectLater(
          tester,
          meetsGuideline(CustomMinimumContrastGuideline(finder: find.byElementPredicate(isReadableText))),
          reason: screen,
        );
        await expectLater(tester, meetsGuideline(androidTapTargetGuideline), reason: screen);
        await expectLater(tester, meetsGuideline(labeledTapTargetGuideline), reason: screen);
      });
      semantics.dispose();
      await stop(tester);
    });
  }

  group('with the real fonts', () {
    setUpAll(loadFonts);

    for (final (name, size, text) in [
      ('small phone', const Size(320, 640), 1.0),
      ('phone with text twice as large', const Size(360, 740), 2.0),
      ('desktop window', const Size(1280, 800), 1.0),
    ]) {
      testWidgets('every screen fits a $name', (tester) async {
        fillWithWorstCase();
        await start(tester, size: size, text: text);
        await visitEverything(
          tester,
          (screen) async => expect(tester.takeException()?.toString(), isNull, reason: screen),
        );
        await stop(tester);
      });
    }
  });
}

final isSorted = predicate<List<double>>((list) {
  for (var i = 1; i < list.length; i += 1) {
    if (list[i] <= list[i - 1]) return false;
  }
  return true;
}, 'is in increasing order');

bool _isHidden(Element element) {
  final box = element.renderObject! as RenderBox;
  if (!box.hasSize || box.size.isEmpty) return true;
  final center = box.localToGlobal(box.size.center(Offset.zero));
  final view = View.of(element);
  final hits = HitTestResult();
  WidgetsBinding.instance.hitTestInView(hits, center, view.viewId);
  return !hits.path.any((entry) => entry.target == element.renderObject);
}

bool _belongsToDisabledControl(Element element) {
  var disabled = false;
  element.visitAncestorElements((ancestor) {
    final widget = ancestor.widget;
    disabled = widget is ButtonStyleButton && !widget.enabled;
    return !disabled;
  });
  return disabled;
}
