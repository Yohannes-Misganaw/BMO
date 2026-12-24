import 'package:flutter/material.dart';

import '../data/reminders.dart';
import '../data/session.dart';
import '../data/store.dart';
import 'auth_screens.dart';
import 'shell.dart';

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

ThemeData buildTheme(Brightness brightness) {
  final scheme = ColorScheme.fromSeed(seedColor: const Color(0xFF4F46E5), brightness: brightness);
  return ThemeData(
    colorScheme: scheme,
    scaffoldBackgroundColor: scheme.surfaceContainerLowest,
    inputDecorationTheme: const InputDecorationTheme(border: OutlineInputBorder(), isDense: true),
    cardTheme: CardThemeData(
      elevation: 0,
      margin: EdgeInsets.zero,
      color: scheme.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(12),
        side: BorderSide(color: scheme.outlineVariant),
      ),
    ),
  );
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
