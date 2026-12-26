import 'package:bmo/ui/charts.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('a tick bar is empty or full only when the value is', () {
    expect(
      [
        for (final v in [0.0, 0.001, 0.5, 0.999, 1.0]) filledTicks(v, 40),
      ],
      [0, 1, 20, 39, 40],
    );
    expect(filledTicks(0.5, 1), 1);
  });
}
