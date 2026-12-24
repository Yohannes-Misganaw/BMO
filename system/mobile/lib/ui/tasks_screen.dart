import 'dart:async';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';

import '../data/models.dart';
import '../data/views.dart';
import '../format.dart';
import 'app.dart';
import 'home_screen.dart';
import 'kit.dart';
import 'task_tile.dart';
import 'theme.dart';

sealed class _Row {
  const _Row();
}

class _GroupRow extends _Row {
  const _GroupRow(this.label, this.count, {required this.isLate});
  final String label;
  final int count;
  final bool isLate;
}

class _TaskRow extends _Row {
  const _TaskRow(this.task, {this.showsTimeOnly = false});
  final Task task;
  final bool showsTimeOnly;
}

class TasksScreen extends StatefulWidget {
  const TasksScreen({super.key, required this.view});
  final ValueNotifier<TaskView> view;

  @override
  State<TasksScreen> createState() => _TasksScreenState();
}

class _TasksScreenState extends State<TasksScreen> {
  static const _page = 100;
  final _search = TextEditingController();
  final _scroll = ScrollController();
  Filters _filters = const Filters();
  int _limit = _page;
  bool _isSearching = false;
  DateTime _now = DateTime.now();
  late final Timer _clock;

  @override
  void initState() {
    super.initState();
    widget.view.addListener(_viewChanged);
    _clock = Timer.periodic(const Duration(minutes: 1), (_) => setState(() => _now = DateTime.now()));
  }

  @override
  void dispose() {
    widget.view.removeListener(_viewChanged);
    _clock.cancel();
    _search.dispose();
    _scroll.dispose();
    super.dispose();
  }

  void _viewChanged() {
    setState(() => _limit = _page);
    if (_scroll.hasClients) _scroll.jumpTo(0);
  }

  void _toggleSearch() => setState(() {
    _isSearching = !_isSearching;
    if (_isSearching) return;
    _search.clear();
    _limit = _page;
  });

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

  @override
  Widget build(BuildContext context) {
    final store = StoreScope.of(context);
    final timezone = SessionScope.of(context).user?.timezone ?? 'UTC';
    if (!store.ready) return const NotLoaded();
    final view = widget.view.value;
    final shown = selectTasks(
      store.tasks.values,
      view: view,
      timezone: timezone,
      now: _now,
      search: _search.text,
      filters: _filters,
    );
    final overdue = countTasks(store.tasks.values, timezone, _now).overdue;
    final narrowed = _search.text.trim().isNotEmpty || _filters.active > 0;
    final done = view == TaskView.today && !narrowed ? doneToday(store.tasks.values, timezone, _now) : const <Task>[];
    final isOrdered = _search.text.trim().isNotEmpty || _filters.sort != null;
    final groups = isOrdered
        ? [(label: '', isLate: false, tasks: shown)]
        : groupTasks(shown, view: view, timezone: timezone, now: _now);
    final rows = <_Row>[
      for (final group in groups) ...[
        if (group.label.isNotEmpty) _GroupRow(group.label, group.tasks.length, isLate: group.isLate),
        for (final task in group.tasks) _TaskRow(task, showsTimeOnly: group.label.isNotEmpty && !group.isLate),
      ],
      if (done.isNotEmpty) _GroupRow('Done today', done.length, isLate: false),
      for (final task in done) _TaskRow(task),
    ];
    final visible = rows.take(_limit).toList();
    final total = shown.length + done.length;
    final showing = visible.whereType<_TaskRow>().length;
    final keys = {
      for (final (index, row) in visible.indexed)
        if (row is _TaskRow) ValueKey(row.task.id): index,
    };
    return CustomScrollView(
      controller: _scroll,
      slivers: [
        _box(
          PageTitle(
            'Tasks',
            actions: [
              RoundButton(
                tooltip: _isSearching ? 'Close search' : 'Search',
                icon: _isSearching ? Icons.close_rounded : Icons.search_rounded,
                onPressed: _toggleSearch,
              ),
              RoundButton(
                tooltip: _filters.active == 0 ? 'Filter and sort' : 'Filter and sort, ${_filters.active} in use',
                icon: Icons.tune_rounded,
                count: _filters.active,
                countColor: Palette.of(context).good,
                onPressed: _openFilters,
              ),
            ],
          ),
          top: 10,
        ),
        if (_isSearching)
          _box(
            TextField(
              controller: _search,
              autofocus: true,
              onChanged: (_) => setState(() => _limit = _page),
              decoration: const InputDecoration(
                labelText: 'Search',
                hintText: 'Words from a title, note or tag',
                prefixIcon: Icon(Icons.search_rounded),
              ),
            ),
            top: 12,
          ),
        SliverToBoxAdapter(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: contentWidth + 36),
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.fromLTRB(18, 8, 18, 4),
                child: Row(
                  children: [
                    for (final v in TaskView.values)
                      Choice(
                        label: v == TaskView.overdue && overdue > 0
                            ? Text.rich(
                                TextSpan(
                                  text: '${v.label} ',
                                  children: [TextSpan(text: '$overdue', style: monoStyle(12))],
                                ),
                              )
                            : Text(v.label),
                        isSelected: view == v,
                        onSelected: () => widget.view.value = v,
                      ),
                  ],
                ),
              ),
            ),
          ),
        ),
        if (narrowed || rows.isEmpty || rows.length > _limit)
          _box(
            Semantics(
              liveRegion: true,
              child: Text(switch (rows) {
                [] when narrowed => 'No tasks match. Try other words or clear the filters.',
                [] => _emptyText(view),
                _ when rows.length > _limit => 'Showing the first $showing of ${plural(total, 'task')}',
                _ => plural(shown.length, 'task'),
              }, style: Theme.of(context).textTheme.bodySmall!.copyWith(fontSize: 15)),
            ),
            top: 8,
          ),
        SliverList.builder(
          itemCount: visible.length,
          findChildIndexCallback: (key) => keys[key],
          itemBuilder: (_, index) => switch (visible[index]) {
            _GroupRow(:final label, :final count, :final isLate) => Centered(
              key: ValueKey('group $label'),
              child: _GroupTitle(label: label, count: count, isLate: isLate),
            ),
            _TaskRow(:final task, :final showsTimeOnly) => Centered(
              key: ValueKey(task.id),
              child: Padding(
                padding: const EdgeInsets.only(top: 10),
                child: TaskTile(task: task, now: _now, showsTimeOnly: showsTimeOnly),
              ),
            ),
          },
        ),
        if (rows.length > _limit)
          _box(
            OutlinedButton(onPressed: () => setState(() => _limit += _page), child: const Text('Show more')),
            top: 14,
          ),
        SliverPadding(padding: EdgeInsets.only(bottom: 24 + MediaQuery.paddingOf(context).bottom)),
      ],
    );
  }

  String _emptyText(TaskView view) => switch (view) {
    TaskView.today => 'Nothing due today. Use the plus button to add a task.',
    TaskView.upcoming => 'Nothing due in the week ahead.',
    TaskView.overdue => 'Nothing is overdue.',
    TaskView.all => 'No open tasks. Use the plus button to add one.',
    TaskView.completed => 'Finished tasks show up here.',
  };

  Widget _box(Widget child, {double top = 0}) => SliverToBoxAdapter(
    child: Centered(
      child: Padding(
        padding: EdgeInsets.only(top: top),
        child: child,
      ),
    ),
  );
}

class _GroupTitle extends StatelessWidget {
  const _GroupTitle({required this.label, required this.count, required this.isLate});
  final String label;
  final int count;
  final bool isLate;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return Padding(
      padding: const EdgeInsets.only(top: 14, left: 2),
      child: Semantics(
        header: true,
        child: Text.rich(
          TextSpan(
            text: '$label ',
            children: [
              TextSpan(
                text: '$count',
                style: monoStyle(14, color: isLate ? p.bad : p.ink2),
              ),
            ],
          ),
          style: Theme.of(context).textTheme.titleSmall!.copyWith(color: isLate ? p.bad : null),
        ),
      ),
    );
  }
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
        IconButton(tooltip: 'Clear: $label', onPressed: () => onChanged(null), icon: const Icon(Icons.close_rounded)),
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
        padding: EdgeInsets.fromLTRB(18, 0, 18, 16 + MediaQuery.viewInsetsOf(context).bottom),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          mainAxisSize: MainAxisSize.min,
          children: [for (final f in fields) Padding(padding: const EdgeInsets.only(bottom: 12), child: f)],
        ),
      ),
    );
  }
}
