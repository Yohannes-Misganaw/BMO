import '../format.dart';
import 'changes.dart';
import 'database.dart';
import 'models.dart';
import 'views.dart';

const _fieldNames = {
  'title': 'title',
  'description': 'description',
  'dueAt': 'due date',
  'estimatedMinutes': 'estimate',
  'importance': 'importance',
  'categoryId': 'category',
  'tags': 'tags',
  'recurrence': 'repetition',
  'priorityScore': 'priority',
  'isCompleted': 'status',
  'step': 'step',
};

String _shorten(String text) {
  final characters = text.runes.toList();
  return characters.length > 60 ? '${String.fromCharCodes(characters.take(59))}…' : text;
}

String _quote(Object? text) => '“${_shorten('$text')}”';

String _describe(String field, Object? value, List<Category> categories) {
  switch (field) {
    case 'dueAt':
      final at = parseTime(value);
      return at == null ? 'no due date' : formatDateTime(at);
    case 'estimatedMinutes':
      return formatMinutes(value as int?) ?? 'no estimate';
    case 'importance':
      return importanceLabels[(value as int) - 1];
    case 'categoryId':
      return categories.where((c) => c.id == value).firstOrNull?.name ?? 'a deleted category';
    case 'tags':
      final tags = value as List;
      return tags.isEmpty ? 'no tags' : tags.map((t) => '#$t').join(' ');
    case 'recurrence':
      return recurrenceLabel(Recurrence.from(value)) ?? 'no repetition';
    case 'priorityScore':
      return value == null ? 'automatic' : PriorityLevel.of((value as num).toDouble()).label;
    case 'isCompleted':
      return value == true ? 'done' : 'not done';
    case 'step':
      final step = value as Map;
      return '${_quote(step['title'])} (${step['isCompleted'] == true ? 'done' : 'not done'})';
    default:
      return value == null || value == '' ? 'nothing' : _quote(value);
  }
}

List<Notice> noticesFor(Change change, Json result, List<Category> categories, String at) {
  final name = _quote(result['title'] ?? change.label);
  final message = result['message'];
  Notice note(String key, String text) => Notice(id: '${change.id}:$key', at: at, text: text);
  switch (result['status']) {
    case 'rejected':
      return [note('rejected', 'A change to $name was not saved. $message.')];
    case 'kept':
      return [
        note('kept', '$name was not deleted, because it was edited on another device after you deleted it here.'),
      ];
    case 'gone':
      return [
        note(
          'gone',
          message == null
              ? '$name was deleted on another device, so your change to it was not saved.'
              : 'Your change to a step of $name was not saved. $message.',
        ),
      ];
  }
  return [
    for (final o in objects(result['overwritten']))
      switch (o['field'] as String) {
        'stepOrder' => note(
          'stepOrder',
          'The steps of $name were put in another order on another device later, so that order was kept.',
        ),
        final field => note(field, _replaced(name, field, o, categories)),
      },
  ];
}

String _replaced(String name, String field, Json o, List<Category> categories) {
  final label = _fieldNames[field] ?? field;
  final kept = _describe(field, o['kept'], categories);
  final lost = _describe(field, o['lost'], categories);
  return o['winner'] == 'other-device'
      ? '$name: the $label is now $kept, set on another device. Your $lost was replaced.'
      : '$name: your $label $kept replaced $lost, which was set on another device earlier.';
}
