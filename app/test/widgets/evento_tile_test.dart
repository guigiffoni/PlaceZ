import 'package:app/core/auth/auth_controller.dart';
import 'package:app/data/models/evento.dart';
import 'package:app/data/models/local.dart';
import 'package:app/ui/widgets/evento_tile.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  testWidgets('evento do calendário mostra título, hora, local e presenças', (
    tester,
  ) async {
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: EventoCalendarioTile(
            auth: AuthController(),
            onTap: () {},
            evento: Evento(
              titulo: 'Happy hour no Mercado Novo',
              inicioEm: DateTime(2026, 11, 29, 19),
              local: Local(nome: 'Mercado Novo', categoria: 'Mercado'),
              contagem: const ContagemRsvp(vou: 3),
            ),
          ),
        ),
      ),
    );

    expect(find.text('Happy hour no Mercado Novo'), findsOneWidget);
    expect(find.text('19:00'), findsOneWidget);
    expect(find.text('Mercado Novo'), findsOneWidget);
    expect(find.text('3 vão'), findsOneWidget);
  });
}
