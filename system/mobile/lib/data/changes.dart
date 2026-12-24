import 'dart:math';

import 'models.dart';

class Edit {
  const Edit(this.type, this.taskId, this.body);
  final String type;
  final String taskId;
  final Json body;

  factory Edit.create(String taskId, Json fields, {List<Json> steps = const [], String? interpret}) =>
      Edit('task.create', taskId, {'fields': fields, 'steps': steps, 'interpret': ?interpret});

  factory Edit.update(String taskId, Json fields, {Map<String, String>? seen, bool fromEvaluation = false}) =>
      Edit('task.update', taskId, {'fields': fields, 'seen': ?seen, if (fromEvaluation) 'fromEvaluation': true});

  factory Edit.evaluate(String taskId, {bool categoryOnly = false}) =>
      Edit('task.evaluate', taskId, {'scope': categoryOnly ? 'category' : 'all'});

  factory Edit.delete(String taskId) => Edit('task.delete', taskId, const {});

  factory Edit.addStep(String taskId, String stepId, String title) =>
      Edit('step.add', taskId, {'stepId': stepId, 'title': title});

  factory Edit.updateStep(String taskId, String stepId, Json fields) =>
      Edit('step.update', taskId, {'stepId': stepId, 'fields': fields});

  factory Edit.deleteStep(String taskId, String stepId) => Edit('step.delete', taskId, {'stepId': stepId});

  factory Edit.orderSteps(String taskId, List<String> ids) => Edit('steps.order', taskId, {'ids': ids});
}

class Change {
  Change(this.json, {required this.order, required this.label});
  final Json json;
  final int order;
  final String label;

  String get id => json['id'] as String;
  String get type => json['type'] as String;
  String get taskId => json['taskId'] as String;
  String get at => json['at'] as String;
  Json get fields => Map<String, dynamic>.from(json['fields'] as Map? ?? const {});
}

const _hourMs = 3600000;

double deadlinePriority(DateTime? dueAt, DateTime now) {
  if (dueAt == null) return 20;
  final hoursLeft = dueAt.difference(now).inMilliseconds / _hourMs;
  if (hoursLeft <= 0) return 100;
  return (max(100 * exp(-hoursLeft / 72), 20) * 100).round() / 100;
}

Task _created(Change change, List<Category> categories) {
  final fields = change.fields;
  final personal = categories.where((c) => c.name == 'Personal').firstOrNull ?? categories.firstOrNull;
  final category = categories.where((c) => c.id == fields['categoryId']).firstOrNull ?? personal;
  final steps = objects(change.json['steps']);
  return Task({
    'id': change.taskId,
    'title': fields['title'],
    'description': fields['description'],
    'dueAt': fields['dueAt'],
    'estimatedMinutes': fields['estimatedMinutes'],
    'importance': fields['importance'] ?? 3,
    'priorityScore': fields['priorityScore'] ?? deadlinePriority(parseTime(fields['dueAt']), parseTime(change.at)!),
    'priorityOverridden': fields['priorityScore'] != null,
    'categoryId': category?.id ?? '',
    'categoryName': category?.name ?? '',
    'categoryOverridden': false,
    'isCompleted': false,
    'completedAt': null,
    'tags': fields['tags'] ?? const <String>[],
    'recurrence': fields['recurrence'],
    'seriesId': null,
    'occurrenceIndex': 0,
    'subtasks': [
      for (final (index, step) in steps.indexed)
        {...step, 'isCompleted': false, 'completedAt': null, 'sortOrder': index},
    ],
    'aiPending': change.json['interpret'] != null,
    'fieldTimes': const <String, String>{},
    'createdAt': change.at,
    'updatedAt': change.at,
  });
}

Task _updated(Task task, Change change, List<Category> categories) {
  final fields = change.fields;
  final patch = <String, dynamic>{'updatedAt': change.at};
  for (final name in ['title', 'description', 'dueAt', 'estimatedMinutes', 'importance', 'tags', 'recurrence']) {
    if (fields.containsKey(name)) patch[name] = fields[name];
  }
  if (fields['categoryId'] case final String id) {
    patch['categoryId'] = id;
    patch['categoryName'] = categories.where((c) => c.id == id).firstOrNull?.name ?? task.categoryName;
  }
  if (fields['isCompleted'] case final bool done when done != task.isCompleted) {
    patch['isCompleted'] = done;
    patch['completedAt'] = done ? change.at : null;
  }
  final score = fields['priorityScore'];
  if (score is num) {
    patch['priorityScore'] = score;
    patch['priorityOverridden'] = true;
  } else if (fields.containsKey('priorityScore') || change.json['fromEvaluation'] == true) {
    patch['priorityOverridden'] = false;
  }
  final next = task.patch(patch);
  final dueMoved = next.dueAt != task.dueAt;
  if (!next.priorityOverridden && (dueMoved || task.priorityOverridden)) {
    return next.patch({'priorityScore': deadlinePriority(next.dueAt, parseTime(change.at)!)});
  }
  return next;
}

List<Json> _changedSteps(Task task, Change change) {
  final steps = [for (final s in task.steps) s.json];
  final stepId = change.json['stepId'];
  switch (change.type) {
    case 'step.add':
      if (steps.any((s) => s['id'] == stepId)) return steps;
      return [
        ...steps,
        {
          'id': stepId,
          'title': change.json['title'],
          'isCompleted': false,
          'completedAt': null,
          'sortOrder': steps.length,
        },
      ];
    case 'step.update':
      return [
        for (final s in steps)
          if (s['id'] != stepId)
            s
          else
            {
              ...s,
              ...change.fields,
              'completedAt': (change.fields['isCompleted'] ?? s['isCompleted']) == true
                  ? (s['completedAt'] ?? change.at)
                  : null,
            },
      ];
    case 'step.delete':
      return [
        for (final s in steps)
          if (s['id'] != stepId) s,
      ];
    case 'steps.order':
      final ids = List<String>.from(change.json['ids'] as List);
      int rank(Json s) {
        final index = ids.indexOf(s['id'] as String);
        return index >= 0 ? index : ids.length + (s['sortOrder'] as int);
      }
      final ordered = [...steps]..sort((a, b) => rank(a).compareTo(rank(b)));
      return [
        for (final (index, s) in ordered.indexed) {...s, 'sortOrder': index},
      ];
    default:
      return steps;
  }
}

void applyChange(Map<String, Task> tasks, Change change, List<Category> categories) {
  final task = tasks[change.taskId];
  if (change.type == 'task.create') {
    if (task == null) tasks[change.taskId] = _created(change, categories);
    return;
  }
  if (task == null) return;
  switch (change.type) {
    case 'task.delete':
      tasks.remove(change.taskId);
    case 'task.update':
      tasks[task.id] = _updated(task, change, categories);
    case 'task.evaluate':
      tasks[task.id] = task.patch({'aiPending': true});
    default:
      tasks[task.id] = task.patch({'subtasks': _changedSteps(task, change)});
  }
}

Map<String, Task> project(Map<String, Task> server, List<Change> queue, List<Category> categories) {
  final names = {for (final c in categories) c.id: c.name};
  final tasks = <String, Task>{
    for (final task in server.values)
      task.id: switch (names[task.categoryId]) {
        final String name when name != task.categoryName => task.patch({'categoryName': name}),
        _ => task,
      },
  };
  for (final change in queue) {
    applyChange(tasks, change, categories);
  }
  return tasks;
}
