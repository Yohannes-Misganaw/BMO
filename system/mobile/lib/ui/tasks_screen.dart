import 'dart:async';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../data/changes.dart';
import '../data/models.dart';
import '../data/views.dart';
import '../format.dart';
import 'app.dart';
import 'kit.dart';
import 'overview.dart';
import 'quick_add.dart';
import 'task_tile.dart';

class TasksScreen extends StatefulWidget {
  const TasksScreen({super.key});

  @override
  State<TasksScreen> createState() => _TasksScreenState();
}

class _TasksScreenState extends State<TasksScreen> {
  static const _page = 100;
  final _search = TextEditingController();
  TaskView _view = TaskView.today;
  Filters _filters = const Filters();
  int _limit = _page;
  DateTime _now = DateTime.now();
  late final Timer _clock;

  @override
  void initState() {
    super.initState();
    _clock = Timer.periodic(const Duration(minutes: 1), (_) => setState(() => _now = DateTime.now()));
  }

  @override
  void dispose() {
    _clock.cancel();
    _search.dispose();
    super.dispose();
  }

  void _toggle(Task task) {
    final done = !task.isCompleted;
    StoreScope.of(context).edit([
      Edit.update(task.id, {'isCompleted': done}),
    ]);
    if (done) {
      say(
        context,
        task.recurrence == null ? 'Done: “${task.title}”' : 'Done. “${task.title}” will come back on its next date.',
      );
    }
  }

  Future<void> _delete(Task task) async {
    final store = StoreScope.of(context);
    final agreed = await confirm(
      context,
      title: 'Delete this task?',
      text: '“${task.title}”${task.dueAt == null ? '' : ', due ${formatDateTime(task.dueAt!)}'}, will be removed.',
      action: 'Delete',
    );
    if (agreed) store.edit([Edit.delete(task.id)]);
  }

  Future<void> _openFilters() async {
    final next = await showModalBottomSheet<Filters>(
      context: context,
      isScrollControlled: true,
      showDragHandle: true,
      builder: (_) => FilterSheet(initial: _filters),
    );
    if (next == null) return;
    setState(() {
      _filters = next;
      _limit = _page;
    });
  }

  void _choose(TaskView view) => setState(() {
    _view = view;
    _limit = _page;
  });

  @override
  Widget build(BuildContext context) {
    final store = StoreScope.of(context);
    final timezone = SessionScope.of(context).user?.timezone ?? 'UTC';
    if (!store.ready) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.all(24),
          child: Text(
            store.online ? 'Loading your tasks…' : 'Connect to the internet once to load your tasks onto this device.',
            textAlign: TextAlign.center,
          ),
        ),
      );
    }
    final shown = selectTasks(
      store.tasks.values,
      view: _view,
      timezone: timezone,
      now: _now,
      search: _search.text,
      filters: _filters,
    );
    final narrowed = _search.text.trim().isNotEmpty || _filters.active > 0;
    final visible = shown.take(_limit).toList();
    return CustomScrollView(
      slivers: [
        _box(
          Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              for (final notice in store.notices)
                Padding(
                  padding: const EdgeInsets.only(bottom: 8),
                  child: Callout(
                    text: notice.text,
                    actions: [TextButton(onPressed: () => store.dismiss(notice), child: const Text('Got it'))],
                  ),
                ),
              Overview(now: _now, onToggle: _toggle, onSelectView: _choose),
              const SizedBox(height: 24),
              Semantics(
                header: true,
                child: Text('What needs doing?', style: Theme.of(context).textTheme.headlineSmall),
              ),
              const SizedBox(height: 12),
              const QuickAdd(),
              const SizedBox(height: 12),
              SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                child: Row(
                  children: [
                    for (final v in TaskView.values)
                      Padding(
                        padding: const EdgeInsets.only(right: 8),
                        child: ChoiceChip(label: Text(v.label), selected: _view == v, onSelected: (_) => _choose(v)),
                      ),
                  ],
                ),
              ),
              const SizedBox(height: 12),
              Row(
                children: [
                  Expanded(
                    child: TextField(
                      controller: _search,
                      onChanged: (_) => setState(() => _limit = _page),
                      decoration: const InputDecoration(labelText: 'Search', prefixIcon: Icon(Icons.search)),
                    ),
                  ),
                  const SizedBox(width: 8),
                  OutlinedButton(
                    onPressed: _openFilters,
                    child: Text(_filters.active == 0 ? 'Filters' : 'Filters (${_filters.active})'),
                  ),
                ],
              ),
              const SizedBox(height: 12),
              Semantics(
                liveRegion: true,
                child: Text(
                  shown.isEmpty
                      ? (narrowed
                            ? 'No tasks match. Try other words or clear the filters.'
                            : 'Nothing here. Add a task above.')
                      : shown.length > _limit
                      ? 'Showing $_limit of ${shown.length} tasks'
                      : plural(shown.length, 'task'),
                  style: Theme.of(context).textTheme.bodySmall,
                ),
              ),
            ],
          ),
        ),
        SliverList.builder(
          itemCount: visible.length,
          findChildIndexCallback: (key) {
            final index = visible.indexWhere((t) => ValueKey(t.id) == key);
            return index < 0 ? null : index;
          },
          itemBuilder: (_, index) => Center(
            key: ValueKey(visible[index].id),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 760),
              child: Padding(
                padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
                child: Card(
                  child: TaskTile(task: visible[index], now: _now, onToggle: _toggle, onDelete: _delete),
                ),
              ),
            ),
          ),
        ),
        if (shown.length > _limit)
          _box(OutlinedButton(onPressed: () => setState(() => _limit += _page), child: const Text('Show more'))),
      ],
    );
  }

  Widget _box(Widget child) => SliverToBoxAdapter(
    child: Center(
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 760),
        child: Padding(padding: const EdgeInsets.all(16), child: child),
      ),
    ),
  );
}

class FilterSheet extends StatefulWidget {
  const FilterSheet({super.key, required this.initial});
  final Filters initial;

  @override
  State<FilterSheet> createState() => _FilterSheetState();
}

class _FilterSheetState extends State<FilterSheet> {
  late String? _category = widget.initial.categoryId;
  late String? _tag = widget.initial.tag;
  late PriorityLevel? _priority = widget.initial.priority;
  late DateTime? _from = widget.initial.dueFrom;
  late DateTime? _to = widget.initial.dueTo;
  late TaskSort? _sort = widget.initial.sort;
  late bool _descending = widget.initial.descending;

  Widget _date(String label, DateTime? value, ValueChanged<DateTime?> onChanged) => Row(
    children: [
      Expanded(
        child: OutlinedButton(
          onPressed: () async {
            final now = DateTime.now();
            final picked = await showDatePicker(
              context: context,
              initialDate: value ?? now,
              firstDate: DateTime(now.year - 10),
              lastDate: DateTime(now.year + 20),
              helpText: label,
            );
            if (picked != null) onChanged(picked);
          },
          child: Text(value == null ? label : '$label ${DateFormat.yMMMd().format(value)}'),
        ),
      ),
      if (value != null)
        IconButton(tooltip: 'Clear: $label', onPressed: () => onChanged(null), icon: const Icon(Icons.clear)),
    ],
  );

  @override
  Widget build(BuildContext context) {
    final store = StoreScope.of(context);
    final tags = tagsByUse(store.tasks.values);
    final category = store.categories.any((c) => c.id == _category) ? _category : null;
    final tag = tags.where((t) => t.toLowerCase() == _tag?.toLowerCase()).firstOrNull;
    final fields = [
      DropdownButtonFormField<String?>(
        isExpanded: true,
        initialValue: category,
        decoration: const InputDecoration(labelText: 'Category'),
        items: [
          const DropdownMenuItem(child: Text('Any')),
          for (final c in store.categories) DropdownMenuItem(value: c.id, child: Text(c.name)),
        ],
        onChanged: (value) => setState(() => _category = value),
      ),
      DropdownButtonFormField<String?>(
        isExpanded: true,
        initialValue: tag,
        decoration: const InputDecoration(labelText: 'Tag'),
        items: [
          const DropdownMenuItem(child: Text('Any')),
          for (final t in tags) DropdownMenuItem(value: t, child: Text('#$t')),
        ],
        onChanged: (value) => setState(() => _tag = value),
      ),
      DropdownButtonFormField<PriorityLevel?>(
        isExpanded: true,
        initialValue: _priority,
        decoration: const InputDecoration(labelText: 'Priority'),
        items: [
          const DropdownMenuItem(child: Text('Any')),
          for (final p in PriorityLevel.values) DropdownMenuItem(value: p, child: Text(p.label)),
        ],
        onChanged: (value) => _priority = value,
      ),
      _date('Due from', _from, (value) => setState(() => _from = value)),
      _date('Due until', _to, (value) => setState(() => _to = value)),
      DropdownButtonFormField<TaskSort?>(
        isExpanded: true,
        initialValue: _sort,
        decoration: const InputDecoration(labelText: 'Sort by'),
        items: [
          const DropdownMenuItem(child: Text('Best match')),
          for (final s in TaskSort.values) DropdownMenuItem(value: s, child: Text(s.label)),
        ],
        onChanged: (value) => setState(() {
          _sort = value;
          _descending = value == TaskSort.priority || value == TaskSort.created;
        }),
      ),
      if (_sort != null)
        SwitchListTile(
          title: const Text('Highest or latest first'),
          value: _descending,
          onChanged: (value) => setState(() => _descending = value),
          contentPadding: EdgeInsets.zero,
        ),
      Wrap(
        alignment: WrapAlignment.end,
        spacing: 8,
        children: [
          TextButton(onPressed: () => Navigator.pop(context, const Filters()), child: const Text('Clear all')),
          FilledButton(
            onPressed: () => Navigator.pop(
              context,
              Filters(
                categoryId: category,
                tag: tag,
                priority: _priority,
                dueFrom: _from,
                dueTo: _to,
                sort: _sort,
                descending: _descending,
              ),
            ),
            child: const Text('Apply'),
          ),
        ],
      ),
    ];
    return SafeArea(
      child: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(16, 0, 16, 16 + MediaQuery.viewInsetsOf(context).bottom),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [for (final f in fields) Padding(padding: const EdgeInsets.only(bottom: 12), child: f)],
        ),
      ),
    );
  }
}
