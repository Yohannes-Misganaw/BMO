import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:file_selector/file_selector.dart';
import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:hugeicons/hugeicons.dart';
import 'package:path/path.dart' as paths;
import 'package:path_provider/path_provider.dart';
import 'package:share_plus/share_plus.dart';
import 'package:timezone/timezone.dart' as tz;

import '../data/api.dart';
import '../data/models.dart';
import '../data/session.dart';
import '../format.dart';
import 'app.dart';
import 'glow.dart';
import 'kit.dart';

class ProfilePage extends StatelessWidget {
  const ProfilePage({super.key});

  @override
  Widget build(BuildContext context) => SubPage(
    title: 'Profile',
    child: switch (SessionScope.of(context).user) {
      final user? => PageBody(children: [ProfilePanel(user: user)]),
      null => const SizedBox.shrink(),
    },
  );
}

class DevicesPage extends StatelessWidget {
  const DevicesPage({super.key});

  @override
  Widget build(BuildContext context) => const SubPage(
    title: 'Signed-in devices',
    child: PageBody(children: [SessionsPanel()]),
  );
}

class DataPage extends StatelessWidget {
  const DataPage({super.key});

  @override
  Widget build(BuildContext context) => const SubPage(
    title: 'Your data and account',
    child: PageBody(children: [DataPanel(), DeletePanel()]),
  );
}

Future<bool> agreeToLoseChanges(BuildContext context, Session session, String action) async {
  final unsent = await session.unsentAfterSync();
  if (!context.mounted) return false;
  if (unsent == 0) return true;
  return confirm(
    context,
    title: 'Some changes were not sent',
    text:
        '${plural(unsent, 'change')} ${unsent == 1 ? 'has' : 'have'} not reached your account yet. '
        'Signing out now discards ${unsent == 1 ? 'it' : 'them'}.',
    action: action,
  );
}

class Avatar extends StatefulWidget {
  const Avatar({super.key, required this.user, required this.size});
  final User user;
  final double size;

  @override
  State<Avatar> createState() => _AvatarState();
}

class _AvatarState extends State<Avatar> {
  String? _requested;
  Uint8List? _picture;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    unawaited(_load());
  }

  @override
  void didUpdateWidget(Avatar old) {
    super.didUpdateWidget(old);
    unawaited(_load());
  }

  Future<void> _load() async {
    final version = widget.user.avatarUpdatedAt;
    if (version == _requested) return;
    _requested = version;
    _picture = null;
    if (version == null) return;
    try {
      final response = await SessionScope.of(context).api.send('GET', '/api/auth/me/avatar');
      if (mounted && _requested == version) setState(() => _picture = response.bodyBytes);
    } on ApiException catch (error) {
      debugPrint('The picture could not be loaded: $error');
    }
  }

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: DecoratedBox(
      decoration: const BoxDecoration(gradient: skyGradient, shape: BoxShape.circle),
      child: CircleAvatar(
        radius: widget.size / 2,
        foregroundImage: _picture == null ? null : MemoryImage(_picture!),
        backgroundColor: Colors.transparent,
        child: Text(
          widget.user.initials,
          textScaler: TextScaler.noScaling,
          style: TextStyle(fontSize: widget.size * 0.32, fontWeight: FontWeight.w600, color: Colors.white),
        ),
      ),
    ),
  );
}

class ProfilePanel extends StatefulWidget {
  const ProfilePanel({super.key, required this.user});
  final User user;

  @override
  State<ProfilePanel> createState() => _ProfilePanelState();
}

class _ProfilePanelState extends State<ProfilePanel> {
  static const _maxPictureBytes = 1024 * 1024;
  static const _pictureTypes = {
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
  };

  late final _name = TextEditingController(text: widget.user.displayName);
  late final _email = TextEditingController(text: widget.user.email);
  final _password = TextEditingController();
  late String _timezone = widget.user.timezone;
  late bool _hasHours = widget.user.workStart != null;
  late String _start = widget.user.workStart ?? '09:00';
  late String _end = widget.user.workEnd ?? '17:00';
  bool _busy = false;
  Status? _status;
  Status? _pictureStatus;

  bool get _emailChanged => _email.text.trim().toLowerCase() != widget.user.email.toLowerCase();

  @override
  void dispose() {
    _name.dispose();
    _email.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _run(Future<User> Function(ApiClient api) work, void Function(Status? status) report) async {
    final session = SessionScope.of(context);
    setState(() {
      _busy = true;
      report(null);
    });
    try {
      session.setUser(await work(session.api));
      if (mounted) setState(() => report(success('Saved.')));
    } on ApiException catch (error) {
      if (mounted) setState(() => report(failure(error)));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  User _userIn(Json body) => User(Map<String, dynamic>.from(body['user'] as Map));

  Future<void> _save() async {
    if (_hasHours && _start.compareTo(_end) >= 0) {
      setState(() => _status = (text: 'Working hours must start before they end.', isError: true));
      return;
    }
    final name = _name.text.trim();
    await _run(
      (api) async => _userIn(
        await api.patch('/api/auth/me', {
          'displayName': name.isEmpty ? null : name,
          'timezone': _timezone,
          'workHours': _hasHours ? {'start': _start, 'end': _end} : null,
          if (_emailChanged) ...{'email': _email.text.trim(), 'password': _password.text},
        }),
      ),
      (status) => _status = status,
    );
    if (mounted && _status?.isError == false) _password.clear();
  }

  Future<void> _changePicture() async {
    final file = await openFile(
      acceptedTypeGroups: const [
        XTypeGroup(
          label: 'Pictures',
          extensions: ['png', 'jpg', 'jpeg', 'webp'],
          mimeTypes: ['image/png', 'image/jpeg', 'image/webp'],
          uniformTypeIdentifiers: ['public.png', 'public.jpeg', 'org.webmproject.webp'],
        ),
      ],
    );
    if (file == null || !mounted) return;
    final type = _pictureTypes[paths.extension(file.name).toLowerCase()] ?? file.mimeType;
    if (type == null || !_pictureTypes.containsValue(type)) {
      setState(() => _pictureStatus = (text: 'Use a PNG, JPEG or WebP image.', isError: true));
      return;
    }
    final Uint8List bytes;
    try {
      if (await file.length() > _maxPictureBytes) {
        if (mounted) setState(() => _pictureStatus = (text: 'Use an image smaller than 1 MB.', isError: true));
        return;
      }
      bytes = await file.readAsBytes();
    } on Exception catch (error) {
      debugPrint('The picture could not be read: $error');
      if (mounted) setState(() => _pictureStatus = (text: 'This picture could not be read.', isError: true));
      return;
    }
    if (!mounted) return;
    await _run((api) async {
      final response = await api.send('PUT', '/api/auth/me/avatar', bytes: bytes, contentType: type);
      return _userIn(jsonDecode(utf8.decode(response.bodyBytes)) as Json);
    }, (status) => _pictureStatus = status);
  }

  @override
  Widget build(BuildContext context) {
    final zones = {_timezone, ...tz.timeZoneDatabase.locations.keys}.toList();
    return Panel(
      title: 'About you',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Row(
            children: [
              Avatar(user: widget.user, size: 56),
              const SizedBox(width: 12),
              Expanded(
                child: Wrap(
                  spacing: 8,
                  children: [
                    OutlinedButton(onPressed: _busy ? null : _changePicture, child: const Text('Change picture')),
                    if (widget.user.avatarUpdatedAt != null)
                      TextButton(
                        onPressed: _busy
                            ? null
                            : () => _run(
                                (api) async => _userIn(await api.delete('/api/auth/me/avatar')),
                                (status) => _pictureStatus = status,
                              ),
                        child: const Text('Remove'),
                      ),
                  ],
                ),
              ),
            ],
          ),
          StatusLine(_pictureStatus),
          const SizedBox(height: 16),
          TextField(
            controller: _name,
            maxLength: 100,
            decoration: const InputDecoration(labelText: 'Display name', counterText: ''),
          ),
          const SizedBox(height: 12),
          TextField(
            controller: _email,
            keyboardType: TextInputType.emailAddress,
            decoration: const InputDecoration(labelText: 'Email'),
            onChanged: (_) => setState(() {}),
          ),
          if (_emailChanged) ...[
            const SizedBox(height: 12),
            TextField(
              controller: _password,
              obscureText: true,
              decoration: const InputDecoration(labelText: 'Current password, to change the email'),
            ),
          ],
          const SizedBox(height: 12),
          Autocomplete<String>(
            initialValue: TextEditingValue(text: _timezone),
            optionsBuilder: (value) {
              final typed = value.text.toLowerCase().replaceAll(' ', '_');
              return typed == _timezone.toLowerCase() ? zones : zones.where((z) => z.toLowerCase().contains(typed));
            },
            onSelected: (zone) => setState(() => _timezone = zone),
            fieldViewBuilder: (_, controller, focus, submit) => TextField(
              controller: controller,
              focusNode: focus,
              onSubmitted: (_) => submit(),
              onTapOutside: (_) {
                focus.unfocus();
                final typed = controller.text.trim().toLowerCase().replaceAll(' ', '_');
                final zone = zones.firstWhere((z) => z.toLowerCase() == typed, orElse: () => _timezone);
                controller.text = zone;
                setState(() => _timezone = zone);
              },
              decoration: InputDecoration(labelText: 'Time zone', helperText: 'Now using $_timezone'),
            ),
          ),
          SwitchListTile(
            contentPadding: EdgeInsets.zero,
            title: const Text('Plan reminders within my working hours'),
            value: _hasHours,
            onChanged: (on) => setState(() => _hasHours = on),
          ),
          if (_hasHours)
            Wrap(
              spacing: 8,
              children: [
                ClockField(label: 'From', value: _start, onChanged: (v) => setState(() => _start = v)),
                ClockField(label: 'Until', value: _end, onChanged: (v) => setState(() => _end = v)),
              ],
            ),
          const SizedBox(height: 12),
          Align(
            alignment: Alignment.centerLeft,
            child: FilledButton(onPressed: _busy ? null : _save, child: const Text('Save profile')),
          ),
          StatusLine(_status),
        ],
      ),
    );
  }
}

class SessionsPanel extends StatefulWidget {
  const SessionsPanel({super.key});

  @override
  State<SessionsPanel> createState() => _SessionsPanelState();
}

class _SessionsPanelState extends State<SessionsPanel> {
  List<Json>? _sessions;
  Status? _status;
  bool _busy = false;
  bool _started = false;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_started) return;
    _started = true;
    unawaited(
      _run((session) async {
        final body = await session.api.get('/api/auth/sessions');
        if (mounted) setState(() => _sessions = objects(body['sessions']));
      }),
    );
  }

  Future<void> _run(Future<void> Function(Session session) work) async {
    final session = SessionScope.of(context);
    setState(() {
      _busy = true;
      _status = null;
    });
    try {
      await work(session);
    } on ApiException catch (error) {
      if (mounted) setState(() => _status = failure(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _revoke(Json item) => _run((session) async {
    await session.api.delete('/api/auth/sessions/${item['id']}');
    if (!mounted) return;
    setState(() {
      _sessions = [
        for (final s in _sessions!)
          if (s['id'] != item['id']) s,
      ];
      _status = success('Signed out ${describeDevice(item['deviceInfo'] as String?)}.');
    });
  });

  Future<void> _signOutEverywhere() async {
    final agreed = await confirm(
      context,
      title: 'Sign out everywhere?',
      text: 'Every device is signed out, including this one.',
      action: 'Sign out everywhere',
    );
    if (!agreed || !mounted) return;
    await _run((session) async {
      if (!await agreeToLoseChanges(context, session, 'Sign out everywhere')) return;
      await session.api.delete('/api/auth/sessions');
      await session.forget(discardChanges: true);
    });
  }

  @override
  Widget build(BuildContext context) => Panel(
    title: 'Where you are signed in',
    description: 'Sign out a device you no longer use or do not recognize.',
    child: Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final s in _sessions ?? const <Json>[])
          ListTile(
            contentPadding: EdgeInsets.zero,
            title: Text('${describeDevice(s['deviceInfo'] as String?)}${s['current'] == true ? ' (this device)' : ''}'),
            subtitle: Text(
              '${s['ipAddress'] ?? 'Unknown address'} · Last active ${formatDateTime(parseTime(s['lastActiveAt'])!)}',
            ),
            trailing: s['current'] == true
                ? null
                : TextButton(onPressed: _busy ? null : () => _revoke(s), child: const Text('Sign out')),
          ),
        const SizedBox(height: 8),
        OutlinedButton(onPressed: _busy ? null : _signOutEverywhere, child: const Text('Sign out everywhere')),
        StatusLine(_status),
      ],
    ),
  );
}

class DataPanel extends StatefulWidget {
  const DataPanel({super.key});

  @override
  State<DataPanel> createState() => _DataPanelState();
}

typedef _Upload = ({String name, Json body, Json preview});

class _DataPanelState extends State<DataPanel> {
  static const _maxBytes = 20 * 1024 * 1024;
  static const _tooLarge = ApiException(
    413,
    'too_large',
    'This file is too large to import. Split it into smaller files.',
  );
  bool _busy = false;
  Status? _status;
  _Upload? _upload;
  List<Json> _skipped = const [];

  Future<void> _run(Future<void> Function(ApiClient api) work) async {
    final api = StoreScope.of(context).api;
    setState(() {
      _busy = true;
      _status = null;
      _skipped = const [];
    });
    try {
      await work(api);
    } on FormatException {
      if (mounted) setState(() => _status = (text: 'This file is not readable text.', isError: true));
    } on FileSystemException catch (error) {
      if (mounted) setState(() => _status = (text: 'The file could not be used: ${error.message}', isError: true));
    } catch (error) {
      if (mounted) setState(() => _status = failure(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _export(String format) => _run((api) async {
    final response = await api.send('GET', '/api/data/export?format=$format');
    final name = 'bmo-tasks-${DateTime.now().toIso8601String().substring(0, 10)}.$format';
    final type = format == 'csv' ? 'text/csv' : 'application/json';
    if (Platform.isAndroid || Platform.isIOS) {
      final file = File(paths.join((await getTemporaryDirectory()).path, name));
      await file.writeAsBytes(response.bodyBytes);
      if (!mounted) return;
      final box = context.findRenderObject()! as RenderBox;
      try {
        await SharePlus.instance.share(
          ShareParams(
            files: [XFile(file.path, mimeType: type)],
            sharePositionOrigin: box.localToGlobal(Offset.zero) & box.size,
          ),
        );
      } finally {
        await file.delete();
      }
      return;
    }
    final place = await getSaveLocation(suggestedName: name);
    if (place == null) return;
    await File(place.path).writeAsBytes(response.bodyBytes);
    if (mounted) setState(() => _status = success('Saved to ${place.path}'));
  });

  Future<void> _choose() async {
    final file = await openFile(
      acceptedTypeGroups: const [
        XTypeGroup(
          label: 'Tasks',
          extensions: ['json', 'csv'],
          mimeTypes: ['application/json', 'text/csv', 'text/comma-separated-values'],
          uniformTypeIdentifiers: ['public.json', 'public.comma-separated-values-text'],
        ),
      ],
    );
    if (file == null || !mounted) return;
    await _run((api) async {
      setState(() => _upload = null);
      if (await file.length() > _maxBytes) throw _tooLarge;
      final body = {
        'format': file.name.toLowerCase().endsWith('.csv') ? 'csv' : 'json',
        'content': await file.readAsString(),
      };
      if (utf8.encode(jsonEncode(body)).length > _maxBytes) throw _tooLarge;
      final preview = await api.post('/api/data/import/preview', body);
      if (mounted) setState(() => _upload = (name: file.name, body: body, preview: preview));
    });
  }

  Future<void> _import(_Upload upload) {
    final store = StoreScope.of(context);
    return _run((api) async {
      final result = await api.post('/api/data/import', upload.body);
      unawaited(store.sync());
      if (!mounted) return;
      setState(() {
        _upload = null;
        _skipped = objects(result['skipped']);
        _status = success('Imported ${plural(result['imported'] as int, 'task')}.');
      });
    });
  }

  @override
  Widget build(BuildContext context) {
    final upload = _upload;
    final preview = upload?.preview;
    final total = preview?['total'] as int? ?? 0;
    final shown = objects(preview?['tasks']);
    final created = List<String>.from(preview?['newCategories'] as List? ?? const []);
    return Panel(
      title: 'Tasks in and out',
      description: 'Save every task to a file, or bring tasks in from a BMO export or a CSV file.',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Wrap(
            spacing: 8,
            runSpacing: 8,
            children: [
              OutlinedButton(onPressed: _busy ? null : () => _export('json'), child: const Text('Export JSON')),
              OutlinedButton(onPressed: _busy ? null : () => _export('csv'), child: const Text('Export CSV')),
              OutlinedButton(onPressed: _busy ? null : _choose, child: const Text('Import a file')),
            ],
          ),
          if (upload != null) ...[
            const SizedBox(height: 12),
            Text('${upload.name}: ${plural(total, 'task')} ready to import'),
            if (created.isNotEmpty) Text('New categories: ${created.join(', ')}'),
            for (final t in shown.take(20))
              Text(
                [t['title'], t['category'], if (parseTime(t['dueAt']) case final due?) formatDateTime(due)].join(' · '),
                overflow: TextOverflow.ellipsis,
              ),
            if (total > 20) const Text('Showing the first 20.'),
            if (objects(preview!['skipped']) case final skipped when skipped.isNotEmpty) _SkippedRecords(skipped),
            const SizedBox(height: 8),
            Wrap(
              spacing: 8,
              children: [
                FilledButton(
                  onPressed: _busy || total == 0 ? null : () => _import(upload),
                  child: Text('Import ${plural(total, 'task')}'),
                ),
                TextButton(onPressed: () => setState(() => _upload = null), child: const Text('Cancel')),
              ],
            ),
          ],
          StatusLine(_status),
          if (_skipped.isNotEmpty) _SkippedRecords(_skipped),
        ],
      ),
    );
  }
}

class DeletePanel extends StatefulWidget {
  const DeletePanel({super.key});

  @override
  State<DeletePanel> createState() => _DeletePanelState();
}

class _DeletePanelState extends State<DeletePanel> {
  final _password = TextEditingController();
  bool _open = false;
  bool _busy = false;
  Status? _status;

  @override
  void dispose() {
    _password.dispose();
    super.dispose();
  }

  Future<void> _delete() async {
    final session = SessionScope.of(context);
    setState(() => _busy = true);
    try {
      await session.api.delete('/api/auth/me', {'password': _password.text});
      session.flash = 'Your account will be removed within 30 days. Sign in before then to restore it.';
      await session.forget(discardChanges: true);
    } on ApiException catch (error) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _status = failure(error);
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final danger = Theme.of(context).colorScheme.error;
    return Panel(
      title: 'Delete account',
      description:
          'Signs you out everywhere and permanently removes your account and all its data within 30 days. '
          'Until then you can sign in to restore it.',
      child: _open
          ? Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                TextField(
                  controller: _password,
                  obscureText: true,
                  decoration: const InputDecoration(labelText: 'Enter your password to confirm'),
                ),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 8,
                  children: [
                    FilledButton(
                      style: FilledButton.styleFrom(
                        backgroundColor: danger,
                        foregroundColor: Theme.of(context).colorScheme.onError,
                      ),
                      onPressed: _busy ? null : _delete,
                      child: const Text('Delete my account'),
                    ),
                    TextButton(
                      onPressed: () => setState(() {
                        _open = false;
                        _status = null;
                        _password.clear();
                      }),
                      child: const Text('Cancel'),
                    ),
                  ],
                ),
                StatusLine(_status),
              ],
            )
          : Align(
              alignment: Alignment.centerLeft,
              child: TextButton(
                onPressed: () => setState(() => _open = true),
                child: Text('Delete account…', style: TextStyle(color: danger)),
              ),
            ),
    );
  }
}

class _SkippedRecords extends StatefulWidget {
  const _SkippedRecords(this.skipped);
  final List<Json> skipped;

  @override
  State<_SkippedRecords> createState() => _SkippedRecordsState();
}

class _SkippedRecordsState extends State<_SkippedRecords> {
  late bool _isOpen = widget.skipped.length <= 5;

  @override
  Widget build(BuildContext context) {
    final skipped = widget.skipped;
    return ExpansionTile(
      tilePadding: EdgeInsets.zero,
      initiallyExpanded: _isOpen,
      onExpansionChanged: (isOpen) => setState(() => _isOpen = isOpen),
      trailing: Icon(_isOpen ? HugeIcons.strokeRoundedArrowUp01 : HugeIcons.strokeRoundedArrowDown01),
      title: Text('${plural(skipped.length, 'record')} cannot be imported'),
      children: [
        for (final s in skipped.take(100))
          Align(
            alignment: Alignment.centerLeft,
            child: Text('Record ${s['record']}${s['title'] == null ? '' : ' (“${s['title']}”)'}: ${s['reason']}'),
          ),
        if (skipped.length > 100) Text('and ${skipped.length - 100} more'),
      ],
    );
  }
}
