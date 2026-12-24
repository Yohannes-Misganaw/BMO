import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart' hide Step;

import '../data/api.dart';
import '../data/changes.dart';
import '../data/draft.dart';
import '../data/models.dart';
import '../data/store.dart';
import '../data/views.dart';
import '../format.dart';
import 'app.dart';
import 'kit.dart';
import 'task_form.dart';

const _recheckFields = {'title', 'description', 'dueAt'};

class PriorityBadge extends StatelessWidget {
  const PriorityBadge(this.score, {super.key});
  final double score;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final level = PriorityLevel.of(score);
    final (background, foreground) = switch (level) {
      PriorityLevel.high => (scheme.errorContainer, scheme.onErrorContainer),
      PriorityLevel.medium => (scheme.tertiaryContainer, scheme.onTertiaryContainer),
      PriorityLevel.low => (scheme.surfaceContainerHighest, scheme.onSurface),
    };
    return Semantics(
      label: '${level.label} priority',
      excludeSemantics: true,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
        decoration: BoxDecoration(color: background, borderRadius: BorderRadius.circular(99)),
        child: Text(level.label, style: TextStyle(color: foreground, fontSize: 12)),
      ),
    );
  }
}

class TaskTile extends StatefulWidget {
  const TaskTile({super.key, required this.task, required this.now, required this.onToggle, required this.onDelete});
  final Task task;
  final DateTime now;
  final void Function(Task task) onToggle;
  final void Function(Task task) onDelete;

  @override
  State<TaskTile> createState() => _TaskTileState();
}

class _TaskTileState extends State<TaskTile> {
  bool _expanded = false;
  String? _recheck;

  Future<void> _edit() async {
    final store = StoreScope.of(context);
    final task = widget.task;
    final before = TaskDraft.of(task);
    final after = await openTaskForm(context, title: 'Edit task', initial: before, isNew: false);
    if (after == null) return;
    final fields = before.changesTo(after);
    if (fields.isEmpty) return;
    store.edit([Edit.update(task.id, fields, seen: task.fieldTimes)]);
    if (mounted && !task.isCompleted && fields.keys.any(_recheckFields.contains)) {
      setState(() => _recheck = 'The task changed. Should TaPS check its category and priority again?');
    }
  }

  Future<void> _duplicate() async {
    final store = StoreScope.of(context);
    final copy = await openTaskForm(context, title: 'Copy of this task', initial: TaskDraft.of(widget.task));
    if (copy == null) return;
    store.edit(copy.toNewTask());
    if (mounted) say(context, 'Added “${copy.title}”');
  }

  @override
  Widget build(BuildContext context) {
    final task = widget.task;
    final scheme = Theme.of(context).colorScheme;
    final small = Theme.of(context).textTheme.bodySmall!;
    final overdue = !task.isCompleted && task.dueAt != null && task.dueAt!.isBefore(widget.now);
    final done = task.steps.where((s) => s.isCompleted).length;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Checkbox(
              value: task.isCompleted,
              semanticLabel: 'Mark “${task.title}” as ${task.isCompleted ? 'not done' : 'done'}',
              onChanged: (_) => widget.onToggle(task),
            ),
            Expanded(
              child: Semantics(
                expanded: _expanded,
                button: true,
                child: InkWell(
                  onTap: () => setState(() => _expanded = !_expanded),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          task.title,
                          style: TextStyle(
                            fontWeight: FontWeight.w500,
                            color: task.isCompleted ? scheme.onSurfaceVariant : null,
                            decoration: task.isCompleted ? TextDecoration.lineThrough : null,
                          ),
                        ),
                        const SizedBox(height: 4),
                        Wrap(
                          spacing: 10,
                          runSpacing: 2,
                          children: [
                            if (task.dueAt case final due?)
                              Text(
                                '${overdue ? 'Overdue · ' : ''}${formatDateTime(due)}',
                                style: overdue ? small.copyWith(color: scheme.error) : small,
                              ),
                            if (recurrenceLabel(task.recurrence) case final repeat?) Text('↻ $repeat', style: small),
                            if (formatMinutes(task.estimatedMinutes) case final estimate?) Text(estimate, style: small),
                            Text(task.categoryName, style: small),
                            for (final tag in task.tags) Text('#$tag', style: small.copyWith(color: scheme.primary)),
                            if (task.steps.isNotEmpty) Text('$done/${task.steps.length} steps', style: small),
                            if (task.aiPending)
                              Text('AI details to follow', style: small.copyWith(color: scheme.primary)),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
            if (!task.isCompleted)
              Padding(padding: const EdgeInsets.only(top: 12, left: 8), child: PriorityBadge(task.priorityScore)),
            IconButton(
              tooltip: 'Delete “${task.title}”',
              onPressed: () => widget.onDelete(task),
              icon: const Icon(Icons.close, size: 20),
            ),
          ],
        ),
        if (_recheck case final reason? when !task.isCompleted)
          Padding(
            padding: const EdgeInsets.fromLTRB(48, 0, 12, 12),
            child: Recheck(
              task: task,
              reason: reason,
              onDone: (message) {
                setState(() => _recheck = null);
                if (message != null) say(context, message);
              },
            ),
          ),
        if (_expanded)
          Padding(
            padding: const EdgeInsets.fromLTRB(48, 0, 12, 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                if (task.description case final text? when text.isNotEmpty) Text(text),
                Wrap(
                  children: [
                    TextButton(onPressed: _edit, child: const Text('Edit')),
                    TextButton(onPressed: _duplicate, child: const Text('Duplicate')),
                    if (!task.isCompleted)
                      TextButton(
                        onPressed: () =>
                            setState(() => _recheck = 'Let TaPS suggest a category and importance for this task?'),
                        child: const Text('Ask AI again'),
                      ),
                  ],
                ),
                if (!task.isCompleted && task.dueAt != null)
                  TaskReminders(
                    key: ValueKey(
                      '${task.dueAt}|${task.categoryId}|${task.importance}|${task.estimatedMinutes}|${task.priorityScore}',
                    ),
                    task: task,
                  ),
                TaskSteps(task: task),
              ],
            ),
          ),
      ],
    );
  }
}

class TaskReminders extends StatefulWidget {
  const TaskReminders({super.key, required this.task});
  final Task task;

  @override
  State<TaskReminders> createState() => _TaskRemindersState();
}

class _TaskRemindersState extends State<TaskReminders> {
  Future<List<PlannedReminder>>? _reminders;
  Timer? _refresh;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_reminders != null) return;
    final api = StoreScope.of(context).api;
    _reminders = _fetch(api);
    _refresh = Timer.periodic(const Duration(minutes: 1), (_) async {
      try {
        final next = Future.value(await _fetch(api));
        if (mounted) setState(() => _reminders = next);
      } on ApiException catch (error) {
        debugPrint('The reminders of a task were not refreshed: $error');
      }
    });
  }

  Future<List<PlannedReminder>> _fetch(ApiClient api) async {
    final body = await api.get('/api/reminders?taskId=${widget.task.id}');
    return [for (final r in objects(body['reminders'])) PlannedReminder(r)];
  }

  @override
  void dispose() {
    _refresh?.cancel();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return FutureBuilder(
      future: _reminders,
      builder: (context, snapshot) {
        final overdue = widget.task.dueAt!.isBefore(DateTime.now());
        final text = switch (snapshot) {
          AsyncSnapshot(hasError: true) => 'Reminders cannot be shown right now.',
          AsyncSnapshot(data: final list?) when list.isNotEmpty =>
            'Reminders: ${list.map((r) => '${formatDateTime(r.scheduledAt)}${r.isSnoozed ? ' (snoozed)' : ''}').join(' · ')}',
          AsyncSnapshot(hasData: true) =>
            overdue
                ? 'The deadline has passed, so no more reminders are planned.'
                : 'No reminders scheduled yet. They are planned within two weeks of the deadline.',
          _ => '',
        };
        return Text(text, style: Theme.of(context).textTheme.bodySmall);
      },
    );
  }
}

class TaskSteps extends StatefulWidget {
  const TaskSteps({super.key, required this.task});
  final Task task;

  @override
  State<TaskSteps> createState() => _TaskStepsState();
}

class _TaskStepsState extends State<TaskSteps> {
  static const _max = 100;
  final _new = TextEditingController();

  @override
  void dispose() {
    _new.dispose();
    super.dispose();
  }

  void _add() {
    final title = _new.text.trim();
    if (title.isEmpty) return;
    StoreScope.of(context).edit([Edit.addStep(widget.task.id, newId(), title)]);
    _new.clear();
  }

  void _moveUp(int index) {
    final ids = [for (final s in widget.task.steps) s.id];
    ids.insert(index - 1, ids.removeAt(index));
    StoreScope.of(context).edit([Edit.orderSteps(widget.task.id, ids)]);
  }

  Future<void> _rename(Step step) async {
    final store = StoreScope.of(context);
    final title = await showDialog<String>(
      context: context,
      builder: (_) => TextPrompt(title: 'Rename step', initial: step.title, maxLength: 200),
    );
    if (title == null || title == step.title) return;
    store.edit([
      Edit.updateStep(widget.task.id, step.id, {'title': title}),
    ]);
  }

  @override
  Widget build(BuildContext context) {
    final store = StoreScope.of(context);
    final (task, steps) = (widget.task, widget.task.steps);
    return Column(
      children: [
        for (final (index, step) in steps.indexed)
          Row(
            children: [
              Checkbox(
                value: step.isCompleted,
                semanticLabel: 'Step “${step.title}” done',
                onChanged: (value) => store.edit([
                  Edit.updateStep(task.id, step.id, {'isCompleted': value}),
                ]),
              ),
              Expanded(
                child: Text(
                  step.title,
                  style: step.isCompleted ? const TextStyle(decoration: TextDecoration.lineThrough) : null,
                ),
              ),
              if (index > 0)
                IconButton(
                  tooltip: 'Move “${step.title}” up',
                  onPressed: () => _moveUp(index),
                  icon: const Icon(Icons.arrow_upward, size: 18),
                ),
              IconButton(
                tooltip: 'Rename “${step.title}”',
                onPressed: () => _rename(step),
                icon: const Icon(Icons.edit_outlined, size: 18),
              ),
              IconButton(
                tooltip: 'Delete step “${step.title}”',
                onPressed: () => store.edit([Edit.deleteStep(task.id, step.id)]),
                icon: const Icon(Icons.close, size: 18),
              ),
            ],
          ),
        if (steps.length >= _max)
          const Text('A task can have at most $_max steps.')
        else
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: TextField(
              controller: _new,
              maxLength: 200,
              onSubmitted: (_) => _add(),
              decoration: InputDecoration(
                labelText: 'Add a step',
                counterText: '',
                suffixIcon: IconButton(tooltip: 'Add step', onPressed: _add, icon: const Icon(Icons.add)),
              ),
            ),
          ),
      ],
    );
  }
}

class TextPrompt extends StatefulWidget {
  const TextPrompt({super.key, required this.title, required this.initial, required this.maxLength});
  final String title;
  final String initial;
  final int maxLength;

  @override
  State<TextPrompt> createState() => _TextPromptState();
}

class _TextPromptState extends State<TextPrompt> {
  late final _text = TextEditingController(text: widget.initial);

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  void _done() {
    final text = _text.text.trim();
    if (text.isNotEmpty) Navigator.pop(context, text);
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.title),
    content: TextField(
      controller: _text,
      autofocus: true,
      maxLength: widget.maxLength,
      onSubmitted: (_) => _done(),
      decoration: const InputDecoration(labelText: 'Name'),
    ),
    actions: [
      TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
      FilledButton(onPressed: _done, child: const Text('Save')),
    ],
  );
}

class Recheck extends StatefulWidget {
  const Recheck({super.key, required this.task, required this.reason, required this.onDone});
  final Task task;
  final String reason;
  final void Function(String? message) onDone;

  @override
  State<Recheck> createState() => _RecheckState();
}

class _RecheckState extends State<Recheck> {
  bool _busy = false;
  ({Json proposal, String about})? _answer;
  Status? _status;

  Json get _question => {
    'title': widget.task.title,
    'description': widget.task.description,
    'dueAt': widget.task.dueAt == null ? null : isoTime(widget.task.dueAt!),
    'estimatedMinutes': widget.task.estimatedMinutes,
  };

  void _later() {
    StoreScope.of(context).edit([Edit.evaluate(widget.task.id)]);
    widget.onDone('TaPS will update the category and importance once the AI service can be reached.');
  }

  Future<void> _ask() async {
    final (store, task, question) = (StoreScope.of(context), widget.task, _question);
    setState(() {
      _busy = true;
      _status = null;
    });
    try {
      final body = await store.api.post('/api/ai/evaluate', question);
      if (!mounted) return;
      final proposal = Map<String, dynamic>.from(body['proposal'] as Map);
      if (proposal['categoryId'] == task.categoryId &&
          proposal['importance'] == task.importance &&
          !task.priorityOverridden) {
        widget.onDone('Category and importance still fit.');
        return;
      }
      setState(() => _answer = (proposal: proposal, about: jsonEncode(question)));
    } on ApiException catch (error) {
      if (!mounted) return;
      if (error.isUnreachable || error.status == 503) {
        _later();
        return;
      }
      setState(() => _status = failure(error));
    }
    if (mounted) setState(() => _busy = false);
  }

  void _accept(Json proposal) {
    StoreScope.of(context).edit([
      Edit.update(widget.task.id, {
        'categoryId': proposal['categoryId'],
        'importance': proposal['importance'],
      }, fromEvaluation: true),
    ]);
    widget.onDone('Updated.');
  }

  @override
  Widget build(BuildContext context) {
    final (online, task) = (StoreScope.of(context).online, widget.task);
    final proposal = _answer?.about == jsonEncode(_question) ? _answer!.proposal : null;
    String importance(int value) => '${importanceLabels[value - 1].toLowerCase()} importance';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Callout(
          text: proposal == null
              ? widget.reason
              : 'Suggested: ${proposal['categoryName']}, ${importance(proposal['importance'] as int)}. '
                    'Now: ${task.categoryName}, ${importance(task.importance)}'
                    '${task.priorityOverridden ? ', priority set by you' : ''}.',
          actions: [
            if (proposal != null)
              FilledButton(onPressed: () => _accept(proposal), child: const Text('Use suggestion'))
            else
              FilledButton(
                onPressed: _busy ? null : (online ? _ask : _later),
                child: Text(
                  _busy
                      ? 'Checking…'
                      : online
                      ? 'Check again'
                      : 'Check when back online',
                ),
              ),
            OutlinedButton(onPressed: _busy ? null : () => widget.onDone(null), child: const Text('Keep as is')),
          ],
        ),
        StatusLine(_status),
      ],
    );
  }
}
