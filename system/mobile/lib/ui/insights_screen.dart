import 'dart:async';
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../data/api.dart';
import '../data/models.dart';
import '../format.dart';
import 'app.dart';
import 'charts.dart';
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
          DecoratedBox(
            decoration: BoxDecoration(color: Palette.of(context).surface, borderRadius: BorderRadius.circular(99)),
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 4),
              child: Wrap(
                children: [
                  for (final (value, label) in [('week', '7 days'), ('month', '30 days')])
                    Choice(
                      label: Text(label),
                      isSelected: _period == value,
                      onSelected: () => setState(() => _period = value),
                    ),
                ],
              ),
            ),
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

class _WeeklyPanelState extends State<WeeklyPanel> with LoadsWhenOnline {
  static const _reviewPath = '/api/insights/weekly-review';
  Json? _review;
  Json? _prefs;
  Status? _status;

  @override
  Future<void> load() async {
    final store = StoreScope.of(context);
    try {
      final (review, prefs) = await (store.cached(_reviewPath), store.cached('/api/preferences')).wait;
      if (!mounted) return;
      final found = review.data['review'] as Map?;
      setState(() {
        _review = found == null ? null : Map<String, dynamic>.from(found);
        _prefs = Map<String, dynamic>.from(prefs.data['preferences'] as Map);
        _status = null;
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
    final text = Theme.of(context).textTheme;
    final counts = review?['counts'] as Map?;
    final arrives = prefs == null
        ? ''
        : '${weekdays[prefs['weeklyReviewDay'] as int]} at ${clockName(context, prefs['weeklyReviewTime'] as String)}';
    final details = [
      if (review?['suggestions'] case final List<dynamic> suggestions when suggestions.isNotEmpty)
        _ReviewPart(title: 'For next week', lines: [for (final s in suggestions) Text('$s')]),
      if (review != null)
        for (final (title, key) in [('Completed', 'completed'), ('Deferred', 'deferred'), ('Overdue', 'overdue')])
          if ((counts![key] as int) > 0)
            _ReviewPart(
              title: '$title ${counts[key]}',
              lines: [
                for (final task in objects(review[key]).take(5))
                  Text(task['title'] as String, maxLines: 1, overflow: TextOverflow.ellipsis),
                if ((counts[key] as int) > 5) Text('and ${(counts[key] as int) - 5} more', style: text.bodySmall),
              ],
            ),
      if (prefs != null && review != null) Text('The next one arrives $arrives.', style: text.bodySmall),
      if (_status != null) StatusLine(_status),
    ];
    return SkyCard(
      glowHeight: details.isEmpty ? 0 : 110,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            crossAxisAlignment: WrapCrossAlignment.center,
            spacing: 12,
            runSpacing: 6,
            children: [
              Semantics(
                header: true,
                child: Text('Weekly review', style: text.titleSmall!.copyWith(fontSize: 16, color: Colors.white)),
              ),
              if (review?['source'] == 'openai') const SkyPill('Written by AI'),
            ],
          ),
          if (review != null) ...[
            const SizedBox(height: 4),
            Text(
              '${formatDate(parseTime(review['periodStart'])!)} to ${formatDate(parseTime(review['periodEnd'])!)}',
              style: text.bodySmall!.copyWith(color: Colors.white),
            ),
          ],
          const SizedBox(height: 12),
          if (prefs == null && _status == null) const Text('Loading your review…'),
          if (prefs != null && review == null) Text('Your first review arrives $arrives.'),
          if (review?['summary'] case final String summary)
            Text(summary, style: text.bodyLarge!.copyWith(fontSize: 18, color: Colors.white)),
          if (review?['notice'] case final String notice)
            Text(notice, style: text.bodySmall!.copyWith(color: Colors.white)),
          if (details.isNotEmpty) ...[
            const SizedBox(height: 16),
            Surface.row(
              padding: const EdgeInsets.all(16),
              child: Column(crossAxisAlignment: CrossAxisAlignment.start, spacing: 14, children: details),
            ),
          ],
        ],
      ),
    );
  }
}

class _ReviewPart extends StatelessWidget {
  const _ReviewPart({required this.title, required this.lines});
  final String title;
  final List<Widget> lines;

  @override
  Widget build(BuildContext context) => Column(
    crossAxisAlignment: CrossAxisAlignment.start,
    spacing: 4,
    children: [
      Text(title, style: Theme.of(context).textTheme.titleSmall),
      ...lines,
    ],
  );
}

class StatsPanel extends StatefulWidget {
  const StatsPanel({super.key, required this.period});
  final String period;

  @override
  State<StatsPanel> createState() => _StatsPanelState();
}

class _StatsPanelState extends State<StatsPanel> with LoadsWhenOnline {
  Json? _stats;
  DateTime? _savedAt;
  Status? _status;

  @override
  Future<void> load() async {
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
    if (stats == null) {
      return Inset(child: _status == null ? const Text('Loading statistics…') : StatusLine(_status));
    }
    final p = Palette.of(context);
    final text = Theme.of(context).textTheme;
    final totals = stats['totals'] as Map;
    final change = (totals['completed'] as int) - (totals['previousCompleted'] as int);
    final before = widget.period == 'week' ? 'the 7 days before' : 'the 30 days before';
    final categories = objects(stats['categories']);
    final numbers = [
      for (final (label, value, detail) in [
        ('Deferred', '${totals['deferred']}', 'Moved to a later date'),
        ('Average lead time', formatLead(totals['averageLeadHours'] as num?), 'From adding to finishing'),
      ])
        _Number(label: label, value: value, detail: detail),
    ];
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 6,
      children: [
        if (_savedAt case final at?)
          Inset(child: Text('Offline. These numbers are from ${formatDateTime(at)}.', style: text.bodySmall)),
        if (stats['enoughHistory'] != true)
          Inset(
            child: Text(
              'You have less than a week of history. These numbers get more useful as you keep using BMO.',
              style: text.bodySmall,
            ),
          ),
        Surface(
          padding: const EdgeInsets.all(18),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Semantics(header: true, child: Text('Completed per day', style: text.titleSmall!.copyWith(fontSize: 16))),
              const SizedBox(height: 4),
              Text('${totals['completed']}', semanticsLabel: '${totals['completed']} in all', style: monoStyle(36)),
              Text.rich(
                TextSpan(
                  children: change == 0
                      ? [TextSpan(text: 'Same as $before')]
                      : [
                          TextSpan(
                            text: '${change.abs()} ${change > 0 ? 'more' : 'fewer'}',
                            style: TextStyle(color: change > 0 ? p.good : p.ink, fontWeight: FontWeight.w600),
                          ),
                          TextSpan(text: ' than $before'),
                        ],
                ),
                style: text.bodyMedium!.copyWith(color: p.ink2),
              ),
              const SizedBox(height: 8),
              DailyBars(
                endsToday: _savedAt == null,
                days: [
                  for (final d in objects(stats['days'])) (date: d['date'] as String, count: d['completed'] as int),
                ],
              ),
            ],
          ),
        ),
        CompletionRate(categories: categories),
        if (categories.isNotEmpty) CategoryRates(categories: categories),
        if (hasLargeText(context))
          ...numbers
        else
          IntrinsicHeight(
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              spacing: 6,
              children: [for (final number in numbers) Expanded(child: number)],
            ),
          ),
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
      child: Surface(
        padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          spacing: 5,
          children: [
            Text(label, style: text.titleSmall!.copyWith(fontSize: 14)),
            FittedBox(
              fit: BoxFit.scaleDown,
              child: Text(value, style: monoStyle(26)),
            ),
            Text(detail, style: text.bodySmall),
          ],
        ),
      ),
    );
  }
}

class CompletionRate extends StatelessWidget {
  const CompletionRate({super.key, required this.categories});
  final List<Json> categories;

  @override
  Widget build(BuildContext context) {
    final done = categories.fold(0, (sum, c) => sum + (c['completed'] as int));
    final total = categories.fold(0, (sum, c) => sum + (c['total'] as int));
    if (total == 0) {
      return const Panel(title: 'Completion rate', child: Text('Nothing was finished or due in this period.'));
    }
    final percent = (done / total * 100).round();
    return Panel(
      title: 'Completion rate',
      trailing: Text('$done of $total finished or due', style: Theme.of(context).textTheme.bodySmall),
      child: TickGauge(value: done / total, label: '$percent', unit: '%', semanticsLabel: '$percent percent'),
    );
  }
}

class CategoryRates extends StatelessWidget {
  const CategoryRates({super.key, required this.categories});
  final List<Json> categories;

  static const _height = 14.0;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final colors = [p.info, p.good, p.violet, p.warn];
    return Panel(
      title: 'By category',
      description: 'Finished tasks out of those finished or due',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        spacing: 14,
        children: [
          for (final (index, c) in categories.indexed)
            MergeSemantics(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                spacing: 6,
                children: [
                  TitleLine(
                    title: Text(c['name'] as String),
                    note: '${c['completed']} of ${c['total']}',
                    noteStyle: monoStyle(14),
                  ),
                  Container(
                    height: _height,
                    alignment: Alignment.centerLeft,
                    decoration: BoxDecoration(color: p.fill, borderRadius: BorderRadius.circular(_height / 2)),
                    child: FractionallySizedBox(
                      widthFactor: (c['rate'] as num).toDouble(),
                      child: Hatched(color: colors[index % colors.length], radius: _height / 2),
                    ),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

class DailyBars extends StatelessWidget {
  const DailyBars({super.key, required this.days, required this.endsToday});
  final List<({String date, int count})> days;
  final bool endsToday;

  static const _height = 130.0;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final small = Theme.of(context).textTheme.labelSmall!.copyWith(color: p.ink2);
    final most = days.map((d) => d.count).fold(1, max);
    final peak = days.lastIndexWhere((d) => d.count == most);
    final compact = days.length > 7;
    final bubble = MediaQuery.textScalerOf(context).scale(20) + 10;
    final radius = compact ? 3.0 : 12.0;
    Widget bar(int index, int count) {
      if (count == 0) {
        return ColoredBox(color: trackOf(context));
      }
      return endsToday && index == days.length - 1
          ? Hatched(color: p.info, radius: 0)
          : ColoredBox(color: Color.lerp(p.info, p.surface, 0.58)!);
    }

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
                    height: _height + bubble,
                    color: Colors.transparent,
                    alignment: Alignment.bottomCenter,
                    child: Column(
                      mainAxisAlignment: MainAxisAlignment.end,
                      children: [
                        if (index == peak)
                          SizedBox(
                            height: bubble,
                            child: OverflowBox(maxWidth: 80, child: _Bubble('${day.count}')),
                          ),
                        Container(
                          height: day.count == 0 ? 6 : max(day.count / most * _height, 12),
                          constraints: const BoxConstraints(maxWidth: 48),
                          margin: EdgeInsets.symmetric(horizontal: compact ? 1 : 3),
                          clipBehavior: Clip.antiAlias,
                          decoration: BoxDecoration(borderRadius: BorderRadius.circular(radius)),
                          child: SizedBox.expand(child: bar(index, day.count)),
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
                    for (final (index, day) in days.indexed)
                      Expanded(
                        child: FittedBox(
                          fit: BoxFit.scaleDown,
                          child: endsToday && index == days.length - 1
                              ? Text('Today', style: small.copyWith(color: p.ink))
                              : Text(DateFormat.E().format(DateTime.parse(day.date)), style: small),
                        ),
                      ),
                  ],
                ),
        ),
      ],
    );
  }
}

class _Bubble extends StatelessWidget {
  const _Bubble(this.text);
  final String text;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return ExcludeSemantics(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 2),
            decoration: BoxDecoration(color: p.ink, borderRadius: BorderRadius.circular(99)),
            child: Text(text, style: monoStyle(12, color: p.onInk)),
          ),
          CustomPaint(size: const Size(10, 5), painter: _PointerPainter(p.ink)),
        ],
      ),
    );
  }
}

class _PointerPainter extends CustomPainter {
  const _PointerPainter(this.color);
  final Color color;

  @override
  void paint(Canvas canvas, Size size) => canvas.drawPath(
    Path()
      ..lineTo(size.width, 0)
      ..lineTo(size.width / 2, size.height)
      ..close(),
    Paint()..color = color,
  );

  @override
  bool shouldRepaint(_PointerPainter old) => old.color != color;
}
