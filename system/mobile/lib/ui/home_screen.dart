import 'dart:async';

import 'package:flutter/material.dart';
import 'package:hugeicons/hugeicons.dart';

import '../data/api.dart';
import '../data/models.dart';
import '../data/reasons.dart';
import '../data/store.dart';
import '../data/views.dart';
import '../format.dart';
import 'add_screen.dart';
import 'app.dart';
import 'charts.dart';
import 'glow.dart';
import 'kit.dart';
import 'reminders_screen.dart';
import 'task_actions.dart';
import 'task_screen.dart';
import 'task_tile.dart';
import 'theme.dart';

class HomeScreen extends StatefulWidget {
  const HomeScreen({super.key, required this.isShown, required this.onSelectView});
  final bool isShown;
  final void Function(TaskView view) onSelectView;

  @override
  State<HomeScreen> createState() => _HomeScreenState();
}

typedef _FocusItem = ({Task task, String? rationale, int order});

class _HomeScreenState extends State<HomeScreen> {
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
  DateTime _now = DateTime.now();
  DateTime _checkedAt = DateTime.now();
  late final Timer _clock;

  @override
  void initState() {
    super.initState();
    _clock = Timer.periodic(const Duration(minutes: 1), (_) => _tick());
  }

  @override
  void dispose() {
    _clock.cancel();
    super.dispose();
  }

  void _tick() {
    setState(() => _now = DateTime.now());
    if (_now.difference(_checkedAt) < _checkEvery || !_store!.online) return;
    _tried = false;
    unawaited(_load());
  }

  @override
  void didUpdateWidget(HomeScreen old) {
    super.didUpdateWidget(old);
    if (widget.isShown && !old.isShown) unawaited(_load());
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
    if (!_due || _tried || !_store!.ready || !_store!.online || _store!.pending > 0) return;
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

  @override
  Widget build(BuildContext context) {
    final store = StoreScope.of(context);
    final user = SessionScope.of(context).user;
    final timezone = user?.timezone ?? 'UTC';
    if (!store.ready) return const NotLoaded();
    final counts = countTasks(store.tasks.values, timezone, _now);
    final upcoming = nextDeadlines(store.tasks.values, _now, 5);
    final review = _data?['weeklyReview'] as Map?;
    final name = user?.name.split(' ').first;
    final plan = _data?['recommendation'] as Map?;
    final planned = [
      for (final item in objects(plan?['items']))
        if (store.tasks[(item['task'] as Map)['id']] case final task?)
          (task: task, rationale: item['rationale'] as String?),
    ];
    final items = <_FocusItem>[
      for (final (index, (:task, :rationale)) in planned.indexed) (task: task, rationale: rationale, order: index + 1),
    ];
    final first = items.where((i) => !i.task.isCompleted).firstOrNull;
    return PageBody(
      children: [
        _Header(greeting: '${greeting(_now, timezone)}${name == null ? '' : ', $name'}', date: today(_now, timezone)),
        for (final notice in store.notices)
          Callout(
            text: notice.text,
            actions: [OutlinedButton(onPressed: () => store.dismiss(notice), child: const Text('Got it'))],
          ),
        if (first != null) _Hero(item: first, now: _now) else if (counts.pending == 0) const _EmptyHero(),
        _Counts(counts: counts, onSelectView: widget.onSelectView),
        if (review != null && review['readAt'] == null)
          _ReviewNote(text: (review['summary'] ?? review['notice'] ?? '') as String),
        ..._focus(store, plan, items, first),
        if (upcoming.isNotEmpty) _Deadlines(tasks: upcoming, now: _now),
      ],
    );
  }

  List<Widget> _focus(LocalStore store, Map? plan, List<_FocusItem> items, _FocusItem? first) {
    final p = Palette.of(context);
    final outdated = plan != null && items.isEmpty && isAnyDueWithinWeek(store.tasks.values, _now);
    final notice = outdated
        ? 'Your tasks changed after this plan was made. '
              '${store.online ? 'Plan again to include them.' : 'Plan again once you are online.'}'
        : plan?['notice'] as String?;
    final planned = plannedMinutes([for (final i in items) i.task]);
    final budget = plan?['budgetMinutes'] as int?;
    final budgetText = items.isEmpty ? null : formatMinutes(budget);
    return [
      if (_error case final error?) Inset(child: StatusLine((text: error, isError: true))),
      if (notice != null) Callout(text: notice),
      CardGroup(
        header: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            GroupHeader(
              'Today’s focus',
              trailing: Row(
                mainAxisSize: MainAxisSize.min,
                children: [
                  if (budgetText != null && !hasLargeText(context)) _PlannedTime(planned: planned, budget: budget!),
                  IconButton(
                    tooltip: _planning ? 'Planning…' : 'Plan again',
                    onPressed: _planning || !store.online || store.pending > 0 ? null : _replan,
                    icon: const Icon(HugeIcons.strokeRoundedReload, size: 21),
                  ),
                ],
              ),
            ),
            if (budgetText != null)
              Padding(
                padding: const EdgeInsets.fromLTRB(14, 0, 14, 10),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  spacing: 8,
                  children: [
                    if (hasLargeText(context)) _PlannedTime(planned: planned, budget: budget!),
                    TickBar(value: planned / budget!, color: planned > budget ? p.bad : null, height: 18),
                  ],
                ),
              ),
            if (plan == null)
              Padding(
                padding: const EdgeInsets.fromLTRB(14, 0, 14, 12),
                child: Text(
                  _planning
                      ? 'Planning your day…'
                      : store.online
                      ? 'No plan yet.'
                      : 'Your plan needs a connection.',
                ),
              ),
          ],
        ),
        children: [
          for (final item in items)
            if (item != first) FocusCard(item: item, now: _now),
        ],
      ),
    ];
  }
}

class _PlannedTime extends StatelessWidget {
  const _PlannedTime({required this.planned, required this.budget});
  final int planned;
  final int budget;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return Text(
      '${formatMinutes(planned) ?? '0 h'} / ${formatMinutes(budget)}',
      semanticsLabel: '${formatMinutes(planned) ?? '0 hours'} planned of ${formatMinutes(budget)} focus time',
      style: monoStyle(14, color: planned > budget ? p.bad : p.ink2),
    );
  }
}

class NotLoaded extends StatelessWidget {
  const NotLoaded({super.key});

  @override
  Widget build(BuildContext context) => Center(
    child: Padding(
      padding: const EdgeInsets.all(24),
      child: Text(
        StoreScope.of(context).online
            ? 'Loading your tasks…'
            : 'Connect to the internet once to load your tasks onto this device.',
        textAlign: TextAlign.center,
      ),
    ),
  );
}

class _Header extends StatelessWidget {
  const _Header({required this.greeting, required this.date});
  final String greeting;
  final String date;

  @override
  Widget build(BuildContext context) {
    final unread = RemindersScope.of(context).unread;
    final text = Theme.of(context).textTheme;
    return Padding(
      padding: const EdgeInsets.fromLTRB(8, 4, 4, 8),
      child: Row(
        children: [
          const Logo(),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Semantics(header: true, child: Text(greeting, style: text.titleLarge)),
                Text(date, style: text.bodySmall),
              ],
            ),
          ),
          const SizedBox(width: 8),
          RoundButton(
            tooltip: unread == 0 ? 'Reminders' : 'Reminders, $unread unread',
            icon: HugeIcons.strokeRoundedNotification01,
            count: unread,
            countColor: Palette.of(context).violet,
            onPressed: () => openPage(context, const RemindersScreen()),
          ),
        ],
      ),
    );
  }
}

const _skyButton = ButtonStyle(
  minimumSize: WidgetStatePropertyAll(Size(0, 52)),
  backgroundColor: WidgetStatePropertyAll(Colors.white),
  foregroundColor: WidgetStatePropertyAll(Color(0xFF0E0F12)),
);

class _SkyHero extends StatelessWidget {
  const _SkyHero({this.pill, required this.title, this.text, required this.actions});
  final String? pill;
  final String title;
  final String? text;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) => SkyCard(
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (pill case final pill?) Padding(padding: const EdgeInsets.only(bottom: 14), child: SkyPill(pill)),
        Semantics(
          header: true,
          child: Text(
            title,
            maxLines: 5,
            overflow: TextOverflow.ellipsis,
            style: Theme.of(context).textTheme.headlineMedium!.copyWith(color: Colors.white),
          ),
        ),
        if (text case final text?) Padding(padding: const EdgeInsets.only(top: 10), child: Text(text)),
        const SizedBox(height: 14),
        LayoutBuilder(
          builder: (context, box) => Row(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Expanded(child: Wrap(spacing: 8, runSpacing: 8, children: actions)),
              if (box.maxWidth >= 300 && !hasLargeText(context)) const StackedBars(width: 136),
            ],
          ),
        ),
      ],
    ),
  );
}

class _Hero extends StatelessWidget {
  const _Hero({required this.item, required this.now});
  final _FocusItem item;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final task = item.task;
    return _SkyHero(
      pill: item.order == 1 ? 'First today' : 'Next today',
      title: task.title,
      text: focusReason(task, item.rationale, now),
      actions: [
        FilledButton(
          onPressed: () => openTask(context, task.id),
          style: _skyButton,
          child: Text('Open task', semanticsLabel: 'Open task “${task.title}”'),
        ),
        IconButton(
          tooltip: 'Mark “${task.title}” as done',
          onPressed: () => toggleTask(context, task),
          icon: const Icon(HugeIcons.strokeRoundedTick02, size: 22),
          style: IconButton.styleFrom(
            fixedSize: const Size.square(52),
            foregroundColor: Colors.white,
            side: const BorderSide(color: Colors.white, width: 1.5),
          ),
        ),
      ],
    );
  }
}

class _EmptyHero extends StatelessWidget {
  const _EmptyHero();

  @override
  Widget build(BuildContext context) => _SkyHero(
    title: 'Nothing on your list.',
    text: 'Add what comes next, the way you would say it.',
    actions: [FilledButton(onPressed: () => openAddTask(context), style: _skyButton, child: const Text('Add a task'))],
  );
}

class _Counts extends StatelessWidget {
  const _Counts({required this.counts, required this.onSelectView});
  final TaskCounts counts;
  final void Function(TaskView view) onSelectView;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final isStacked = hasLargeText(context);
    final tiles = [
      for (final (label, value, color, view) in [
        ('Done today', counts.completedToday, p.good, TaskView.completed),
        ('Overdue', counts.overdue, p.violet, TaskView.overdue),
        ('Open', counts.pending, p.info, TaskView.all),
      ])
        _Count(label: label, value: value, color: color, onTap: () => onSelectView(view)),
    ];
    return Surface(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 6),
      child: isStacked
          ? Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: tiles)
          : Row(children: [for (final tile in tiles) Expanded(child: tile)]),
    );
  }
}

class _Count extends StatelessWidget {
  const _Count({required this.label, required this.value, required this.color, required this.onTap});
  final String label;
  final int value;
  final Color color;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => MergeSemantics(
    child: Semantics(
      button: true,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(20),
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
          child: IntrinsicHeight(
            child: Row(
              spacing: 10,
              children: [
                Container(
                  width: 3,
                  decoration: BoxDecoration(color: color, borderRadius: BorderRadius.circular(2)),
                ),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      FittedBox(
                        fit: BoxFit.scaleDown,
                        child: Text('$value', style: monoStyle(26)),
                      ),
                      Text(label, style: Theme.of(context).textTheme.bodySmall),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    ),
  );
}

class _ReviewNote extends StatelessWidget {
  const _ReviewNote({required this.text});
  final String text;

  @override
  Widget build(BuildContext context) => Surface(
    padding: const EdgeInsets.all(14),
    child: Row(
      crossAxisAlignment: CrossAxisAlignment.start,
      spacing: 12,
      children: [
        const SkyIcon(HugeIcons.strokeRoundedSparkles),
        Expanded(
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Text('Your weekly review is ready under Insights', style: Theme.of(context).textTheme.titleSmall),
              if (text.isNotEmpty)
                Text(text, maxLines: 3, overflow: TextOverflow.ellipsis, style: Theme.of(context).textTheme.bodySmall),
            ],
          ),
        ),
      ],
    ),
  );
}

class FocusCard extends StatelessWidget {
  const FocusCard({super.key, required this.item, required this.now});
  final ({Task task, String? rationale, int order}) item;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final task = item.task;
    return Surface.row(
      child: Row(
        children: [
          Expanded(
            child: MergeSemantics(
              child: Semantics(
                button: true,
                child: InkWell(
                  onTap: () => openTask(context, task.id),
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(12, 14, 4, 14),
                    child: Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      spacing: 12,
                      children: [
                        ExcludeSemantics(
                          child: Container(
                            width: 34,
                            height: 34,
                            alignment: Alignment.center,
                            decoration: BoxDecoration(color: p.goodSoft, shape: BoxShape.circle),
                            child: FittedBox(
                              child: Text('${item.order}', style: monoStyle(14, color: p.good)),
                            ),
                          ),
                        ),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            spacing: 3,
                            children: [
                              TitleLine(
                                title: Text(task.title, style: titleStyle(context, isDone: task.isCompleted)),
                                note: formatMinutes(task.estimatedMinutes),
                              ),
                              if (focusReason(task, item.rationale, now) case final reason?)
                                Text(reason, style: Theme.of(context).textTheme.bodySmall),
                            ],
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
          TaskCheck(task),
          const SizedBox(width: 4),
        ],
      ),
    );
  }
}

class _Deadlines extends StatelessWidget {
  const _Deadlines({required this.tasks, required this.now});
  final List<Task> tasks;
  final DateTime now;

  @override
  Widget build(BuildContext context) => CardGroup(
    header: const GroupHeader('Next deadlines'),
    children: [
      for (final task in tasks)
        MergeSemantics(
          child: Semantics(
            button: true,
            child: Surface.row(
              onTap: () => openTask(context, task.id),
              padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 14),
              child: TitleLine(
                title: Text(
                  task.title,
                  maxLines: 2,
                  overflow: TextOverflow.ellipsis,
                  style: Theme.of(context).textTheme.titleSmall,
                ),
                note: formatShortDue(task.dueAt!, now),
              ),
            ),
          ),
        ),
    ],
  );
}
