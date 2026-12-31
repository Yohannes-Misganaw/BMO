import 'dart:async';

import 'package:flutter/material.dart';

import '../data/api.dart';
import '../data/models.dart';
import '../data/store.dart';
import '../format.dart';
import 'app.dart';
import 'kit.dart';
import 'theme.dart';

class PlanSettingsPage extends StatelessWidget {
  const PlanSettingsPage({super.key});

  @override
  Widget build(BuildContext context) => const SubPage(
    title: 'Plan and review',
    child: PageBody(children: [PlanSettings()]),
  );
}

class PlanSettings extends StatefulWidget {
  const PlanSettings({super.key});

  @override
  State<PlanSettings> createState() => _PlanSettingsState();
}

class _PlanSettingsState extends State<PlanSettings> {
  final _hours = TextEditingController();
  Json? _prefs;
  int? _savedMinutes;
  bool _busy = false;
  Status? _status;

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (_prefs == null && !_busy) unawaited(_load());
  }

  @override
  void dispose() {
    _hours.dispose();
    super.dispose();
  }

  void _show(Json body) {
    final prefs = Map<String, dynamic>.from(body['preferences'] as Map);
    final minutes = prefs['dailyFocusMinutes'] as int;
    _prefs = prefs;
    _savedMinutes = minutes;
    _hours.text = minutes % 60 == 0 ? '${minutes ~/ 60}' : (minutes / 60).toStringAsFixed(2);
  }

  Future<void> _load() async {
    final api = StoreScope.of(context).api;
    _busy = true;
    try {
      final body = await api.get('/api/preferences');
      if (!mounted) return;
      setState(() {
        _show(body);
        _status = null;
      });
    } on ApiException catch (error) {
      if (mounted) setState(() => _status = failure(error));
    } finally {
      _busy = false;
    }
  }

  void _change(String key, Object value) => setState(() => _prefs = {..._prefs!, key: value});

  Future<void> _save() async {
    final hours = double.tryParse(_hours.text.trim().replaceAll(',', '.'));
    final minutes = hours == null || !hours.isFinite ? 0 : (hours * 60).round();
    if (minutes < 15 || minutes > 1440) {
      setState(() => _status = (text: 'Choose between 0.25 and 24 hours.', isError: true));
      return;
    }
    final (store, prefs, replan) = (StoreScope.of(context), _prefs!, minutes != _savedMinutes);
    setState(() {
      _busy = true;
      _status = null;
    });
    try {
      final body = await store.api.patch('/api/preferences', {
        'dailyRecommendationTime': prefs['dailyRecommendationTime'],
        'dailyFocusMinutes': minutes,
        'weeklyReviewDay': prefs['weeklyReviewDay'],
        'weeklyReviewTime': prefs['weeklyReviewTime'],
      });
      if (!mounted) return;
      setState(() {
        _show(body);
        _status = success('Saved.');
      });
      if (!replan) return;
      final isPlanned = await _replan(store);
      if (!mounted) return;
      setState(
        () => _status = success(
          isPlanned ? 'Saved, and today is planned again.' : 'Saved. Use “Plan again” on Home to update today.',
        ),
      );
    } on ApiException catch (error) {
      if (mounted) setState(() => _status = failure(error));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<bool> _replan(LocalStore store) async {
    await store.sync();
    if (store.pending > 0) return false;
    try {
      await store.api.post('/api/recommendations/daily');
      return true;
    } on ApiException catch (error) {
      debugPrint('Today was not planned again: $error');
      return false;
    }
  }

  @override
  Widget build(BuildContext context) {
    final prefs = _prefs;
    if (prefs == null) {
      return _status == null ? const Inset(child: Text('Loading settings…')) : Inset(child: StatusLine(_status));
    }
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        Panel(
          title: 'Daily plan',
          description: 'BMO picks the tasks that fit into your focus time.',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              TextField(
                controller: _hours,
                style: monoStyle(16),
                decoration: const InputDecoration(labelText: 'Focus time a day, in hours'),
                keyboardType: const TextInputType.numberWithOptions(decimal: true),
              ),
              const SizedBox(height: 12),
              ClockField(
                label: 'New plan each day at',
                value: prefs['dailyRecommendationTime'] as String,
                onChanged: (v) => _change('dailyRecommendationTime', v),
              ),
            ],
          ),
        ),
        const SizedBox(height: 6),
        Panel(
          title: 'Weekly review',
          description: 'A look back at your week, under Insights.',
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              DropdownButtonFormField<int>(
                isExpanded: true,
                icon: menuArrow,
                initialValue: prefs['weeklyReviewDay'] as int,
                decoration: const InputDecoration(labelText: 'Day'),
                items: [
                  for (final (index, name) in weekdays.indexed) DropdownMenuItem(value: index, child: Text(name)),
                ],
                onChanged: (day) => _change('weeklyReviewDay', day!),
              ),
              const SizedBox(height: 12),
              ClockField(
                label: 'Time',
                value: prefs['weeklyReviewTime'] as String,
                onChanged: (v) => _change('weeklyReviewTime', v),
              ),
            ],
          ),
        ),
        const SizedBox(height: 6),
        FilledButton(onPressed: _busy ? null : _save, child: Text(_busy ? 'Saving…' : 'Save')),
        if (_status != null) Inset(child: StatusLine(_status)),
      ],
    );
  }
}
