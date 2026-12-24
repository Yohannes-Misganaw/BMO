import 'dart:convert';

import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_timezone/flutter_timezone.dart';

import '../format.dart';
import 'api.dart';
import 'database.dart';
import 'models.dart';
import 'store.dart';

abstract interface class Vault {
  Future<String?> read();
  Future<void> write(String? value);
}

class SecureVault implements Vault {
  static const _key = 'taps.session';
  final _storage = const FlutterSecureStorage();

  @override
  Future<String?> read() => _storage.read(key: _key);

  @override
  Future<void> write(String? value) =>
      value == null ? _storage.delete(key: _key) : _storage.write(key: _key, value: value);
}

class Session extends ChangeNotifier {
  Session({required this.api, required this.vault, required this.directory}) {
    api.onTokens = (_) => _remember();
  }

  final ApiClient api;
  final Vault vault;
  final String directory;

  User? user;
  LocalStore? store;
  String? flash;
  bool loading = true;
  bool staysSignedIn = true;
  Future<void> _writing = Future.value();

  Future<void> restore() async {
    try {
      final saved = await vault.read();
      if (saved != null) {
        final json = jsonDecode(saved) as Json;
        api.tokens = Tokens(json['access'] as String, json['refresh'] as String);
        _open(User(Map<String, dynamic>.from(json['user'] as Map)));
      }
    } catch (error) {
      debugPrint('The saved session could not be read: $error');
    }
    loading = false;
    notifyListeners();
  }

  String? takeFlash() {
    final message = flash;
    flash = null;
    return message;
  }

  Future<void> login(String identifier, String password, {bool restore = false}) async =>
      _accept(await api.post('/api/auth/login', {'identifier': identifier, 'password': password, 'restore': restore}));

  Future<void> register({
    required String email,
    required String username,
    required String password,
    String? displayName,
  }) async {
    String? timezone;
    try {
      timezone = (await FlutterTimezone.getLocalTimezone()).identifier;
    } catch (error) {
      debugPrint('The time zone of this device is unknown: $error');
    }
    await _accept(
      await api.post('/api/auth/register', {
        'email': email,
        'username': username,
        'password': password,
        'displayName': ?displayName,
        'timezone': ?timezone,
      }),
    );
  }

  Future<void> _accept(Json response) async {
    api.tokens = Tokens(response['accessToken'] as String, response['refreshToken'] as String);
    _open(User(Map<String, dynamic>.from(response['user'] as Map)));
    await _remember();
    notifyListeners();
  }

  void _open(User next) {
    user = next;
    LocalDatabase db;
    try {
      db = LocalDatabase.open(directory, next.id);
    } catch (error) {
      debugPrint('Local storage is unavailable: $error');
      db = LocalDatabase.inMemory();
    }
    store = LocalStore(db: db, api: api, onUser: setUser, onSignedOut: _ended)..start();
  }

  void setUser(User next) {
    if (user == null || next.id != user!.id || jsonEncode(user!.json) == jsonEncode(next.json)) return;
    user = next;
    _remember();
    notifyListeners();
  }

  void _ended() {
    final unsent = store?.pending ?? 0;
    final changes = plural(unsent, 'unsent change');
    flash = switch (store?.isDurable) {
      _ when unsent == 0 => 'You were signed out. Sign in to continue.',
      true =>
        'You were signed out. $changes ${unsent == 1 ? 'is' : 'are'} kept on this device until you sign in again.',
      _ => 'You were signed out. $changes could not be kept, because this device does not let TaPS store tasks.',
    };
    forget();
  }

  Future<int> unsentAfterSync() async {
    await store?.sync();
    return store?.pending ?? 0;
  }

  Future<void> logout() async {
    try {
      await api.post('/api/auth/logout');
    } on ApiException catch (error) {
      debugPrint('Signing out on the server failed: $error');
    }
    await forget(discardChanges: true);
  }

  Future<void> forget({bool discardChanges = false}) async {
    final (closing, owner) = (store, user);
    final unsent = closing?.pending ?? 0;
    store = null;
    user = null;
    api.tokens = null;
    closing?.close();
    if (owner != null && (discardChanges || unsent == 0)) LocalDatabase.remove(directory, owner.id);
    notifyListeners();
    await _remember();
  }

  Future<void> _remember() => _writing = _writing.then((_) => _writeSession());

  Future<void> _writeSession() async {
    final (tokens, owner, before) = (api.tokens, user, staysSignedIn);
    try {
      await vault.write(
        tokens == null || owner == null
            ? null
            : jsonEncode({'access': tokens.access, 'refresh': tokens.refresh, 'user': owner.json}),
      );
      staysSignedIn = true;
    } catch (error) {
      debugPrint('The session could not be stored: $error');
      staysSignedIn = false;
    }
    if (staysSignedIn != before) notifyListeners();
  }
}
