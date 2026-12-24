import 'package:timezone/timezone.dart' as tz;

tz.Location locationOf(String name) {
  try {
    return tz.getLocation(name);
  } on tz.LocationNotFoundException {
    return tz.UTC;
  }
}

DateTime startOfDay(DateTime now, String timezone, int daysAhead) {
  final location = locationOf(timezone);
  final local = tz.TZDateTime.from(now, location);
  return DateTime.fromMillisecondsSinceEpoch(
    tz.TZDateTime(location, local.year, local.month, local.day + daysAhead).millisecondsSinceEpoch,
    isUtc: true,
  );
}

DateTime startOfDate(DateTime date, String timezone, [int daysAhead = 0]) => DateTime.fromMillisecondsSinceEpoch(
  tz.TZDateTime(locationOf(timezone), date.year, date.month, date.day + daysAhead).millisecondsSinceEpoch,
  isUtc: true,
);
