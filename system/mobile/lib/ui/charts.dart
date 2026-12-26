import 'dart:math';

import 'package:flutter/material.dart';

import 'theme.dart';

Color trackOf(BuildContext context) => Palette.of(context).ink.withValues(alpha: 0.12);

class TickBar extends StatelessWidget {
  const TickBar({super.key, required this.value, this.color, this.height = 16});
  final double value;
  final Color? color;
  final double height;

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: SizedBox(
      width: double.infinity,
      height: height,
      child: CustomPaint(
        painter: _TickBarPainter(value.clamp(0, 1).toDouble(), color ?? Palette.of(context).good, trackOf(context)),
      ),
    ),
  );
}

int filledTicks(double value, int count) {
  if (value <= 0) return 0;
  if (value >= 1) return count;
  return (value * count).round().clamp(1, max(1, count - 1));
}

class _TickBarPainter extends CustomPainter {
  const _TickBarPainter(this.value, this.color, this.track);
  final double value;
  final Color color;
  final Color track;

  static const _tick = 5.0;
  static const _gap = 2.5;

  @override
  void paint(Canvas canvas, Size size) {
    final count = max(1, ((size.width + _gap) / (_tick + _gap)).floor());
    final step = (size.width + _gap) / count;
    final filled = filledTicks(value, count);
    for (var i = 0; i < count; i += 1) {
      canvas.drawRRect(
        RRect.fromRectAndRadius(Rect.fromLTWH(i * step, 0, step - _gap, size.height), const Radius.circular(2)),
        Paint()..color = i < filled ? color : track,
      );
    }
  }

  @override
  bool shouldRepaint(_TickBarPainter old) => old.value != value || old.color != color || old.track != track;
}

class TickGauge extends StatelessWidget {
  const TickGauge({
    super.key,
    required this.value,
    required this.label,
    required this.unit,
    required this.semanticsLabel,
    this.color,
    this.track,
    this.ink,
  });
  final double value;
  final String label;
  final String unit;
  final String semanticsLabel;
  final Color? color;
  final Color? track;
  final Color? ink;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return MediaQuery.withClampedTextScaling(
      maxScaleFactor: 1.15,
      child: Center(
        child: SizedBox(
          width: 216,
          child: AspectRatio(
            aspectRatio: 220 / 116,
            child: CustomPaint(
              painter: _TickGaugePainter(value.clamp(0, 1).toDouble(), color ?? p.good, track ?? trackOf(context)),
              child: Align(
                alignment: Alignment.bottomCenter,
                child: FractionallySizedBox(
                  widthFactor: 0.58,
                  child: FittedBox(
                    fit: BoxFit.scaleDown,
                    child: Text.rich(
                      TextSpan(
                        text: label,
                        children: [TextSpan(text: unit, style: monoStyle(15))],
                      ),
                      semanticsLabel: semanticsLabel,
                      style: monoStyle(38, color: ink ?? p.ink),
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

class _TickGaugePainter extends CustomPainter {
  const _TickGaugePainter(this.value, this.color, this.track);
  final double value;
  final Color color;
  final Color track;

  static const _count = 37;

  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / 220);
    const center = Offset(110, 108);
    final filled = filledTicks(value, _count);
    for (var i = 0; i < _count; i += 1) {
      final direction = Offset.fromDirection(pi + pi * i / (_count - 1));
      canvas.drawLine(
        center + direction * 76,
        center + direction * 100,
        Paint()
          ..color = i < filled ? color : track
          ..strokeWidth = 5
          ..strokeCap = StrokeCap.round,
      );
    }
  }

  @override
  bool shouldRepaint(_TickGaugePainter old) => old.value != value || old.color != color || old.track != track;
}

class Hatched extends StatelessWidget {
  const Hatched({super.key, required this.color, required this.radius});
  final Color color;
  final double radius;

  @override
  Widget build(BuildContext context) => ClipRRect(
    borderRadius: BorderRadius.circular(radius),
    child: CustomPaint(
      size: Size.infinite,
      painter: _HatchPainter(color, Color.lerp(color, Palette.of(context).surface, 0.38)!),
    ),
  );
}

class _HatchPainter extends CustomPainter {
  const _HatchPainter(this.color, this.stripe);
  final Color color;
  final Color stripe;

  @override
  void paint(Canvas canvas, Size size) {
    canvas
      ..clipRect(Offset.zero & size)
      ..drawRect(Offset.zero & size, Paint()..color = color);
    final paint = Paint()
      ..color = stripe
      ..strokeWidth = 2.5;
    for (var x = -size.height; x < size.width; x += 7.5) {
      canvas.drawLine(Offset(x, size.height), Offset(x + size.height, 0), paint);
    }
  }

  @override
  bool shouldRepaint(_HatchPainter old) => old.color != color || old.stripe != stripe;
}
