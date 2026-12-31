import 'package:flutter/material.dart';
import 'package:hugeicons/hugeicons.dart';

import '../data/api.dart';
import '../data/models.dart';
import '../format.dart';
import 'app.dart';
import 'charts.dart';
import 'glow.dart';
import 'kit.dart';
import 'theme.dart';

class _AuthPage extends StatelessWidget {
  const _AuthPage({
    required this.headline,
    required this.title,
    required this.children,
    this.subtitle,
    this.canGoBack = false,
  });
  final String headline;
  final String title;
  final String? subtitle;
  final List<Widget> children;
  final bool canGoBack;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final text = Theme.of(context).textTheme;
    return SeaBackground(
      child: Scaffold(
        backgroundColor: Colors.transparent,
        body: SafeArea(
          child: LayoutBuilder(
            builder: (context, box) => SingleChildScrollView(
              child: ConstrainedBox(
                constraints: BoxConstraints(minHeight: box.maxHeight),
                child: Center(
                  child: ConstrainedBox(
                    constraints: BoxConstraints(minHeight: box.maxHeight, maxWidth: 480),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Padding(
                          padding: const EdgeInsets.fromLTRB(24, 20, 24, 24),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              if (canGoBack)
                                RoundButton(
                                  tooltip: 'Back',
                                  icon: HugeIcons.strokeRoundedArrowLeft01,
                                  onPressed: () => Navigator.maybePop(context),
                                )
                              else
                                Row(
                                  spacing: 12,
                                  children: [
                                    const Logo(color: Color(0xFF0E0F12), barColor: Colors.white),
                                    ExcludeSemantics(
                                      child: Text('BMO', style: text.titleLarge!.copyWith(color: Colors.white)),
                                    ),
                                  ],
                                ),
                              const SizedBox(height: 18),
                              Text(headline, style: text.displaySmall!.copyWith(color: Colors.white)),
                            ],
                          ),
                        ),
                        if (!canGoBack && box.maxHeight >= 780 && !hasLargeText(context))
                          const Padding(padding: EdgeInsets.only(bottom: 20), child: _Art()),
                        Padding(
                          padding: const EdgeInsets.all(8),
                          child: Material(
                            color: p.ground,
                            borderRadius: BorderRadius.circular(38),
                            child: Padding(
                              padding: const EdgeInsets.fromLTRB(22, 26, 22, 20),
                              child: AutofillGroup(
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.stretch,
                                  children: [
                                    Semantics(header: true, child: Text(title, style: text.headlineSmall)),
                                    if (subtitle case final subtitle?) Text(subtitle),
                                    const SizedBox(height: 18),
                                    for (final (index, child) in children.indexed) ...[
                                      if (index > 0) const SizedBox(height: 14),
                                      child,
                                    ],
                                  ],
                                ),
                              ),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _Art extends StatelessWidget {
  const _Art();

  @override
  Widget build(BuildContext context) {
    final titles = Theme.of(context).textTheme.labelMedium!.copyWith(color: const Color(0xFF0E0F12));
    return ExcludeSemantics(
      child: MediaQuery.withNoTextScaling(
        child: SizedBox(
          height: 200,
          child: Stack(
            alignment: const Alignment(0.05, 1),
            children: [
              const StackedBars(width: 206),
              Positioned(
                top: 0,
                right: 12,
                child: _TiltedCard(
                  angle: 0.13,
                  children: [
                    Text('Submit physics homework', style: titles),
                    Text('17:00 · 1 h 30', style: monoStyle(12, color: const Color(0xFF50545C))),
                  ],
                ),
              ),
              Positioned(
                top: 48,
                left: 12,
                child: _TiltedCard(
                  angle: -0.14,
                  children: [
                    Text('3 h of 4 h planned', style: titles),
                    const Padding(
                      padding: EdgeInsets.only(top: 6, bottom: 2),
                      child: SizedBox(width: 118, child: TickBar(value: 0.75, color: Color(0xFF0B7A3B), height: 13)),
                    ),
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

class _TiltedCard extends StatelessWidget {
  const _TiltedCard({required this.angle, required this.children});
  final double angle;
  final List<Widget> children;

  @override
  Widget build(BuildContext context) => Transform.rotate(
    angle: angle,
    child: Container(
      padding: const EdgeInsets.symmetric(horizontal: 15, vertical: 11),
      decoration: BoxDecoration(
        color: const Color(0xF2FFFFFF),
        borderRadius: BorderRadius.circular(20),
        boxShadow: const [BoxShadow(color: Color(0x66051459), blurRadius: 24, spreadRadius: -8, offset: Offset(0, 12))],
      ),
      child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: children),
    ),
  );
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
        headline: 'Know what to do next, and why.',
        title: 'Sign in',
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
          FilledButton(
            onPressed: busy ? null : _signIn,
            style: tallButton,
            child: Text(busy ? 'Signing in…' : 'Sign in'),
          ),
          Wrap(
            alignment: WrapAlignment.spaceBetween,
            children: [
              TextButton(
                onPressed: () => openPage(context, const RegisterScreen()),
                child: const Text('Create an account'),
              ),
              TextButton(
                onPressed: () => openPage(context, const ForgotPasswordScreen()),
                child: const Text('Forgot password?'),
              ),
            ],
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
        headline: 'Write it once. It lands in the right place.',
        title: 'Create your account',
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
          FilledButton(
            onPressed: busy ? null : _create,
            style: tallButton,
            child: Text(busy ? 'Creating…' : 'Create account'),
          ),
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
        headline: 'Forgot your password?',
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
            FilledButton(onPressed: busy ? null : _send, style: tallButton, child: const Text('Send reset link')),
          ],
        ],
      ),
    );
  }
}
