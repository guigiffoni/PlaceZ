import 'package:app/ui/widgets/barra_filtros_catalogo.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets('barra mostra filtros, seleção e limpar', (tester) async {
    var tipos = 0;
    var limpezas = 0;

    Widget montar({
      String? categoria,
      String? comida,
      int? preco,
      String? restricao,
    }) {
      return MaterialApp(
        home: Scaffold(
          body: BarraFiltrosCatalogo(
            categoria: categoria,
            comida: comida,
            preco: preco,
            restricao: restricao,
            onTipo: () => tipos++,
            onComida: () {},
            onPreco: () {},
            onRestricao: () {},
            onLimpar: () => limpezas++,
          ),
        ),
      );
    }

    await tester.pumpWidget(montar());
    expect(find.text('Tipo'), findsOneWidget);
    expect(find.text('Comida'), findsOneWidget);
    expect(find.text('Preço'), findsOneWidget);
    expect(find.text('Restrições'), findsOneWidget);
    expect(find.text('Limpar'), findsNothing);

    await tester.tap(find.text('Tipo'));
    expect(tipos, 1);

    await tester.pumpWidget(montar(categoria: 'Restaurante', preco: 1));
    await tester.pump(const Duration(milliseconds: 300));

    expect(find.text('Restaurante'), findsOneWidget);
    expect(find.text('Até R\$ 30'), findsOneWidget);
    expect(find.text('Limpar'), findsOneWidget);

    await tester.tap(find.text('Limpar'));
    expect(limpezas, 1);
  });
}
