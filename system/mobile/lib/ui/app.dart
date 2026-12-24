import 'package:flutter/material.dart';

import '../data/reminders.dart';
import '../data/session.dart';
import '../data/store.dart';
import 'auth_screens.dart';
import 'shell.dart';
import 'theme.dart';

class SessionScope extends InheritedNotifier<Session> {
  const SessionScope({super.key, required Session session, required super.child}) : super(notifier: session);

  static Session of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<SessionScope>()!.notifier!;
}

class StoreScope extends InheritedNotifier<LocalStore> {
  const StoreScope({super.key, required LocalStore store, required super.child}) : super(notifier: store);

  static LocalStore of(BuildContext context) => context.dependOnInheritedWidgetOfExactType<StoreScope>()!.notifier!;
}

class RemindersScope extends InheritedNotifier<ReminderCenter> {
  const RemindersScope({super.key, required ReminderCenter center, required super.child}) : super(notifier: center);

  static ReminderCenter of(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<RemindersScope>()!.notifier!;
}

mixin LoadsWhenOnline<T extends StatefulWidget> on State<T> {
  bool? _wasOnline;
  Future<void> _loads = Future.value();

  Future<void> load();

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    final online = StoreScope.of(context).online;
    if (_wasOnline == online) return;
    final isFirst = _wasOnline == null;
    _wasOnline = online;
    if (isFirst || online) _loads = _loadAfter(_loads);
  }

  Future<void> _loadAfter(Future<void> earlier) async {
    await earlier;
    if (!mounted) return;
    try {
      await load();
    } catch (error, stack) {
      FlutterError.reportError(FlutterErrorDetails(exception: error, stack: stack, library: 'pages'));
    }
  }
}

class TapsApp extends StatelessWidget {
  const TapsApp({super.key, required this.session, required this.notifier});
  final Session session;
  final Notifier notifier;

  @override
  Widget build(BuildContext context) {
    return SessionScope(
      session: session,
      child: ListenableBuilder(
        listenable: session,
        builder: (context, _) {
          final (user, store) = (session.user, session.store);
          final signedIn = user != null && store != null;
          return MaterialApp(
            key: ValueKey(signedIn ? user.id : null),
            title: 'TaPS',
            debugShowCheckedModeBanner: false,
            theme: buildTheme(Brightness.light),
            darkTheme: buildTheme(Brightness.dark),
            builder: signedIn
                ? (context, child) => SignedIn(key: ObjectKey(store), store: store, notifier: notifier, child: child!)
                : null,
            home: session.loading
                ? const Scaffold(body: Center(child: CircularProgressIndicator()))
                : signedIn
                ? const Shell()
                : const LoginScreen(),
          );
        },
      ),
    );
  }
}
