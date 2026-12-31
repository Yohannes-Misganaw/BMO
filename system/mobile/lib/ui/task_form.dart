import 'dart:async';

import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:hugeicons/hugeicons.dart';

import '../data/draft.dart';
import '../data/models.dart';
import '../data/reasons.dart';
import '../data/views.dart';
import '../format.dart';
import 'app.dart';
import 'charts.dart';
import 'glow.dart';
import 'kit.dart';
import 'theme.dart';

const _maxSteps = 100;
const _pinned = [(90.0, 'Always high'), (55.0, 'Always medium'), (20.0, 'Always low')];
const _units = {'day': ('Daily', 'days'), 'week': ('Weekly', 'weeks'), 'month': ('Monthly', 'months')};

typedef Suggestion = ({String said, double score, bool usedRules});

Future<TaskDraft?> openTaskForm(
  BuildContext context, {
  required String title,
  required TaskDraft initial,
  bool isNew = true,
  String? notice,
  Suggestion? suggestion,
}) => Navigator.push(
  context,
  MaterialPageRoute<TaskDraft>(
    fullscreenDialog: true,
    builder: (_) => TaskForm(title: title, initial: initial, isNew: isNew, notice: notice, suggestion: suggestion),
  ),
);

class TaskForm extends StatefulWidget {
  const TaskForm({
    super.key,
    required this.title,
    required this.initial,
    required this.isNew,
    this.notice,
    this.suggestion,
  });
  final String title;
  final TaskDraft initial;
  final bool isNew;
  final String? notice;
  final Suggestion? suggestion;

  @override
  State<TaskForm> createState() => _TaskFormState();
}

class _TaskFormState extends State<TaskForm> {
  final _form = GlobalKey<FormState>();
  final _errorPlace = GlobalKey();
  late final _title = TextEditingController(text: widget.initial.title);
  late final _description = TextEditingController(text: widget.initial.description);
  late final _estimate = TextEditingController(text: widget.initial.estimatedMinutes?.toString());
  late final _tags = TextEditingController(text: widget.initial.tags.join(', '));
  late final _steps = TextEditingController(text: widget.initial.steps.join('\n'));
  late final _interval = TextEditingController(text: '${widget.initial.recurrence?.interval ?? 1}');
  late DateTime? _dueAt = widget.initial.dueAt;
  late String _categoryId = widget.initial.categoryId;
  late int _importance = widget.initial.importance;
  late double? _priority = widget.initial.priorityScore;
  late String? _unit = widget.initial.recurrence?.unit;
  late bool _showsAll = widget.suggestion == null;
  String? _error;

  @override
  void initState() {
    super.initState();
    for (final c in [_title, _description, _estimate, _tags]) {
      c.addListener(() => setState(() {}));
    }
  }

  @override
  void dispose() {
    for (final c in [_title, _description, _estimate, _tags, _steps, _interval]) {
      c.dispose();
    }
    super.dispose();
  }

  Future<void> _pickDue() async {
    final now = DateTime.now();
    final current = _dueAt?.toLocal();
    final first = current != null && current.isBefore(now) ? current : now;
    final date = await showDatePicker(
      context: context,
      initialDate: current ?? now,
      firstDate: DateTime(first.year, first.month, first.day),
      lastDate: DateTime((current != null && current.isAfter(now) ? current : now).year + 20),
    );
    if (date == null || !mounted) return;
    final time = await showTimePicker(
      context: context,
      initialTime: current == null ? const TimeOfDay(hour: 17, minute: 0) : TimeOfDay.fromDateTime(current),
    );
    if (time == null || !mounted) return;
    setState(() => _dueAt = DateTime(date.year, date.month, date.day, time.hour, time.minute).toUtc());
  }

  void _refuse(String reason) {
    setState(() => _error = reason);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final place = _errorPlace.currentContext;
      if (place != null) unawaited(Scrollable.ensureVisible(place, duration: const Duration(milliseconds: 200)));
    });
  }

  void _save() {
    setState(() => _error = null);
    if (!_form.currentState!.validate()) {
      _refuse('Some details need another look.');
      return;
    }
    final dueChanged = widget.isNew || _dueAt != widget.initial.dueAt;
    if (_dueAt != null && dueChanged && _dueAt!.isBefore(DateTime.now())) {
      _refuse('The due date is in the past. Pick a later one, or leave it empty.');
      return;
    }
    if (_unit != null && _dueAt == null) {
      _refuse('Set a due date so BMO knows when the task repeats.');
      return;
    }
    final steps = [
      for (final line in _steps.text.split('\n'))
        if (line.trim().isNotEmpty) line.trim(),
    ];
    if (widget.isNew && (steps.length > _maxSteps || steps.any((s) => s.length > 200))) {
      _refuse('Use at most $_maxSteps steps of up to 200 characters.');
      return;
    }
    final tags = _tags.text == widget.initial.tags.join(', ') ? widget.initial.tags : splitTags(_tags.text);
    if (tags.any((t) => t.length > 50) || tags.length > 20) {
      _refuse('Use at most 20 tags of up to 50 characters.');
      return;
    }
    final description = _description.text.trim();
    Navigator.pop(
      context,
      TaskDraft(
        title: _title.text.trim(),
        description: description.isEmpty ? null : description,
        dueAt: _dueAt,
        estimatedMinutes: int.tryParse(_estimate.text),
        importance: _importance,
        categoryId: _categoryId,
        tags: tags,
        recurrence: _unit == null ? null : Recurrence(_unit!, int.parse(_interval.text)),
        priorityScore: _priority,
        steps: steps,
      ),
    );
  }

  String? Function(String?) _whole(int min, int max, {bool optional = false}) => (value) {
    if (optional && (value == null || value.isEmpty)) return null;
    final number = int.tryParse(value ?? '');
    return number == null || number < min || number > max ? 'Between $min and $max' : null;
  };

  int? get _minutes => int.tryParse(_estimate.text);

  InputDecoration _decoration(String label, {bool isFilled = false, String? note, bool isLong = false}) {
    if (widget.suggestion == null || !isFilled) {
      return InputDecoration(labelText: label, suffixText: note, alignLabelWithHint: isLong);
    }
    return InputDecoration(
      labelText: label,
      suffixText: note,
      alignLabelWithHint: isLong,
      suffixIcon: Padding(padding: const EdgeInsets.symmetric(horizontal: 12), child: _filledMark),
      suffixIconConstraints: const BoxConstraints(minWidth: 40, minHeight: 40),
    );
  }

  Widget get _filledMark => Icon(
    HugeIcons.strokeRoundedSparkles,
    size: 18,
    color: Palette.of(context).good,
    semanticLabel: 'Filled in by BMO',
  );

  Widget _menuIcon({bool isFilled = false}) => Padding(
    padding: const EdgeInsets.only(right: 12),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      spacing: 8,
      children: [if (widget.suggestion != null && isFilled) _filledMark, menuArrow],
    ),
  );

  @override
  Widget build(BuildContext context) {
    final suggestion = widget.suggestion;
    final essentials = _essentials(context);
    return SubPage(
      title: widget.title,
      leading: const CloseRoundButton(),
      maxWidth: 640,
      bottom: Row(
        children: [
          if (!_showsAll) ...[
            Expanded(
              flex: 2,
              child: OutlinedButton(
                onPressed: () => setState(() => _showsAll = true),
                style: tallButton,
                child: const Text('More fields', textAlign: TextAlign.center),
              ),
            ),
            const SizedBox(width: 10),
          ],
          Expanded(
            flex: 3,
            child: FilledButton(
              onPressed: _save,
              style: tallButton,
              child: const Text('Save task', textAlign: TextAlign.center),
            ),
          ),
        ],
      ),
      child: Form(
        key: _form,
        child: PageBody(
          maxWidth: 640,
          children: [
            if (suggestion != null) _Said(suggestion.said),
            if (widget.notice case final notice?) Callout(text: notice),
            if (_error case final error?) Inset(key: _errorPlace, child: StatusLine((text: error, isError: true))),
            if (suggestion == null)
              _FieldCard(fields: essentials)
            else
              CardGroup(
                header: GroupHeader(
                  'Here is what I understood',
                  description: suggestion.usedRules
                      ? 'Read with basic rules, without AI. Check the details.'
                      : 'Change anything before you save it.',
                  leading: const SkyIcon(HugeIcons.strokeRoundedSparkles),
                ),
                children: [_FieldCard(fields: essentials)],
              ),
            if (suggestion != null) _expected(suggestion.score),
            if (_showsAll) _FieldCard(fields: _others(context)),
          ],
        ),
      ),
    );
  }

  Widget _expected(double predicted) {
    final initial = widget.initial;
    final isStale =
        _dueAt != initial.dueAt ||
        _importance != initial.importance ||
        _minutes != initial.estimatedMinutes ||
        _categoryId != initial.categoryId;
    final score = _priority ?? predicted;
    final reason = _priority != null
        ? 'You chose this priority, so BMO leaves it alone.'
        : isStale
        ? 'You changed the details, so the score is worked out again when you save.'
        : priorityReason(dueAt: _dueAt, importance: _importance, minutes: _minutes, now: DateTime.now());
    final level = 'Expected priority: ${PriorityLevel.of(score).label.toLowerCase()}';
    final text = Theme.of(context).textTheme;
    return Semantics(
      container: true,
      liveRegion: true,
      label: '$level, ${score.round()} of 100. $reason',
      excludeSemantics: true,
      child: Surface(
        padding: const EdgeInsets.all(18),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.stretch,
          spacing: 10,
          children: [
            Row(
              spacing: 12,
              children: [
                Expanded(child: Text(level, style: text.titleSmall!.copyWith(fontSize: 16))),
                Text('${score.round()}', style: monoStyle(28)),
              ],
            ),
            TickBar(value: score / 100, height: 18),
            Text(reason, style: text.bodyMedium!.copyWith(color: Palette.of(context).ink2)),
          ],
        ),
      ),
    );
  }

  List<Widget> _essentials(BuildContext context) {
    final store = StoreScope.of(context);
    final initial = widget.initial;
    final isDueFilled = widget.suggestion != null && _dueAt != null && _dueAt == initial.dueAt;
    final knownCategory = _categoryId == autoCategory || store.categories.any((c) => c.id == _categoryId);
    return [
      TextFormField(
        controller: _title,
        decoration: _decoration('Title', isFilled: _title.text == initial.title).copyWith(counterText: ''),
        maxLength: 200,
        minLines: 1,
        maxLines: 3,
        keyboardType: TextInputType.text,
        autofocus: widget.isNew && initial.title.isEmpty,
        validator: (value) => value == null || value.trim().isEmpty ? 'Give the task a title' : null,
      ),
      Row(
        children: [
          Expanded(
            child: Semantics(
              button: true,
              excludeSemantics: true,
              onTap: _pickDue,
              label: _dueAt == null
                  ? 'Set a due date'
                  : 'Due ${formatDateTime(_dueAt!)}${isDueFilled ? ', filled in by BMO' : ''}',
              child: InkWell(
                onTap: _pickDue,
                child: InputDecorator(
                  isEmpty: _dueAt == null,
                  decoration: isDueFilled
                      ? _decoration('Due', isFilled: true)
                      : _decoration('Due').copyWith(
                          hintText: 'Set a due date',
                          floatingLabelBehavior: FloatingLabelBehavior.always,
                          suffixIcon: const Icon(HugeIcons.strokeRoundedCalendar03, size: 20),
                        ),
                  child: _dueAt == null ? null : Text(formatDateTime(_dueAt!), style: monoStyle(15)),
                ),
              ),
            ),
          ),
          if (_dueAt != null)
            IconButton(
              tooltip: 'Remove the due date',
              onPressed: () => setState(() => _dueAt = null),
              icon: const Icon(HugeIcons.strokeRoundedCancel01),
            ),
        ],
      ),
      TextFormField(
        controller: _estimate,
        decoration: _decoration(
          'Length in minutes',
          isFilled: _minutes != null && _minutes == initial.estimatedMinutes,
          note: (_minutes ?? 0) < 60 ? null : formatMinutes(_minutes),
        ),
        style: monoStyle(15),
        keyboardType: TextInputType.number,
        inputFormatters: [FilteringTextInputFormatter.digitsOnly],
        validator: _whole(1, 60000, optional: true),
      ),
      DropdownButtonFormField<String>(
        isExpanded: true,
        icon: _menuIcon(isFilled: _categoryId == initial.categoryId),
        initialValue: knownCategory ? _categoryId : null,
        decoration: _decoration('Category'),
        items: [
          if (widget.isNew) const DropdownMenuItem(value: autoCategory, child: Text('Let BMO choose')),
          for (final c in store.categories)
            DropdownMenuItem(
              value: c.id,
              child: Text(c.name, overflow: TextOverflow.ellipsis),
            ),
        ],
        validator: (value) => value == null ? 'Choose a category' : null,
        onChanged: (value) => setState(() => _categoryId = value!),
      ),
      DropdownButtonFormField<int>(
        isExpanded: true,
        icon: _menuIcon(isFilled: _importance == initial.importance),
        initialValue: _importance,
        decoration: _decoration('Importance'),
        items: [
          for (final (index, label) in importanceLabels.indexed) DropdownMenuItem(value: index + 1, child: Text(label)),
        ],
        onChanged: (value) => setState(() => _importance = value!),
      ),
    ];
  }

  List<Widget> _others(BuildContext context) {
    final initial = widget.initial;
    final initialScore = initial.priorityScore;
    return [
      TextFormField(
        controller: _description,
        decoration: _decoration(
          'Notes',
          isLong: true,
          isFilled: _description.text.trim().isNotEmpty && _description.text == initial.description,
        ),
        minLines: 2,
        maxLines: 6,
        maxLength: 5000,
        buildCounter: (_, {required currentLength, required isFocused, maxLength}) => null,
      ),
      DropdownButtonFormField<double?>(
        isExpanded: true,
        icon: _menuIcon(),
        initialValue: _priority,
        decoration: _decoration('Priority'),
        items: [
          const DropdownMenuItem(child: Text('Automatic')),
          if (initialScore != null && !_pinned.any((p) => p.$1 == initialScore))
            DropdownMenuItem(
              value: initialScore,
              child: Text('${PriorityLevel.of(initialScore).label} (${initialScore.round()})'),
            ),
          for (final (score, label) in _pinned) DropdownMenuItem(value: score, child: Text(label)),
        ],
        onChanged: (value) => setState(() => _priority = value),
      ),
      DropdownButtonFormField<String?>(
        isExpanded: true,
        icon: _menuIcon(),
        initialValue: _unit,
        decoration: _decoration('Repeat'),
        items: [
          const DropdownMenuItem(child: Text('Does not repeat')),
          for (final MapEntry(key: unit, value: (label, _)) in _units.entries)
            DropdownMenuItem(value: unit, child: Text(label)),
        ],
        onChanged: (value) => setState(() => _unit = value),
      ),
      if (_unit != null)
        TextFormField(
          controller: _interval,
          decoration: _decoration('Every … ${_units[_unit]!.$2}'),
          style: monoStyle(15),
          keyboardType: TextInputType.number,
          inputFormatters: [FilteringTextInputFormatter.digitsOnly],
          validator: _whole(1, 365),
        ),
      if (widget.isNew)
        TextFormField(
          controller: _steps,
          decoration: _decoration('Steps, one per line', isLong: true),
          minLines: 2,
          maxLines: 8,
        ),
      TagField(
        controller: _tags,
        known: tagsByUse(StoreScope.of(context).tasks.values),
        decoration: _decoration(
          'Tags, separated by commas',
          isFilled: _tags.text.isNotEmpty && _tags.text == initial.tags.join(', '),
        ),
      ),
    ];
  }
}

class _FieldCard extends StatelessWidget {
  const _FieldCard({required this.fields});
  final List<Widget> fields;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    UnderlineInputBorder line(Color color, double width) => UnderlineInputBorder(
      borderSide: BorderSide(color: color, width: width),
    );
    final theme = Theme.of(context);
    return Theme(
      data: theme.copyWith(
        inputDecorationTheme: theme.inputDecorationTheme.copyWith(
          filled: false,
          floatingLabelBehavior: FloatingLabelBehavior.always,
          contentPadding: const EdgeInsets.fromLTRB(18, 12, 18, 12),
          border: InputBorder.none,
          enabledBorder: InputBorder.none,
          disabledBorder: InputBorder.none,
          focusedBorder: line(p.ink, 2),
          errorBorder: line(p.bad, 1),
          focusedErrorBorder: line(p.bad, 2),
        ),
      ),
      child: Surface.row(
        child: Column(crossAxisAlignment: CrossAxisAlignment.stretch, children: withDividers(fields, indent: 18)),
      ),
    );
  }
}

class _Said extends StatelessWidget {
  const _Said(this.text);
  final String text;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return Padding(
      padding: const EdgeInsets.fromLTRB(48, 0, 4, 8),
      child: Align(
        alignment: Alignment.centerRight,
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 18, vertical: 13),
          decoration: BoxDecoration(
            color: p.ink,
            borderRadius: const BorderRadius.all(Radius.circular(24)).copyWith(bottomRight: const Radius.circular(6)),
          ),
          child: Text(
            text,
            semanticsLabel: 'You wrote: $text',
            style: TextStyle(color: p.onInk),
          ),
        ),
      ),
    );
  }
}

class TagField extends StatelessWidget {
  const TagField({super.key, required this.controller, required this.known, required this.decoration});
  final TextEditingController controller;
  final List<String> known;
  final InputDecoration decoration;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        TextFormField(controller: controller, decoration: decoration),
        ListenableBuilder(
          listenable: controller,
          builder: (context, _) {
            final cut = controller.text.lastIndexOf(',') + 1;
            final typed = controller.text.substring(cut).trim().replaceFirst(RegExp('^#'), '').toLowerCase();
            final used = {for (final t in splitTags(controller.text.substring(0, cut))) t.toLowerCase()};
            final matches = known
                .where((t) => !used.contains(t.toLowerCase()) && t.toLowerCase() != typed)
                .where((t) => t.toLowerCase().startsWith(typed))
                .take(6);
            if (matches.isEmpty) return const SizedBox.shrink();
            return Padding(
              padding: const EdgeInsets.fromLTRB(18, 0, 18, 6),
              child: Wrap(
                spacing: 6,
                children: [
                  for (final tag in matches)
                    ActionChip(
                      label: Text('#$tag'),
                      tooltip: 'Add tag $tag',
                      onPressed: () {
                        final before = controller.text.substring(0, cut);
                        final text = '$before${before.isEmpty ? '' : ' '}$tag, ';
                        controller.value = TextEditingValue(
                          text: text,
                          selection: TextSelection.collapsed(offset: text.length),
                        );
                      },
                    ),
                ],
              ),
            );
          },
        ),
      ],
    );
  }
}
