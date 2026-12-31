import 'package:flutter/material.dart';
import 'package:hugeicons/hugeicons.dart';

import '../data/api.dart';
import '../data/changes.dart';
import '../data/draft.dart';
import '../data/store.dart';
import 'app.dart';
import 'kit.dart';
import 'task_form.dart';
import 'theme.dart';

const _maxTitle = 200;

String _asTitle(String text) => text.length > _maxTitle ? text.substring(0, _maxTitle) : text;

Future<void> openAddTask(BuildContext context) =>
    Navigator.push(context, MaterialPageRoute<void>(fullscreenDialog: true, builder: (_) => const AddScreen()));

class AddScreen extends StatefulWidget {
  const AddScreen({super.key});

  @override
  State<AddScreen> createState() => _AddScreenState();
}

class _AddScreenState extends State<AddScreen> {
  final _text = TextEditingController();
  bool _busy = false;
  bool _offerQueue = false;

  @override
  void dispose() {
    _text.dispose();
    super.dispose();
  }

  void _close(String message) {
    say(context, message);
    Navigator.pop(context);
  }

  Future<void> _openForm(TaskDraft draft, {String? notice, Suggestion? suggestion}) async {
    final store = StoreScope.of(context);
    setState(() => _offerQueue = false);
    final saved = await openTaskForm(
      context,
      title: 'New task',
      initial: draft,
      notice: notice,
      suggestion: suggestion,
    );
    if (saved == null) return;
    store.edit(saved.toNewTask());
    if (mounted) _close('Added “${saved.title}”');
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
      final found = Map<String, dynamic>.from(body['suggestion'] as Map);
      setState(() => _busy = false);
      await _openForm(
        TaskDraft.suggested(found),
        suggestion: (
          said: input,
          score: (found['priorityScore'] as num).toDouble(),
          usedRules: found['source'] == 'rules',
        ),
      );
    } on ApiException catch (error) {
      if (!mounted) return;
      setState(() => _busy = false);
      if (error.isUnreachable || error.status == 503) {
        setState(() => _offerQueue = true);
      } else {
        await _openForm(
          TaskDraft(title: _asTitle(input)),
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
    _close('Saved. BMO fills in the details when AI is available again.');
  }

  @override
  Widget build(BuildContext context) {
    final online = StoreScope.of(context).online;
    final p = Palette.of(context);
    return SubPage(
      title: 'New task',
      maxWidth: 640,
      leading: const CloseRoundButton(),
      child: PageBody(
        maxWidth: 640,
        edge: 18,
        gap: 14,
        children: [
          Text('Type it the way you would say it.', style: Theme.of(context).textTheme.headlineMedium),
          TextField(
            controller: _text,
            autofocus: true,
            readOnly: _busy,
            maxLength: 500,
            minLines: 3,
            maxLines: 8,
            textInputAction: TextInputAction.done,
            onSubmitted: (_) => _interpret(),
            onChanged: (_) {
              if (_offerQueue) setState(() => _offerQueue = false);
            },
            decoration: const InputDecoration(
              labelText: 'Describe a task',
              alignLabelWithHint: true,
              hintText: 'Submit the assignment by Friday 5pm, about 3 hours',
              hintMaxLines: 3,
              counterText: '',
            ),
          ),
          if (_offerQueue)
            Callout(
              text:
                  '${online ? 'The AI service is not available right now.' : 'You are offline, so AI cannot read this yet.'} '
                  'BMO can save it as written and fill in the date, category and priority later.',
              actions: [
                FilledButton(onPressed: _saveForLater, child: const Text('Save as written')),
                OutlinedButton(
                  onPressed: () => _openForm(TaskDraft(title: _asTitle(_text.text.trim()))),
                  child: const Text('Fill in the details myself'),
                ),
              ],
            )
          else ...[
            FilledButton.icon(
              onPressed: _busy ? null : _interpret,
              style: tallButton,
              icon: _busy
                  ? SizedBox.square(dimension: 18, child: CircularProgressIndicator(strokeWidth: 2, color: p.ink2))
                  : const Icon(HugeIcons.strokeRoundedSparkles, size: 19),
              label: Text(_busy ? 'Reading…' : 'Read my task'),
            ),
            Center(
              child: TextButton(
                onPressed: _busy ? null : () => _openForm(const TaskDraft()),
                child: const Text('Or fill in the form'),
              ),
            ),
          ],
        ],
      ),
    );
  }
}
