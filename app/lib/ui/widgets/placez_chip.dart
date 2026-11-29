import 'package:flutter/material.dart';

import '../../tema.dart';

/// Chip compacto usado nos detalhes de lugar.
class PlacezChip extends StatelessWidget {
  final IconData icone;
  final String texto;
  final PaletaStatus? paleta;

  const PlacezChip({
    super.key,
    required this.icone,
    required this.texto,
    this.paleta,
  });

  @override
  Widget build(BuildContext context) {
    if (texto.trim().isEmpty) return const SizedBox.shrink();
    final theme = Theme.of(context);
    final frente = paleta?.frente ?? theme.colorScheme.onSurfaceVariant;

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 5),
      decoration: BoxDecoration(
        color: paleta?.fundo ?? theme.colorScheme.surfaceContainerHigh,
        borderRadius: BorderRadius.circular(999),
        border: paleta == null ? null : Border.all(color: paleta!.borda),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          Icon(icone, size: 14, color: frente),
          const SizedBox(width: 4),
          Text(
            texto,
            style: theme.textTheme.labelSmall?.copyWith(
              color: frente,
              fontWeight: FontWeight.w600,
            ),
          ),
        ],
      ),
    );
  }
}
