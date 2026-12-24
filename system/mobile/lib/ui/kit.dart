import 'package:flutter/material.dart';

import '../data/api.dart';
import 'glow.dart';
import 'theme.dart';

const contentWidth = 760.0;

class PageBody extends StatelessWidget {
  const PageBody({super.key, required this.children, this.maxWidth = contentWidth, this.gap = 14});
  final List<Widget> children;
  final double maxWidth;
  final double gap;

  @override
  Widget build(BuildContext context) => SingleChildScrollView(
    padding: EdgeInsets.only(top: 10, bottom: 24 + MediaQuery.paddingOf(context).bottom),
    child: Centered(
      maxWidth: maxWidth,
      child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, spacing: gap, children: children),
    ),
  );
}

class Centered extends StatelessWidget {
  const Centered({super.key, required this.child, this.maxWidth = contentWidth});
  final Widget child;
  final double maxWidth;

  @override
  Widget build(BuildContext context) => Center(
    heightFactor: 1,
    child: ConstrainedBox(
      constraints: BoxConstraints(maxWidth: maxWidth + 36),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 18),
        child: SizedBox(width: double.infinity, child: child),
      ),
    ),
  );
}

class PageTitle extends StatelessWidget {
  const PageTitle(this.text, {super.key, this.actions = const []});
  final String text;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) => Wrap(
    alignment: WrapAlignment.spaceBetween,
    crossAxisAlignment: WrapCrossAlignment.center,
    spacing: 12,
    runSpacing: 8,
    children: [
      Semantics(header: true, child: Text(text, style: Theme.of(context).textTheme.headlineLarge)),
      if (actions.isNotEmpty) Wrap(spacing: 8, children: actions),
    ],
  );
}

class SubPage extends StatelessWidget {
  const SubPage({
    super.key,
    this.title,
    this.leading,
    this.actions = const [],
    this.bottom,
    this.maxWidth = contentWidth,
    required this.child,
  });
  final String? title;
  final Widget? leading;
  final List<Widget> actions;
  final Widget? bottom;
  final double maxWidth;
  final Widget child;

  @override
  Widget build(BuildContext context) => GlowBackground(
    child: Scaffold(
      backgroundColor: Colors.transparent,
      extendBody: true,
      bottomNavigationBar: switch (bottom) {
        final bottom? => SafeArea(
          minimum: const EdgeInsets.only(bottom: 16),
          child: Centered(
            maxWidth: maxWidth,
            child: Padding(
              padding: const EdgeInsets.only(top: 8),
              child: GlassBar(radius: 32, child: bottom),
            ),
          ),
        ),
        null => null,
      },
      body: SafeArea(
        bottom: false,
        child: Column(
          children: [
            Centered(
              maxWidth: maxWidth,
              child: Padding(
                padding: const EdgeInsets.symmetric(vertical: 10),
                child: Row(
                  children: [
                    leading ??
                        RoundButton(
                          tooltip: 'Back',
                          icon: Icons.chevron_left_rounded,
                          onPressed: () => Navigator.maybePop(context),
                        ),
                    const SizedBox(width: 12),
                    Expanded(
                      child: title == null
                          ? const SizedBox.shrink()
                          : Semantics(header: true, child: Text(title!, style: Theme.of(context).textTheme.titleLarge)),
                    ),
                    for (final action in actions) Padding(padding: const EdgeInsets.only(left: 8), child: action),
                  ],
                ),
              ),
            ),
            Expanded(child: child),
          ],
        ),
      ),
    ),
  );
}

class CloseRoundButton extends StatelessWidget {
  const CloseRoundButton({super.key});

  @override
  Widget build(BuildContext context) =>
      RoundButton(tooltip: 'Close', icon: Icons.close_rounded, onPressed: () => Navigator.maybePop(context));
}

class RoundButton extends StatelessWidget {
  const RoundButton({
    super.key,
    required this.tooltip,
    required this.icon,
    required this.onPressed,
    this.color,
    this.count = 0,
    this.countColor,
    this.isOn = false,
  });
  final String tooltip;
  final IconData icon;
  final VoidCallback? onPressed;
  final Color? color;
  final int count;
  final Color? countColor;
  final bool isOn;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return Badge(
      isLabelVisible: count > 0,
      label: ExcludeSemantics(child: Text(count > 9 ? '9+' : '$count', style: monoStyle(11))),
      backgroundColor: countColor ?? p.bad,
      textColor: p.onInk,
      largeSize: 18,
      offset: const Offset(-2, -1),
      child: IconButton(
        tooltip: tooltip,
        onPressed: onPressed,
        isSelected: isOn,
        icon: Icon(icon, size: 21),
        style: IconButton.styleFrom(
          fixedSize: const Size.square(48),
          backgroundColor: isOn ? p.ink : p.surface,
          foregroundColor: isOn ? p.onInk : color ?? p.ink,
          disabledBackgroundColor: p.surface,
          side: BorderSide(color: p.glassEdge),
          shadowColor: const Color(0x1F0E0F12),
          elevation: 2,
        ),
      ),
    );
  }
}

class Choice extends StatelessWidget {
  const Choice({super.key, required this.label, required this.isSelected, required this.onSelected});
  final Widget label;
  final bool isSelected;
  final VoidCallback onSelected;

  @override
  Widget build(BuildContext context) => Theme(
    data: Theme.of(context).copyWith(canvasColor: Colors.transparent),
    child: ChoiceChip(label: label, selected: isSelected, onSelected: (_) => onSelected()),
  );
}

class Tag extends StatelessWidget {
  const Tag(this.label, {super.key, required this.color, required this.background});
  final String label;
  final Color color;
  final Color background;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
    decoration: BoxDecoration(color: background, borderRadius: BorderRadius.circular(99)),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      children: [
        Container(
          width: 6,
          height: 6,
          decoration: BoxDecoration(color: color, shape: BoxShape.circle),
        ),
        const SizedBox(width: 6),
        Flexible(
          child: Text(label, style: Theme.of(context).textTheme.labelSmall!.copyWith(color: color)),
        ),
      ],
    ),
  );
}

class Panel extends StatelessWidget {
  const Panel({
    super.key,
    required this.title,
    this.description,
    this.trailing,
    this.isGlass = false,
    required this.child,
  });
  final String title;
  final String? description;
  final Widget? trailing;
  final bool isGlass;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final text = Theme.of(context).textTheme;
    return Material(
      color: isGlass ? p.glass : p.surface,
      shape: RoundedRectangleBorder(
        borderRadius: BorderRadius.circular(26),
        side: isGlass ? BorderSide(color: p.glassEdge) : BorderSide.none,
      ),
      child: Padding(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Wrap(
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: 12,
              runSpacing: 6,
              children: [
                Semantics(header: true, child: Text(title, style: text.titleLarge!.copyWith(fontSize: 18))),
                ?trailing,
              ],
            ),
            if (description case final description?) ...[
              const SizedBox(height: 2),
              Text(description, style: text.bodySmall),
            ],
            const SizedBox(height: 12),
            child,
          ],
        ),
      ),
    );
  }
}

Future<T?> openPage<T>(BuildContext context, Widget page) =>
    Navigator.push(context, MaterialPageRoute<T>(builder: (_) => page));

TextStyle titleStyle(BuildContext context, {required bool isDone}) => Theme.of(context).textTheme.titleSmall!.copyWith(
  height: 1.3,
  color: isDone ? Palette.of(context).ink2 : null,
  decoration: isDone ? TextDecoration.lineThrough : null,
);

typedef Status = ({String text, bool isError});

Status failure(Object error) => (text: messageOf(error), isError: true);
Status success(String text) => (text: text, isError: false);

class StatusLine extends StatelessWidget {
  const StatusLine(this.status, {super.key});
  final Status? status;

  @override
  Widget build(BuildContext context) {
    final status = this.status;
    if (status == null) return const SizedBox.shrink();
    final p = Palette.of(context);
    return Semantics(
      liveRegion: true,
      child: Padding(
        padding: const EdgeInsets.only(top: 8),
        child: Text(
          status.text,
          style: TextStyle(color: status.isError ? p.bad : p.good, fontWeight: FontWeight.w600),
        ),
      ),
    );
  }
}

class Callout extends StatelessWidget {
  const Callout({super.key, required this.text, this.actions = const []});
  final String text;
  final List<Widget> actions;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return Semantics(
      liveRegion: true,
      child: Container(
        width: double.infinity,
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(color: p.warnSoft, borderRadius: BorderRadius.circular(20)),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(text, style: TextStyle(color: p.warn)),
            if (actions.isNotEmpty)
              Padding(
                padding: const EdgeInsets.only(top: 8),
                child: Wrap(spacing: 8, runSpacing: 8, children: actions),
              ),
          ],
        ),
      ),
    );
  }
}

Future<bool> confirm(
  BuildContext context, {
  required String title,
  required String text,
  required String action,
}) async {
  final answer = await showDialog<bool>(
    context: context,
    builder: (context) => AlertDialog(
      title: Text(title),
      content: Text(text),
      actions: [
        TextButton(onPressed: () => Navigator.pop(context, false), child: const Text('Cancel')),
        FilledButton(onPressed: () => Navigator.pop(context, true), child: Text(action)),
      ],
    ),
  );
  return answer ?? false;
}

void say(BuildContext context, String text) => ScaffoldMessenger.of(context)
  ..clearSnackBars()
  ..showSnackBar(SnackBar(content: Text(text)));

String clockText(TimeOfDay time) => '${time.hour.toString().padLeft(2, '0')}:${time.minute.toString().padLeft(2, '0')}';

TimeOfDay clockOf(String text) {
  final [hour, minute] = text.split(':');
  return TimeOfDay(hour: int.parse(hour) % 24, minute: int.parse(minute));
}

String clockName(BuildContext context, String value) => value == '24:00' ? 'midnight' : clockOf(value).format(context);

class ClockField extends StatelessWidget {
  const ClockField({
    super.key,
    required this.label,
    required this.value,
    required this.onChanged,
    this.midnightEnds = false,
  });
  final String label;
  final String value;
  final ValueChanged<String> onChanged;
  final bool midnightEnds;

  @override
  Widget build(BuildContext context) {
    final shown = clockName(context, value);
    return OutlinedButton(
      onPressed: () async {
        final picked = await showTimePicker(context: context, initialTime: clockOf(value), helpText: label);
        if (picked == null) return;
        final text = clockText(picked);
        onChanged(midnightEnds && text == '00:00' ? '24:00' : text);
      },
      child: Text('$label: $shown'),
    );
  }
}

class NumberStepper extends StatelessWidget {
  const NumberStepper({
    super.key,
    required this.label,
    required this.value,
    required this.min,
    required this.max,
    required this.onChanged,
  });
  final String label;
  final int value;
  final int min;
  final int max;
  final ValueChanged<int> onChanged;

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Expanded(child: Text(label)),
        IconButton(
          tooltip: 'Fewer: $label',
          onPressed: value > min ? () => onChanged(value - 1) : null,
          icon: const Icon(Icons.remove),
        ),
        Semantics(liveRegion: true, child: Text('$value', style: monoStyle(16))),
        IconButton(
          tooltip: 'More: $label',
          onPressed: value < max ? () => onChanged(value + 1) : null,
          icon: const Icon(Icons.add),
        ),
      ],
    );
  }
}

class TextPrompt extends StatefulWidget {
  const TextPrompt({super.key, required this.title, required this.initial, required this.maxLength});
  final String title;
  final String initial;
  final int maxLength;

  @override
  State<TextPrompt> createState() => _TextPromptState();
}

class _TextPromptState extends State<TextPrompt> {
  late final _text = TextEditingController(text: widget.initial);

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  void _done() {
    final text = _text.text.trim();
    if (text.isNotEmpty) Navigator.pop(context, text);
  }

  @override
  Widget build(BuildContext context) => AlertDialog(
    title: Text(widget.title),
    content: TextField(
      controller: _text,
      autofocus: true,
      maxLength: widget.maxLength,
      onSubmitted: (_) => _done(),
      decoration: const InputDecoration(labelText: 'Name'),
    ),
    actions: [
      TextButton(onPressed: () => Navigator.pop(context), child: const Text('Cancel')),
      FilledButton(onPressed: _done, child: const Text('Save')),
    ],
  );
}
