import 'dart:async';
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../data/api.dart';
import '../data/models.dart';
import '../format.dart';
import 'app.dart';
import 'kit.dart';

class InsightsScreen extends StatelessWidget {
  const InsightsScreen({super.key});

  @override
  Widget build(BuildContext context) => PageBody(
    children: [
      Semantics(header: true, child: Text('Insights', style: Theme.of(context).textTheme.headlineSmall)),
      const WeeklyPanel(),
      const StatsPanel(),
    ],
  );
}

class WeeklyPanel extends StatefulWidget {
  const WeeklyPanel({super.key});

  @override
  State<WeeklyPanel> createState() => _WeeklyPanelState();
}

class _WeeklyPanelState extends State<WeeklyPanel> {
  static const _reviewPath = '/api/insights/weekly-review';
  bool _started = false;
  Json? _review;
  Json? _prefs;
  Status? _status;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    unawaited(_load());
  }

  Future<void> _load() async {
    final store = StoreScope.of(context);
    try {
      final (review, prefs) = await (store.cached(_reviewPath), store.cached('/api/preferences')).wait;
      if (!mounted) return;
      final found = review.data['review'] as Map?;
      setState(() {
        _review = found == null ? null : Map<String, dynamic>.from(found);
        _prefs = Map<String, dynamic>.from(prefs.data['preferences'] as Map);
      });
      if (found == null || found['readAt'] != null || review.savedAt != null) return;
      await store.api.post('$_reviewPath/${found['id']}/read');
      await (store.cached(_reviewPath), store.cached('/api/dashboard')).wait;
    } on ParallelWaitError catch (error) {
      if (mounted && _prefs == null) setState(() => _status = failure(_firstOf(error)));
    } on ApiException catch (error) {
      debugPrint('The weekly review was not marked as read: $error');
    }
  }

  Object _firstOf(ParallelWaitError<dynamic, dynamic> error) {
    final (AsyncError? a, AsyncError? b) = error.errors as (AsyncError?, AsyncError?);
    return (a ?? b)!.error;
  }

  Future<void> _schedule({int? day, String? time}) async {
    final store = StoreScope.of(context);
    try {
      final body = await store.api.patch('/api/preferences', {'weeklyReviewDay': ?day, 'weeklyReviewTime': ?time});
      if (!mounted) return;
      setState(() {
        _prefs = Map<String, dynamic>.from(body['preferences'] as Map);
        _status = success('Saved.');
      });
      await store.cached('/api/preferences');
    } on ApiException catch (error) {
      if (mounted) setState(() => _status = failure(error));
    }
  }

  @override
  Widget build(BuildContext context) {
    final (review, prefs) = (_review, _prefs);
    final online = StoreScope.of(context).online;
    final text = Theme.of(context).textTheme;
    final counts = review?['counts'] as Map?;
    final arrives = prefs == null
        ? ''
        : '${weekdays[prefs['weeklyReviewDay'] as int]} at ${clockOf(prefs['weeklyReviewTime'] as String).format(context)}';
    return Panel(
      title: 'Weekly review',
      description: review == null
          ? null
          : '${formatDate(parseTime(review['periodStart'])!)} to ${formatDate(parseTime(review['periodEnd'])!)}',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (prefs == null && _status == null) const Text('Loading your review…'),
          if (prefs != null && review == null) Text('Your first review arrives $arrives.'),
          if (review?['summary'] case final String summary) Text(summary),
          if (review?['notice'] case final String notice) Text(notice, style: text.bodySmall),
          if (review?['suggestions'] case final List<dynamic> suggestions when suggestions.isNotEmpty) ...[
            const SizedBox(height: 12),
            Text('For next week', style: text.titleSmall),
            for (final s in suggestions) Text('• $s'),
          ],
          if (review != null)
            for (final (title, key) in [('Completed', 'completed'), ('Deferred', 'deferred'), ('Overdue', 'overdue')])
              if ((counts![key] as int) > 0) ...[
                const SizedBox(height: 12),
                Text('$title ${counts[key]}', style: text.titleSmall),
                for (final task in objects(review[key]).take(5))
                  Text(task['title'] as String, overflow: TextOverflow.ellipsis),
                if ((counts[key] as int) > 5) Text('and ${(counts[key] as int) - 5} more', style: text.bodySmall),
              ],
          if (prefs != null) ...[
            const SizedBox(height: 16),
            if (review != null) ...[Text('Arrives $arrives', style: text.bodySmall), const SizedBox(height: 8)],
            Wrap(
              spacing: 8,
              runSpacing: 8,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                DropdownMenu<int>(
                  label: const Text('Day'),
                  enabled: online,
                  initialSelection: prefs['weeklyReviewDay'] as int,
                  requestFocusOnTap: false,
                  dropdownMenuEntries: [
                    for (final (index, name) in weekdays.indexed) DropdownMenuEntry(value: index, label: name),
                  ],
                  onSelected: (day) => day == null ? null : _schedule(day: day),
                ),
                if (online)
                  ClockField(
                    label: 'Time',
                    value: prefs['weeklyReviewTime'] as String,
                    onChanged: (time) => _schedule(time: time),
                  ),
              ],
            ),
          ],
          StatusLine(_status),
        ],
      ),
    );
  }
}

class StatsPanel extends StatefulWidget {
  const StatsPanel({super.key});

  @override
  State<StatsPanel> createState() => _StatsPanelState();
}

class _StatsPanelState extends State<StatsPanel> {
  String _period = 'week';
  Json? _stats;
  DateTime? _savedAt;
  Status? _status;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    unawaited(_load());
  }

  Future<void> _load() async {
    final period = _period;
    try {
      final (:data, :savedAt) = await StoreScope.of(context).cached('/api/insights/stats?period=$period');
      if (!mounted || period != _period) return;
      setState(() {
        _stats = Map<String, dynamic>.from(data['stats'] as Map);
        _savedAt = savedAt;
        _status = null;
      });
    } on ApiException catch (error) {
      if (!mounted || period != _period) return;
      setState(() {
        _stats = null;
        _status = failure(error);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final stats = _stats;
    return Panel(
      title: 'Your progress',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Align(
            alignment: Alignment.centerLeft,
            child: SegmentedButton<String>(
              segments: const [
                ButtonSegment(value: 'week', label: Text('Last 7 days')),
                ButtonSegment(value: 'month', label: Text('Last 30 days')),
              ],
              selected: {_period},
              onSelectionChanged: (chosen) {
                setState(() {
                  _period = chosen.single;
                  _stats = null;
                  _status = null;
                });
                unawaited(_load());
              },
            ),
          ),
          StatusLine(_status),
          if (stats == null && _status == null)
            const Padding(padding: EdgeInsets.only(top: 12), child: Text('Loading statistics…')),
          if (stats != null) ..._numbers(context, stats),
        ],
      ),
    );
  }

  List<Widget> _numbers(BuildContext context, Json stats) {
    final text = Theme.of(context).textTheme;
    final totals = stats['totals'] as Map;
    final change = (totals['completed'] as int) - (totals['previousCompleted'] as int);
    final before = stats['period'] == 'week' ? 'the 7 days before' : 'the 30 days before';
    final comparison = change == 0
        ? 'Same as $before'
        : '${change.abs()} ${change > 0 ? 'more' : 'fewer'} than $before';
    final categories = objects(stats['categories']);
    return [
      const SizedBox(height: 12),
      if (_savedAt case final at?) Text('Offline. These numbers are from ${formatDateTime(at)}.'),
      if (stats['enoughHistory'] != true)
        const Text('You have less than a week of history. These numbers get more useful as you keep using TaPS.'),
      const SizedBox(height: 12),
      for (final (label, value, detail) in [
        ('Completed', '${totals['completed']}', comparison),
        ('Deferred', '${totals['deferred']}', 'Moved to a later date'),
        ('Average lead time', formatLead(totals['averageLeadHours'] as num?), 'From creation to completion'),
      ])
        MergeSemantics(
          child: Padding(
            padding: const EdgeInsets.only(bottom: 8),
            child: Row(
              children: [
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(label),
                      Text(detail, style: text.bodySmall),
                    ],
                  ),
                ),
                Text(value, style: text.titleLarge),
              ],
            ),
          ),
        ),
      const SizedBox(height: 12),
      Text('Completed per day', style: text.titleSmall),
      const SizedBox(height: 8),
      DailyBars(
        days: [for (final d in objects(stats['days'])) (date: d['date'] as String, count: d['completed'] as int)],
      ),
      const SizedBox(height: 16),
      Text('Completion rate by category', style: text.titleSmall),
      Text('Finished tasks out of those finished or due in this period', style: text.bodySmall),
      const SizedBox(height: 8),
      if (categories.isEmpty) const Text('Nothing was finished or due in this period.'),
      for (final c in categories)
        MergeSemantics(
          child: Padding(
            padding: const EdgeInsets.only(bottom: 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                Row(
                  children: [
                    Expanded(child: Text(c['name'] as String, overflow: TextOverflow.ellipsis)),
                    const SizedBox(width: 8),
                    Flexible(
                      child: Text(
                        textAlign: TextAlign.end,
                        '${((c['rate'] as num) * 100).round()}% (${c['completed']} of ${c['total']})',
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 4),
                ExcludeSemantics(
                  child: LinearProgressIndicator(
                    value: (c['rate'] as num).toDouble(),
                    minHeight: 8,
                    borderRadius: BorderRadius.circular(4),
                  ),
                ),
              ],
            ),
          ),
        ),
    ];
  }
}

class DailyBars extends StatelessWidget {
  const DailyBars({super.key, required this.days});
  final List<({String date, int count})> days;

  static const _height = 120.0;

  @override
  Widget build(BuildContext context) {
    final scheme = Theme.of(context).colorScheme;
    final small = Theme.of(context).textTheme.bodySmall!;
    final most = days.map((d) => d.count).fold(1, max);
    final peak = days.indexWhere((d) => d.count == most);
    final compact = days.length > 7;
    return Column(
      children: [
        Row(
          crossAxisAlignment: CrossAxisAlignment.end,
          children: [
            for (final (index, day) in days.indexed)
              Expanded(
                child: Tooltip(
                  message: '${DateFormat('EEE, MMM d').format(DateTime.parse(day.date))}: ${plural(day.count, 'task')}',
                  triggerMode: TooltipTriggerMode.tap,
                  child: Container(
                    height: _height + MediaQuery.textScalerOf(context).scale(24),
                    color: Colors.transparent,
                    alignment: Alignment.bottomCenter,
                    padding: const EdgeInsets.symmetric(horizontal: 1),
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.end,
                      children: [
                        if (index == peak) ExcludeSemantics(child: Text('${day.count}', style: small, softWrap: false)),
                        Container(
                          height: day.count / most * _height,
                          constraints: const BoxConstraints(maxWidth: 24),
                          decoration: BoxDecoration(
                            color: scheme.primary,
                            borderRadius: const BorderRadius.vertical(top: Radius.circular(4)),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
          ],
        ),
        Divider(height: 1, color: scheme.outline),
        const SizedBox(height: 4),
        ExcludeSemantics(
          child: compact
              ? Row(
                  mainAxisAlignment: MainAxisAlignment.spaceBetween,
                  children: [
                    for (final day in [days.first, days[days.length ~/ 2], days.last])
                      Text(DateFormat.MMMd().format(DateTime.parse(day.date)), style: small),
                  ],
                )
              : Row(
                  children: [
                    for (final day in days)
                      Expanded(
                        child: Text(
                          DateFormat.E().format(DateTime.parse(day.date)),
                          textAlign: TextAlign.center,
                          style: small,
                        ),
                      ),
                  ],
                ),
        ),
      ],
    );
  }
}
