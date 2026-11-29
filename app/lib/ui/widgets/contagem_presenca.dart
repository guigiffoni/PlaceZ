import 'package:flutter/material.dart';

import '../../data/models/evento.dart';
import '../../tema.dart';

/// Linha com as contagens de presença do evento.
class ContagemPresenca extends StatelessWidget {
  final Evento evento;

  const ContagemPresenca({super.key, required this.evento});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Row(
      children: [
        _item(
          theme,
          Icons.check_circle_outline,
          'Vou',
          evento.contagem.vou,
          paleta: theme.colorScheme.sucesso,
        ),
        const SizedBox(width: 8),
        _item(
          theme,
          Icons.help_outline,
          'Talvez',
          evento.contagem.talvez,
          paleta: theme.colorScheme.alerta,
        ),
        const SizedBox(width: 8),
        _item(
          theme,
          Icons.hourglass_empty,
          'Sem resposta',
          evento.contagem.semResposta,
        ),
      ],
    );
  }

  Widget _item(
    ThemeData theme,
    IconData icone,
    String rotulo,
    int valor, {
    PaletaStatus? paleta,
  }) {
    final fundo = paleta?.fundo ?? theme.colorScheme.surfaceContainerLow;
    final frente = paleta?.frente ?? theme.colorScheme.onSurfaceVariant;
    final borda = paleta?.borda ?? theme.colorScheme.bordaSutil;

    return Expanded(
      child: Container(
        padding: const EdgeInsets.symmetric(vertical: 10, horizontal: 8),
        decoration: BoxDecoration(
          color: fundo,
          borderRadius: PlacezTokens.bordaMd,
          border: Border.all(color: borda),
        ),
        child: Column(
          children: [
            Icon(icone, size: 20, color: frente),
            const SizedBox(height: 4),
            Text(
              '$valor',
              style: theme.textTheme.titleMedium?.copyWith(
                fontWeight: FontWeight.w800,
                color: paleta?.frente,
              ),
            ),
            Text(
              rotulo,
              textAlign: TextAlign.center,
              style: theme.textTheme.labelSmall?.copyWith(
                color: paleta?.frente,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
