import 'package:flutter/material.dart';

import '../data/changes.dart';
import '../data/models.dart';
import '../format.dart';
import 'app.dart';
import 'kit.dart';

void toggleTask(BuildContext context, Task task) {
  final done = !task.isCompleted;
  StoreScope.of(context).edit([
    Edit.update(task.id, {'isCompleted': done}),
  ]);
  if (!done) return;
  say(
    context,
    task.recurrence == null ? 'Done: “${task.title}”' : 'Done. “${task.title}” will come back on its next date.',
  );
}

Future<bool> deleteTask(BuildContext context, Task task) async {
  final store = StoreScope.of(context);
  final agreed = await confirm(
    context,
    title: 'Delete this task?',
    text: '“${task.title}”${task.dueAt == null ? '' : ', due ${formatDateTime(task.dueAt!)}'}, will be removed.',
    action: 'Delete',
  );
  if (agreed) store.edit([Edit.delete(task.id)]);
  return agreed;
}
