import 'package:flutter/material.dart';

import '../data/api.dart';
import '../data/models.dart';
import '../format.dart';
import 'app.dart';
import 'kit.dart';

class _AuthPage extends StatelessWidget {
  const _AuthPage({required this.title, required this.subtitle, required this.children, this.canGoBack = false});
  final String title;
  final String subtitle;
  final List<Widget> children;
  final bool canGoBack;

  @override
  Widget build(BuildContext context) {
    final text = Theme.of(context).textTheme;
    return Scaffold(
      appBar: canGoBack ? AppBar() : null,
      body: SafeArea(
        child: Center(
          child: SingleChildScrollView(
            padding: const EdgeInsets.all(24),
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 400),
              child: AutofillGroup(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Text('TaPS', style: text.titleLarge?.copyWith(color: Theme.of(context).colorScheme.primary)),
                    const SizedBox(height: 16),
                    Semantics(header: true, child: Text(title, style: text.headlineSmall)),
                    const SizedBox(height: 4),
                    Text(subtitle),
                    const SizedBox(height: 24),
                    for (final child in children) Padding(padding: const EdgeInsets.only(bottom: 16), child: child),
                  ],
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

String? _required(String? value) => value == null || value.trim().isEmpty ? 'This is needed' : null;

mixin _Submitting<T extends StatefulWidget> on State<T> {
  final form = GlobalKey<FormState>();
  bool busy = false;
  Status? status;

  Future<void> submit(Future<void> Function() work) async {
    if (busy || !form.currentState!.validate()) return;
    setState(() {
      busy = true;
      status = null;
    });
    try {
      await work();
    } catch (error) {
      if (mounted) setState(() => status = failure(error));
    } finally {
      if (mounted) setState(() => busy = false);
    }
  }
}

class LoginScreen extends StatefulWidget {
  const LoginScreen({super.key});

  @override
  State<LoginScreen> createState() => _LoginScreenState();
}

class _LoginScreenState extends State<LoginScreen> with _Submitting {
  final _identifier = TextEditingController();
  final _password = TextEditingController();
  DateTime? _deletion;
  String? _flash;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    _flash ??= SessionScope.of(context).takeFlash();
  }

  @override
  void dispose() {
    _identifier.dispose();
    _password.dispose();
    super.dispose();
  }

  Future<void> _signIn({bool restore = false}) => submit(() async {
    setState(() => _deletion = null);
    try {
      await SessionScope.of(context).login(_identifier.text.trim(), _password.text, restore: restore);
    } on ApiException catch (error) {
      if (error.code != 'deletion_scheduled' || !mounted) rethrow;
      final details = error.details as Map;
      setState(() => _deletion = parseTime(details['deletionScheduledAt']));
    }
  });

  @override
  Widget build(BuildContext context) {
    return Form(
      key: form,
      child: _AuthPage(
        title: 'Welcome back',
        subtitle: 'Sign in to see what matters today.',
        children: [
          if (_flash case final flash?) Callout(text: flash),
          TextFormField(
            controller: _identifier,
            decoration: const InputDecoration(labelText: 'Email or username'),
            autofillHints: const [AutofillHints.username],
            keyboardType: TextInputType.emailAddress,
            textInputAction: TextInputAction.next,
            autocorrect: false,
            validator: _required,
          ),
          TextFormField(
            controller: _password,
            decoration: const InputDecoration(labelText: 'Password'),
            autofillHints: const [AutofillHints.password],
            obscureText: true,
            validator: _required,
            onFieldSubmitted: (_) => _signIn(),
          ),
          StatusLine(status),
          if (_deletion case final date?)
            Callout(
              text: 'This account will be deleted on ${formatDate(date)}.',
              actions: [
                FilledButton(
                  onPressed: busy ? null : () => _signIn(restore: true),
                  child: const Text('Keep my account and sign in'),
                ),
              ],
            ),
          FilledButton(onPressed: busy ? null : _signIn, child: Text(busy ? 'Signing in…' : 'Sign in')),
          TextButton(
            onPressed: () =>
                Navigator.push(context, MaterialPageRoute<void>(builder: (_) => const ForgotPasswordScreen())),
            child: const Text('Forgot your password?'),
          ),
          TextButton(
            onPressed: () => Navigator.push(context, MaterialPageRoute<void>(builder: (_) => const RegisterScreen())),
            child: const Text('New here? Create an account'),
          ),
        ],
      ),
    );
  }
}

class RegisterScreen extends StatefulWidget {
  const RegisterScreen({super.key});

  @override
  State<RegisterScreen> createState() => _RegisterScreenState();
}

class _RegisterScreenState extends State<RegisterScreen> with _Submitting {
  final _name = TextEditingController();
  final _email = TextEditingController();
  final _username = TextEditingController();
  final _password = TextEditingController();

  @override
  void dispose() {
    for (final c in [_name, _email, _username, _password]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _create() => submit(() {
    final name = _name.text.trim();
    return SessionScope.of(context).register(
      email: _email.text.trim(),
      username: _username.text.trim(),
      password: _password.text,
      displayName: name.isEmpty ? null : name,
    );
  });

  @override
  Widget build(BuildContext context) {
    return Form(
      key: form,
      child: _AuthPage(
        title: 'Create your account',
        subtitle: 'Type tasks the way you think. TaPS handles the rest.',
        canGoBack: true,
        children: [
          TextFormField(
            controller: _name,
            decoration: const InputDecoration(labelText: 'Name (optional)'),
            autofillHints: const [AutofillHints.name],
            textInputAction: TextInputAction.next,
          ),
          TextFormField(
            controller: _email,
            decoration: const InputDecoration(labelText: 'Email'),
            autofillHints: const [AutofillHints.email],
            keyboardType: TextInputType.emailAddress,
            textInputAction: TextInputAction.next,
            validator: _required,
          ),
          TextFormField(
            controller: _username,
            decoration: const InputDecoration(labelText: 'Username'),
            autofillHints: const [AutofillHints.newUsername],
            autocorrect: false,
            textInputAction: TextInputAction.next,
            validator: (value) => RegExp(r'^[A-Za-z0-9_.-]{3,32}$').hasMatch(value?.trim() ?? '')
                ? null
                : 'Use 3 to 32 letters, digits, “_”, “.” or “-”',
          ),
          TextFormField(
            controller: _password,
            decoration: const InputDecoration(
              labelText: 'Password',
              helperText: 'At least 8 characters, with a letter and a digit.',
            ),
            autofillHints: const [AutofillHints.newPassword],
            obscureText: true,
            validator: (value) => switch (value ?? '') {
              final v when v.length < 8 => 'Use at least 8 characters',
              final v when !v.contains(RegExp('[A-Za-z]')) || !v.contains(RegExp('[0-9]')) =>
                'Use at least one letter and one digit',
              _ => null,
            },
            onFieldSubmitted: (_) => _create(),
          ),
          StatusLine(status),
          FilledButton(onPressed: busy ? null : _create, child: Text(busy ? 'Creating…' : 'Create account')),
        ],
      ),
    );
  }
}

class ForgotPasswordScreen extends StatefulWidget {
  const ForgotPasswordScreen({super.key});

  @override
  State<ForgotPasswordScreen> createState() => _ForgotPasswordScreenState();
}

class _ForgotPasswordScreenState extends State<ForgotPasswordScreen> with _Submitting {
  final _email = TextEditingController();
  String? _sent;

  @override
  void dispose() {
    _email.dispose();
    super.dispose();
  }

  Future<void> _send() => submit(() async {
    final body = await SessionScope.of(context).api.post('/api/auth/password/forgot', {'email': _email.text.trim()});
    if (mounted) setState(() => _sent = body['message'] as String);
  });

  @override
  Widget build(BuildContext context) {
    return Form(
      key: form,
      child: _AuthPage(
        title: 'Reset your password',
        subtitle: 'We will email you a link that works for one hour.',
        canGoBack: true,
        children: [
          if (_sent case final sent?)
            Callout(text: sent)
          else ...[
            TextFormField(
              controller: _email,
              decoration: const InputDecoration(labelText: 'Email'),
              autofillHints: const [AutofillHints.email],
              keyboardType: TextInputType.emailAddress,
              validator: _required,
              onFieldSubmitted: (_) => _send(),
            ),
            StatusLine(status),
            FilledButton(onPressed: busy ? null : _send, child: const Text('Send reset link')),
          ],
        ],
      ),
    );
  }
}
