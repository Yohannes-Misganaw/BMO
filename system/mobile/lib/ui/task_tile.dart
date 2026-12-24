import 'package:flutter/material.dart';

import '../data/models.dart';
import '../data/views.dart';
import '../format.dart';
import 'kit.dart';
import 'task_actions.dart';
import 'task_screen.dart';
import 'theme.dart';

class PriorityBadge extends StatelessWidget {
  const PriorityBadge(this.score, {super.key});
  final double score;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final level = PriorityLevel.of(score);
    final (background, color) = switch (level) {
      PriorityLevel.high => (p.badSoft, p.bad),
      PriorityLevel.medium => (p.warnSoft, p.warn),
      PriorityLevel.low => (p.fill, p.ink2),
    };
    return Semantics(
      label: '${level.label} priority',
      excludeSemantics: true,
      child: Tag(level.label, color: color, background: background),
    );
  }
}

class TaskCheck extends StatelessWidget {
  const TaskCheck(this.task, {super.key});
  final Task task;

  @override
  Widget build(BuildContext context) => Transform.scale(
    scale: 1.25,
    child: Checkbox(
      value: task.isCompleted,
      semanticLabel: 'Mark “${task.title}” as ${task.isCompleted ? 'not done' : 'done'}',
      onChanged: (_) => toggleTask(context, task),
    ),
  );
}

class TaskTile extends StatelessWidget {
  const TaskTile({super.key, required this.task, required this.now, this.showsTimeOnly = false});
  final Task task;
  final DateTime now;
  final bool showsTimeOnly;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final isLate = task.isLate(now);
    final steps = task.steps.where((s) => s.isCompleted).length;
    final mono = monoStyle(13, color: p.ink2);
    final when = task.isCompleted ? task.completedAt : task.dueAt;
    final details = [
      if (when != null)
        Text(
          showsTimeOnly ? formatTime(when) : formatShortDue(when, now),
          semanticsLabel:
              '${task.isCompleted
                  ? 'Finished'
                  : isLate
                  ? 'Overdue since'
                  : 'Due'} ${formatDateTime(when)}',
          style: isLate ? monoStyle(13, color: p.bad, weight: FontWeight.w500) : mono,
        ),
      if (formatMinutes(task.estimatedMinutes) case final length?) Text(length, style: mono),
      if (task.steps.isNotEmpty)
        Text(
          '$steps/${task.steps.length}',
          semanticsLabel: '$steps of ${plural(task.steps.length, 'step')} done',
          style: mono,
        ),
      if (recurrenceLabel(task.recurrence) case final repeat?)
        Icon(Icons.repeat_rounded, size: 15, color: p.ink2, semanticLabel: 'Repeats: $repeat'),
      if (task.aiPending)
        Text('AI details to follow', style: Theme.of(context).textTheme.labelMedium!.copyWith(color: p.good)),
    ];
    return Material(
      color: p.surface,
      borderRadius: BorderRadius.circular(20),
      clipBehavior: Clip.antiAlias,
      child: Row(
        children: [
          const SizedBox(width: 2),
          TaskCheck(task),
          Expanded(
            child: MergeSemantics(
              child: Semantics(
                button: true,
                child: InkWell(
                  onTap: () => openTask(context, task.id),
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(2, 13, 14, 13),
                    child: Row(
                      children: [
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(task.title, style: titleStyle(context, isDone: task.isCompleted)),
                              if (details.isNotEmpty)
                                Padding(
                                  padding: const EdgeInsets.only(top: 4),
                                  child: Wrap(
                                    spacing: 12,
                                    runSpacing: 2,
                                    crossAxisAlignment: WrapCrossAlignment.center,
                                    children: details,
                                  ),
                                ),
                            ],
                          ),
                        ),
                        if (!task.isCompleted)
                          Padding(padding: const EdgeInsets.only(left: 10), child: PriorityBadge(task.priorityScore)),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}
