import 'dart:ui' show ImageFilter;

import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import 'theme.dart';

class Glow {
  const Glow(this.center, this.radius, this.color);
  final Offset center;
  final Size radius;
  final Color color;

  @override
  bool operator ==(Object other) =>
      other is Glow && other.center == center && other.radius == radius && other.color == color;

  @override
  int get hashCode => Object.hash(center, radius, color);
}

class GlowPainter extends CustomPainter {
  const GlowPainter({required this.base, required this.glows});
  final Gradient base;
  final List<Glow> glows;

  @override
  void paint(Canvas canvas, Size size) {
    final area = Offset.zero & size;
    canvas
      ..clipRect(area)
      ..drawRect(area, Paint()..shader = base.createShader(area));
    const unit = Rect.fromLTRB(-1, -1, 1, 1);
    for (final glow in glows) {
      canvas
        ..save()
        ..translate(glow.center.dx * size.width, glow.center.dy * size.height)
        ..scale(glow.radius.width * size.width, glow.radius.height * size.height)
        ..drawRect(
          unit,
          Paint()..shader = RadialGradient(colors: [glow.color, glow.color.withValues(alpha: 0)]).createShader(unit),
        )
        ..restore();
    }
  }

  @override
  bool shouldRepaint(GlowPainter old) => old.base != base || !listEquals(old.glows, glows);
}

const _corner = Offset(0.95, 0);

enum Tone {
  emerald([
    Color(0xFF0B7A3B),
    Color(0xFF0B7A3B),
    Color(0xFF063D1E),
  ], Glow(Offset(1, 0), Size(0.52, 0.5), Color(0xCC18C964))),
  magenta([Color(0xFF8F14A6), Color(0xFF8F14A6), Color(0xFF3A0547)], Glow(_corner, Size(0.7, 0.55), Color(0xF2C02FD8))),
  cobalt([Color(0xFF1B3ED1), Color(0xFF1B3ED1), Color(0xFF081A66)], Glow(_corner, Size(0.7, 0.55), Color(0xF25A82FF))),
  night([Color(0xFF23262B), Color(0xFF0E0F12), Color(0xFF0E0F12)], Glow(_corner, Size(0.7, 0.55), Color(0x99789632)));

  const Tone(this.colors, this.glow);
  final List<Color> colors;
  final Glow glow;
}

class ToneCard extends StatelessWidget {
  const ToneCard({
    super.key,
    required this.tone,
    required this.child,
    this.onTap,
    this.padding = const EdgeInsets.all(18),
    this.radius = 24,
  });
  final Tone tone;
  final Widget child;
  final VoidCallback? onTap;
  final EdgeInsets padding;
  final double radius;

  @override
  Widget build(BuildContext context) {
    final border = RoundedRectangleBorder(
      borderRadius: BorderRadius.circular(radius),
      side: const BorderSide(color: Color(0x47FFFFFF)),
    );
    return Material(
      color: tone.colors.first,
      shape: border,
      clipBehavior: Clip.antiAlias,
      child: CustomPaint(
        painter: GlowPainter(
          base: LinearGradient(
            begin: Alignment.topCenter,
            end: Alignment.bottomCenter,
            colors: tone.colors,
            stops: const [0, 0.35, 1],
          ),
          glows: [tone.glow],
        ),
        child: Material(
          type: MaterialType.transparency,
          textStyle: Theme.of(context).textTheme.bodyMedium!.copyWith(color: Colors.white),
          child: InkWell(
            onTap: onTap,
            child: Padding(padding: padding, child: child),
          ),
        ),
      ),
    );
  }
}

class GlowBackground extends StatelessWidget {
  const GlowBackground({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return Stack(
      fit: StackFit.expand,
      children: [
        RepaintBoundary(
          child: CustomPaint(
            painter: GlowPainter(
              base: LinearGradient(colors: [p.ground, p.ground]),
              glows: [
                Glow(const Offset(0.9, 0.04), const Size(0.8, 0.34), p.glows[0]),
                Glow(const Offset(0, 0.46), const Size(0.8, 0.34), p.glows[1]),
                Glow(const Offset(0.9, 0.92), const Size(0.9, 0.34), p.glows[2]),
              ],
            ),
          ),
        ),
        child,
      ],
    );
  }
}

class SeaBackground extends StatelessWidget {
  const SeaBackground({super.key, required this.child});
  final Widget child;

  @override
  Widget build(BuildContext context) => Stack(
    fit: StackFit.expand,
    children: [
      const RepaintBoundary(
        child: CustomPaint(
          painter: GlowPainter(
            base: LinearGradient(
              begin: Alignment(-0.2, -1),
              end: Alignment(0.2, 1),
              colors: [Color(0xFF0B2FAE), Color(0xFF1B4FE0), Color(0xFF2A8FE0), Color(0xFF27C08E)],
              stops: [0, 0.44, 0.73, 1],
            ),
            glows: [
              Glow(Offset(0.92, 0.74), Size(0.56, 0.26), Color(0xFF8FF0E4)),
              Glow(Offset(0.08, 0.98), Size(0.8, 0.36), Color(0xFF18C964)),
            ],
          ),
        ),
      ),
      child,
    ],
  );
}

class GlassBar extends StatelessWidget {
  const GlassBar({super.key, required this.child, required this.radius, this.padding = const EdgeInsets.all(5)});
  final Widget child;
  final double radius;
  final EdgeInsets padding;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    final corners = BorderRadius.circular(radius);
    return DecoratedBox(
      decoration: BoxDecoration(
        borderRadius: corners,
        boxShadow: const [
          BoxShadow(color: Color(0x330E0F12), blurRadius: 30, spreadRadius: -10, offset: Offset(0, 12)),
        ],
      ),
      child: ClipRRect(
        borderRadius: corners,
        child: BackdropFilter(
          filter: ImageFilter.blur(sigmaX: 24, sigmaY: 24),
          child: DecoratedBox(
            decoration: BoxDecoration(
              color: p.surface.withValues(alpha: 0.82),
              borderRadius: corners,
              border: Border.all(color: p.glassEdge),
            ),
            child: Material(
              type: MaterialType.transparency,
              child: Padding(padding: padding, child: child),
            ),
          ),
        ),
      ),
    );
  }
}

class Logo extends StatelessWidget {
  const Logo({super.key, this.size = 44, this.color, this.barColor});
  final double size;
  final Color? color;
  final Color? barColor;

  @override
  Widget build(BuildContext context) {
    final p = Palette.of(context);
    return Semantics(
      label: 'TaPS',
      image: true,
      child: CustomPaint(size: Size.square(size), painter: _LogoPainter(color ?? p.ink, barColor ?? p.onInk)),
    );
  }
}

class _LogoPainter extends CustomPainter {
  const _LogoPainter(this.tile, this.bar);
  final Color tile;
  final Color bar;

  @override
  void paint(Canvas canvas, Size size) {
    const corner = Radius.circular(3);
    final bars = Paint()..color = bar;
    canvas
      ..scale(size.width / 44)
      ..drawRRect(RRect.fromLTRBR(0, 0, 44, 44, const Radius.circular(14)), Paint()..color = tile)
      ..drawRRect(RRect.fromLTRBR(10, 29, 34, 36, corner), bars)
      ..drawRRect(RRect.fromLTRBR(10, 19.5, 27, 26.5, corner), bars)
      ..translate(22, 12)
      ..rotate(-0.157)
      ..translate(-22, -12)
      ..drawRRect(RRect.fromLTRBR(11, 8.5, 34, 16, corner), Paint()..color = const Color(0xFF18C964));
  }

  @override
  bool shouldRepaint(_LogoPainter old) => old.tile != tile || old.bar != bar;
}

class StackedBars extends StatelessWidget {
  const StackedBars({super.key});

  @override
  Widget build(BuildContext context) => const ExcludeSemantics(
    child: CustomPaint(size: Size(230, 161), painter: _StackedBarsPainter()),
  );
}

class _StackedBarsPainter extends CustomPainter {
  const _StackedBarsPainter();

  @override
  void paint(Canvas canvas, Size size) {
    canvas.scale(size.width / 200);
    void bar(Rect rect, List<Color> colors) {
      final shape = RRect.fromRectAndRadius(rect, const Radius.circular(13));
      final fill = LinearGradient(
        begin: Alignment.topLeft,
        end: Alignment.bottomRight,
        colors: colors,
        stops: const [0, 0.48, 1],
      );
      canvas
        ..drawShadow(Path()..addRRect(shape), const Color(0x66051459), 10, true)
        ..drawRRect(shape, Paint()..shader = fill.createShader(rect))
        ..drawRRect(
          shape,
          Paint()
            ..style = PaintingStyle.stroke
            ..color = const Color(0xBFFFFFFF),
        );
    }

    const glass = [Color(0xF2FFFFFF), Color(0x73D8E4FF), Color(0xCCFFFFFF)];
    bar(const Rect.fromLTWH(30, 99, 140, 32), glass);
    bar(const Rect.fromLTWH(30, 59, 100, 32), glass);
    canvas
      ..translate(100, 31)
      ..rotate(-0.14)
      ..translate(-100, -31);
    bar(const Rect.fromLTWH(34, 14, 132, 34), const [Color(0xFF7DFFB4), Color(0xFF18C964), Color(0xFF086B32)]);
  }

  @override
  bool shouldRepaint(_StackedBarsPainter old) => false;
}
