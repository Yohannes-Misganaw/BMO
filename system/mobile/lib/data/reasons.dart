import 'package:timezone/timezone.dart' as tz;

import '../format.dart';
import 'models.dart';
import 'zoned.dart';

String greeting(DateTime now, String timezone) {
  final hour = tz.TZDateTime.from(now, locationOf(timezone)).hour;
  if (hour < 12) return 'Good morning';
  return hour < 18 ? 'Good afternoon' : 'Good evening';
}

String today(DateTime now, String timezone) => formatDay(tz.TZDateTime.from(now, locationOf(timezone)));

String _deadline(DateTime? dueAt, DateTime now) {
  if (dueAt == null) return 'No due date, so time does not push it up.';
  final hours = dueAt.difference(now).inMilliseconds / Duration.millisecondsPerHour;
  if (hours <= 0) return 'The due date has passed, which pushes it up the most.';
  if (hours < 1.5) return 'Due within the hour or so.';
  if (hours < 48) return 'Due in ${hours.round()} hours, and it climbs until then.';
  return 'Due in ${(hours / 24).round()} days, and it climbs as the day gets closer.';
}

String _importance(int importance) {
  final label = importanceLabels[importance - 1].toLowerCase();
  if (importance > 3) return 'Marked $label, which pushes it up.';
  return importance == 3 ? 'Marked normal.' : 'Marked $label, which holds it down.';
}

String _length(DateTime? dueAt, int minutes, DateTime now) {
  final takes = 'It takes about ${formatMinutes(minutes)}';
  if (dueAt == null || !dueAt.isAfter(now)) return '$takes.';
  final left = dueAt.difference(now).inMinutes / 60;
  final isLarge = minutes / 60 / (left < 1 ? 1 : left) >= 0.125;
  return isLarge ? '$takes, a large part of the time left.' : '$takes, which fits before it is due.';
}

String priorityReason({
  required DateTime? dueAt,
  required int importance,
  required int? minutes,
  required DateTime now,
}) => [
  _deadline(dueAt, now),
  _importance(importance),
  if (minutes != null && minutes > 0) _length(dueAt, minutes, now),
].join(' ');

const _assumedMinutes = 30;

int plannedMinutes(Iterable<Task> tasks) => tasks.fold(0, (sum, t) => sum + (t.estimatedMinutes ?? _assumedMinutes));

String? focusReason(Task task, String? rationale, DateTime now) {
  if (task.isCompleted && task.completedAt != null) return 'Finished, ${formatShortDue(task.completedAt!, now)}';
  if (rationale != null) return rationale;
  if (task.dueAt == null) return null;
  return '${task.isLate(now) ? 'Overdue since' : 'Due'} ${formatDateTime(task.dueAt!)}';
}
