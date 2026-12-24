import 'package:flutter/material.dart';
import 'package:flutter/services.dart';

import '../data/draft.dart';
import '../data/models.dart';
import '../data/views.dart';
import '../format.dart';
import 'app.dart';
import 'kit.dart';

const _maxSteps = 100;
const _pinned = [(90.0, 'Always high'), (55.0, 'Always medium'), (20.0, 'Always low')];
const _units = {'day': ('Daily', 'days'), 'week': ('Weekly', 'weeks'), 'month': ('Monthly', 'months')};

Future<TaskDraft?> openTaskForm(
  BuildContext context, {
  required String title,
  required TaskDraft initial,
  bool isNew = true,
  String? notice,
}) => Navigator.push(
  context,
  MaterialPageRoute<TaskDraft>(
    fullscreenDialog: true,
    builder: (_) => TaskForm(title: title, initial: initial, isNew: isNew, notice: notice),
  ),
);

class TaskForm extends StatefulWidget {
  const TaskForm({super.key, required this.title, required this.initial, required this.isNew, this.notice});
  final String title;
  final TaskDraft initial;
  final bool isNew;
  final String? notice;

  @override
  State<TaskForm> createState() => _TaskFormState();
}

class _TaskFormState extends State<TaskForm> {
  final _form = GlobalKey<FormState>();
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
  String? _error;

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
    if (time == null) return;
    setState(() => _dueAt = DateTime(date.year, date.month, date.day, time.hour, time.minute).toUtc());
  }

  void _save() {
    setState(() => _error = null);
    if (!_form.currentState!.validate()) return;
    final dueChanged = widget.isNew || _dueAt != widget.initial.dueAt;
    if (_dueAt != null && dueChanged && _dueAt!.isBefore(DateTime.now())) {
      setState(() => _error = 'The due date is in the past. Pick a later one, or leave it empty.');
      return;
    }
    if (_unit != null && _dueAt == null) {
      setState(() => _error = 'Set a due date so TaPS knows when the task repeats.');
      return;
    }
    final steps = [
      for (final line in _steps.text.split('\n'))
        if (line.trim().isNotEmpty) line.trim(),
    ];
    if (widget.isNew && (steps.length > _maxSteps || steps.any((s) => s.length > 200))) {
      setState(() => _error = 'Use at most $_maxSteps steps of up to 200 characters.');
      return;
    }
    final tags = _tags.text == widget.initial.tags.join(', ') ? widget.initial.tags : splitTags(_tags.text);
    if (tags.any((t) => t.length > 50) || tags.length > 20) {
      setState(() => _error = 'Use at most 20 tags of up to 50 characters.');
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

  @override
  Widget build(BuildContext context) {
    final store = StoreScope.of(context);
    final digits = [FilteringTextInputFormatter.digitsOnly];
    final knownCategory = _categoryId == autoCategory || store.categories.any((c) => c.id == _categoryId);
    final initialScore = widget.initial.priorityScore;
    return Scaffold(
      appBar: AppBar(
        title: Text(widget.title),
        actions: [
          Padding(
            padding: const EdgeInsets.only(right: 12),
            child: FilledButton(onPressed: _save, child: const Text('Save')),
          ),
        ],
      ),
      body: Form(
        key: _form,
        child: PageBody(
          maxWidth: 640,
          children: [
            if (widget.notice case final notice?) Callout(text: notice),
            if (_error case final error?)
              Semantics(
                liveRegion: true,
                child: Text(error, style: TextStyle(color: Theme.of(context).colorScheme.error)),
              ),
            TextFormField(
              controller: _title,
              decoration: const InputDecoration(labelText: 'Title'),
              maxLength: 200,
              autofocus: widget.isNew && widget.initial.title.isEmpty,
              validator: (value) => value == null || value.trim().isEmpty ? 'Give the task a title' : null,
            ),
            TextFormField(
              controller: _description,
              decoration: const InputDecoration(labelText: 'Description (optional)', alignLabelWithHint: true),
              minLines: 2,
              maxLines: 6,
              maxLength: 5000,
              buildCounter: (_, {required currentLength, required isFocused, maxLength}) => null,
            ),
            Row(
              children: [
                Expanded(
                  child: OutlinedButton.icon(
                    onPressed: _pickDue,
                    icon: const Icon(Icons.event),
                    label: Text(_dueAt == null ? 'Set a due date' : 'Due ${formatDateTime(_dueAt!)}'),
                  ),
                ),
                if (_dueAt != null)
                  IconButton(
                    tooltip: 'Remove the due date',
                    onPressed: () => setState(() => _dueAt = null),
                    icon: const Icon(Icons.clear),
                  ),
              ],
            ),
            TextFormField(
              controller: _estimate,
              decoration: const InputDecoration(labelText: 'Estimate in minutes (optional)'),
              keyboardType: TextInputType.number,
              inputFormatters: digits,
              validator: _whole(1, 60000, optional: true),
            ),
            DropdownButtonFormField<String>(
              isExpanded: true,
              initialValue: knownCategory ? _categoryId : null,
              decoration: const InputDecoration(labelText: 'Category'),
              items: [
                if (widget.isNew) const DropdownMenuItem(value: autoCategory, child: Text('Let TaPS choose')),
                for (final c in store.categories) DropdownMenuItem(value: c.id, child: Text(c.name)),
              ],
              validator: (value) => value == null ? 'Choose a category' : null,
              onChanged: (value) => setState(() => _categoryId = value!),
            ),
            DropdownButtonFormField<int>(
              isExpanded: true,
              initialValue: _importance,
              decoration: const InputDecoration(labelText: 'Importance'),
              items: [
                for (final (index, label) in importanceLabels.indexed)
                  DropdownMenuItem(value: index + 1, child: Text(label)),
              ],
              onChanged: (value) => setState(() => _importance = value!),
            ),
            DropdownButtonFormField<double?>(
              isExpanded: true,
              initialValue: _priority,
              decoration: const InputDecoration(labelText: 'Priority'),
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
            Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Expanded(
                  child: DropdownButtonFormField<String?>(
                    isExpanded: true,
                    initialValue: _unit,
                    decoration: const InputDecoration(labelText: 'Repeat'),
                    items: [
                      const DropdownMenuItem(child: Text('Does not repeat')),
                      for (final MapEntry(key: unit, value: (label, _)) in _units.entries)
                        DropdownMenuItem(value: unit, child: Text(label)),
                    ],
                    onChanged: (value) => setState(() => _unit = value),
                  ),
                ),
                if (_unit != null) ...[
                  const SizedBox(width: 12),
                  SizedBox(
                    width: 130,
                    child: TextFormField(
                      controller: _interval,
                      decoration: InputDecoration(labelText: 'Every … ${_units[_unit]!.$2}'),
                      keyboardType: TextInputType.number,
                      inputFormatters: digits,
                      validator: _whole(1, 365),
                    ),
                  ),
                ],
              ],
            ),
            if (widget.isNew)
              TextFormField(
                controller: _steps,
                decoration: const InputDecoration(
                  labelText: 'Steps (one per line, optional)',
                  alignLabelWithHint: true,
                ),
                minLines: 2,
                maxLines: 8,
              ),
            TagField(controller: _tags, known: tagsByUse(store.tasks.values)),
          ],
        ),
      ),
    );
  }
}

class TagField extends StatelessWidget {
  const TagField({super.key, required this.controller, required this.known});
  final TextEditingController controller;
  final List<String> known;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        TextFormField(
          controller: controller,
          decoration: const InputDecoration(labelText: 'Tags (comma separated)'),
        ),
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
            return Wrap(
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
            );
          },
        ),
      ],
    );
  }
}
