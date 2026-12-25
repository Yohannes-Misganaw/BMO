# TaPS phone and desktop app

Flutter client for Android, iOS, Windows, macOS and Linux.

```bash
flutter pub get
flutter run -d linux --dart-define=API_URL=http://localhost:4000
```

- `lib/data/` the API client, the SQLite copy, synchronization and reminders. It does not depend on `lib/ui/`.
- `lib/ui/` the screens.

Checks: `dart format --set-exit-if-changed lib test integration_test && flutter analyze && flutter test`

Supported systems, reminders, publishing and the live test are described in
[the main README](../README.md#phone-and-desktop-app-fr-137).
