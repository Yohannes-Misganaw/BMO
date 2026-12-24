import 'package:intl/intl.dart';
import 'package:timezone/timezone.dart' as tz;

import 'models.dart';
import 'zoned.dart';

enum TaskView {
  today('Today'),
  upcoming('Upcoming'),
  overdue('Overdue'),
  all('All open'),
  completed('Completed');

  const TaskView(this.label);
  final String label;
}

enum TaskSort {
  priority('Priority'),
  due('Due date'),
  created('Date added'),
  title('Title');

  const TaskSort(this.label);
  final String label;
}

enum PriorityLevel {
  high('High', 70, 101),
  medium('Medium', 40, 70),
  low('Low', 0, 40);

  const PriorityLevel(this.label, this.from, this.below);
  final String label;
  final double from;
  final double below;

  static PriorityLevel of(double score) => values.firstWhere((l) => score >= l.from);
}

class Filters {
  const Filters({
    this.categoryId,
    this.tag,
    this.priority,
    this.dueFrom,
    this.dueTo,
    this.sort,
    this.descending = false,
  });

  final String? categoryId;
  final String? tag;
  final PriorityLevel? priority;
  final DateTime? dueFrom;
  final DateTime? dueTo;
  final TaskSort? sort;
  final bool descending;

  int get active => [categoryId, tag, priority, dueFrom, dueTo].nonNulls.length;
}

class _Days {
  _Days(DateTime now, String timezone)
    : today = startOfDay(now, timezone, 0),
      tomorrow = startOfDay(now, timezone, 1),
      nextWeek = startOfDay(now, timezone, 8);
  final DateTime today;
  final DateTime tomorrow;
  final DateTime nextWeek;
}

bool _inView(Task task, TaskView view, DateTime now, _Days days) {
  if (view == TaskView.completed) return task.isCompleted;
  if (task.isCompleted) return false;
  if (view == TaskView.all) return true;
  final due = task.dueAt;
  if (due == null) return false;
  return switch (view) {
    TaskView.today => due.isBefore(days.tomorrow),
    TaskView.overdue => due.isBefore(now),
    _ => !due.isBefore(days.tomorrow) && due.isBefore(days.nextWeek),
  };
}

final _spaces = RegExp(r'\s+');

int _relevance(Task task, List<String> words) {
  final title = task.title.toLowerCase();
  final titleWords = title.split(_spaces);
  final description = (task.description ?? '').toLowerCase();
  final tags = [for (final t in task.tags) t.toLowerCase()];
  var score = 0;
  for (final word in words) {
    if (titleWords.contains(word)) {
      score += 4;
    } else if (title.contains(word)) {
      score += 3;
    } else if (tags.any((t) => t.contains(word))) {
      score += 2;
    } else if (description.contains(word)) {
      score += 1;
    } else {
      return 0;
    }
  }
  return score;
}

Comparator<Task> _compareBy(TaskSort key, bool descending) {
  final direction = descending ? -1 : 1;
  if (key == TaskSort.title) {
    return (a, b) => direction * a.title.toLowerCase().compareTo(b.title.toLowerCase());
  }
  num? value(Task t) => switch (key) {
    TaskSort.priority => t.priorityScore,
    TaskSort.due => t.dueAt?.millisecondsSinceEpoch,
    _ => t.createdAt.millisecondsSinceEpoch,
  };
  return (a, b) {
    final (x, y) = (value(a), value(b));
    if (x == null || y == null) return x == y ? 0 : (x == null ? 1 : -1);
    return direction * x.compareTo(y);
  };
}

int _newestFirst(Task a, Task b) {
  final byTime = b.createdAt.compareTo(a.createdAt);
  return byTime != 0 ? byTime : a.id.compareTo(b.id);
}

List<Task> selectTasks(
  Iterable<Task> tasks, {
  required TaskView view,
  required String timezone,
  required DateTime now,
  String search = '',
  Filters filters = const Filters(),
}) {
  final days = _Days(now, timezone);
  final words = [
    for (final w in search.toLowerCase().replaceAll('#', ' ').split(_spaces))
      if (w.isNotEmpty) w,
  ];
  final from = filters.dueFrom == null ? null : startOfDate(filters.dueFrom!, timezone);
  final to = filters.dueTo == null ? null : startOfDate(filters.dueTo!, timezone, 1);
  final tag = filters.tag?.toLowerCase();
  final ranks = <String, int>{};
  final chosen = <Task>[];
  for (final task in tasks) {
    if (!_inView(task, view, now, days)) continue;
    if (filters.categoryId != null && task.categoryId != filters.categoryId) continue;
    if (tag != null && !task.tags.any((t) => t.toLowerCase() == tag)) continue;
    if (filters.priority case final level? when task.priorityScore < level.from || task.priorityScore >= level.below) {
      continue;
    }
    final due = task.dueAt;
    if (from != null && (due == null || due.isBefore(from))) continue;
    if (to != null && (due == null || !due.isBefore(to))) continue;
    if (words.isNotEmpty) {
      final rank = _relevance(task, words);
      if (rank == 0) continue;
      ranks[task.id] = rank;
    }
    chosen.add(task);
  }

  final Comparator<Task> primary;
  if (filters.sort case final sort?) {
    primary = _compareBy(sort, filters.descending);
  } else if (words.isNotEmpty) {
    primary = (a, b) => ranks[b.id]!.compareTo(ranks[a.id]!);
  } else if (view == TaskView.completed) {
    primary = (a, b) => (b.completedAt ?? b.createdAt).compareTo(a.completedAt ?? a.createdAt);
  } else {
    primary = _compareBy(TaskSort.priority, true);
  }
  return chosen..sort((a, b) {
    final order = primary(a, b);
    return order != 0 ? order : _newestFirst(a, b);
  });
}

typedef TaskGroup = ({String label, bool isLate, List<Task> tasks});

List<TaskGroup> groupTasks(
  List<Task> tasks, {
  required TaskView view,
  required String timezone,
  required DateTime now,
}) {
  if (view == TaskView.today) {
    return [
      for (final (label, isLate) in [('Overdue', true), ('Due today', false)])
        if ([
              for (final t in tasks)
                if (t.isLate(now) == isLate) t,
            ]
            case final found when found.isNotEmpty)
          (label: label, isLate: isLate, tasks: found),
    ];
  }
  if (view != TaskView.upcoming) return [if (tasks.isNotEmpty) (label: '', isLate: false, tasks: tasks)];
  final location = locationOf(timezone);
  final name = DateFormat('EEEE, MMM d');
  final days = <String, List<Task>>{};
  for (final task in [...tasks]..sort(_compareBy(TaskSort.due, false))) {
    days.putIfAbsent(name.format(tz.TZDateTime.from(task.dueAt!, location)), () => []).add(task);
  }
  return [for (final MapEntry(:key, :value) in days.entries) (label: key, isLate: false, tasks: value)];
}

List<Task> doneToday(Iterable<Task> tasks, String timezone, DateTime now) {
  final today = startOfDay(now, timezone, 0);
  return [
    for (final t in tasks)
      if (t.isCompleted && t.completedAt != null && !t.completedAt!.isBefore(today)) t,
  ]..sort((a, b) => b.completedAt!.compareTo(a.completedAt!));
}

typedef TaskCounts = ({int pending, int completedToday, int overdue, int upcoming});

TaskCounts countTasks(Iterable<Task> tasks, String timezone, DateTime now) {
  final days = _Days(now, timezone);
  var (pending, completedToday, overdue, upcoming) = (0, 0, 0, 0);
  for (final task in tasks) {
    if (task.isCompleted) {
      if (task.completedAt != null && !task.completedAt!.isBefore(days.today)) completedToday += 1;
      continue;
    }
    pending += 1;
    if (_inView(task, TaskView.overdue, now, days)) overdue += 1;
    if (_inView(task, TaskView.upcoming, now, days)) upcoming += 1;
  }
  return (pending: pending, completedToday: completedToday, overdue: overdue, upcoming: upcoming);
}

bool isAnyDueWithinWeek(Iterable<Task> tasks, DateTime now) {
  final limit = now.add(const Duration(days: 7));
  return tasks.any((t) => !t.isCompleted && t.dueAt != null && t.dueAt!.isBefore(limit));
}

List<Task> nextDeadlines(Iterable<Task> tasks, DateTime now, int limit) {
  final open = [
    for (final t in tasks)
      if (!t.isCompleted && t.dueAt != null && !t.dueAt!.isBefore(now)) t,
  ]..sort(_compareBy(TaskSort.due, false));
  return open.take(limit).toList();
}

List<String> tagsByUse(Iterable<Task> tasks) {
  final uses = <String, (String, int)>{};
  for (final task in tasks) {
    for (final name in task.tags) {
      final (known, count) = uses[name.toLowerCase()] ?? (name, 0);
      uses[name.toLowerCase()] = (known, count + 1);
    }
  }
  final sorted = uses.values.toList()
    ..sort((a, b) => a.$2 != b.$2 ? b.$2.compareTo(a.$2) : a.$1.toLowerCase().compareTo(b.$1.toLowerCase()));
  return [for (final (name, _) in sorted) name];
}
