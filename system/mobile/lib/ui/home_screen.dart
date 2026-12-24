import 'dart:async';

import 'package:flutter/material.dart';

import '../data/api.dart';
import '../data/models.dart';
import '../data/reasons.dart';
import '../data/store.dart';
import '../data/views.dart';
import '../format.dart';
import 'app.dart';
import 'glow.dart';
import 'kit.dart';
import 'reminders_screen.dart';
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

typedef _FocusItem = ({Task task, String? rationale});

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
    return PageBody(
      children: [
        _Header(now: _now),
        Semantics(
          header: true,
          child: Text(
            '${greeting(_now, timezone)}${name == null ? '' : ', $name'}',
            style: Theme.of(context).textTheme.headlineLarge,
          ),
        ),
        for (final notice in store.notices)
          Callout(
            text: notice.text,
            actions: [OutlinedButton(onPressed: () => store.dismiss(notice), child: const Text('Got it'))],
          ),
        IntrinsicHeight(
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              for (final (label, value, tone, view) in [
                ('Done', counts.completedToday, Tone.emerald, TaskView.completed),
                ('Overdue', counts.overdue, Tone.magenta, TaskView.overdue),
                ('Open', counts.pending, Tone.cobalt, TaskView.all),
              ]) ...[
                if (tone != Tone.emerald) const SizedBox(width: 10),
                Expanded(
                  child: _Count(label: label, value: value, tone: tone, onTap: () => widget.onSelectView(view)),
                ),
              ],
            ],
          ),
        ),
        if (review != null && review['readAt'] == null)
          _Strip(
            icon: Icons.auto_awesome_outlined,
            title: 'Your weekly review is ready under Insights',
            text: (review['summary'] ?? review['notice'] ?? '') as String,
          ),
        ..._focus(store),
        if (upcoming.isNotEmpty) _Deadlines(tasks: upcoming, now: _now),
      ],
    );
  }

  List<Widget> _focus(LocalStore store) {
    final p = Palette.of(context);
    final plan = _data?['recommendation'] as Map?;
    final items = <_FocusItem>[
      for (final item in objects(plan?['items']))
        if (store.tasks[(item['task'] as Map)['id']] case final task?)
          (task: task, rationale: item['rationale'] as String?),
    ];
    final outdated = plan != null && items.isEmpty && isAnyDueWithinWeek(store.tasks.values, _now);
    final notice = outdated
        ? 'Your tasks changed after this plan was made. '
              '${store.online ? 'Plan again to include them.' : 'Plan again once you are online.'}'
        : plan?['notice'] as String?;
    final next = items.indexWhere((i) => !i.task.isCompleted);
    final planned = plannedMinutes([for (final i in items) i.task]);
    final budget = formatMinutes(plan?['budgetMinutes'] as int?);
    return [
      Padding(
        padding: const EdgeInsets.only(top: 6),
        child: Row(
          children: [
            Expanded(
              child: Wrap(
                alignment: WrapAlignment.spaceBetween,
                crossAxisAlignment: WrapCrossAlignment.center,
                spacing: 12,
                children: [
                  Semantics(header: true, child: Text('Today’s focus', style: Theme.of(context).textTheme.titleLarge)),
                  if (items.isNotEmpty && budget != null)
                    Text(
                      '${formatMinutes(planned) ?? '0 h'} / $budget',
                      semanticsLabel: '${formatMinutes(planned) ?? '0 hours'} planned of $budget focus time',
                      style: monoStyle(13, color: planned > plan!['budgetMinutes'] ? p.bad : p.ink2),
                    ),
                ],
              ),
            ),
            IconButton(
              tooltip: _planning ? 'Planning…' : 'Plan again',
              onPressed: _planning || !store.online ? null : _replan,
              icon: const Icon(Icons.refresh_rounded),
            ),
          ],
        ),
      ),
      if (_error case final error?) StatusLine((text: error, isError: true)),
      if (notice != null) Callout(text: notice),
      if (plan == null)
        Text(
          _planning
              ? 'Planning your day…'
              : store.online
              ? 'No plan yet.'
              : 'Your plan needs a connection.',
        ),
      for (final (index, item) in items.indexed)
        FocusCard(item: item, order: index + 1, isNext: index == next, now: _now),
    ];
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
  const _Header({required this.now});
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final unread = RemindersScope.of(context).unread;
    return Row(
      children: [
        const Logo(),
        const SizedBox(width: 12),
        Expanded(
          child: Text(
            formatDay(now),
            style: Theme.of(context).textTheme.bodyMedium!.copyWith(color: Palette.of(context).ink2),
          ),
        ),
        RoundButton(
          tooltip: unread == 0 ? 'Reminders' : 'Reminders, $unread unread',
          icon: Icons.notifications_none_rounded,
          count: unread,
          onPressed: () => openPage(context, const RemindersScreen()),
        ),
      ],
    );
  }
}

class _Count extends StatelessWidget {
  const _Count({required this.label, required this.value, required this.tone, required this.onTap});
  final String label;
  final int value;
  final Tone tone;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) => MergeSemantics(
    child: Semantics(
      button: true,
      child: ToneCard(
        tone: tone,
        radius: 22,
        padding: const EdgeInsets.all(14),
        onTap: onTap,
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            Text(label, style: Theme.of(context).textTheme.labelMedium!.copyWith(color: Colors.white)),
            const SizedBox(height: 8),
            FittedBox(
              fit: BoxFit.scaleDown,
              child: Text('$value', style: monoStyle(32, color: Colors.white)),
            ),
          ],
        ),
      ),
    ),
  );
}

class _Strip extends StatelessWidget {
  const _Strip({required this.icon, required this.title, required this.text});
  final IconData icon;
  final String title;
  final String text;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(color: p.violetSoft, borderRadius: BorderRadius.circular(22)),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(icon, size: 20, color: p.violet),
          const SizedBox(width: 12),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(title, style: Theme.of(context).textTheme.titleSmall!.copyWith(color: p.violet)),
                if (text.isNotEmpty) Text(text, maxLines: 3, overflow: TextOverflow.ellipsis),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class FocusCard extends StatelessWidget {
  const FocusCard({super.key, required this.item, required this.order, required this.isNext, required this.now});
  final ({Task task, String? rationale}) item;
  final int order;
  final bool isNext;
  final DateTime now;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final text = Theme.of(context).textTheme;
    final task = item.task;
    final length = formatMinutes(task.estimatedMinutes);
    return Material(
      color: p.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(20),
        side: isNext ? const BorderSide(color: Color(0xFF18C964), width: 1.5) : BorderSide.none,
      ),
      clipBehavior: Clip.antiAlias,
      child: Row(
        children: [
          Expanded(
            child: MergeSemantics(
              child: Semantics(
                button: true,
                child: InkWell(
                  onTap: () => openTask(context, task.id),
                  child: Padding(
                    padding: const EdgeInsets.fromLTRB(14, 14, 0, 14),
                    child: Row(
                      children: [
                        ExcludeSemantics(
                          child: Container(
                            width: 34,
                            height: 34,
                            alignment: Alignment.center,
                            decoration: BoxDecoration(
                              color: isNext ? p.goodSoft : p.fill,
                              borderRadius: BorderRadius.circular(11),
                            ),
                            child: FittedBox(
                              child: Text('$order', style: monoStyle(14, color: isNext ? p.good : p.ink)),
                            ),
                          ),
                        ),
                        const SizedBox(width: 12),
                        Expanded(
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(task.title, style: titleStyle(context, isDone: task.isCompleted)),
                              if (focusReason(task, item.rationale, now) case final reason?)
                                Padding(
                                  padding: const EdgeInsets.only(top: 3),
                                  child: Text(reason, style: text.bodySmall),
                                ),
                              if (length != null)
                                Padding(
                                  padding: const EdgeInsets.only(top: 4),
                                  child: Text(length, style: monoStyle(13, color: p.ink2)),
                                ),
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
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return Panel(
      title: 'Next deadlines',
      isGlass: true,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          for (final (index, task) in tasks.indexed) ...[
            if (index > 0) const Divider(),
            MergeSemantics(
              child: Semantics(
                button: true,
                child: InkWell(
                  onTap: () => openTask(context, task.id),
                  child: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          task.title,
                          maxLines: 2,
                          overflow: TextOverflow.ellipsis,
                          style: Theme.of(context).textTheme.titleSmall,
                        ),
                        Text(formatShortDue(task.dueAt!, now), style: monoStyle(13, color: p.ink2)),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
