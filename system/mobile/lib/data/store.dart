import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart' hide Category;
import 'package:uuid/uuid.dart';

import 'api.dart';
import 'changes.dart';
import 'database.dart';
import 'models.dart';
import 'notices.dart';

const _uuid = Uuid();
String newId() => _uuid.v4();

typedef Cached = ({Json data, DateTime? savedAt});

class LocalStore extends ChangeNotifier {
  LocalStore({
    required this.db,
    required this.api,
    required this.onUser,
    required this.onSignedOut,
    this.pollEvery = const Duration(seconds: 8),
  }) {
    _server = db.loadTasks();
    _outbox = db.loadOutbox();
    notices = db.loadNotices();
    categories = [for (final c in objects(db.read('categories'))) Category(c)];
    _cursor = db.read('cursor') as String?;
    lastSyncedAt = parseTime(db.read('lastSyncedAt'));
    _clientId = db.read('clientId') as String? ?? newId();
    db.write('clientId', _clientId);
    _lastOrder = _outbox.lastOrNull?.order ?? 0;
    _project();
  }

  static const _maxBatch = 50;
  static const _maxBatchChars = 250000;

  final LocalDatabase db;
  final ApiClient api;
  final void Function(User user) onUser;
  final void Function() onSignedOut;
  final Duration pollEvery;

  late Map<String, Task> _server;
  late List<Change> _outbox;
  late final String _clientId;
  late int _lastOrder;
  String? _cursor;
  Timer? _timer;
  Future<void>? _running;
  bool _again = false;
  bool _closed = false;

  Map<String, Task> tasks = const {};
  late List<Category> categories;
  late List<Notice> notices;
  DateTime? lastSyncedAt;
  bool online = true;
  bool syncing = false;
  bool hasTrouble = false;
  bool storageFailed = false;

  bool get ready => _cursor != null;
  bool get isClosed => _closed;
  int get pending => _outbox.length;
  bool get isDurable => db.isDurable && !storageFailed;

  void start() {
    if (_closed) return;
    _timer ??= Timer.periodic(pollEvery, (_) => sync());
    unawaited(sync());
  }

  void pause() {
    _timer?.cancel();
    _timer = null;
  }

  void close() {
    if (_closed) return;
    _closed = true;
    pause();
    db.close();
  }

  @override
  void dispose() {
    close();
    super.dispose();
  }

  void edit(List<Edit> edits) {
    if (_closed) return;
    final now = DateTime.now();
    final created = {
      for (final e in edits)
        if (e.type == 'task.create') e.taskId: (e.body['fields'] as Map)['title'] as String,
    };
    final changes = [
      for (final e in edits)
        Change(
          {
            'seen': ?_server[e.taskId]?.fieldTimes,
            ...e.body,
            'type': e.type,
            'taskId': e.taskId,
            'id': newId(),
            'at': isoTime(now),
          },
          order: _lastOrder = _nextOrder(now),
          label: created[e.taskId] ?? tasks[e.taskId]?.title ?? 'a task',
        ),
    ];
    _persist(() => db.transaction(() => db.queue(changes)));
    _outbox = [..._outbox, ...changes];
    _project();
    notifyListeners();
    unawaited(sync());
  }

  void _persist(void Function() write) {
    try {
      write();
    } catch (error, stack) {
      FlutterError.reportError(FlutterErrorDetails(exception: error, stack: stack, library: 'local storage'));
      if (storageFailed) return;
      storageFailed = true;
      notifyListeners();
    }
  }

  int _nextOrder(DateTime now) {
    final byClock = now.microsecondsSinceEpoch;
    return byClock > _lastOrder ? byClock : _lastOrder + 1;
  }

  void dismiss(Notice notice) {
    if (_closed) return;
    _persist(() => db.dismissNotice(notice.id));
    notices = [
      for (final n in notices)
        if (n.id != notice.id) n,
    ];
    notifyListeners();
  }

  Future<Cached> cached(String path) async {
    final key = 'cache:$path';
    try {
      final data = await api.get(path);
      if (!_closed) _persist(() => db.write(key, {'data': data, 'savedAt': isoTime(DateTime.now())}));
      return (data: data, savedAt: null);
    } on ApiException catch (error) {
      final saved = error.isUnreachable && !_closed ? db.read(key) : null;
      if (saved is! Map) rethrow;
      return (data: Map<String, dynamic>.from(saved['data'] as Map), savedAt: parseTime(saved['savedAt']));
    }
  }

  Future<void> sync() {
    _again = true;
    return _running ??= _syncUntilDone().whenComplete(() => _running = null);
  }

  Future<void> _syncUntilDone() async {
    while (_again && !_closed) {
      _again = false;
      if (_outbox.isNotEmpty || !ready) {
        syncing = true;
        notifyListeners();
      }
      try {
        await _exchange();
        if (_closed) return;
        _report(online: true, hasTrouble: false);
      } on ApiException catch (error) {
        if (_closed) return;
        if (error.endsSession) {
          onSignedOut();
          return;
        }
        _report(online: !error.isUnreachable, hasTrouble: !error.isUnreachable);
        return;
      } catch (error, stack) {
        FlutterError.reportError(FlutterErrorDetails(exception: error, stack: stack, library: 'sync'));
        if (!_closed) _report(online: true, hasTrouble: true);
        return;
      }
    }
  }

  void _report({required bool online, required bool hasTrouble}) {
    final changed = syncing || this.online != online || this.hasTrouble != hasTrouble;
    syncing = false;
    this.online = online;
    this.hasTrouble = hasTrouble;
    if (changed) notifyListeners();
  }

  List<Change> _nextBatch() {
    final batch = <Change>[];
    var size = 0;
    for (final change in _outbox) {
      size += jsonEncode(change.json).length;
      if (batch.length == _maxBatch || (batch.isNotEmpty && size > _maxBatchChars)) break;
      batch.add(change);
    }
    return batch;
  }

  Future<void> _exchange() async {
    final received = <String>{};
    var position = _cursor;
    var more = true;
    while ((more || _outbox.isNotEmpty) && !_closed) {
      final batch = _nextBatch();
      final response = await api.post('/api/sync', {
        'clientId': _clientId,
        'sentAt': isoTime(DateTime.now()),
        'cursor': position,
        'changes': [for (final c in batch) c.json],
      });
      if (_closed) return;
      if (position == null || response['reset'] == true) {
        received.addAll([for (final t in objects(response['tasks'])) t['id'] as String]);
      }
      _accept(batch, response, received);
      position = response['cursor'] as String;
      more = response['hasMore'] as bool;
    }
  }

  void _accept(List<Change> batch, Json response, Set<String> received) {
    final at = DateTime.now();
    final incoming = [for (final t in objects(response['tasks'])) Task(t)];
    final newCategories = [for (final c in objects(response['categories'])) Category(c)];
    final sent = {for (final c in batch) c.id: c};
    final fresh = [
      for (final result in objects(response['results']))
        if (sent[result['id']] case final change?) ...noticesFor(change, result, newCategories, isoTime(at)),
    ];
    final complete = response['hasMore'] != true;
    final removed = [
      ...List<String>.from(response['deleted'] as List),
      if (response['reset'] == true && complete)
        for (final id in _server.keys)
          if (!received.contains(id)) id,
    ];
    final categoriesChanged =
        jsonEncode([for (final c in newCategories) c.json]) != jsonEncode([for (final c in categories) c.json]);
    final cursor = response['cursor'] as String;

    db.transaction(() {
      db
        ..putTasks(incoming)
        ..removeTasks(removed)
        ..removeSent(sent.keys)
        ..addNotices(fresh)
        ..write('lastSyncedAt', isoTime(at));
      if (categoriesChanged) db.write('categories', [for (final c in newCategories) c.json]);
      if (complete) db.write('cursor', cursor);
    });

    final becameReady = !ready && complete;
    _server = {..._server, for (final t in incoming) t.id: t}..removeWhere((id, _) => removed.contains(id));
    _outbox = [
      for (final c in _outbox)
        if (!sent.containsKey(c.id)) c,
    ];
    if (complete) _cursor = cursor;
    categories = newCategories;
    notices = [...notices, ...fresh];
    lastSyncedAt = at;
    onUser(User(Map<String, dynamic>.from(response['user'] as Map)));
    if (incoming.isNotEmpty || removed.isNotEmpty || batch.isNotEmpty || categoriesChanged || becameReady) {
      _project();
      notifyListeners();
    }
  }

  void _project() => tasks = project(_server, _outbox, categories);
}
