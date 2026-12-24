import 'dart:convert';
import 'dart:io';

import 'package:path/path.dart' as p;
import 'package:sqlite3/sqlite3.dart';

import 'changes.dart';
import 'models.dart';

class Notice {
  const Notice({required this.id, required this.at, required this.text});
  final String id;
  final String at;
  final String text;
}

class LocalDatabase {
  LocalDatabase._(this._db, this.isDurable) {
    _db
      ..execute('PRAGMA foreign_keys = ON')
      ..execute('CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, json TEXT NOT NULL)')
      ..execute(
        'CREATE TABLE IF NOT EXISTS outbox '
        '(position INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, label TEXT NOT NULL, json TEXT NOT NULL)',
      )
      ..execute('CREATE TABLE IF NOT EXISTS notices (id TEXT PRIMARY KEY, at TEXT NOT NULL, text TEXT NOT NULL)')
      ..execute('CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)');
  }

  factory LocalDatabase.open(String directory, String userId) =>
      LocalDatabase._(sqlite3.open(_fileFor(directory, userId)), true);

  factory LocalDatabase.inMemory() => LocalDatabase._(sqlite3.openInMemory(), false);

  final Database _db;
  final bool isDurable;

  static String _fileFor(String directory, String userId) => p.join(directory, 'taps-$userId.db');

  static void remove(String directory, String userId) {
    for (final suffix in ['', '-journal', '-wal', '-shm']) {
      final file = File('${_fileFor(directory, userId)}$suffix');
      if (file.existsSync()) file.deleteSync();
    }
  }

  void close() => _db.close();

  void transaction(void Function() work) {
    _db.execute('BEGIN IMMEDIATE');
    try {
      work();
      _db.execute('COMMIT');
    } catch (_) {
      _db.execute('ROLLBACK');
      rethrow;
    }
  }

  Map<String, Task> loadTasks() => {
    for (final row in _db.select('SELECT id, json FROM tasks'))
      row['id'] as String: Task(jsonDecode(row['json'] as String) as Json),
  };

  void putTasks(Iterable<Task> tasks) {
    final statement = _db.prepare('INSERT OR REPLACE INTO tasks (id, json) VALUES (?, ?)');
    try {
      for (final task in tasks) {
        statement.execute([task.id, jsonEncode(task.json)]);
      }
    } finally {
      statement.close();
    }
  }

  void removeTasks(Iterable<String> ids) {
    for (final id in ids) {
      _db.execute('DELETE FROM tasks WHERE id = ?', [id]);
    }
  }

  List<Change> loadOutbox() => [
    for (final row in _db.select('SELECT position, label, json FROM outbox ORDER BY position'))
      Change(jsonDecode(row['json'] as String) as Json, order: row['position'] as int, label: row['label'] as String),
  ];

  void queue(Iterable<Change> changes) {
    for (final c in changes) {
      _db.execute('INSERT INTO outbox (position, id, label, json) VALUES (?, ?, ?, ?)', [
        c.order,
        c.id,
        c.label,
        jsonEncode(c.json),
      ]);
    }
  }

  void removeSent(Iterable<String> ids) {
    for (final id in ids) {
      _db.execute('DELETE FROM outbox WHERE id = ?', [id]);
    }
  }

  List<Notice> loadNotices() => [
    for (final row in _db.select('SELECT id, at, text FROM notices ORDER BY at, id'))
      Notice(id: row['id'] as String, at: row['at'] as String, text: row['text'] as String),
  ];

  void addNotices(Iterable<Notice> notices) {
    for (final n in notices) {
      _db.execute('INSERT OR REPLACE INTO notices (id, at, text) VALUES (?, ?, ?)', [n.id, n.at, n.text]);
    }
  }

  void dismissNotice(String id) => _db.execute('DELETE FROM notices WHERE id = ?', [id]);

  Object? read(String key) {
    final rows = _db.select('SELECT value FROM meta WHERE key = ?', [key]);
    return rows.isEmpty ? null : jsonDecode(rows.first['value'] as String);
  }

  void write(String key, Object? value) =>
      _db.execute('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', [key, jsonEncode(value)]);
}
