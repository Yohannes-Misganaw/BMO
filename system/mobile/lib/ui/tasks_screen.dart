import 'dart:async';
import 'dart:math';

import 'package:flutter/material.dart';
import 'package:hugeicons/hugeicons.dart';
import 'package:intl/intl.dart';

import '../data/models.dart';
import '../data/views.dart';
import '../format.dart';
import 'app.dart';
import 'charts.dart';
import 'home_screen.dart';
import 'kit.dart';
import 'task_tile.dart';
import 'theme.dart';

typedef _Group = ({String label, bool isLate, bool showsTimeOnly, List<Task> tasks});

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
  final _closed = <String>{};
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
    final groups = <_Group>[
      if (isOrdered)
        (label: '', isLate: false, showsTimeOnly: false, tasks: shown)
      else
        for (final (:label, :isLate, :tasks) in groupTasks(shown, view: view, timezone: timezone, now: _now))
          (label: label, isLate: isLate, showsTimeOnly: label.isNotEmpty && !isLate, tasks: tasks),
      if (done.isNotEmpty) (label: 'Done today', isLate: false, showsTimeOnly: false, tasks: done),
    ].where((g) => g.tasks.isNotEmpty).toList();
    var left = _limit;
    var (listed, showing) = (0, 0);
    final lists = <Widget>[];
    for (final group in groups) {
      final hasTitle = group.label.isNotEmpty;
      final isOpen = !hasTitle || !_closed.contains(group.label);
      if (isOpen) listed += group.tasks.length;
      if (isOpen && left <= 0) continue;
      if (hasTitle) left -= 1;
      final tasks = isOpen ? group.tasks.take(left).toList() : const <Task>[];
      left -= tasks.length;
      showing += tasks.length;
      lists.add(_list(group, tasks, isOpen: isOpen));
    }
    final isCut = showing < listed;
    final toDo = shown.length + done.length;
    return CustomScrollView(
      controller: _scroll,
      slivers: [
        _box(
          PageTitle(
            'Tasks',
            actions: [
              RoundButton(
                tooltip: _isSearching ? 'Close search' : 'Search',
                icon: _isSearching ? HugeIcons.strokeRoundedCancel01 : HugeIcons.strokeRoundedSearch01,
                onPressed: _toggleSearch,
              ),
              RoundButton(
                tooltip: _filters.active == 0 ? 'Filter and sort' : 'Filter and sort, ${_filters.active} in use',
                icon: HugeIcons.strokeRoundedFilterHorizontal,
                count: _filters.active,
                countColor: Palette.of(context).good,
                onPressed: _openFilters,
              ),
            ],
          ),
          top: 6,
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
                prefixIcon: Icon(HugeIcons.strokeRoundedSearch01),
              ),
            ),
            top: 4,
          ),
        SliverToBoxAdapter(
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: contentWidth + 2 * pageEdge),
              child: SingleChildScrollView(
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.fromLTRB(12, 4, 12, 4),
                child: Row(
                  spacing: 2,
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
        if (view == TaskView.today && !narrowed && toDo > 0) _box(_DoneToday(done: done.length, total: toDo)),
        if (narrowed || groups.isEmpty || isCut)
          _box(
            Semantics(
              liveRegion: true,
              child: Inset(
                child: Text(
                  groups.isEmpty
                      ? (narrowed ? 'No tasks match. Try other words or clear the filters.' : _emptyText(view))
                      : isCut
                      ? 'Showing the first $showing of ${plural(listed, 'task')}'
                      : plural(shown.length, 'task'),
                  style: Theme.of(context).textTheme.bodySmall!.copyWith(fontSize: 15),
                ),
              ),
            ),
          ),
        ...lists,
        if (isCut)
          _box(
            OutlinedButton(onPressed: () => setState(() => _limit += _page), child: const Text('Show more')),
            top: 6,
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

  void _toggleGroup(String label) => setState(() {
    if (!_closed.remove(label)) _closed.add(label);
  });

  Widget _list(_Group group, List<Task> tasks, {required bool isOpen}) {
    final (:label, :isLate, :showsTimeOnly, tasks: _) = group;
    final p = Palette.of(context);
    final offset = label.isEmpty ? 0 : 1;
    final places = {for (final (index, task) in tasks.indexed) ValueKey(task.id): index + offset};
    return SliverLayoutBuilder(
      key: ValueKey('list $label'),
      builder: (context, box) => SliverPadding(
        padding: EdgeInsets.fromLTRB(
          max(pageEdge, (box.crossAxisExtent - contentWidth) / 2),
          6,
          max(pageEdge, (box.crossAxisExtent - contentWidth) / 2),
          0,
        ),
        sliver: DecoratedSliver(
          decoration: groupDecoration(context),
          sliver: SliverPadding(
            padding: const EdgeInsets.all(4),
            sliver: SliverList.separated(
              itemCount: tasks.length + offset,
              findItemIndexCallback: (key) => places[key],
              separatorBuilder: (_, _) => const SizedBox(height: 4),
              itemBuilder: (_, index) {
                if (index >= offset) {
                  final task = tasks[index - offset];
                  return TaskTile(key: ValueKey(task.id), task: task, now: _now, showsTimeOnly: showsTimeOnly);
                }
                return MergeSemantics(
                  key: ValueKey('group $label'),
                  child: Semantics(
                    button: true,
                    expanded: isOpen,
                    child: Material(
                      type: MaterialType.transparency,
                      child: InkWell(
                        onTap: () => _toggleGroup(label),
                        borderRadius: BorderRadius.circular(24),
                        child: ConstrainedBox(
                          constraints: const BoxConstraints(minHeight: 48),
                          child: GroupHeader(
                            label,
                            count: group.tasks.length,
                            color: isLate ? p.bad : null,
                            trailing: Icon(
                              isOpen ? HugeIcons.strokeRoundedArrowUp01 : HugeIcons.strokeRoundedArrowDown01,
                              color: p.ink2,
                            ),
                          ),
                        ),
                      ),
                    ),
                  ),
                );
              },
            ),
          ),
        ),
      ),
    );
  }

  Widget _box(Widget child, {double top = 0}) => SliverToBoxAdapter(
    child: Centered(
      child: Padding(
        padding: EdgeInsets.only(top: top),
        child: child,
      ),
    ),
  );
}

class _DoneToday extends StatelessWidget {
  const _DoneToday({required this.done, required this.total});
  final int done;
  final int total;

  @override
  Widget build(BuildContext context) => Surface(
    padding: const EdgeInsets.all(18),
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      spacing: 12,
      children: [
        TitleLine(
          title: Text('$done of $total done today', style: Theme.of(context).textTheme.titleSmall),
          note: '${(done / total * 100).round()}%',
          noteStyle: monoStyle(14),
        ),
        TickBar(value: done / total, height: 18),
      ],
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
        IconButton(
          tooltip: 'Clear: $label',
          onPressed: () => onChanged(null),
          icon: const Icon(HugeIcons.strokeRoundedCancel01),
        ),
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
        icon: menuArrow,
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
        icon: menuArrow,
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
        icon: menuArrow,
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
        icon: menuArrow,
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
