import 'package:app/core/events/local_catalog.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('formatarDistancia cobre metros, quilômetros e ausência', () {
    expect(formatarDistancia(null), 'Distância não informada');
    expect(formatarDistancia(0), '0 m');
    expect(formatarDistancia(500), '500 m');
    expect(formatarDistancia(1500), '1,5 km');
    expect(formatarDistancia(15000), '15 km');
  });
}
