import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:http/http.dart' as http;

import 'models.dart';

const _configuredUrl = String.fromEnvironment('API_URL');

String get defaultApiUrl {
  if (_configuredUrl.isNotEmpty) return _configuredUrl;
  return Platform.isAndroid ? 'http://10.0.2.2:4000' : 'http://localhost:4000';
}

String get _userAgent {
  final system = switch (defaultTargetPlatform) {
    TargetPlatform.iOS => 'iPhone',
    TargetPlatform.macOS => 'Mac OS X',
    final other => '${other.name[0].toUpperCase()}${other.name.substring(1)}',
  };
  return 'TaPS/0.1 ($system)';
}

class ApiException implements Exception {
  const ApiException(this.status, this.code, this.message, [this.details]);
  const ApiException.unreachable() : this(0, 'network_error', 'Cannot reach the server. Check your connection.');

  final int status;
  final String code;
  final String message;
  final Object? details;

  bool get isUnreachable => status == 0;
  bool get endsSession => status == 401 || status == 403;

  @override
  String toString() => message;
}

String messageOf(Object error) => error is ApiException ? error.message : 'Something went wrong. Try again.';

class Tokens {
  const Tokens(this.access, this.refresh);
  final String access;
  final String refresh;

  String? get account {
    final parts = access.split('.');
    if (parts.length != 3) return null;
    try {
      final payload = jsonDecode(utf8.decode(base64Url.decode(base64Url.normalize(parts[1]))));
      return (payload as Map)['sub'] as String?;
    } on FormatException {
      return null;
    }
  }
}

enum _Refresh { renewed, signedOut, unreachable, failed }

class ApiClient {
  ApiClient({http.Client? client, String? baseUrl}) : _http = client ?? http.Client(), _base = baseUrl ?? defaultApiUrl;

  static const _timeout = Duration(seconds: 30);
  static const _slowestBytesPerSecond = 50000;

  final http.Client _http;
  final String _base;
  Tokens? tokens;
  Future<void> Function(Tokens? tokens)? onTokens;
  Future<_Refresh>? _refreshing;

  Future<Json> get(String path) async => _decode(await send('GET', path));

  Future<Json> post(String path, [Object? body]) async => _decode(await send('POST', path, body: body));

  Future<Json> patch(String path, Object body) async => _decode(await send('PATCH', path, body: body));

  Future<Json> put(String path, Object body) async => _decode(await send('PUT', path, body: body));

  Future<Json> delete(String path, [Object? body]) async => _decode(await send('DELETE', path, body: body));

  Json _decode(http.Response response) {
    if (response.bodyBytes.isEmpty) return const {};
    try {
      return jsonDecode(utf8.decode(response.bodyBytes)) as Json;
    } on FormatException {
      throw const ApiException.unreachable();
    }
  }

  Future<http.Response> send(String method, String path, {Object? body, Uint8List? bytes, String? contentType}) async {
    final used = tokens;
    Future<http.Response> attempt() => _request(method, path, body: body, bytes: bytes, contentType: contentType);
    var response = await attempt();
    if (response.statusCode == 401 && used != null) {
      switch (await _refresh(used)) {
        case _Refresh.unreachable:
          throw const ApiException.unreachable();
        case _Refresh.failed:
          throw const ApiException(503, 'refresh_failed', 'The server has a problem right now. Try again soon.');
        case _Refresh.renewed:
          if (tokens?.account == used.account) response = await attempt();
        case _Refresh.signedOut:
          break;
      }
    }
    if (response.statusCode >= 400) throw _error(response);
    return response;
  }

  Future<http.Response> _request(
    String method,
    String path, {
    Object? body,
    Uint8List? bytes,
    String? contentType,
  }) async {
    final request = http.Request(method, Uri.parse('$_base$path'));
    request.headers['user-agent'] = _userAgent;
    if (tokens case final tokens?) request.headers['authorization'] = 'Bearer ${tokens.access}';
    if (bytes != null) {
      request.headers['content-type'] = contentType ?? 'application/octet-stream';
      request.bodyBytes = bytes;
    } else if (body != null) {
      request.headers['content-type'] = 'application/json';
      request.bodyBytes = utf8.encode(jsonEncode(body));
    }
    try {
      final uploading = Duration(seconds: request.contentLength ~/ _slowestBytesPerSecond);
      return await _http.send(request).then(http.Response.fromStream).timeout(_timeout + uploading);
    } on TimeoutException {
      throw const ApiException.unreachable();
    } on IOException {
      throw const ApiException.unreachable();
    } on http.ClientException {
      throw const ApiException.unreachable();
    }
  }

  Future<_Refresh> _refresh(Tokens used) => _refreshing ??= _renew(used).whenComplete(() => _refreshing = null);

  Future<_Refresh> _renew(Tokens used) async {
    final current = tokens;
    if (current == null) return _Refresh.signedOut;
    if (current.access != used.access) return _Refresh.renewed;
    final http.Response response;
    try {
      response = await _request('POST', '/api/auth/refresh', body: {'refreshToken': current.refresh});
    } on ApiException {
      return _Refresh.unreachable;
    }
    if (!identical(tokens, current)) return tokens == null ? _Refresh.signedOut : _Refresh.renewed;
    if (response.statusCode == 401 || response.statusCode == 403) return _Refresh.signedOut;
    if (response.statusCode >= 400) return _Refresh.failed;
    final Json body;
    try {
      body = _decode(response);
    } on ApiException {
      return _Refresh.unreachable;
    }
    tokens = Tokens(body['accessToken'] as String, body['refreshToken'] as String);
    await onTokens?.call(tokens);
    return _Refresh.renewed;
  }

  ApiException _error(http.Response response) {
    Object? body;
    try {
      body = jsonDecode(utf8.decode(response.bodyBytes));
    } on FormatException {
      body = null;
    }
    final error = body is Map && body['error'] is Map ? body['error'] as Map : const {};
    final details = error['details'];
    final issue = details is List && details.isNotEmpty && details.first is Map
        ? (details.first as Map)['message']
        : null;
    return ApiException(
      response.statusCode,
      error['code'] as String? ?? 'error',
      (issue ?? error['message'] ?? 'Request failed (${response.statusCode})') as String,
      details,
    );
  }

  void close() => _http.close();
}
