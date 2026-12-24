import 'package:flutter/material.dart';

import '../data/api.dart';
import '../data/changes.dart';
import '../data/draft.dart';
import '../data/store.dart';
import '../data/views.dart';
import 'app.dart';
import 'kit.dart';
import 'task_form.dart';

const _maxTitle = 200;

String _asTitle(String text) => text.length > _maxTitle ? text.substring(0, _maxTitle) : text;

class QuickAdd extends StatefulWidget {
  const QuickAdd({super.key});

  @override
  State<QuickAdd> createState() => _QuickAddState();
}

class _QuickAddState extends State<QuickAdd> {
  final _text = TextEditingController();
  bool _busy = false;
  bool _offerQueue = false;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  Future<void> _openForm(TaskDraft draft, String title, {String? notice}) async {
    final store = StoreScope.of(context);
    setState(() => _offerQueue = false);
    final saved = await openTaskForm(context, title: title, initial: draft, notice: notice);
    if (saved == null || !mounted) return;
    store.edit(saved.toNewTask());
    _text.clear();
    say(context, 'Added “${saved.title}”');
  }

  Future<void> _interpret() async {
    final store = StoreScope.of(context);
    final input = _text.text.trim();
    if (input.isEmpty || _busy) return;
    if (!store.online) {
      setState(() => _offerQueue = true);
      return;
    }
    setState(() => _busy = true);
    try {
      final body = await store.api.post('/api/ai/parse', {'text': input});
      if (!mounted) return;
      final suggestion = Map<String, dynamic>.from(body['suggestion'] as Map);
      setState(() => _busy = false);
      final score = (suggestion['priorityScore'] as num).toDouble();
      await _openForm(
        TaskDraft.suggested(suggestion),
        'Check the details',
        notice:
            '${suggestion['source'] == 'rules' ? 'Read with basic rules, without AI. Check the details.' : 'Here is what I understood. Adjust anything before saving.'}'
            ' Predicted priority: ${PriorityLevel.of(score).label.toLowerCase()} (${score.round()}).',
      );
    } on ApiException catch (error) {
      if (!mounted) return;
      setState(() => _busy = false);
      if (error.isUnreachable || error.status == 503) {
        setState(() => _offerQueue = true);
      } else {
        await _openForm(
          TaskDraft(title: _asTitle(input)),
          'New task',
          notice: error.status == 429 ? error.message : 'That could not be read. Fill in the details below.',
        );
      }
    }
  }

  void _saveForLater() {
    final input = _text.text.trim();
    if (input.isEmpty) return;
    StoreScope.of(context).edit([
      Edit.create(newId(), <String, dynamic>{'title': _asTitle(input)}, interpret: input),
    ]);
    _text.clear();
    setState(() => _offerQueue = false);
    say(context, 'Saved. TaPS fills in the details when AI is available again.');
  }

  @override
  Widget build(BuildContext context) {
    final online = StoreScope.of(context).online;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        TextField(
          controller: _text,
          readOnly: _busy,
          maxLength: 500,
          textInputAction: TextInputAction.done,
          onSubmitted: (_) => _interpret(),
          onChanged: (_) {
            if (_offerQueue) setState(() => _offerQueue = false);
          },
          decoration: InputDecoration(
            labelText: 'Describe a task',
            hintText: 'e.g. submit the assignment by Friday 5pm',
            counterText: '',
            suffixIcon: _busy
                ? const Padding(
                    padding: EdgeInsets.all(12),
                    child: SizedBox.square(dimension: 20, child: CircularProgressIndicator(strokeWidth: 2)),
                  )
                : IconButton(tooltip: 'Add', onPressed: _interpret, icon: const Icon(Icons.arrow_upward)),
          ),
        ),
        if (_offerQueue)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Callout(
              text:
                  '${online ? 'The AI service is not available right now.' : 'You are offline, so AI cannot read this yet.'} '
                  'TaPS can save it as written and fill in the date, category and priority later.',
              actions: [
                FilledButton(onPressed: _saveForLater, child: const Text('Save as written')),
                OutlinedButton(
                  onPressed: () => _openForm(TaskDraft(title: _asTitle(_text.text.trim())), 'New task'),
                  child: const Text('Fill in the details myself'),
                ),
              ],
            ),
          )
        else
          Align(
            alignment: Alignment.centerLeft,
            child: TextButton(
              onPressed: () => _openForm(const TaskDraft(), 'New task'),
              child: const Text('Or use the form'),
            ),
          ),
      ],
    );
  }
}
