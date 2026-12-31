import 'dart:async';

import 'package:flutter/material.dart';
import 'package:hugeicons/hugeicons.dart';

import '../data/api.dart';
import '../data/models.dart';
import '../format.dart';
import 'account_screen.dart';
import 'app.dart';
import 'categories_page.dart';
import 'charts.dart';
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
      await load();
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
        if (_status != null) Inset(child: StatusLine(_status)),
        if (prefs != null) ...[
          _FocusTime(minutes: prefs['dailyFocusMinutes'] as int, onTap: () => _open(const PlanSettingsPage())),
          _Reminders(prefs: prefs, onChanged: _busy || !online ? null : _setChannels),
        ],
        _Links(
          links: [
            (HugeIcons.strokeRoundedNotification01, 'Reminder rules', const ReminderSettingsPage()),
            (HugeIcons.strokeRoundedCalendar03, 'Daily plan and weekly review', const PlanSettingsPage()),
            (HugeIcons.strokeRoundedTag01, 'Categories', const CategoriesPage()),
            (HugeIcons.strokeRoundedClock01, 'Working hours and time zone', const ProfilePage()),
            (HugeIcons.strokeRoundedLaptopPhoneSync, 'Signed-in devices', const DevicesPage()),
            (HugeIcons.strokeRoundedDownload01, 'Your data and account', const DataPage()),
          ],
          onOpen: _open,
        ),
        OutlinedButton.icon(
          onPressed: _leaving ? null : _signOut,
          style: OutlinedButton.styleFrom(side: BorderSide.none, minimumSize: const Size(0, 56)),
          icon: const Icon(HugeIcons.strokeRoundedLogout01, size: 18),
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
    return Padding(
      padding: const EdgeInsets.fromLTRB(6, 2, 6, 8),
      child: MergeSemantics(
        child: Semantics(
          button: true,
          hint: 'Edit your profile',
          child: InkWell(
            onTap: onTap,
            borderRadius: BorderRadius.circular(36),
            child: Row(
              spacing: 14,
              children: [
                Avatar(user: user, size: 60),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(user.name, style: text.headlineMedium!.copyWith(fontSize: 26)),
                      Text(user.email, style: text.bodySmall),
                    ],
                  ),
                ),
                Container(
                  width: 48,
                  height: 48,
                  decoration: BoxDecoration(color: p.surface, shape: BoxShape.circle),
                  child: const Icon(HugeIcons.strokeRoundedPencilEdit01, size: 20),
                ),
              ],
            ),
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

  static const _fullDay = 8 * 60;

  @override
  Widget build(BuildContext context) => MergeSemantics(
    child: Semantics(
      button: true,
      child: Surface(
        onTap: onTap,
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          spacing: 12,
          children: [
            TitleLine(
              title: Text('Focus time', style: Theme.of(context).textTheme.titleSmall),
              note: '${formatMinutes(minutes)} a day',
              noteStyle: monoStyle(14),
            ),
            TickBar(value: minutes / _fullDay, height: 22),
          ],
        ),
      ),
    ),
  );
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
    return Surface(
      padding: const EdgeInsets.symmetric(vertical: 4),
      child: Column(
        children: [
          SwitchListTile(
            title: const Text('Reminders on this device'),
            subtitle: Text(hours),
            value: channels.push,
            onChanged: onChanged == null ? null : (on) => onChanged!(channels.copyWith(push: on), asksPermission: on),
          ),
          const Divider(indent: 16, endIndent: 16),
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
  Widget build(BuildContext context) => CardGroup(
    children: [
      for (final (icon, label, page) in links)
        Surface.row(
          child: ListTile(
            contentPadding: const EdgeInsets.fromLTRB(12, 0, 14, 0),
            horizontalTitleGap: 12,
            leading: Container(
              width: 38,
              height: 38,
              decoration: BoxDecoration(color: Palette.of(context).fill, shape: BoxShape.circle),
              child: Icon(icon, size: 19),
            ),
            title: Text(label),
            trailing: Icon(HugeIcons.strokeRoundedArrowRight01, size: 21, color: Palette.of(context).ink2),
            onTap: () => onOpen(page),
          ),
        ),
    ],
  );
}
