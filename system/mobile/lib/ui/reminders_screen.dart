import 'package:flutter/material.dart';

import '../data/models.dart';
import '../format.dart';
import 'app.dart';
import 'kit.dart';

class RemindersScreen extends StatelessWidget {
  const RemindersScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final center = RemindersScope.of(context);
    final shown = [
      for (final n in center.notifications)
        if (n.channels.inApp) n,
    ];
    return PageBody(
      children: [
        Semantics(header: true, child: Text('Reminders', style: Theme.of(context).textTheme.headlineSmall)),
        if (center.error case final error?) StatusLine((text: error, isError: true)),
        if (shown.isEmpty) const Text('No reminders right now.'),
        for (final item in shown) ReminderCard(key: ValueKey(item.deliveryKey), item: item),
        if (center.hasMore) OutlinedButton(onPressed: center.loadOlder, child: const Text('Show older')),
      ],
    );
  }
}

class ReminderCard extends StatefulWidget {
  const ReminderCard({super.key, required this.item});
  final AppNotification item;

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
    final small = Theme.of(context).textTheme.bodySmall;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Text(item.title, style: TextStyle(fontWeight: item.isRead ? FontWeight.w500 : FontWeight.w700)),
            Text(item.message),
            Text('${formatDateTime(item.deliveredAt)}${item.taskDone ? ' · task done' : ''}', style: small),
            Wrap(
              children: [
                for (final (label, preset) in [('15 min', '15m'), ('1 hour', '1h'), ('Next morning', 'morning')])
                  TextButton(onPressed: _busy ? null : () => _snooze({'preset': preset}), child: Text(label)),
                TextButton(onPressed: _busy ? null : _pick, child: const Text('Pick a time…')),
                TextButton(
                  onPressed: _busy ? null : () => _run(() => RemindersScope.of(context).dismiss(item)),
                  child: const Text('Dismiss'),
                ),
              ],
            ),
          ],
        ),
      ),
    );
  }
}
