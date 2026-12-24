import 'dart:async';

import 'package:flutter/material.dart';

import '../data/api.dart';
import '../data/models.dart';
import '../data/store.dart';
import '../data/views.dart';
import '../format.dart';
import 'app.dart';
import 'kit.dart';

class Overview extends StatefulWidget {
  const Overview({super.key, required this.now, required this.onToggle, required this.onSelectView});
  final DateTime now;
  final void Function(Task task) onToggle;
  final void Function(TaskView view) onSelectView;

  @override
  State<Overview> createState() => _OverviewState();
}

class _OverviewState extends State<Overview> {
  static const _path = '/api/dashboard';
  static const _checkEvery = Duration(minutes: 10);
  LocalStore? _store;
  Json? _data;
  String? _error;
  bool _planning = false;
  bool _tried = false;
  bool _due = false;
  bool? _wasOnline;
  Future<void> _lastPlan = Future.value();
  DateTime _checkedAt = DateTime.now();

  @override
  void didUpdateWidget(Overview old) {
    super.didUpdateWidget(old);
    if (widget.now.difference(_checkedAt) < _checkEvery || !_store!.online) return;
    _tried = false;
    unawaited(_load());
  }

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final store = StoreScope.of(context);
    if (_store == store && _wasOnline == store.online) {
      unawaited(_planWhenDue());
      return;
    }
    _store = store;
    _wasOnline = store.online;
    unawaited(_load());
  }

  Future<void> _load() async {
    _checkedAt = DateTime.now();
    try {
      final (:data, :savedAt) = await _store!.cached(_path);
      if (!mounted) return;
      setState(() {
        _data = data;
        _error = null;
      });
      _due = data['recommendationDue'] == true && savedAt == null;
      await _planWhenDue();
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    }
  }

  Future<void> _planWhenDue() async {
    if (!_due || _tried || !_store!.online || _store!.pending > 0) return;
    _tried = true;
    await _replan();
  }

  Future<void> _replan() => _lastPlan = _lastPlan.then((_) => _plan());

  Future<void> _plan() async {
    await Future<void>.value();
    if (!mounted) return;
    setState(() => _planning = true);
    try {
      await _store!.api.post('/api/recommendations/daily');
      final (:data, savedAt: _) = await _store!.cached(_path);
      if (!mounted) return;
      setState(() {
        _data = data;
        _error = null;
      });
    } on ApiException catch (error) {
      if (mounted) setState(() => _error = error.message);
    } finally {
      if (mounted) setState(() => _planning = false);
    }
  }

  Future<void> _settings() async {
    final saved = await showDialog<bool>(
      context: context,
      builder: (_) => FocusSettings(store: _store!),
    );
    if (saved == true) await _replan();
  }

  @override
  Widget build(BuildContext context) {
    final store = StoreScope.of(context);
    final timezone = SessionScope.of(context).user?.timezone ?? 'UTC';
    final text = Theme.of(context).textTheme;
    final counts = countTasks(store.tasks.values, timezone, widget.now);
    final upcoming = nextDeadlines(store.tasks.values, widget.now, 5);
    final plan = _data?['recommendation'] as Map?;
    final review = _data?['weeklyReview'] as Map?;
    final items = [
      for (final item in objects(plan?['items']))
        if (store.tasks[(item['task'] as Map)['id']] case final task?)
          (task: task, rationale: item['rationale'] as String?),
    ];
    final outdated = plan != null && items.isEmpty && isAnyDueWithinWeek(store.tasks.values, widget.now);
    final notice = outdated
        ? 'Your tasks changed after this plan was made. '
              '${store.online ? 'Refresh to plan them.' : 'Refresh once you are online.'}'
        : plan?['notice'] as String?;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        LayoutBuilder(
          builder: (context, box) {
            final columns = box.maxWidth >= 560 ? 4 : 2;
            final width = (box.maxWidth - 8 * (columns - 1)) / columns;
            return Wrap(
              spacing: 8,
              runSpacing: 8,
              children: [
                for (final (label, value, view) in [
                  ('Pending', counts.pending, TaskView.all),
                  ('Done today', counts.completedToday, null),
                  ('Overdue', counts.overdue, TaskView.overdue),
                  ('Upcoming', counts.upcoming, TaskView.upcoming),
                ])
                  SizedBox(
                    width: width,
                    child: _Count(
                      label: label,
                      value: value,
                      alarming: view == TaskView.overdue && value > 0,
                      onTap: view == null ? null : () => widget.onSelectView(view),
                    ),
                  ),
              ],
            );
          },
        ),
        if (review != null && review['readAt'] == null) ...[
          const SizedBox(height: 12),
          Callout(text: 'Your weekly review is ready under Insights. ${review['summary'] ?? review['notice'] ?? ''}'),
        ],
        const SizedBox(height: 12),
        Panel(
          title: 'Today’s focus',
          description: plan == null
              ? null
              : 'Planned ${formatDateTime(parseTime(plan['generatedAt'])!)}'
                    '${items.isEmpty ? '' : ' · ${formatMinutes(plan['plannedMinutes'] as int) ?? '0 min'} of your ${formatMinutes(plan['budgetMinutes'] as int)}'}'
                    '${plan['overBudget'] == true ? ' (over budget)' : ''}',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (_error case final error?) StatusLine((text: error, isError: true)),
              if (notice != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Callout(text: notice),
                ),
              if (plan == null)
                Text(
                  _planning
                      ? 'Planning your day…'
                      : store.online
                      ? 'No plan yet.'
                      : 'Your plan needs a connection.',
                ),
              for (final (:task, :rationale) in items)
                Row(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Checkbox(
                      value: task.isCompleted,
                      semanticLabel: 'Mark “${task.title}” as ${task.isCompleted ? 'not done' : 'done'}',
                      onChanged: (_) => widget.onToggle(task),
                    ),
                    Expanded(
                      child: Padding(
                        padding: const EdgeInsets.symmetric(vertical: 12),
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: [
                            Text(
                              task.title,
                              style: TextStyle(
                                fontWeight: FontWeight.w500,
                                decoration: task.isCompleted ? TextDecoration.lineThrough : null,
                              ),
                            ),
                            if (rationale ?? (task.dueAt == null ? null : 'Due ${formatDateTime(task.dueAt!)}')
                                case final detail?)
                              Text(detail, style: text.bodySmall),
                          ],
                        ),
                      ),
                    ),
                  ],
                ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                children: [
                  OutlinedButton(
                    onPressed: _planning || !store.online ? null : _replan,
                    child: Text(_planning ? 'Planning…' : 'Refresh'),
                  ),
                  TextButton(onPressed: store.online ? _settings : null, child: const Text('Plan settings')),
                ],
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        Panel(
          title: 'Next deadlines',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (upcoming.isEmpty) const Text('No upcoming deadlines.'),
              for (final task in upcoming)
                Padding(
                  padding: const EdgeInsets.symmetric(vertical: 4),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(task.title, maxLines: 2, overflow: TextOverflow.ellipsis),
                      Text(formatDateTime(task.dueAt!), style: text.bodySmall),
                    ],
                  ),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

class _Count extends StatelessWidget {
  const _Count({required this.label, required this.value, required this.alarming, required this.onTap});
  final String label;
  final int value;
  final bool alarming;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Card(
      clipBehavior: Clip.antiAlias,
      child: MergeSemantics(
        child: InkWell(
          onTap: onTap,
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '$value',
                  style: theme.textTheme.headlineSmall?.copyWith(color: alarming ? theme.colorScheme.error : null),
                ),
                Text(label, style: theme.textTheme.bodySmall),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class FocusSettings extends StatefulWidget {
  const FocusSettings({super.key, required this.store});
  final LocalStore store;

  @override
  State<FocusSettings> createState() => _FocusSettingsState();
}

class _FocusSettingsState extends State<FocusSettings> {
  final _hours = TextEditingController();
  String? _time;
  bool _busy = false;
  Status? _status;

  @override
  void initState() {
    super.initState();
    unawaited(_load());
  }

  @override
  void dispose() {
    _hours.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final prefs = (await widget.store.api.get('/api/preferences'))['preferences'] as Map;
      if (!mounted) return;
      final hours = (prefs['dailyFocusMinutes'] as int) / 60;
      _hours.text = hours == hours.roundToDouble() ? '${hours.round()}' : hours.toStringAsFixed(2);
      setState(() => _time = prefs['dailyRecommendationTime'] as String);
    } on ApiException catch (error) {
      if (mounted) setState(() => _status = failure(error));
    }
  }

  Future<void> _save() async {
    final hours = double.tryParse(_hours.text.trim().replaceAll(',', '.'));
    final minutes = hours == null || !hours.isFinite ? 0 : (hours * 60).round();
    if (minutes < 15 || minutes > 1440) {
      setState(() => _status = (text: 'Choose between 0.25 and 24 hours.', isError: true));
      return;
    }
    setState(() => _busy = true);
    try {
      await widget.store.api.patch('/api/preferences', {
        'dailyRecommendationTime': _time,
        'dailyFocusMinutes': minutes,
      });
      if (mounted) Navigator.pop(context, true);
    } on ApiException catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _status = failure(error);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final time = _time;
    return AlertDialog(
      title: const Text('Plan settings'),
      scrollable: true,
      content: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (time == null && _status == null) const Text('Loading settings…'),
          if (time != null) ...[
            ClockField(label: 'New plan each day at', value: time, onChanged: (v) => setState(() => _time = v)),
            const SizedBox(height: 16),
            TextField(
              controller: _hours,
              decoration: const InputDecoration(labelText: 'Focus time (hours)'),
              keyboardType: const TextInputType.numberWithOptions(decimal: true),
            ),
          ],
          StatusLine(_status),
        ],
      ),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
        FilledButton(onPressed: _busy || time == null ? null : _save, child: const Text('Save')),
      ],
    );
  }
}
