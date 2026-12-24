import 'dart:convert';

import 'changes.dart';
import 'models.dart';
import 'store.dart';

const autoCategory = 'auto';

class TaskDraft {
  const TaskDraft({
    this.title = '',
    this.description,
    this.dueAt,
    this.estimatedMinutes,
    this.importance = 3,
    this.categoryId = autoCategory,
    this.tags = const [],
    this.recurrence,
    this.priorityScore,
    this.steps = const [],
  });

  TaskDraft.of(Task task)
    : this(
        title: task.title,
        description: task.description,
        dueAt: task.dueAt,
        estimatedMinutes: task.estimatedMinutes,
        importance: task.importance,
        categoryId: task.categoryId,
        tags: task.tags,
        recurrence: task.recurrence,
        priorityScore: task.priorityOverridden ? task.priorityScore : null,
        steps: [for (final s in task.steps) s.title],
      );

  TaskDraft.suggested(Json s)
    : this(
        title: s['title'] as String,
        description: s['description'] as String?,
        dueAt: parseTime(s['dueAt']),
        estimatedMinutes: s['estimatedMinutes'] as int?,
        importance: s['importance'] as int,
        categoryId: s['categoryId'] as String,
        tags: List<String>.from(s['tags'] as List),
      );

  final String title;
  final String? description;
  final DateTime? dueAt;
  final int? estimatedMinutes;
  final int importance;
  final String categoryId;
  final List<String> tags;
  final Recurrence? recurrence;
  final double? priorityScore;
  final List<String> steps;

  Json get fields => {
    'title': title,
    'description': description,
    'dueAt': dueAt == null ? null : isoTime(dueAt!),
    'estimatedMinutes': estimatedMinutes,
    'importance': importance,
    'categoryId': categoryId,
    'tags': tags,
    'recurrence': recurrence?.toJson(),
    'priorityScore': priorityScore,
  };

  List<Edit> toNewTask() {
    final taskId = newId();
    final automatic = categoryId == autoCategory;
    final create = Edit.create(
      taskId,
      {
        for (final MapEntry(:key, :value) in fields.entries)
          if (!(key == 'categoryId' && automatic) && !(key == 'priorityScore' && value == null)) key: value,
      },
      steps: [
        for (final title in steps) {'id': newId(), 'title': title},
      ],
    );
    return automatic ? [create, Edit.evaluate(taskId, categoryOnly: true)] : [create];
  }

  Json changesTo(TaskDraft after) {
    final before = fields;
    return {
      for (final MapEntry(:key, :value) in after.fields.entries)
        if (_comparable(before[key]) != _comparable(value)) key: value,
    };
  }
}

String _comparable(Object? value) => jsonEncode(value is List<String> ? ([...value]..sort()) : value);

List<String> splitTags(String text) => [
  for (final part in text.split(','))
    if (part.trim().replaceFirst(RegExp('^#'), '') case final tag when tag.isNotEmpty) tag,
];
