import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:http/http.dart' as http;
import 'package:http/testing.dart';
import 'package:taps/data/api.dart';
import 'package:taps/data/changes.dart';
import 'package:taps/data/session.dart';

import 'fake_server.dart';

void main() {
  group('renewing a session', () {
    late int renewals;
    late Future<http.Response> Function(ApiClient api) renew;
    late ApiClient api;

    setUp(() {
      renewals = 0;
      api = ApiClient(
        baseUrl: 'http://server',
        client: MockClient((request) async {
          if (request.url.path.endsWith('/refresh')) {
            renewals += 1;
            return renew(api);
          }
          final token = request.headers['authorization'];
          return token == 'Bearer new' ? FakeServer.json({'ok': true}) : FakeServer.refused(401, 'Expired');
        }),
      )..tokens = const Tokens('old', 'r');
    });

    test('happens once for requests made at the same time', () async {
      renew = (_) async => FakeServer.json({'accessToken': 'new', 'refreshToken': 'r2'});
      final answers = await Future.wait([for (var i = 0; i < 5; i += 1) api.get('/api/tasks')]);
      expect(answers, everyElement({'ok': true}));
      expect((renewals, api.tokens!.refresh), (1, 'r2'));
    });

    test('is not mistaken for a lost connection when the server fails', () async {
      renew = (_) async => FakeServer.json(const {}, 500);
      await expectLater(api.get('/x'), throwsA(isA<ApiException>().having((e) => e.status, 'status', 503)));
      expect(api.tokens!.access, 'old');
    });

    test('treats a page that is not from the server as being offline', () async {
      final page = http.Response('<html>Sign in to this Wi-Fi</html>', 200);
      renew = (_) async => page;
      await expectLater(api.get('/x'), throwsA(isA<ApiException>().having((e) => e.isUnreachable, 'offline', true)));
      expect(api.tokens!.access, 'old');
      final behindWifi = ApiClient(baseUrl: 'http://server', client: MockClient((_) async => page));
      await expectLater(
        behindWifi.get('/x'),
        throwsA(isA<ApiException>().having((e) => e.isUnreachable, 'offline', true)),
      );
    });

    test('does not undo a newer sign-in', () async {
      renew = (api) async {
        api.tokens = const Tokens('new', 'r2');
        return FakeServer.refused(401, 'Revoked');
      };
      expect(await api.get('/x'), {'ok': true});
    });
  });

  group('signing in and out', () {
    late FakeServer server;
    late FakeVault vault;
    late Directory directory;
    final reportError = FlutterError.onError;

    Session session() => Session(api: server.api()..tokens = null, vault: vault, directory: directory.path);
    List<String> databases() => [for (final f in directory.listSync()) f.path.split('/').last];

    setUp(() async {
      server = FakeServer()..tasks['t'] = taskJson('t');
      vault = FakeVault();
      directory = await Directory.systemTemp.createTemp('taps-test');
      FlutterError.onError = (_) {};
    });
    tearDown(() async {
      FlutterError.onError = reportError;
      await directory.delete(recursive: true);
    });

    test('stays signed in after a restart, also without a connection', () async {
      final first = session();
      await first.restore();
      expect(first.user, isNull);
      await first.login('sam', 'secret');
      await first.store!.sync();
      first.store!.close();

      server.failure = Failure.unreachable;
      final second = session();
      await second.restore();
      expect((second.user!.username, second.store!.tasks.keys.single), ('sam', 't'));
      second.store!.close();
    });

    test('keeps unsent work when the server ends the session, and says so', () async {
      final open = session();
      await open.login('sam', 'secret');
      await open.store!.sync();
      server.failure = Failure.signedOut;
      open.store!.edit([
        Edit.update('t', {'title': 'Unsent'}),
      ]);
      await pumpEventQueue(times: 50);
      expect(
        [open.user, vault.saved, databases()],
        [
          null,
          null,
          ['taps-user-1.db'],
        ],
      );
      expect(open.takeFlash(), contains('1 unsent change is kept on this device'));

      server.failure = Failure.none;
      await open.login('sam', 'secret');
      await open.store!.sync();
      expect(server.tasks['t']!['title'], 'Unsent');
      await open.logout();
      expect([open.user, vault.saved, databases()], [null, null, isEmpty]);
    });
  });
}
