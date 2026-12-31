import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:hugeicons/hugeicons.dart';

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

enum Tone {
  emerald([
    Color(0xFF0B7A3B),
    Color(0xFF0B7A3B),
    Color(0xFF063D1E),
  ], Glow(Offset(1, 0), Size(0.52, 0.5), Color(0xCC18C964))),
  night([
    Color(0xFF0E0F12),
    Color(0xFF0E0F12),
    Color(0xFF0E0F12),
  ], Glow(Offset(1, 0), Size(0.7, 0.9), Color(0x42B9F53C)));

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
    this.radius = 28,
  });
  final Tone tone;
  final Widget child;
  final VoidCallback? onTap;
  final EdgeInsets padding;
  final double radius;

  @override
  Widget build(BuildContext context) {
    final border = RoundedRectangleBorder(borderRadius: BorderRadius.circular(radius));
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

const skyGradient = LinearGradient(
  begin: Alignment(-0.4, -1),
  end: Alignment(0.4, 1),
  colors: [Color(0xFF0B2FAE), Color(0xFF1A49D6)],
  stops: [0, 0.8],
);

class SkyCard extends StatelessWidget {
  const SkyCard({super.key, required this.child, this.glowHeight = 110});
  final Widget child;
  final double glowHeight;

  @override
  Widget build(BuildContext context) => Material(
    color: skyGradient.colors.first,
    borderRadius: BorderRadius.circular(30),
    clipBehavior: Clip.antiAlias,
    textStyle: Theme.of(context).textTheme.bodyMedium!.copyWith(color: Colors.white),
    child: CustomPaint(
      painter: const GlowPainter(base: skyGradient, glows: []),
      child: Stack(
        fit: StackFit.passthrough,
        children: [
          Positioned(
            left: 0,
            right: 0,
            bottom: 0,
            height: glowHeight,
            child: const CustomPaint(
              painter: GlowPainter(
                base: LinearGradient(colors: [Colors.transparent, Colors.transparent]),
                glows: [
                  Glow(Offset(1.06, 0.55), Size(0.5, 0.55), Color(0xFF4AA8EE)),
                  Glow(Offset(1, 1), Size(0.62, 0.7), Color(0xFF3FD6A4)),
                ],
              ),
            ),
          ),
          Padding(padding: const EdgeInsets.all(20), child: child),
        ],
      ),
    ),
  );
}

class SkyIcon extends StatelessWidget {
  const SkyIcon(this.icon, {super.key});
  final IconData icon;

  @override
  Widget build(BuildContext context) => Container(
    width: 42,
    height: 42,
    decoration: const BoxDecoration(gradient: skyGradient, shape: BoxShape.circle),
    child: Icon(icon, size: 20, color: Colors.white),
  );
}

class SkyPill extends StatelessWidget {
  const SkyPill(this.label, {super.key});
  final String label;

  @override
  Widget build(BuildContext context) => Container(
    padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 5),
    decoration: BoxDecoration(color: const Color(0x4D0E0F12), borderRadius: BorderRadius.circular(99)),
    child: Row(
      mainAxisSize: MainAxisSize.min,
      spacing: 6,
      children: [
        const Icon(HugeIcons.strokeRoundedSparkles, size: 14, color: Colors.white),
        Flexible(
          child: Text(label, style: Theme.of(context).textTheme.labelSmall!.copyWith(color: Colors.white)),
        ),
      ],
    ),
  );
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
      label: 'BMO',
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
  const StackedBars({super.key, this.width = 230});
  final double width;

  @override
  Widget build(BuildContext context) => ExcludeSemantics(
    child: CustomPaint(size: Size(width, width * 0.7), painter: const _StackedBarsPainter()),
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
