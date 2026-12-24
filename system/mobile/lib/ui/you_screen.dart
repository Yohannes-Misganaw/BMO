import 'dart:async';
import 'dart:math';

import 'package:flutter/material.dart';

import '../data/api.dart';
import '../data/models.dart';
import '../format.dart';
import 'account_screen.dart';
import 'app.dart';
import 'categories_page.dart';
import 'kit.dart';
import 'plan_settings.dart';
import 'reminder_settings.dart';
import 'theme.dart';

class YouScreen extends StatefulWidget {
  const YouScreen({super.key});

  @override
  State<YouScreen> createState() => _YouScreenState();
}

class _YouScreenState extends State<YouScreen> with LoadsWhenOnline {
  static const _path = '/api/preferences';
  Json? _prefs;
  Status? _status;
  bool _busy = false;
  bool _leaving = false;

  @override
  Future<void> load() async {
    try {
      final (:data, savedAt: _) = await StoreScope.of(context).cached(_path);
      if (!mounted) return;
      setState(() {
        _status = null;
        _prefs = Map<String, dynamic>.from(data['preferences'] as Map);
      });
    } on ApiException catch (error) {
      if (mounted) setState(() => _status = failure(error));
    }
  }

  Future<void> _open(Widget page) async {
    await openPage(context, page);
    if (mounted) await load();
  }

  Future<void> _setChannels(Channels channels, {required bool asksPermission}) async {
    final (store, center) = (StoreScope.of(context), RemindersScope.of(context));
    setState(() {
      _busy = true;
      _status = null;
    });
    if (asksPermission && !await center.allowNotifications() && mounted) say(context, blockedNotifications);
    try {
      final body = await store.api.patch(_path, {'channels': channels.toJson()});
      unawaited(center.refresh());
      if (!mounted) return;
      setState(() => _prefs = Map<String, dynamic>.from(body['preferences'] as Map));
      unawaited(load());
    } on ApiException catch (error) {
      if (mounted) setState(() => _status = failure(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _signOut() async {
    final session = SessionScope.of(context);
    setState(() => _leaving = true);
    try {
      if (await agreeToLoseChanges(context, session, 'Sign out')) await session.logout();
    } on ApiException catch (error) {
      if (mounted) setState(() => _status = failure(error));
    } finally {
      if (mounted) setState(() => _leaving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final session = SessionScope.of(context);
    final user = session.user;
    final online = StoreScope.of(context).online;
    final prefs = _prefs;
    if (user == null) return const SizedBox.shrink();
    return PageBody(
      children: [
        _Person(user: user, onTap: () => _open(const ProfilePage())),
        if (!session.staysSignedIn)
          const Callout(
            text: 'This device has no working secure storage, so you will need to sign in again next time.',
          ),
        StatusLine(_status),
        if (prefs != null) ...[
          _FocusTime(minutes: prefs['dailyFocusMinutes'] as int, onTap: () => _open(const PlanSettingsPage())),
          _Reminders(prefs: prefs, onChanged: _busy || !online ? null : _setChannels),
        ],
        _Links(
          links: [
            (Icons.notifications_none_rounded, 'Reminder rules', const ReminderSettingsPage()),
            (Icons.event_repeat_rounded, 'Daily plan and weekly review', const PlanSettingsPage()),
            (Icons.sell_outlined, 'Categories', const CategoriesPage()),
            (Icons.schedule_rounded, 'Working hours and time zone', const ProfilePage()),
            (Icons.devices_rounded, 'Signed-in devices', const DevicesPage()),
            (Icons.download_rounded, 'Your data and account', const DataPage()),
          ],
          onOpen: _open,
        ),
        OutlinedButton.icon(
          onPressed: _leaving ? null : _signOut,
          style: OutlinedButton.styleFrom(side: BorderSide(color: Palette.of(context).glassEdge)),
          icon: const Icon(Icons.logout_rounded, size: 18),
          label: Text(_leaving ? 'Signing out…' : 'Sign out'),
        ),
      ],
    );
  }
}

class _Person extends StatelessWidget {
  const _Person({required this.user, required this.onTap});
  final User user;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final text = Theme.of(context).textTheme;
    return MergeSemantics(
      child: Semantics(
        button: true,
        hint: 'Edit your profile',
        child: InkWell(
          onTap: onTap,
          borderRadius: BorderRadius.circular(44),
          child: Row(
            children: [
              Container(
                padding: const EdgeInsets.all(2),
                decoration: BoxDecoration(color: p.glassEdge, shape: BoxShape.circle),
                child: Avatar(user: user, size: 80),
              ),
              const SizedBox(width: 16),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(user.name, style: text.headlineMedium!.copyWith(fontSize: 28)),
                    const SizedBox(height: 6),
                    Text(user.email, style: text.bodyMedium!.copyWith(color: p.ink2)),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _FocusTime extends StatelessWidget {
  const _FocusTime({required this.minutes, required this.onTap});
  final int minutes;
  final VoidCallback onTap;

  static const _minBlocks = 8;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final blocks = max(_minBlocks, (minutes / 60).ceil());
    return Material(
      color: p.surface,
      borderRadius: BorderRadius.circular(26),
      clipBehavior: Clip.antiAlias,
      child: MergeSemantics(
        child: Semantics(
          button: true,
          child: InkWell(
            onTap: onTap,
            child: Padding(
              padding: const EdgeInsets.all(18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  Wrap(
                    alignment: WrapAlignment.spaceBetween,
                    spacing: 12,
                    children: [
                      Text('Focus time', style: Theme.of(context).textTheme.titleSmall),
                      Text('${formatMinutes(minutes)} a day', style: monoStyle(15)),
                    ],
                  ),
                  const SizedBox(height: 12),
                  Row(
                    spacing: blocks > 12 ? 2 : 5,
                    children: [
                      for (var i = 0; i < blocks; i += 1)
                        Expanded(
                          child: ClipRRect(
                            borderRadius: BorderRadius.circular(8),
                            child: SizedBox(
                              height: 24,
                              child: ColoredBox(
                                color: p.fill,
                                child: FractionallySizedBox(
                                  alignment: Alignment.centerLeft,
                                  widthFactor: (minutes / 60 - i).clamp(0, 1).toDouble(),
                                  child: ColoredBox(color: p.good),
                                ),
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                ],
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Reminders extends StatelessWidget {
  const _Reminders({required this.prefs, required this.onChanged});
  final Json prefs;
  final void Function(Channels channels, {required bool asksPermission})? onChanged;

  @override
  Widget build(BuildContext context) {
    final channels = Channels.from(prefs['channels'])!;
    final hours =
        '${clockName(context, prefs['windowStart'] as String)} to ${clockName(context, prefs['windowEnd'] as String)}, '
        'up to ${prefs['maxDailyReminders']} a day';
    return Material(
      color: Palette.of(context).surface,
      borderRadius: BorderRadius.circular(26),
      clipBehavior: Clip.antiAlias,
      child: Column(
        children: [
          SwitchListTile(
            title: const Text('Reminders on this device'),
            subtitle: Text(hours),
            value: channels.push,
            onChanged: onChanged == null ? null : (on) => onChanged!(channels.copyWith(push: on), asksPermission: on),
          ),
          SwitchListTile(
            title: const Text('Reminders in the app'),
            subtitle: const Text('Listed under the bell on Home'),
            value: channels.inApp,
            onChanged: onChanged == null
                ? null
                : (on) => onChanged!(channels.copyWith(inApp: on), asksPermission: false),
          ),
        ],
      ),
    );
  }
}

class _Links extends StatelessWidget {
  const _Links({required this.links, required this.onOpen});
  final List<(IconData, String, Widget)> links;
  final void Function(Widget page) onOpen;

  @override
  Widget build(BuildContext context) => Material(
    color: Palette.of(context).surface,
    borderRadius: BorderRadius.circular(26),
    clipBehavior: Clip.antiAlias,
    child: Column(
      children: [
        for (final (index, (icon, label, page)) in links.indexed) ...[
          if (index > 0) const Divider(indent: 18, endIndent: 18),
          ListTile(
            contentPadding: const EdgeInsets.symmetric(horizontal: 18),
            leading: Icon(icon, size: 21),
            title: Text(label),
            trailing: const Icon(Icons.arrow_forward_rounded, size: 19),
            onTap: () => onOpen(page),
          ),
        ],
      ],
    ),
  );
}
