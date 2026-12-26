import 'package:flutter/material.dart' show DateUtils;
import 'package:intl/intl.dart';

import 'data/models.dart';

const importanceLabels = ['Trivial', 'Low', 'Normal', 'High', 'Critical'];
const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

String formatDateTime(DateTime at) => DateFormat('EEE, MMM d,').add_jm().format(at.toLocal());

String formatDate(DateTime at) => DateFormat.yMMMMd().format(at.toLocal());

String formatTime(DateTime at) => DateFormat.jm().format(at.toLocal());

String formatDay(DateTime at) => DateFormat('EEEE d MMMM').format(at);

String formatShortDue(DateTime at, DateTime now) {
  final (due, today) = (at.toLocal(), now.toLocal());
  if (DateUtils.isSameDay(due, today)) return 'Today ${formatTime(at)}';
  final isNear = due.difference(today).abs() < const Duration(days: 6);
  return (isNear ? DateFormat.E() : DateFormat.MMMd()).add_jm().format(due);
}

String? formatMinutes(int? minutes) {
  if (minutes == null || minutes == 0) return null;
  if (minutes < 60) return '$minutes min';
  final rest = minutes % 60;
  return '${minutes ~/ 60} h${rest == 0 ? '' : ' ${'$rest'.padLeft(2, '0')}'}';
}

String? recurrenceLabel(Recurrence? rule) {
  if (rule == null) return null;
  final (single, plural) = switch (rule.unit) {
    'day' => ('Daily', 'days'),
    'week' => ('Weekly', 'weeks'),
    _ => ('Monthly', 'months'),
  };
  return rule.interval == 1 ? single : 'Every ${rule.interval} $plural';
}

String formatLead(num? hours) {
  if (hours == null) return '–';
  if (hours < 1) return 'Under 1 h';
  if (hours < 48) return '${hours.round()} h';
  return '${(hours / 24).toStringAsFixed(1)} days';
}

String plural(int count, String one, [String? many]) => '$count ${count == 1 ? one : many ?? '${one}s'}';

String describeDevice(String? userAgent) {
  if (userAgent == null || userAgent.isEmpty) return 'Unknown device';
  String? match(Map<String, String> names) =>
      names.entries.where((e) => RegExp(e.key).hasMatch(userAgent)).firstOrNull?.value;
  final app = userAgent.startsWith(RegExp('(BMO|TaPS)/'))
      ? 'BMO app'
      : match({
          r'Edg(iOS|A)?/': 'Edge',
          r'(Firefox|FxiOS)/': 'Firefox',
          r'(Chrome|CriOS)/': 'Chrome',
          'Safari/': 'Safari',
        });
  final system = match({
    'Android': 'Android',
    'iPhone|iPad': 'iOS',
    'Windows': 'Windows',
    'Mac OS X': 'macOS',
    'Linux': 'Linux',
  });
  if (app == null) return userAgent.length > 60 ? userAgent.substring(0, 60) : userAgent;
  return system == null ? app : '$app on $system';
}
