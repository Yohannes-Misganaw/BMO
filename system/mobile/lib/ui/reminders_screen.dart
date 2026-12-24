import 'dart:async';

import 'package:flutter/material.dart';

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

class _RemindersScreenState extends State<RemindersScreen> {
  ReminderCenter? _center;
  Json? _prefs;
  bool _clearing = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_center != null) return;
    _center = RemindersScope.of(context)..show(isShown: true);
    unawaited(_loadPrefs());
  }

  @override
  void dispose() {
    _center?.show(isShown: false);
    super.dispose();
  }

  Future<void> _loadPrefs() async {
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
    if (mounted) await _loadPrefs();
  }

  @override
  Widget build(BuildContext context) {
    final center = RemindersScope.of(context);
    final prefs = _prefs;
    final shown = [
      for (final n in center.notifications)
        if (n.channels.inApp) n,
    ];
    return SubPage(
      title: 'Reminders',
      actions: [
        if (shown.isNotEmpty)
          TextButton(onPressed: _clearing ? null : _clearAll, child: Text(_clearing ? 'Clearing…' : 'Clear all')),
      ],
      child: PageBody(
        gap: 12,
        children: [
          if (center.error case final error?) StatusLine((text: error, isError: true)),
          if (shown.isEmpty) const Text('No reminders right now.'),
          for (final item in shown) ReminderCard(key: ValueKey(item.deliveryKey), item: item, isLocked: _clearing),
          if (center.hasMore)
            OutlinedButton(onPressed: _clearing ? null : center.loadOlder, child: const Text('Show older')),
          Wrap(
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
  late final bool _isNew = !widget.item.isRead;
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
      side: BorderSide(color: p.line),
      padding: const EdgeInsets.symmetric(horizontal: 12),
      minimumSize: const Size(0, 36),
      textStyle: text.labelMedium,
    );
    return Material(
      color: p.surface,
      borderRadius: BorderRadius.circular(24),
      clipBehavior: Clip.antiAlias,
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          MergeSemantics(
            child: Semantics(
              button: true,
              child: InkWell(
                onTap: () => openTask(context, item.taskId),
                child: Padding(
                  padding: const EdgeInsets.fromLTRB(16, 14, 16, 6),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          if (_isNew)
                            Semantics(
                              label: 'New',
                              child: Container(
                                width: 8,
                                height: 8,
                                margin: const EdgeInsets.only(right: 8),
                                decoration: BoxDecoration(color: p.info, shape: BoxShape.circle),
                              ),
                            ),
                          Expanded(
                            child: Text(item.title, style: titleStyle(context, isDone: item.taskDone)),
                          ),
                        ],
                      ),
                      const SizedBox(height: 4),
                      Text(item.message, style: text.bodyMedium!.copyWith(color: p.ink2)),
                      const SizedBox(height: 4),
                      Text(
                        '${formatShortDue(item.deliveredAt, DateTime.now())}${item.taskDone ? ' · task done' : ''}',
                        style: monoStyle(13, color: p.ink2),
                      ),
                    ],
                  ),
                ),
              ),
            ),
          ),
          Padding(
            padding: const EdgeInsets.fromLTRB(16, 0, 16, 10),
            child: Wrap(
              spacing: 6,
              crossAxisAlignment: WrapCrossAlignment.center,
              children: [
                if (!item.taskDone) ...[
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
                  OutlinedButton(style: choice, onPressed: locked ? null : _pick, child: const Text('Pick a time')),
                ],
                TextButton(
                  onPressed: locked ? null : () => _run(() => RemindersScope.of(context).dismiss(item)),
                  style: TextButton.styleFrom(foregroundColor: p.bad, textStyle: text.labelMedium),
                  child: const Text('Dismiss'),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}
