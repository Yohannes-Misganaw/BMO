typedef Json = Map<String, dynamic>;

DateTime? parseTime(Object? value) => value is String ? DateTime.parse(value).toUtc() : null;

String isoTime(DateTime value) {
  final utc = value.toUtc();
  return DateTime.fromMillisecondsSinceEpoch(utc.millisecondsSinceEpoch, isUtc: true).toIso8601String();
}

List<Json> objects(Object? value) => [
  for (final item in (value as List? ?? const [])) Map<String, dynamic>.from(item as Map),
];

class Recurrence {
  const Recurrence(this.unit, this.interval);
  final String unit;
  final int interval;

  static Recurrence? from(Object? value) {
    if (value is! Map) return null;
    return Recurrence(value['unit'] as String, value['interval'] as int);
  }

  Json toJson() => {'unit': unit, 'interval': interval};
}

class Step {
  Step(this.json);
  final Json json;

  String get id => json['id'] as String;
  String get title => json['title'] as String;
  bool get isCompleted => json['isCompleted'] as bool;
  int get sortOrder => json['sortOrder'] as int;
}

class Task {
  Task(this.json);
  final Json json;

  String get id => json['id'] as String;
  String get title => json['title'] as String;
  String? get description => json['description'] as String?;
  late final DateTime? dueAt = parseTime(json['dueAt']);
  int? get estimatedMinutes => json['estimatedMinutes'] as int?;
  int get importance => json['importance'] as int;
  double get priorityScore => (json['priorityScore'] as num).toDouble();
  bool get priorityOverridden => json['priorityOverridden'] as bool;
  String get categoryId => json['categoryId'] as String;
  String get categoryName => json['categoryName'] as String;
  bool get isCompleted => json['isCompleted'] as bool;
  late final DateTime? completedAt = parseTime(json['completedAt']);
  late final DateTime createdAt = parseTime(json['createdAt'])!;
  late final List<String> tags = List<String>.from(json['tags'] as List);
  late final Recurrence? recurrence = Recurrence.from(json['recurrence']);
  late final List<Step> steps = [for (final s in objects(json['subtasks'])) Step(s)];
  bool isLate(DateTime now) => !isCompleted && dueAt != null && dueAt!.isBefore(now);
  bool get aiPending => json['aiPending'] as bool? ?? false;
  late final Map<String, String> fieldTimes = Map<String, String>.from(json['fieldTimes'] as Map? ?? const {});

  Task patch(Json fields) => Task({...json, ...fields});
}

class Category {
  Category(this.json);
  final Json json;

  String get id => json['id'] as String;
  String get name => json['name'] as String;
  bool get isDefault => json['isDefault'] as bool;
}

class User {
  User(this.json);
  final Json json;

  String get id => json['id'] as String;
  String get username => json['username'] as String;
  String get email => json['email'] as String;
  String? get displayName => json['displayName'] as String?;
  String get name => displayName ?? username;
  String get timezone => json['timezone'] as String;
  String get initials =>
      [for (final word in name.trim().split(RegExp(r'\s+')).take(2)) String.fromCharCode(word.runes.first)]
          .join()
          .toUpperCase();
  String? get workStart => json['workStart'] as String?;
  String? get workEnd => json['workEnd'] as String?;
  String? get avatarUpdatedAt => json['avatarUpdatedAt'] as String?;
}

class Channels {
  const Channels({required this.inApp, required this.push, required this.browser});
  final bool inApp;
  final bool push;
  final bool browser;

  static Channels? from(Object? value) {
    if (value is! Map) return null;
    return Channels(inApp: value['inApp'] as bool, push: value['push'] as bool, browser: value['browser'] as bool);
  }

  Channels copyWith({bool? inApp, bool? push, bool? browser}) =>
      Channels(inApp: inApp ?? this.inApp, push: push ?? this.push, browser: browser ?? this.browser);

  Json toJson() => {'inApp': inApp, 'push': push, 'browser': browser};
}

class AppNotification {
  AppNotification(this.json);
  final Json json;

  String get id => json['id'] as String;
  Json get _task => Map<String, dynamic>.from(json['task'] as Map);
  String get taskId => _task['id'] as String;
  String get title => _task['title'] as String;
  bool get taskDone => _task['isCompleted'] as bool;
  String get message => json['message'] as String;
  late final DateTime deliveredAt = parseTime(json['deliveredAt'])!;
  bool get isRead => json['readAt'] != null;
  late final Channels channels = Channels.from(json['channels'])!;
  String get deliveryKey => '$id:${json['deliveredAt']}';
}

class PlannedReminder {
  PlannedReminder(this.json);
  final Json json;

  String get id => json['id'] as String;
  String get taskId => json['taskId'] as String;
  String get title => json['title'] as String;
  late final DateTime? dueAt = parseTime(json['dueAt']);
  late final DateTime scheduledAt = parseTime(json['scheduledAt'])!;
  bool get isSnoozed => json['status'] == 'snoozed';
  bool get push => json['push'] as bool;
  String? get message => json['message'] as String?;
}
