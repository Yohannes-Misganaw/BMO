import 'dart:async';

import 'package:flutter/material.dart';
import 'package:hugeicons/hugeicons.dart';

import '../data/api.dart';
import '../data/models.dart';
import '../data/reminders.dart';
import '../format.dart';
import 'app.dart';
import 'kit.dart';
import 'reminder_settings.dart';
import 'task_screen.dart';
import 'theme.dart';

class RemindersScreen extends StatefulWidget {
  const RemindersScreen({super.key});

  @override
  State<RemindersScreen> createState() => _RemindersScreenState();
}

class _RemindersScreenState extends State<RemindersScreen> with LoadsWhenOnline {
  ReminderCenter? _center;
  Json? _prefs;
  bool _clearing = false;
  final _isNew = <String, bool>{};

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_center != null) return;
    _center = RemindersScope.of(context)..show(isShown: true);
  }

  @override
  void dispose() {
    _center?.show(isShown: false);
    super.dispose();
  }

  @override
  Future<void> load() async {
    try {
      final (:data, savedAt: _) = await StoreScope.of(context).cached('/api/preferences');
      if (mounted) setState(() => _prefs = Map<String, dynamic>.from(data['preferences'] as Map));
    } on ApiException catch (error) {
      debugPrint('The reminder rules could not be loaded: $error');
    }
  }

  Future<void> _clearAll() async {
    setState(() => _clearing = true);
    await _center!.dismissAll();
    if (mounted) setState(() => _clearing = false);
  }

  Future<void> _change() async {
    await openPage(context, const ReminderSettingsPage());
    if (mounted) await load();
  }

  @override
  Widget build(BuildContext context) {
    final center = RemindersScope.of(context);
    final prefs = _prefs;
    final shown = [
      for (final n in center.notifications)
        if (n.channels.inApp) n,
    ];
    for (final n in shown) {
      _isNew.putIfAbsent(n.deliveryKey, () => !n.isRead);
    }
    final clear = shown.isEmpty
        ? null
        : OutlinedButton(
            onPressed: _clearing ? null : _clearAll,
            style: OutlinedButton.styleFrom(side: BorderSide.none, padding: const EdgeInsets.symmetric(horizontal: 18)),
            child: Text(_clearing ? 'Clearing…' : 'Clear all'),
          );
    return SubPage(
      title: 'Reminders',
      actions: [if (!hasLargeText(context)) ?clear],
      child: PageBody(
        children: [
          if (center.error case final error?) Inset(child: StatusLine((text: error, isError: true))),
          if (shown.isEmpty) const Inset(child: Text('No reminders right now.')),
          if (hasLargeText(context)) ?clear,
          for (final (title, items) in [
            ('New', shown.where((n) => _isNew[n.deliveryKey]!).toList()),
            ('Earlier', shown.where((n) => !_isNew[n.deliveryKey]!).toList()),
          ])
            if (items.isNotEmpty)
              CardGroup(
                key: ValueKey(title),
                header: GroupHeader(title, count: items.length),
                children: [
                  for (final item in items)
                    ReminderCard(key: ValueKey(item.deliveryKey), item: item, isLocked: _clearing),
                ],
              ),
          if (center.hasMore)
            OutlinedButton(onPressed: _clearing ? null : center.loadOlder, child: const Text('Show older')),
          Inset(
            child: Wrap(
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: 4,
              children: [
                if (prefs != null)
                  Text(
                    'Up to ${prefs['maxDailyReminders']} a day, between '
                    '${clockName(context, prefs['windowStart'] as String)} and ${clockName(context, prefs['windowEnd'] as String)}.',
                    style: Theme.of(context).textTheme.bodySmall,
                  ),
                TextButton(
                  onPressed: _change,
                  style: TextButton.styleFrom(padding: const EdgeInsets.symmetric(horizontal: 4)),
                  child: const Text('Change this', style: TextStyle(decoration: TextDecoration.underline)),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class ReminderCard extends StatefulWidget {
  const ReminderCard({super.key, required this.item, this.isLocked = false});
  final AppNotification item;
  final bool isLocked;

  @override
  State<ReminderCard> createState() => _ReminderCardState();
}

class _ReminderCardState extends State<ReminderCard> {
  bool _busy = false;

  Future<void> _run(Future<bool> Function() action) async {
    setState(() => _busy = true);
    await action();
    if (mounted) setState(() => _busy = false);
  }

  Future<void> _snooze(Json until) => _run(() => RemindersScope.of(context).snooze(widget.item, until));

  Future<void> _pick() async {
    var now = DateTime.now();
    final date = await showDatePicker(
      context: context,
      initialDate: now,
      firstDate: DateTime(now.year, now.month, now.day),
      lastDate: now.add(const Duration(days: 365)),
    );
    if (date == null || !mounted) return;
    final time = await showTimePicker(
      context: context,
      initialTime: TimeOfDay.fromDateTime(now.add(const Duration(hours: 1))),
    );
    if (time == null || !mounted) return;
    now = DateTime.now();
    final until = DateTime(date.year, date.month, date.day, time.hour, time.minute);
    final (earliest, latest) = (now.add(const Duration(minutes: 1)), now.add(const Duration(days: 365)));
    if (!until.isAfter(earliest) || until.isAfter(latest)) {
      say(context, 'Pick a time later than now and within a year.');
      return;
    }
    await _snooze({'until': isoTime(until)});
  }

  @override
  Widget build(BuildContext context) {
    final item = widget.item;
    final p = Palette.of(context);
    final text = Theme.of(context).textTheme;
    final locked = _busy || widget.isLocked;
    final choice = OutlinedButton.styleFrom(
      backgroundColor: p.fill,
      side: BorderSide.none,
      padding: const EdgeInsets.symmetric(horizontal: 10),
      minimumSize: const Size(0, 38),
      textStyle: text.labelMedium,
    );
    return Surface.row(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          MergeSemantics(
            child: Semantics(
              button: true,
              child: InkWell(
                onTap: () => openTask(context, item.taskId),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 14, 16, 4),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    spacing: 4,
                    children: [
                      TitleLine(
                        title: Text(item.title, style: titleStyle(context, isDone: item.taskDone)),
                        note: formatShortDue(item.deliveredAt, DateTime.now()),
                      ),
                      Text(item.message, style: text.bodyMedium!.copyWith(color: p.ink2)),
                    ],
                  ),
                ),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(14, 0, 10, 8),
            child: Row(
              crossAxisAlignment: CrossAxisAlignment.end,
              children: [
                Expanded(
                  child: item.taskDone
                      ? Padding(
                          padding: const EdgeInsets.fromLTRB(2, 0, 0, 14),
                          child: Text('Task done', style: text.labelMedium!.copyWith(color: p.good)),
                        )
                      : Wrap(
                          spacing: 4,
                          children: [
                            for (final (label, name, preset) in [
                              ('15 min', 'Remind me in 15 minutes', '15m'),
                              ('1 hour', 'Remind me in 1 hour', '1h'),
                              ('Morning', 'Remind me next morning', 'morning'),
                            ])
                              OutlinedButton(
                                style: choice,
                                onPressed: locked ? null : () => _snooze({'preset': preset}),
                                child: Text(label, semanticsLabel: name),
                              ),
                            OutlinedButton(
                              style: choice,
                              onPressed: locked ? null : _pick,
                              child: const Text('Pick a time'),
                            ),
                          ],
                        ),
                ),
                IconButton(
                  tooltip: 'Dismiss',
                  onPressed: locked ? null : () => _run(() => RemindersScope.of(context).dismiss(item)),
                  icon: const Icon(HugeIcons.strokeRoundedCancel01, size: 18),
                  style: IconButton.styleFrom(
                    fixedSize: const Size.square(38),
                    minimumSize: const Size.square(38),
                    padding: EdgeInsets.zero,
                    backgroundColor: p.badSoft,
                    foregroundColor: p.bad,
                    disabledBackgroundColor: p.fill,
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
