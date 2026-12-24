import 'dart:async';

import 'package:flutter/material.dart';

import '../data/reminders.dart';
import '../data/store.dart';
import '../format.dart';
import 'app.dart';
import 'insights_screen.dart';
import 'reminders_screen.dart';
import 'settings_screen.dart';
import 'tasks_screen.dart';

class SignedIn extends StatefulWidget {
  const SignedIn({super.key, required this.store, required this.notifier, required this.child});
  final LocalStore store;
  final Notifier notifier;
  final Widget child;

  @override
  State<SignedIn> createState() => _SignedInState();
}

class _SignedInState extends State<SignedIn> {
  late final ReminderCenter _center;
  late final AppLifecycleListener _lifecycle;

  @override
  void initState() {
    super.initState();
    final session = context.getInheritedWidgetOfExactType<SessionScope>()!.notifier!;
    _center = ReminderCenter(
      store: widget.store,
      notifier: widget.notifier,
      timezone: () => session.user?.timezone ?? 'UTC',
    )..start();
    _lifecycle = AppLifecycleListener(
      onHide: () {
        if (!widget.notifier.canSchedule) return;
        widget.store.pause();
        _center.pause();
      },
      onShow: () {
        widget.store.start();
        _center.start();
      },
    );
  }

  @override
  void dispose() {
    _lifecycle.dispose();
    _center.dispose();
    unawaited(widget.notifier.clear().catchError((Object error) => debugPrint('Reminders were not removed: $error')));
    super.dispose();
  }

  @override
  Widget build(BuildContext context) => StoreScope(
    store: widget.store,
    child: RemindersScope(center: _center, child: widget.child),
  );
}

class Shell extends StatefulWidget {
  const Shell({super.key});

  @override
  State<Shell> createState() => _ShellState();
}

class _ShellState extends State<Shell> {
  int _index = 0;

  static const _pages = [
    (label: 'Tasks', icon: Icons.checklist, page: TasksScreen()),
    (label: 'Insights', icon: Icons.insights, page: InsightsScreen()),
    (label: 'Reminders', icon: Icons.notifications_outlined, page: RemindersScreen()),
    (label: 'Settings', icon: Icons.settings_outlined, page: SettingsScreen()),
  ];

  void _open(int index) {
    setState(() => _index = index);
    RemindersScope.of(context).show(isShown: _pages[index].page is RemindersScreen);
  }

  @override
  Widget build(BuildContext context) {
    final unread = RemindersScope.of(context).unread;
    final wide = MediaQuery.sizeOf(context).width >= 720;
    Widget icon(IconData data) => data == Icons.notifications_outlined
        ? Badge(isLabelVisible: unread > 0, label: Text(unread > 9 ? '9+' : '$unread'), child: Icon(data))
        : Icon(data);
    final body = Column(
      children: [
        const SyncBar(),
        Expanded(
          child: IndexedStack(
            index: _index == 0 ? 0 : 1,
            children: [_pages.first.page, if (_index != 0) _pages[_index].page],
          ),
        ),
      ],
    );
    return Scaffold(
      body: SafeArea(
        child: wide
            ? Row(
                children: [
                  NavigationRail(
                    selectedIndex: _index,
                    onDestinationSelected: _open,
                    labelType: NavigationRailLabelType.all,
                    destinations: [
                      for (final p in _pages) NavigationRailDestination(icon: icon(p.icon), label: Text(p.label)),
                    ],
                  ),
                  const VerticalDivider(width: 1),
                  Expanded(child: body),
                ],
              )
            : body,
      ),
      bottomNavigationBar: wide
          ? null
          : NavigationBar(
              selectedIndex: _index,
              onDestinationSelected: _open,
              destinations: [for (final p in _pages) NavigationDestination(icon: icon(p.icon), label: p.label)],
            ),
    );
  }
}

class SyncBar extends StatelessWidget {
  const SyncBar({super.key});

  @override
  Widget build(BuildContext context) {
    final store = StoreScope.of(context);
    final scheme = Theme.of(context).colorScheme;
    final waiting = store.pending == 0 ? '' : ' · ${plural(store.pending, 'change')} waiting';
    final stuck = !store.online || store.hasTrouble;
    final text = !store.online
        ? 'Offline$waiting'
        : store.hasTrouble
        ? 'Saving to your account is not working right now$waiting'
        : !store.isDurable
        ? 'This device does not let TaPS store tasks. Keep the app open until your changes are sent.'
        : null;
    if (text == null) return const SizedBox.shrink();
    return Material(
      color: scheme.tertiaryContainer,
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 4),
        child: Row(
          children: [
            Expanded(
              child: Semantics(
                liveRegion: true,
                child: Text(text, style: TextStyle(color: scheme.onTertiaryContainer)),
              ),
            ),
            if (stuck) TextButton(onPressed: store.sync, child: const Text('Try now')),
          ],
        ),
      ),
    );
  }
}
