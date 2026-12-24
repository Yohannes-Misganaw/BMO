import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:taps/data/changes.dart';
import 'package:taps/data/database.dart';
import 'package:taps/data/models.dart';
import 'package:taps/data/store.dart';

import 'fake_server.dart';

void main() {
  late FakeServer server;
  late Directory directory;
  late List<LocalStore> stores;
  late int signedOut;
  final reportError = FlutterError.onError;

  LocalStore openStore({LocalDatabase? db}) {
    final store = LocalStore(
      db: db ?? LocalDatabase.open(directory.path, 'user-1'),
      api: server.api(),
      onUser: (_) {},
      onSignedOut: () => signedOut += 1,
    );
    stores.add(store);
    return store;
  }

  Edit rename(String title, {Map<String, String>? seen}) => Edit.update('t', {'title': title}, seen: seen);
  List<String> titles(LocalStore store) => [for (final t in store.tasks.values) t.title];

  setUp(() async {
    server = FakeServer()..tasks['t'] = taskJson('t', {'title': 'Original'});
    directory = await Directory.systemTemp.createTemp('taps-test');
    stores = [];
    signedOut = 0;
    FlutterError.onError = (_) {};
  });
  tearDown(() async {
    FlutterError.onError = reportError;
    for (final store in stores) {
      store.close();
    }
    await directory.delete(recursive: true);
  });

  test('keeps changes through a restart and sends them in order', () async {
    final store = openStore();
    await store.sync();
    server.failure = Failure.unreachable;
    store
      ..edit([rename('First')])
      ..edit([rename('Second')]);
    await store.sync();
    expect(
      [store.online, store.pending, titles(store)],
      [
        false,
        2,
        ['Second'],
      ],
    );
    store.close();

    final reopened = openStore();
    expect(
      [reopened.ready, titles(reopened)],
      [
        true,
        ['Second'],
      ],
    );
    server.failure = Failure.none;
    await reopened.sync();
    expect((reopened.online, reopened.pending), (true, 0));
    expect([for (final c in server.received) (c['fields'] as Map)['title']], ['First', 'Second']);
    expect({for (final r in server.requests) r['clientId']}, hasLength(1));
  });

  test('sends a change again under the same id when the answer was lost', () async {
    final store = openStore();
    await store.sync();
    server.failure = Failure.lostAnswer;
    store.edit([rename('Once')]);
    await store.sync();
    expect(store.pending, 1);
    server.failure = Failure.none;
    await store.sync();
    expect(store.pending, 0);
    expect(server.received.length, greaterThan(1));
    expect({for (final c in server.received) c['id']}, hasLength(1));
  });

  test('keeps an edit that is made while another one is being sent', () async {
    final store = openStore();
    await store.sync();
    server.beforeAnswer = () async {
      server.beforeAnswer = null;
      store.edit([rename('During')]);
    };
    store.edit([rename('Before')]);
    await store.sync();
    expect(
      [store.pending, titles(store)],
      [
        0,
        ['During'],
      ],
    );
    expect([for (final c in server.received) (c['fields'] as Map)['title']], ['Before', 'During']);
  });

  test('keeps changes and says so when the server fails', () async {
    final store = openStore();
    await store.sync();
    server.failure = Failure.broken;
    store.edit([rename('Waiting')]);
    await store.sync();
    expect((store.online, store.hasTrouble, store.pending), (true, true, 1));
  });

  test('keeps unsent changes when the session has ended', () async {
    final store = openStore();
    await store.sync();
    server.failure = Failure.signedOut;
    store.edit([rename('Unsent')]);
    await store.sync();
    expect(signedOut, greaterThan(0));
    store.close();
    server.failure = Failure.none;
    await openStore().sync();
    expect(server.tasks['t']!['title'], 'Unsent');
  });

  test('still works, with a warning, when the device refuses to store data', () async {
    final store = openStore(db: LocalDatabase.inMemory());
    await store.sync();
    store.edit([rename('In memory')]);
    await store.sync();
    expect(store.isDurable, isFalse);
    expect(server.tasks['t']!['title'], 'In memory');
  });

  test('drops tasks that are gone after a complete reload in several pages', () async {
    final store = openStore();
    await store.sync();
    server.pages.addAll([
      (reset: true, tasks: [taskJson('x')]),
      (reset: true, tasks: [taskJson('y')]),
    ]);
    await store.sync();
    expect(titles(store), ['x', 'y']);
    store.close();
    expect(titles(openStore()), ['x', 'y']);
  });

  test('tells the server which version of the task the user was looking at', () async {
    server.tasks['t'] = taskJson('t', {
      'fieldTimes': {'title': 'now'},
    });
    final store = openStore();
    await store.sync();
    store.edit([
      rename('From the list'),
      rename('From a form opened earlier', seen: {'title': 'before'}),
    ]);
    await store.sync();
    expect(
      [for (final c in server.received) c['seen']],
      [
        {'title': 'now'},
        {'title': 'before'},
      ],
    );
  });

  test('explains overwritten values until they are dismissed', () async {
    server.answers['task.update'] = {
      'title': 'Theirs',
      'overwritten': [
        {'field': 'title', 'winner': 'other-device', 'kept': 'Theirs', 'lost': 'Mine'},
      ],
    };
    final store = openStore();
    await store.sync();
    store.edit([rename('Mine')]);
    await store.sync();
    expect(
      store.notices.single.text,
      '“Theirs”: the title is now “Theirs”, set on another device. Your “Mine” was replaced.',
    );
    store.close();
    final reopened = openStore();
    reopened.dismiss(reopened.notices.single);
    reopened.close();
    expect(openStore().notices, isEmpty);
  });

  test('sends a long queue in several requests', () async {
    final store = openStore();
    await store.sync();
    server.requests.clear();
    store.edit([for (var n = 0; n < 120; n += 1) rename('Title $n')]);
    await store.sync();
    expect([for (final r in server.requests) objects(r['changes']).length].where((n) => n > 0), [50, 50, 20]);
    expect(titles(store), ['Title 119']);
  });

  test('shows the last answer when the server cannot be reached', () async {
    final store = openStore();
    server.routes['GET /api/dashboard'] = (_) => {'plan': 1};
    final fresh = await store.cached('/api/dashboard');
    expect(
      [fresh.data, fresh.savedAt],
      [
        {'plan': 1},
        null,
      ],
    );
    server.failure = Failure.unreachable;
    final saved = await store.cached('/api/dashboard');
    expect(saved.data, {'plan': 1});
    expect(saved.savedAt, isNotNull);
    await expectLater(store.cached('/api/insights/stats'), throwsA(anything));
  });
}
