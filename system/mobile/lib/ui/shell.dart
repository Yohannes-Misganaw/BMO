import 'dart:async';

import 'package:flutter/material.dart';
import 'package:hugeicons/hugeicons.dart';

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
  home('Home', HugeIcons.strokeRoundedHome09),
  tasks('Tasks', HugeIcons.strokeRoundedCheckList),
  insights('Insights', HugeIcons.strokeRoundedAnalytics01),
  you('You', HugeIcons.strokeRoundedUser);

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
            : BottomFade(
                child: SafeArea(
                  minimum: const EdgeInsets.only(bottom: 16),
                  child: Padding(padding: const EdgeInsets.fromLTRB(8, 20, 8, 0), child: navigation),
                ),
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
    final width = MediaQuery.sizeOf(context).width;
    final (isCompact, isTiny) = (width < 380, width < 350);
    final bar = Semantics(
      container: true,
      explicitChildNodes: true,
      label: 'Pages',
      child: DecoratedBox(
        key: const ValueKey('pages'),
        decoration: BoxDecoration(
          color: Palette.of(context).bar,
          borderRadius: BorderRadius.circular(38),
          boxShadow: const [
            BoxShadow(color: Color(0x800E0F12), blurRadius: 30, spreadRadius: -10, offset: Offset(0, 14)),
          ],
        ),
        child: Padding(
          padding: const EdgeInsets.all(6),
          child: Flex(
            direction: axis,
            mainAxisSize: MainAxisSize.min,
            children: [
              for (final p in _Place.values)
                if (!isRow)
                  _RailItem(place: p, isActive: p == place, onTap: () => onOpen(p))
                else if (p == place)
                  Flexible(
                    child: _BarItem(
                      place: p,
                      isActive: true,
                      isCompact: isCompact,
                      isTiny: isTiny,
                      onTap: () => onOpen(p),
                    ),
                  )
                else
                  _BarItem(place: p, isActive: false, isCompact: isCompact, isTiny: isTiny, onTap: () => onOpen(p)),
            ],
          ),
        ),
      ),
    );
    final add = AddButton(onPressed: () => openAddTask(context));
    return MediaQuery.withClampedTextScaling(
      maxScaleFactor: 1.3,
      child: isRow
          ? Row(
              mainAxisAlignment: MainAxisAlignment.center,
              spacing: 8,
              children: [
                Flexible(child: bar),
                add,
              ],
            )
          : Padding(
              padding: const EdgeInsets.only(left: 18),
              child: SingleChildScrollView(
                clipBehavior: Clip.none,
                child: Column(mainAxisSize: MainAxisSize.min, spacing: 14, children: [bar, add]),
              ),
            ),
    );
  }
}

class _NavButton extends StatelessWidget {
  const _NavButton({required this.place, required this.isActive, required this.onTap, required this.child});
  final _Place place;
  final bool isActive;
  final VoidCallback onTap;
  final Widget child;

  @override
  Widget build(BuildContext context) => Tooltip(
    message: place.label,
    excludeFromSemantics: true,
    child: Semantics(
      label: place.label,
      selected: isActive,
      button: true,
      child: Material(
        color: isActive ? Colors.white : Colors.transparent,
        borderRadius: BorderRadius.circular(32),
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: onTap,
          focusColor: isActive ? null : const Color(0x4DFFFFFF),
          hoverColor: isActive ? null : const Color(0x24FFFFFF),
          child: ExcludeSemantics(child: child),
        ),
      ),
    ),
  );
}

Color _navColor({required bool isActive}) => isActive ? const Color(0xFF0E0F12) : const Color(0xD9FFFFFF);

class _BarItem extends StatelessWidget {
  const _BarItem({
    required this.place,
    required this.isActive,
    required this.isCompact,
    required this.isTiny,
    required this.onTap,
  });
  final _Place place;
  final bool isActive;
  final bool isCompact;
  final bool isTiny;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final color = _navColor(isActive: isActive);
    return _NavButton(
      place: place,
      isActive: isActive,
      onTap: onTap,
      child: Container(
        height: 52,
        width: isActive ? null : (isCompact ? 48 : 52),
        padding: EdgeInsets.symmetric(
          horizontal: isActive
              ? (isTiny
                    ? 9
                    : isCompact
                    ? 12
                    : 18)
              : 0,
        ),
        child: Row(
          mainAxisSize: isActive ? MainAxisSize.min : MainAxisSize.max,
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            if (!isActive || !isTiny) Icon(place.icon, size: 21, color: color),
            if (isActive)
              Flexible(
                child: Padding(
                  padding: EdgeInsets.only(left: isTiny ? 0 : 7),
                  child: FittedBox(
                    fit: BoxFit.scaleDown,
                    child: Text(place.label, style: Theme.of(context).textTheme.titleSmall!.copyWith(color: color)),
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }
}

class _RailItem extends StatelessWidget {
  const _RailItem({required this.place, required this.isActive, required this.onTap});
  final _Place place;
  final bool isActive;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final color = _navColor(isActive: isActive);
    return _NavButton(
      place: place,
      isActive: isActive,
      onTap: onTap,
      child: SizedBox(
        width: 84,
        height: 66,
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          spacing: 2,
          children: [
            Icon(place.icon, size: 21, color: color),
            Flexible(
              child: FittedBox(
                fit: BoxFit.scaleDown,
                child: Text(place.label, style: Theme.of(context).textTheme.labelSmall!.copyWith(color: color)),
              ),
            ),
          ],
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
            child: const Icon(HugeIcons.strokeRoundedAdd01, size: 30, color: Colors.white),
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
        ? 'This device does not let BMO store tasks. Keep the app open until your changes are sent.'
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
