import 'package:flutter/material.dart';

class Palette extends ThemeExtension<Palette> {
  const Palette({
    required this.ground,
    required this.surface,
    required this.glass,
    required this.glassEdge,
    required this.ink,
    required this.ink2,
    required this.onInk,
    required this.control,
    required this.line,
    required this.fill,
    required this.good,
    required this.goodSoft,
    required this.onGood,
    required this.bad,
    required this.badSoft,
    required this.warn,
    required this.warnSoft,
    required this.info,
    required this.infoSoft,
    required this.violet,
    required this.violetSoft,
    required this.glows,
  });

  static const light = Palette(
    ground: Color(0xFFF2F2EF),
    surface: Colors.white,
    glass: Color(0x94FFFFFF),
    glassEdge: Color(0xD9FFFFFF),
    ink: Color(0xFF0E0F12),
    ink2: Color(0xFF50545C),
    onInk: Colors.white,
    control: Color(0xFF7E828A),
    line: Color(0x140E0F12),
    fill: Color(0x0D0E0F12),
    good: Color(0xFF0B7A3B),
    goodSoft: Color(0xFFD6F1E0),
    onGood: Colors.white,
    bad: Color(0xFFB3212E),
    badSoft: Color(0xFFFDE7E8),
    warn: Color(0xFF8A4A00),
    warnSoft: Color(0xFFFFEFD9),
    info: Color(0xFF1B3ED1),
    infoSoft: Color(0xFFDCE3F3),
    violet: Color(0xFF8F14A6),
    violetSoft: Color(0xFFEBDDF6),
    glows: [Color(0xFFE9D3F8), Color(0xFFCDF0DA), Color(0xFFC5D3FB)],
  );

  static const dark = Palette(
    ground: Color(0xFF101114),
    surface: Color(0xFF1C1E23),
    glass: Color(0xB31C1E23),
    glassEdge: Color(0x1FFFFFFF),
    ink: Color(0xFFF4F4F2),
    ink2: Color(0xFFB6BAC2),
    onInk: Color(0xFF0E0F12),
    control: Color(0xFF8E939C),
    line: Color(0x1FFFFFFF),
    fill: Color(0x14FFFFFF),
    good: Color(0xFF62DD96),
    goodSoft: Color(0xFF12351F),
    onGood: Color(0xFF0E0F12),
    bad: Color(0xFFFF9DA5),
    badSoft: Color(0xFF451A1F),
    warn: Color(0xFFFFC27A),
    warnSoft: Color(0xFF42290A),
    info: Color(0xFFAFC0FF),
    infoSoft: Color(0xFF1B2550),
    violet: Color(0xFFE6B0F2),
    violetSoft: Color(0xFF36183F),
    glows: [Color(0xFF2B1A3A), Color(0xFF123322), Color(0xFF17244F)],
  );

  final Color ground;
  final Color surface;
  final Color glass;
  final Color glassEdge;
  final Color ink;
  final Color ink2;
  final Color onInk;
  final Color control;
  final Color line;
  final Color fill;
  final Color good;
  final Color goodSoft;
  final Color onGood;
  final Color bad;
  final Color badSoft;
  final Color warn;
  final Color warnSoft;
  final Color info;
  final Color infoSoft;
  final Color violet;
  final Color violetSoft;
  final List<Color> glows;

  static Palette of(BuildContext context) => Theme.of(context).extension<Palette>()!;

  @override
  Palette copyWith() => this;

  @override
  Palette lerp(Palette? other, double t) => other == null || t < 0.5 ? this : other;
}

TextStyle monoStyle(double size, {Color? color, FontWeight weight = FontWeight.w400}) => TextStyle(
  fontFamily: 'DM Mono',
  fontSize: size,
  fontWeight: weight,
  color: color,
  letterSpacing: 0,
  wordSpacing: -size * 0.22,
);

ThemeData buildTheme(Brightness brightness) {
  final p = brightness == Brightness.light ? Palette.light : Palette.dark;
  final scheme = ColorScheme(
    brightness: brightness,
    primary: p.ink,
    onPrimary: p.onInk,
    primaryContainer: p.goodSoft,
    onPrimaryContainer: p.good,
    secondary: p.good,
    onSecondary: p.onGood,
    secondaryContainer: p.goodSoft,
    onSecondaryContainer: p.good,
    tertiary: p.info,
    onTertiary: p.onInk,
    tertiaryContainer: p.warnSoft,
    onTertiaryContainer: p.warn,
    error: p.bad,
    onError: p.onInk,
    errorContainer: p.badSoft,
    onErrorContainer: p.bad,
    surface: p.surface,
    onSurface: p.ink,
    onSurfaceVariant: p.ink2,
    surfaceContainerLowest: p.surface,
    surfaceContainerLow: p.surface,
    surfaceContainer: p.surface,
    surfaceContainerHigh: p.surface,
    surfaceContainerHighest: p.surface,
    outline: p.control,
    outlineVariant: p.line,
    inverseSurface: p.ink,
    onInverseSurface: p.onInk,
    inversePrimary: p.onInk,
    surfaceTint: Colors.transparent,
  );
  TextStyle type(double size, FontWeight weight, {double height = 1.4, double spacing = 0, Color? color}) => TextStyle(
    fontFamily: 'Urbanist',
    fontSize: size,
    fontWeight: weight,
    height: height,
    letterSpacing: spacing * size,
    color: color ?? p.ink,
  );
  final label = type(15, FontWeight.w600, height: 1.2);
  const pill = StadiumBorder();
  const buttonPadding = EdgeInsets.symmetric(horizontal: 20, vertical: 15);
  OutlineInputBorder field(Color color, [double width = 1]) => OutlineInputBorder(
    borderRadius: BorderRadius.circular(16),
    borderSide: BorderSide(color: color, width: width),
  );
  return ThemeData(
    colorScheme: scheme,
    extensions: [p],
    fontFamily: 'Urbanist',
    scaffoldBackgroundColor: p.ground,
    textTheme: TextTheme(
      displaySmall: type(40, FontWeight.w300, height: 1.08, spacing: -0.03),
      headlineLarge: type(36, FontWeight.w300, height: 1.1, spacing: -0.03),
      headlineMedium: type(32, FontWeight.w300, height: 1.12, spacing: -0.03),
      headlineSmall: type(24, FontWeight.w600, height: 1.25),
      titleLarge: type(20, FontWeight.w600, height: 1.3),
      titleMedium: type(16, FontWeight.w500),
      titleSmall: type(15, FontWeight.w600),
      bodyLarge: type(16, FontWeight.w500),
      bodyMedium: type(15, FontWeight.w500),
      bodySmall: type(13, FontWeight.w500, color: p.ink2),
      labelLarge: label,
      labelMedium: type(13, FontWeight.w600),
      labelSmall: type(12, FontWeight.w600),
    ),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        textStyle: label.copyWith(color: null),
        shape: pill,
        padding: buttonPadding,
        disabledBackgroundColor: p.fill,
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        textStyle: label,
        shape: pill,
        padding: buttonPadding,
        backgroundColor: p.surface,
        foregroundColor: p.ink,
        side: BorderSide(color: p.control),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(textStyle: label, shape: pill, foregroundColor: p.ink),
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: p.surface,
      contentPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 16),
      labelStyle: type(15, FontWeight.w500, color: p.ink2),
      floatingLabelStyle: type(15, FontWeight.w600, color: p.ink2),
      hintStyle: type(15, FontWeight.w500, color: p.ink2),
      helperStyle: type(13, FontWeight.w500, color: p.ink2),
      errorStyle: type(13, FontWeight.w600, color: p.bad),
      border: field(p.control),
      enabledBorder: field(p.control),
      disabledBorder: field(p.line),
      focusedBorder: field(p.ink, 2),
      errorBorder: field(p.bad),
      focusedErrorBorder: field(p.bad, 2),
    ),
    cardTheme: CardThemeData(
      elevation: 0,
      margin: EdgeInsets.zero,
      color: p.surface,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(24)),
    ),
    checkboxTheme: CheckboxThemeData(
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(7)),
      side: BorderSide(color: p.control, width: 1.5),
      fillColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? p.good : p.surface),
      checkColor: WidgetStatePropertyAll(p.onGood),
    ),
    switchTheme: SwitchThemeData(
      trackColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? p.good : p.control),
      trackOutlineColor: const WidgetStatePropertyAll(Colors.transparent),
      thumbColor: WidgetStatePropertyAll(p.surface),
      thumbIcon: const WidgetStatePropertyAll(Icon(null)),
    ),
    chipTheme: ChipThemeData(
      showCheckmark: false,
      shape: const StadiumBorder(side: BorderSide(color: Colors.transparent)),
      side: BorderSide.none,
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 7),
      color: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? p.ink : Colors.transparent),
      labelStyle: type(
        14,
        FontWeight.w600,
        height: 1.2,
      ).copyWith(color: WidgetStateColor.resolveWith((s) => s.contains(WidgetState.selected) ? p.onInk : p.ink2)),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: p.surface,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(28)),
      titleTextStyle: type(20, FontWeight.w600, height: 1.3),
    ),
    bottomSheetTheme: BottomSheetThemeData(
      backgroundColor: p.ground,
      constraints: const BoxConstraints(maxWidth: 640),
      shape: const RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(30))),
    ),
    snackBarTheme: SnackBarThemeData(
      behavior: SnackBarBehavior.floating,
      backgroundColor: p.ink,
      contentTextStyle: type(14, FontWeight.w600, color: p.onInk),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
    ),
    dividerTheme: DividerThemeData(color: p.line, thickness: 1, space: 1),
    listTileTheme: ListTileThemeData(
      titleTextStyle: type(15, FontWeight.w600),
      subtitleTextStyle: type(13, FontWeight.w500, color: p.ink2),
      iconColor: p.ink,
    ),
    progressIndicatorTheme: ProgressIndicatorThemeData(color: p.good, linearTrackColor: p.fill),
  );
}
