import 'dart:async';
import 'dart:convert';

import 'package:flutter/material.dart' hide Step;

import '../data/api.dart';
import '../data/changes.dart';
import '../data/draft.dart';
import '../data/models.dart';
import '../data/reasons.dart';
import '../data/store.dart';
import '../format.dart';
import 'app.dart';
import 'glow.dart';
import 'kit.dart';
import 'task_actions.dart';
import 'task_form.dart';
import 'task_tile.dart';
import 'theme.dart';

const _recheckFields = {'title', 'description', 'dueAt'};

Future<void> openTask(BuildContext context, String id) => openPage(context, TaskScreen(id: id));

class TaskScreen extends StatefulWidget {
  const TaskScreen({super.key, required this.id});
  final String id;

  @override
  State<TaskScreen> createState() => _TaskScreenState();
}

class _TaskScreenState extends State<TaskScreen> {
  String? _recheck;
  DateTime _now = DateTime.now();
  late final Timer _clock;

  @override
  void initState() {
    super.initState();
    _clock = Timer.periodic(const Duration(minutes: 1), (_) => setState(() => _now = DateTime.now()));
  }

  @override
  void dispose() {
    _clock.cancel();
    super.dispose();
  }

  Future<void> _edit(Task task) async {
    final store = StoreScope.of(context);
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

  Future<void> _duplicate(Task task) async {
    final store = StoreScope.of(context);
    final copy = await openTaskForm(context, title: 'Copy of this task', initial: TaskDraft.of(task));
    if (copy == null) return;
    store.edit(copy.toNewTask());
    if (mounted) say(context, 'Added “${copy.title}”');
  }

  Future<void> _delete(Task task) async {
    final navigator = Navigator.of(context);
    if (await deleteTask(context, task)) navigator.pop();
  }

  void _finish(Task task) {
    toggleTask(context, task);
    if (!task.isCompleted) Navigator.pop(context);
  }

  @override
  Widget build(BuildContext context) {
    final task = StoreScope.of(context).tasks[widget.id];
    if (task == null) {
      return const SubPage(
        child: PageBody(children: [Text('This task is no longer here. It may have been deleted on another device.')]),
      );
    }
    final p = Palette.of(context);
    final description = task.description ?? '';
    return SubPage(
      actions: [
        RoundButton(tooltip: 'Duplicate', icon: Icons.copy_rounded, onPressed: () => _duplicate(task)),
        RoundButton(tooltip: 'Edit', icon: Icons.edit_outlined, onPressed: () => _edit(task)),
        RoundButton(
          tooltip: 'Delete',
          icon: Icons.delete_outline_rounded,
          color: p.bad,
          onPressed: () => _delete(task),
        ),
      ],
      bottom: SizedBox(
        width: double.infinity,
        child: FilledButton(
          onPressed: () => _finish(task),
          child: Text(task.isCompleted ? 'Mark as not done' : 'Mark as done'),
        ),
      ),
      child: PageBody(
        children: [
          Semantics(
            header: true,
            child: Text(
              task.title,
              style: Theme.of(context).textTheme.headlineMedium!
                  .copyWith(decoration: task.isCompleted ? TextDecoration.lineThrough : null),
            ),
          ),
          _Facts(task: task, now: _now),
          if (_recheck case final reason? when !task.isCompleted)
            Recheck(
              task: task,
              reason: reason,
              onDone: (message) {
                setState(() => _recheck = null);
                if (message != null) say(context, message);
              },
            ),
          if (!task.isCompleted)
            _PriorityCard(
              task: task,
              now: _now,
              onRecheck: _recheck != null
                  ? null
                  : () => setState(() => _recheck = 'Let TaPS suggest a category and importance for this task?'),
            ),
          if (description.isNotEmpty) Panel(title: 'Notes', child: SelectableText(description)),
          TaskSteps(task: task),
          if (!task.isCompleted && task.dueAt != null)
            TaskReminders(
              key: ValueKey(
                '${task.dueAt}|${task.categoryId}|${task.importance}|${task.estimatedMinutes}|${task.priorityScore}',
              ),
              task: task,
            ),
        ],
      ),
    );
  }
}

class _Facts extends StatelessWidget {
  const _Facts({required this.task, required this.now});
  final Task task;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final text = Theme.of(context).textTheme.bodyMedium!.copyWith(color: p.ink2);
    final mono = monoStyle(14, color: p.ink2);
    final isLate = task.isLate(now);
    return Wrap(
      spacing: 12,
      runSpacing: 6,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: [
        if (!task.isCompleted) PriorityBadge(task.priorityScore),
        if (task.isCompleted && task.completedAt != null)
          Text('Finished ${formatShortDue(task.completedAt!, now)}', style: text)
        else if (task.dueAt case final due?)
          Text(
            '${isLate ? 'Overdue · ' : ''}${formatShortDue(due, now)}',
            semanticsLabel: '${isLate ? 'Overdue since' : 'Due'} ${formatDateTime(due)}',
            style: isLate ? monoStyle(14, color: p.bad, weight: FontWeight.w500) : mono,
          ),
        Text(task.categoryName, style: text),
        if (formatMinutes(task.estimatedMinutes) case final length?) Text(length, style: mono),
        if (recurrenceLabel(task.recurrence) case final repeat?) Text(repeat, style: text),
        for (final tag in task.tags) Text('#$tag', style: text.copyWith(color: p.info)),
        if (task.aiPending) Text('AI details to follow', style: text.copyWith(color: p.good)),
      ],
    );
  }
}

class _PriorityCard extends StatelessWidget {
  const _PriorityCard({required this.task, required this.now, required this.onRecheck});
  final Task task;
  final DateTime now;
  final VoidCallback? onRecheck;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    final score = task.priorityScore.round();
    return ToneCard(
      tone: Tone.night,
      radius: 26,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          MergeSemantics(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Expanded(
                  child: Text('Priority', style: text.titleSmall!.copyWith(color: Colors.white)),
                ),
                Text(
                  '$score',
                  semanticsLabel: '$score of 100',
                  style: monoStyle(32, color: Colors.white),
                ),
              ],
            ),
          ),
          const SizedBox(height: 8),
          ExcludeSemantics(
            child: LinearProgressIndicator(
              value: score / 100,
              minHeight: 10,
              borderRadius: BorderRadius.circular(5),
              color: const Color(0xFFB9F53C),
              backgroundColor: const Color(0x4DFFFFFF),
            ),
          ),
          const SizedBox(height: 12),
          Text(
            task.priorityOverridden
                ? 'You chose this priority, so TaPS leaves it alone.'
                : priorityReason(
                    dueAt: task.dueAt,
                    importance: task.importance,
                    minutes: task.estimatedMinutes,
                    now: now,
                  ),
          ),
          if (onRecheck != null)
            Align(
              alignment: Alignment.centerLeft,
              child: TextButton.icon(
                onPressed: onRecheck,
                style: TextButton.styleFrom(foregroundColor: const Color(0xFFB9F53C), padding: EdgeInsets.zero),
                icon: const Icon(Icons.auto_awesome_outlined, size: 18),
                label: const Text('Ask AI again'),
              ),
            ),
        ],
      ),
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
        final p = Palette.of(context);
        final overdue = widget.task.dueAt!.isBefore(DateTime.now());
        final list = snapshot.hasError ? null : snapshot.data;
        final (title, text) = switch (snapshot) {
          AsyncSnapshot(hasError: true) => ('Reminders', 'They cannot be shown right now.'),
          _ when list == null => ('Reminders', 'Loading…'),
          _ when list.isNotEmpty => (
            'Next reminder ${formatShortDue(list.first.scheduledAt, DateTime.now())}${list.first.isSnoozed ? ', snoozed' : ''}',
            list.length == 1
                ? 'It is the only one planned for this task.'
                : 'Then ${list.skip(1).map((r) => formatShortDue(r.scheduledAt, DateTime.now())).join(', ')}.',
          ),
          _ when overdue => ('No more reminders', 'The deadline has passed.'),
          _ => ('No reminders yet', 'They are planned within two weeks of the deadline.'),
        };
        return Container(
          padding: const EdgeInsets.all(18),
          decoration: BoxDecoration(color: p.infoSoft, borderRadius: BorderRadius.circular(26)),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(Icons.notifications_none_rounded, size: 20, color: p.info),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(title, style: Theme.of(context).textTheme.titleSmall!.copyWith(color: p.info)),
                    Text(text),
                  ],
                ),
              ),
            ],
          ),
        );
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
    final done = steps.where((s) => s.isCompleted).length;
    return Panel(
      title: 'Steps',
      trailing: steps.isEmpty
          ? null
          : Text(
              '$done / ${steps.length}',
              semanticsLabel: '$done of ${steps.length} done',
              style: monoStyle(15, color: Palette.of(context).ink2),
            ),
      child: Column(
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
                    style: step.isCompleted
                        ? TextStyle(decoration: TextDecoration.lineThrough, color: Palette.of(context).ink2)
                        : null,
                  ),
                ),
                if (index > 0)
                  IconButton(
                    tooltip: 'Move “${step.title}” up',
                    onPressed: () => _moveUp(index),
                    icon: const Icon(Icons.arrow_upward_rounded, size: 18),
                  ),
                IconButton(
                  tooltip: 'Rename “${step.title}”',
                  onPressed: () => _rename(step),
                  icon: const Icon(Icons.edit_outlined, size: 18),
                ),
                IconButton(
                  tooltip: 'Delete step “${step.title}”',
                  onPressed: () => store.edit([Edit.deleteStep(task.id, step.id)]),
                  icon: const Icon(Icons.close_rounded, size: 18),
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
                  suffixIcon: IconButton(tooltip: 'Add step', onPressed: _add, icon: const Icon(Icons.add_rounded)),
                ),
              ),
            ),
        ],
      ),
    );
  }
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
