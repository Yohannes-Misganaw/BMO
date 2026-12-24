import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:taps/data/changes.dart';
import 'package:taps/data/draft.dart';
import 'package:taps/data/models.dart';

import 'fake_server.dart';

void main() {
  const at = '2026-12-24T09:00:00.000Z';
  final known = [for (final c in categories) Category(c)];
  var order = 0;
  Change change(Edit edit) => Change(
    {...edit.body, 'type': edit.type, 'taskId': edit.taskId, 'id': 'op${order += 1}', 'at': at},
    order: order,
    label: '',
  );

  test('applies a queue in order without touching the copy from the server', () {
    final original = makeTask('t', {'priorityOverridden': true, 'priorityScore': 90});
    final before = jsonEncode(original.json);
    final result = project(
      {'t': original},
      [
        for (final edit in [
          Edit.update('t', {'title': 'New', 'categoryId': 'c-academic', 'isCompleted': true}),
          Edit.addStep('t', 's1', 'One'),
          Edit.addStep('t', 's2', 'Two'),
          Edit.orderSteps('t', ['s2', 's1']),
          Edit.updateStep('t', 's1', {'isCompleted': true}),
          Edit.update('t', {'priorityScore': null}),
          Edit.create('n', {'title': 'Made here'}, interpret: 'Made here'),
          Edit.delete('missing'),
        ])
          change(edit),
      ],
      known,
    );
    final task = result['t']!;
    expect(
      (task.title, task.categoryName, task.priorityOverridden, task.priorityScore),
      ('New', 'Academic', false, 20),
    );
    expect(isoTime(task.completedAt!), at);
    expect([for (final s in task.steps) (s.title, s.isCompleted)], [('Two', false), ('One', true)]);
    final made = result['n']!;
    expect((made.categoryName, made.aiPending, made.priorityScore), ('Personal', true, 20));
    expect(jsonEncode(original.json), before);
  });

  test('shows the new name of a category everywhere', () {
    final renamed = [
      Category({...categories[1], 'name': 'Home'}),
    ];
    expect(project({'t': makeTask('t')}, const [], renamed)['t']!.categoryName, 'Home');
  });

  test('raises the priority as the deadline gets closer', () {
    final now = DateTime.parse(at);
    double after(int hours) => deadlinePriority(now.add(Duration(hours: hours)), now);
    expect([deadlinePriority(null, now), after(-1), after(72), after(1000)], [20, 100, 36.79, 20]);
  });

  group('drafts', () {
    final draft = TaskDraft.of(
      makeTask('t', {
        'tags': ['b', 'a, b'],
        'dueAt': at,
        'recurrence': {'unit': 'week', 'interval': 2},
      }),
    );

    test('send only the fields that changed', () {
      expect(draft.changesTo(draft), isEmpty);
      TaskDraft edited({List<String>? tags, Recurrence? recurrence}) => TaskDraft(
        title: draft.title,
        dueAt: draft.dueAt,
        importance: draft.importance,
        categoryId: draft.categoryId,
        tags: tags ?? draft.tags,
        recurrence: recurrence,
      );
      expect(edited(tags: ['a, b', 'b'], recurrence: const Recurrence('week', 2)).changesTo(draft), isEmpty);
      expect(draft.changesTo(edited(recurrence: const Recurrence('week', 2), tags: ['b'])), {
        'tags': ['b'],
      });
      expect(draft.changesTo(edited()), {'recurrence': null});
    });

    test('ask for a category only when none was chosen', () {
      final automatic = const TaskDraft(title: 'Read', steps: ['One']).toNewTask();
      expect([for (final e in automatic) e.type], ['task.create', 'task.evaluate']);
      expect(automatic.first.body['fields'], isNot(contains('categoryId')));
      expect(automatic.first.body['fields'], isNot(contains('priorityScore')));
      expect((automatic.first.body['steps'] as List).single, containsPair('title', 'One'));
      final chosen = const TaskDraft(title: 'Read', categoryId: 'c-academic', priorityScore: 90).toNewTask();
      expect(
        chosen.single.body['fields'],
        allOf(containsPair('categoryId', 'c-academic'), containsPair('priorityScore', 90)),
      );
    });

    test('read tags with or without a hash sign', () {
      expect(splitTags(' #exam, reading ,, #'), ['exam', 'reading']);
    });
  });
}
