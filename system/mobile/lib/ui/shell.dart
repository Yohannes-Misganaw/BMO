import 'dart:async';

import 'package:flutter/material.dart';

import '../data/reminders.dart';
import '../data/store.dart';
import '../data/views.dart';
import '../format.dart';
import 'add_screen.dart';
import 'app.dart';
import 'glow.dart';
import 'home_screen.dart';
import 'insights_screen.dart';
import 'kit.dart';
import 'tasks_screen.dart';
import 'theme.dart';
import 'you_screen.dart';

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

enum _Place {
  home('Home', Icons.home_outlined),
  tasks('Tasks', Icons.checklist_rounded),
  insights('Insights', Icons.bar_chart_rounded),
  you('You', Icons.person_outline_rounded);

  const _Place(this.label, this.icon);
  final String label;
  final IconData icon;
}

class _ShellState extends State<Shell> {
  _Place _place = _Place.home;
  final _view = ValueNotifier(TaskView.today);
  bool _wasInTasks = false;

  @override
  void dispose() {
    _view.dispose();
    super.dispose();
  }

  void _open(_Place place) => setState(() {
    _place = place;
    _wasInTasks |= place == _Place.tasks;
  });

  void _showTasks(TaskView view) {
    _view.value = view;
    _open(_Place.tasks);
  }

  @override
  Widget build(BuildContext context) {
    final wide = MediaQuery.sizeOf(context).width >= 720;
    final navigation = _Navigation(place: _place, onOpen: _open, axis: wide ? Axis.vertical : Axis.horizontal);
    final body = SafeArea(
      bottom: false,
      child: Column(
        children: [
          const SyncBar(),
          Expanded(
            child: IndexedStack(
              index: _place.index,
              children: [
                HomeScreen(isShown: _place == _Place.home, onSelectView: _showTasks),
                _wasInTasks ? TasksScreen(view: _view) : const SizedBox.shrink(),
                _place == _Place.insights ? const InsightsScreen() : const SizedBox.shrink(),
                _place == _Place.you ? const YouScreen() : const SizedBox.shrink(),
              ],
            ),
          ),
        ],
      ),
    );
    return GlowBackground(
      child: Scaffold(
        backgroundColor: Colors.transparent,
        extendBody: true,
        body: wide
            ? Row(
                children: [
                  SafeArea(right: false, child: Center(child: navigation)),
                  Expanded(child: body),
                ],
              )
            : body,
        bottomNavigationBar: wide
            ? null
            : SafeArea(
                minimum: const EdgeInsets.only(bottom: 16),
                child: Padding(padding: const EdgeInsets.fromLTRB(14, 8, 14, 0), child: navigation),
              ),
      ),
    );
  }
}

class _Navigation extends StatelessWidget {
  const _Navigation({required this.place, required this.onOpen, required this.axis});
  final _Place place;
  final void Function(_Place place) onOpen;
  final Axis axis;

  @override
  Widget build(BuildContext context) {
    final isRow = axis == Axis.horizontal;
    final places = [
      for (final p in _Place.values) _NavItem(place: p, isActive: p == place, isRow: isRow, onTap: () => onOpen(p)),
    ];
    final bar = Semantics(
      container: true,
      explicitChildNodes: true,
      label: 'Pages',
      child: GlassBar(
        radius: 36,
        child: Flex(
          direction: axis,
          mainAxisSize: isRow ? MainAxisSize.max : MainAxisSize.min,
          children: [for (final item in places) isRow ? Expanded(child: item) : item],
        ),
      ),
    );
    final add = AddButton(onPressed: () => openAddTask(context));
    return isRow
        ? Row(
            children: [
              Expanded(child: bar),
              const SizedBox(width: 10),
              add,
            ],
          )
        : Padding(
            padding: const EdgeInsets.only(left: 18),
            child: SingleChildScrollView(
              clipBehavior: Clip.none,
              child: Column(mainAxisSize: MainAxisSize.min, children: [bar, const SizedBox(height: 14), add]),
            ),
          );
  }
}

class _NavItem extends StatelessWidget {
  const _NavItem({required this.place, required this.isActive, required this.isRow, required this.onTap});
  final _Place place;
  final bool isActive;
  final bool isRow;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final color = isActive ? p.onInk : p.ink2;
    return Semantics(
      selected: isActive,
      button: true,
      child: Material(
        color: isActive ? p.ink : Colors.transparent,
        borderRadius: BorderRadius.circular(30),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          child: SizedBox(
            width: isRow ? null : 84,
            height: isRow ? 58 : 66,
            child: Column(
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                Icon(place.icon, size: 21, color: color),
                const SizedBox(height: 2),
                Flexible(
                  child: FittedBox(
                    fit: BoxFit.scaleDown,
                    child: Text(place.label, style: Theme.of(context).textTheme.labelSmall!.copyWith(color: color)),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class AddButton extends StatelessWidget {
  const AddButton({super.key, required this.onPressed});
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) => Tooltip(
    message: 'Add a task',
    excludeFromSemantics: true,
    child: Semantics(
      label: 'Add a task',
      button: true,
      child: DecoratedBox(
        decoration: const BoxDecoration(
          shape: BoxShape.circle,
          boxShadow: [BoxShadow(color: Color(0x800B7A3B), blurRadius: 26, spreadRadius: -8, offset: Offset(0, 12))],
        ),
        child: SizedBox.square(
          dimension: 64,
          child: ToneCard(
            tone: Tone.emerald,
            radius: 32,
            padding: EdgeInsets.zero,
            onTap: onPressed,
            child: const Icon(Icons.add_rounded, size: 30, color: Colors.white),
          ),
        ),
      ),
    ),
  );
}

class SyncBar extends StatelessWidget {
  const SyncBar({super.key});

  @override
  Widget build(BuildContext context) {
    final store = StoreScope.of(context);
    final p = Palette.of(context);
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
    return Centered(
      child: Container(
        margin: const EdgeInsets.only(top: 8),
        padding: const EdgeInsets.fromLTRB(18, 2, 6, 2),
        decoration: BoxDecoration(color: p.warnSoft, borderRadius: BorderRadius.circular(26)),
        child: Row(
          children: [
            Expanded(
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 8),
                child: Semantics(
                  liveRegion: true,
                  child: Text(
                    text,
                    style: TextStyle(color: p.warn, fontWeight: FontWeight.w600),
                  ),
                ),
              ),
            ),
            if (stuck)
              TextButton(
                onPressed: store.sync,
                style: TextButton.styleFrom(foregroundColor: p.warn),
                child: const Text('Try now'),
              ),
          ],
        ),
      ),
    );
  }
}
