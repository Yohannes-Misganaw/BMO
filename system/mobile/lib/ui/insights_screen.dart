import 'dart:async';
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../data/api.dart';
import '../data/models.dart';
import '../format.dart';
import 'app.dart';
import 'glow.dart';
import 'kit.dart';
import 'theme.dart';

class InsightsScreen extends StatefulWidget {
  const InsightsScreen({super.key});

  @override
  State<InsightsScreen> createState() => _InsightsScreenState();
}

class _InsightsScreenState extends State<InsightsScreen> {
  String _period = 'week';

  @override
  Widget build(BuildContext context) => PageBody(
    children: [
      PageTitle(
        'Insights',
        actions: [
          for (final (value, label) in [('week', '7 days'), ('month', '30 days')])
            ChoiceChip(
              label: Text(label),
              selected: _period == value,
              onSelected: (_) => setState(() => _period = value),
            ),
        ],
      ),
      StatsPanel(key: ValueKey(_period), period: _period),
      const WeeklyPanel(),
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

  @override
  Widget build(BuildContext context) {
    final (review, prefs) = (_review, _prefs);
    final p = Palette.of(context);
    final text = Theme.of(context).textTheme;
    final counts = review?['counts'] as Map?;
    final arrives = prefs == null
        ? ''
        : '${weekdays[prefs['weeklyReviewDay'] as int]} at ${clockName(context, prefs['weeklyReviewTime'] as String)}';
    return Panel(
      title: 'Weekly review',
      isGlass: true,
      trailing: review?['source'] == 'openai' ? Tag('Written by AI', color: p.violet, background: p.violetSoft) : null,
      description: review == null
          ? null
          : '${formatDate(parseTime(review['periodStart'])!)} to ${formatDate(parseTime(review['periodEnd'])!)}',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (prefs == null && _status == null) const Text('Loading your review…'),
          if (prefs != null && review == null) Text('Your first review arrives $arrives.'),
          if (review?['summary'] case final String summary) Text(summary, style: text.bodyLarge),
          if (review?['notice'] case final String notice) Text(notice, style: text.bodySmall),
          if (review?['suggestions'] case final List<dynamic> suggestions when suggestions.isNotEmpty) ...[
            const SizedBox(height: 14),
            Text('For next week', style: text.titleSmall),
            for (final s in suggestions)
              Container(
                margin: const EdgeInsets.only(top: 8),
                padding: const EdgeInsets.all(14),
                decoration: BoxDecoration(color: p.surface, borderRadius: BorderRadius.circular(18)),
                child: Text('$s'),
              ),
          ],
          if (review != null)
            for (final (title, key) in [('Completed', 'completed'), ('Deferred', 'deferred'), ('Overdue', 'overdue')])
              if ((counts![key] as int) > 0) ...[
                const SizedBox(height: 14),
                Text('$title ${counts[key]}', style: text.titleSmall),
                for (final task in objects(review[key]).take(5))
                  Text(task['title'] as String, overflow: TextOverflow.ellipsis),
                if ((counts[key] as int) > 5) Text('and ${(counts[key] as int) - 5} more', style: text.bodySmall),
              ],
          if (prefs != null && review != null) ...[
            const SizedBox(height: 14),
            Text('The next one arrives $arrives.', style: text.bodySmall),
          ],
          StatusLine(_status),
        ],
      ),
    );
  }
}

class StatsPanel extends StatefulWidget {
  const StatsPanel({super.key, required this.period});
  final String period;

  @override
  State<StatsPanel> createState() => _StatsPanelState();
}

class _StatsPanelState extends State<StatsPanel> {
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
    final period = widget.period;
    try {
      final (:data, :savedAt) = await StoreScope.of(context).cached('/api/insights/stats?period=$period');
      if (!mounted || period != widget.period) return;
      setState(() {
        _stats = Map<String, dynamic>.from(data['stats'] as Map);
        _savedAt = savedAt;
        _status = null;
      });
    } on ApiException catch (error) {
      if (!mounted || period != widget.period) return;
      setState(() {
        _stats = null;
        _status = failure(error);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final stats = _stats;
    if (stats == null) return _status == null ? const Text('Loading statistics…') : StatusLine(_status);
    final small = Theme.of(context).textTheme.bodySmall;
    final totals = stats['totals'] as Map;
    final change = (totals['completed'] as int) - (totals['previousCompleted'] as int);
    final before = widget.period == 'week' ? 'the 7 days before' : 'the 30 days before';
    final comparison = change == 0
        ? 'Same as $before'
        : '${change.abs()} ${change > 0 ? 'more' : 'fewer'} than $before';
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 14,
      children: [
        if (_savedAt case final at?) Text('Offline. These numbers are from ${formatDateTime(at)}.', style: small),
        if (stats['enoughHistory'] != true)
          Text(
            'You have less than a week of history. These numbers get more useful as you keep using TaPS.',
            style: small,
          ),
        ToneCard(
          tone: Tone.cobalt,
          radius: 28,
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              MergeSemantics(
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        'Completed per day',
                        style: Theme.of(context).textTheme.titleSmall!.copyWith(color: Colors.white),
                      ),
                    ),
                    Text(
                      '${totals['completed']}',
                      semanticsLabel: '${totals['completed']} in all',
                      style: monoStyle(32, color: Colors.white),
                    ),
                  ],
                ),
              ),
              Text(comparison),
              const SizedBox(height: 14),
              DailyBars(
                days: [
                  for (final d in objects(stats['days'])) (date: d['date'] as String, count: d['completed'] as int),
                ],
              ),
            ],
          ),
        ),
        IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            spacing: 12,
            children: [
              for (final (label, value, detail) in [
                ('Deferred', '${totals['deferred']}', 'Moved to a later date'),
                ('Average lead time', formatLead(totals['averageLeadHours'] as num?), 'From adding to finishing'),
              ])
                Expanded(
                  child: _Number(label: label, value: value, detail: detail),
                ),
            ],
          ),
        ),
        CategoryRates(categories: objects(stats['categories'])),
      ],
    );
  }
}

class _Number extends StatelessWidget {
  const _Number({required this.label, required this.value, required this.detail});
  final String label;
  final String value;
  final String detail;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return MergeSemantics(
      child: Container(
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(color: Palette.of(context).surface, borderRadius: BorderRadius.circular(24)),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(label, style: text.labelMedium),
            const Spacer(),
            const SizedBox(height: 6),
            FittedBox(
              fit: BoxFit.scaleDown,
              child: Text(value, style: monoStyle(26)),
            ),
            const SizedBox(height: 4),
            Text(detail, style: text.bodySmall),
          ],
        ),
      ),
    );
  }
}

class CategoryRates extends StatelessWidget {
  const CategoryRates({super.key, required this.categories});
  final List<Json> categories;

  @override
  Widget build(BuildContext context) => Panel(
    title: 'Completion rate by category',
    description: 'Finished tasks out of those finished or due in this period',
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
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
                          '${((c['rate'] as num) * 100).round()}% (${c['completed']} of ${c['total']})',
                          textAlign: TextAlign.end,
                          style: monoStyle(13, color: Palette.of(context).ink2),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  ExcludeSemantics(
                    child: LinearProgressIndicator(
                      value: (c['rate'] as num).toDouble(),
                      minHeight: 10,
                      borderRadius: BorderRadius.circular(5),
                    ),
                  ),
                ],
              ),
            ),
          ),
      ],
    ),
  );
}

class DailyBars extends StatelessWidget {
  const DailyBars({super.key, required this.days});
  final List<({String date, int count})> days;

  static const _height = 120.0;

  @override
  Widget build(BuildContext context) {
    final small = Theme.of(context).textTheme.labelSmall!.copyWith(color: Colors.white);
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
                        if (index == peak)
                          ExcludeSemantics(
                            child: Text('${day.count}', style: monoStyle(12, color: Colors.white), softWrap: false),
                          ),
                        Container(
                          height: max(day.count / most * _height, 4),
                          constraints: const BoxConstraints(maxWidth: 40),
                          margin: EdgeInsets.symmetric(horizontal: compact ? 0 : 3),
                          decoration: BoxDecoration(
                            color: index == days.length - 1 ? Colors.white : const Color(0x80FFFFFF),
                            borderRadius: BorderRadius.circular(compact ? 3 : 9),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
          ],
        ),
        const SizedBox(height: 8),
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
