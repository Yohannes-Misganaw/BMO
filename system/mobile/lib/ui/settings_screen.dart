import 'dart:async';

import 'package:flutter/material.dart';

import '../data/api.dart';
import '../data/models.dart';
import '../format.dart';
import 'account_screen.dart';
import 'app.dart';
import 'kit.dart';
import 'task_tile.dart';

const _channelLabels = [
  ('inApp', 'In-app', 'Badge and list under Reminders'),
  ('push', 'Push', 'Notifications from this app on your phone or computer'),
  ('browser', 'Browser', 'While the TaPS website is open in a tab'),
];

class SettingsScreen extends StatelessWidget {
  const SettingsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final user = SessionScope.of(context).user;
    return PageBody(
      children: [
        Semantics(header: true, child: Text('Settings', style: Theme.of(context).textTheme.headlineSmall)),
        Card(
          clipBehavior: Clip.antiAlias,
          child: ListTile(
            leading: const Icon(Icons.person_outline),
            title: const Text('Account'),
            subtitle: Text(user == null ? '' : '${user.name} · ${user.email}'),
            trailing: const Icon(Icons.chevron_right),
            onTap: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => const AccountScreen())),
          ),
        ),
        const NotificationSettings(),
        const CategoriesPanel(),
      ],
    );
  }
}

class CategoriesPanel extends StatefulWidget {
  const CategoriesPanel({super.key});

  @override
  State<CategoriesPanel> createState() => _CategoriesPanelState();
}

class _CategoriesPanelState extends State<CategoriesPanel> {
  final _name = TextEditingController();
  bool _busy = false;
  Status? _status;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  Future<bool> _run(Future<void> Function(ApiClient api) work, String done) async {
    final store = StoreScope.of(context);
    setState(() {
      _busy = true;
      _status = null;
    });
    try {
      await store.sync();
      await work(store.api);
      await store.sync();
      if (mounted) setState(() => _status = success(done));
      return true;
    } on ApiException catch (error) {
      if (mounted) setState(() => _status = failure(error));
      return false;
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _add() async {
    final name = _name.text.trim();
    if (name.isEmpty || _busy) return;
    if (await _run((api) => api.post('/api/categories', {'name': name}), 'Added $name.') && mounted) _name.clear();
  }

  Future<void> _rename(Category category) async {
    final name = await showDialog<String>(
      context: context,
      builder: (_) => TextPrompt(title: 'Rename ${category.name}', initial: category.name, maxLength: 50),
    );
    if (name == null || name == category.name || !mounted) return;
    await _run((api) => api.patch('/api/categories/${category.id}', {'name': name}), 'Renamed to $name.');
  }

  Future<void> _delete(Category category, int count) async {
    final agreed = await confirm(
      context,
      title: 'Delete ${category.name}?',
      text: count == 0 ? 'It has no tasks.' : 'Its ${plural(count, 'task')} will move to Personal.',
      action: 'Delete',
    );
    if (!agreed || !mounted) return;
    await _run((api) => api.delete('/api/categories/${category.id}'), 'Deleted ${category.name}.');
  }

  @override
  Widget build(BuildContext context) {
    final store = StoreScope.of(context);
    final locked = _busy || !store.online;
    final uses = <String, int>{};
    for (final task in store.tasks.values) {
      uses.update(task.categoryId, (n) => n + 1, ifAbsent: () => 1);
    }
    return Panel(
      title: 'Categories',
      description: 'TaPS sorts new tasks into these. Academic, Personal and Work are always there.',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (!store.online) const Text('Categories can be changed once you are back online.'),
          for (final c in store.categories)
            Row(
              children: [
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    child: Text('${c.name} (${uses[c.id] ?? 0})', overflow: TextOverflow.ellipsis),
                  ),
                ),
                if (!c.isDefault) ...[
                  IconButton(
                    tooltip: 'Rename ${c.name}',
                    onPressed: locked ? null : () => _rename(c),
                    icon: const Icon(Icons.edit_outlined),
                  ),
                  IconButton(
                    tooltip: 'Delete ${c.name}',
                    onPressed: locked ? null : () => _delete(c, uses[c.id] ?? 0),
                    icon: const Icon(Icons.delete_outline),
                  ),
                ],
              ],
            ),
          TextField(
            controller: _name,
            maxLength: 50,
            enabled: !locked,
            onSubmitted: (_) => _add(),
            decoration: InputDecoration(
              labelText: 'New category',
              counterText: '',
              suffixIcon: IconButton(
                tooltip: 'Add category',
                onPressed: locked ? null : _add,
                icon: const Icon(Icons.add),
              ),
            ),
          ),
          StatusLine(_status),
        ],
      ),
    );
  }
}

class ReminderRules {
  const ReminderRules({
    required this.windowStart,
    required this.windowEnd,
    required this.perTask,
    required this.channels,
  });

  ReminderRules.of(Json prefs)
    : this(
        windowStart: prefs['windowStart'] as String,
        windowEnd: prefs['windowEnd'] as String,
        perTask: prefs['maxRemindersPerTask'] as int,
        channels: Channels.from(prefs['channels'])!,
      );

  final String windowStart;
  final String windowEnd;
  final int perTask;
  final Channels channels;

  bool get hasValidWindow => windowStart.compareTo(windowEnd) < 0;

  ReminderRules copyWith({String? windowStart, String? windowEnd, int? perTask, Channels? channels}) => ReminderRules(
    windowStart: windowStart ?? this.windowStart,
    windowEnd: windowEnd ?? this.windowEnd,
    perTask: perTask ?? this.perTask,
    channels: channels ?? this.channels,
  );
}

const Status _badWindow = (text: 'The delivery window must start before it ends.', isError: true);

class NotificationSettings extends StatefulWidget {
  const NotificationSettings({super.key});

  @override
  State<NotificationSettings> createState() => _NotificationSettingsState();
}

class _NotificationSettingsState extends State<NotificationSettings> {
  ReminderRules? _saved;
  ReminderRules? _rules;
  int _perDay = 0;
  Map<String, Json> _overrides = const {};
  bool _started = false;
  bool _busy = false;
  Status? _status;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    unawaited(_run((api) => api.get('/api/preferences'), null));
  }

  Future<void> _run(Future<Json> Function(ApiClient api) request, String? done) async {
    final (store, reminders) = (StoreScope.of(context), RemindersScope.of(context));
    setState(() {
      _busy = true;
      _status = null;
    });
    try {
      final body = await request(store.api);
      if (done != null) unawaited(reminders.refresh());
      if (!mounted) return;
      setState(() {
        final prefs = Map<String, dynamic>.from(body['preferences'] as Map);
        _saved = _rules = ReminderRules.of(prefs);
        _perDay = prefs['maxDailyReminders'] as int;
        if (body['categoryOverrides'] case final List<dynamic> list) _setOverrides(list);
        if (done != null) _status = success(done);
      });
    } on ApiException catch (error) {
      if (mounted) setState(() => _status = failure(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  void _setOverrides(List<dynamic> list) => _overrides = {for (final o in objects(list)) o['categoryId'] as String: o};

  Future<void> _save(ReminderRules rules) async {
    if (!rules.hasValidWindow) {
      setState(() => _status = _badWindow);
      return;
    }
    if (rules.channels.push) await _askPermission();
    if (!mounted) return;
    await _run(
      (api) => api.patch('/api/preferences', {
        'windowStart': rules.windowStart,
        'windowEnd': rules.windowEnd,
        'maxRemindersPerTask': rules.perTask,
        'maxDailyReminders': _perDay,
        'channels': rules.channels.toJson(),
      }),
      'Saved. Upcoming reminders will follow these settings.',
    );
  }

  Future<void> _askPermission() async {
    final allowed = await RemindersScope.of(context).allowNotifications();
    if (!allowed && mounted) say(context, 'Notifications for TaPS are blocked. Allow them in your device settings.');
  }

  Future<void> _reset() async {
    final agreed = await confirm(
      context,
      title: 'Reset reminders?',
      text: 'Notification settings and category overrides go back to the defaults.',
      action: 'Reset',
    );
    if (!agreed || !mounted) return;
    await _run(
      (api) => api.post('/api/preferences/notifications/reset'),
      'Notification settings are back to the defaults.',
    );
  }

  Future<void> _customize(Category category) async {
    final (store, reminders) = (StoreScope.of(context), RemindersScope.of(context));
    final list = await showDialog<List<dynamic>>(
      context: context,
      builder: (_) =>
          OverrideDialog(api: store.api, category: category, current: _overrides[category.id], defaults: _saved!),
    );
    if (list == null) return;
    if (mounted) setState(() => _setOverrides(list));
    unawaited(reminders.refresh());
  }

  String _summary(Json? override) {
    if (override == null) return 'Same as global';
    final channels = Channels.from(override['channels'])?.toJson();
    final summary = [
      if (override['windowStart'] != null) '${override['windowStart']}–${override['windowEnd']}',
      if (override['maxRemindersPerTask'] != null) '${override['maxRemindersPerTask']} per task',
      if (channels != null)
        channels.containsValue(true)
            ? [
                for (final (key, label, _) in _channelLabels)
                  if (channels[key] == true) label,
              ].join(', ')
            : 'no channels',
    ].join(' · ');
    return summary.isEmpty ? 'Same as global' : summary;
  }

  @override
  Widget build(BuildContext context) {
    final rules = _rules;
    if (rules == null) {
      return Panel(
        title: 'Reminders',
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (_busy) const Text('Loading settings…'),
            StatusLine(_status),
            if (!_busy)
              TextButton(
                onPressed: () => _run((api) => api.get('/api/preferences'), null),
                child: const Text('Try again'),
              ),
          ],
        ),
      );
    }
    return Column(
      children: [
        Panel(
          title: 'Reminders',
          description:
              'TaPS reminds you about tasks due in the next two weeks, timed around their priority and effort.',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              WindowFields(rules: rules, onChanged: (r) => setState(() => _rules = r)),
              NumberStepper(
                label: 'Reminders per task',
                value: rules.perTask,
                min: 0,
                max: 5,
                onChanged: (n) => setState(() => _rules = rules.copyWith(perTask: n)),
              ),
              NumberStepper(
                label: 'Reminders per day',
                value: _perDay,
                min: 0,
                max: 50,
                onChanged: (n) => setState(() => _perDay = n),
              ),
              ChannelSwitches(
                value: rules.channels,
                onChanged: (c) => setState(() => _rules = rules.copyWith(channels: c)),
              ),
              const SizedBox(height: 8),
              Wrap(
                spacing: 8,
                children: [
                  FilledButton(onPressed: _busy ? null : () => _save(rules), child: const Text('Save')),
                  TextButton(onPressed: _busy ? null : _reset, child: const Text('Reset to defaults')),
                ],
              ),
              StatusLine(_status),
            ],
          ),
        ),
        const SizedBox(height: 16),
        Panel(
          title: 'Reminders by category',
          description: 'Override the window, limit or channels for one category.',
          child: Column(
            children: [
              for (final c in StoreScope.of(context).categories)
                ListTile(
                  contentPadding: EdgeInsets.zero,
                  title: Text(c.name),
                  subtitle: Text(_summary(_overrides[c.id])),
                  trailing: const Icon(Icons.tune),
                  onTap: () => _customize(c),
                ),
            ],
          ),
        ),
      ],
    );
  }
}

class WindowFields extends StatelessWidget {
  const WindowFields({super.key, required this.rules, required this.onChanged});
  final ReminderRules rules;
  final ValueChanged<ReminderRules> onChanged;

  @override
  Widget build(BuildContext context) => Wrap(
    spacing: 8,
    runSpacing: 8,
    children: [
      ClockField(
        label: 'From',
        value: rules.windowStart,
        onChanged: (v) => onChanged(rules.copyWith(windowStart: v)),
      ),
      ClockField(
        label: 'Until',
        value: rules.windowEnd,
        midnightEnds: true,
        onChanged: (v) => onChanged(rules.copyWith(windowEnd: v)),
      ),
    ],
  );
}

class ChannelSwitches extends StatelessWidget {
  const ChannelSwitches({super.key, required this.value, required this.onChanged});
  final Channels value;
  final ValueChanged<Channels> onChanged;

  @override
  Widget build(BuildContext context) {
    final values = value.toJson();
    return Column(
      children: [
        for (final (key, label, hint) in _channelLabels)
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: Text(label),
            subtitle: Text(hint),
            value: values[key] as bool,
            onChanged: (on) => onChanged(Channels.from({...values, key: on})!),
          ),
      ],
    );
  }
}

class OverrideDialog extends StatefulWidget {
  const OverrideDialog({
    super.key,
    required this.api,
    required this.category,
    required this.current,
    required this.defaults,
  });
  final ApiClient api;
  final Category category;
  final Json? current;
  final ReminderRules defaults;

  @override
  State<OverrideDialog> createState() => _OverrideDialogState();
}

class _OverrideDialogState extends State<OverrideDialog> {
  late bool _ownWindow = widget.current?['windowStart'] != null;
  late bool _ownLimit = widget.current?['maxRemindersPerTask'] != null;
  late bool _ownChannels = widget.current?['channels'] != null;
  late ReminderRules _rules = widget.defaults.copyWith(
    windowStart: widget.current?['windowStart'] as String?,
    windowEnd: widget.current?['windowEnd'] as String?,
    perTask: widget.current?['maxRemindersPerTask'] as int?,
    channels: Channels.from(widget.current?['channels']),
  );
  bool _busy = false;
  Status? _status;

  Future<void> _finish({required bool reset}) async {
    if (!reset && _ownWindow && !_rules.hasValidWindow) {
      setState(() => _status = _badWindow);
      return;
    }
    setState(() => _busy = true);
    final path = '/api/preferences/categories/${widget.category.id}';
    try {
      if (reset) {
        await widget.api.delete(path);
      } else {
        await widget.api.put(path, {
          'windowStart': _ownWindow ? _rules.windowStart : null,
          'windowEnd': _ownWindow ? _rules.windowEnd : null,
          'maxRemindersPerTask': _ownLimit ? _rules.perTask : null,
          'channels': _ownChannels ? _rules.channels.toJson() : null,
        });
      }
      final body = await widget.api.get('/api/preferences');
      if (mounted) Navigator.pop(context, body['categoryOverrides'] as List<dynamic>);
    } on ApiException catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _status = failure(error);
      });
    }
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text('Reminders for ${widget.category.name}'),
    scrollable: true,
    content: Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('Own delivery window'),
          value: _ownWindow,
          onChanged: (on) => setState(() => _ownWindow = on),
        ),
        if (_ownWindow) WindowFields(rules: _rules, onChanged: (r) => setState(() => _rules = r)),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('Own reminders per task'),
          value: _ownLimit,
          onChanged: (on) => setState(() => _ownLimit = on),
        ),
        if (_ownLimit)
          NumberStepper(
            label: 'Reminders per task',
            value: _rules.perTask,
            min: 0,
            max: 5,
            onChanged: (n) => setState(() => _rules = _rules.copyWith(perTask: n)),
          ),
        SwitchListTile(
          contentPadding: EdgeInsets.zero,
          title: const Text('Own channels'),
          value: _ownChannels,
          onChanged: (on) => setState(() => _ownChannels = on),
        ),
        if (_ownChannels)
          ChannelSwitches(
            value: _rules.channels,
            onChanged: (c) => setState(() => _rules = _rules.copyWith(channels: c)),
          ),
        StatusLine(_status),
      ],
    ),
    actions: [
      if (widget.current != null)
        TextButton(onPressed: _busy ? null : () => _finish(reset: true), child: const Text('Use global settings')),
      TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
      FilledButton(onPressed: _busy ? null : () => _finish(reset: false), child: const Text('Save')),
    ],
  );
}
