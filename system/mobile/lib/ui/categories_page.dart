import 'package:flutter/material.dart';
import 'package:hugeicons/hugeicons.dart';

import '../data/api.dart';
import '../data/models.dart';
import '../format.dart';
import 'app.dart';
import 'kit.dart';

class CategoriesPage extends StatelessWidget {
  const CategoriesPage({super.key});

  @override
  Widget build(BuildContext context) => const SubPage(
    title: 'Categories',
    child: PageBody(children: [CategoriesPanel()]),
  );
}

class CategoriesPanel extends StatefulWidget {
  const CategoriesPanel({super.key});

  @override
  State<CategoriesPanel> createState() => _CategoriesPanelState();
}

class _CategoriesPanelState extends State<CategoriesPanel> {
  final _name = TextEditingController();
  bool _busy = false;
  Status? _status;

  @override
  void dispose() {
    _name.dispose();
    super.dispose();
  }

  Future<bool> _run(Future<void> Function(ApiClient api) work, String done) async {
    final store = StoreScope.of(context);
    setState(() {
      _busy = true;
      _status = null;
    });
    try {
      await store.sync();
      await work(store.api);
      await store.sync();
      if (mounted) setState(() => _status = success(done));
      return true;
    } on ApiException catch (error) {
      if (mounted) setState(() => _status = failure(error));
      return false;
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _add() async {
    final name = _name.text.trim();
    if (name.isEmpty || _busy) return;
    if (await _run((api) => api.post('/api/categories', {'name': name}), 'Added $name.') && mounted) _name.clear();
  }

  Future<void> _rename(Category category) async {
    final name = await showDialog<String>(
      context: context,
      builder: (_) => TextPrompt(title: 'Rename ${category.name}', initial: category.name, maxLength: 50),
    );
    if (name == null || name == category.name || !mounted) return;
    await _run((api) => api.patch('/api/categories/${category.id}', {'name': name}), 'Renamed to $name.');
  }

  Future<void> _delete(Category category, int count) async {
    final agreed = await confirm(
      context,
      title: 'Delete ${category.name}?',
      text: count == 0 ? 'It has no tasks.' : 'Its ${plural(count, 'task')} will move to Personal.',
      action: 'Delete',
    );
    if (!agreed || !mounted) return;
    await _run((api) => api.delete('/api/categories/${category.id}'), 'Deleted ${category.name}.');
  }

  @override
  Widget build(BuildContext context) {
    final store = StoreScope.of(context);
    final locked = _busy || !store.online;
    final uses = <String, int>{};
    for (final task in store.tasks.values) {
      uses.update(task.categoryId, (n) => n + 1, ifAbsent: () => 1);
    }
    return Panel(
      title: 'Your categories',
      description: 'BMO sorts new tasks into these. Academic, Personal and Work are always there.',
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          if (!store.online) const Text('Categories can be changed once you are back online.'),
          for (final c in store.categories)
            Row(
              children: [
                Expanded(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(vertical: 12),
                    child: Text('${c.name} (${uses[c.id] ?? 0})', overflow: TextOverflow.ellipsis),
                  ),
                ),
                if (!c.isDefault) ...[
                  IconButton(
                    tooltip: 'Rename ${c.name}',
                    onPressed: locked ? null : () => _rename(c),
                    icon: const Icon(HugeIcons.strokeRoundedPencilEdit01),
                  ),
                  IconButton(
                    tooltip: 'Delete ${c.name}',
                    onPressed: locked ? null : () => _delete(c, uses[c.id] ?? 0),
                    icon: const Icon(HugeIcons.strokeRoundedDelete02),
                  ),
                ],
              ],
            ),
          TextField(
            controller: _name,
            maxLength: 50,
            enabled: !locked,
            onSubmitted: (_) => _add(),
            decoration: InputDecoration(
              labelText: 'New category',
              counterText: '',
              suffixIcon: IconButton(
                tooltip: 'Add category',
                onPressed: locked ? null : _add,
                icon: const Icon(HugeIcons.strokeRoundedAdd01),
              ),
            ),
          ),
          StatusLine(_status),
        ],
      ),
    );
  }
}
