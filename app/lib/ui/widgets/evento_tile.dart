import 'package:flutter/material.dart';

import '../../core/auth/auth_controller.dart';
import '../../data/models/evento.dart';
import '../../tema.dart';
import '../cores_categoria.dart';
import 'imagem_evento.dart';

/// Card de um evento na lista do calendário.
class EventoCalendarioTile extends StatelessWidget {
  final Evento evento;
  final AuthController auth;
  final VoidCallback onTap;

  const EventoCalendarioTile({
    super.key,
    required this.evento,
    required this.auth,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final inicio = evento.inicioEm;
    final hora = inicio == null ? '--:--' : _formatarHora(inicio);
    final temLocal = evento.local?.nome != null;
    final paleta = paletaCategoria(theme.colorScheme, evento.local?.categoria);

    return Card(
      margin: const EdgeInsets.fromLTRB(12, 2, 12, 10),
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(PlacezTokens.espMd),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 58,
                padding: const EdgeInsets.symmetric(vertical: 8),
                decoration: BoxDecoration(
                  color: paleta.fundo,
                  borderRadius: PlacezTokens.bordaMd,
                  border: Border.all(color: paleta.borda),
                ),
                child: Column(
                  children: [
                    Text(
                      hora,
                      style: theme.textTheme.titleSmall?.copyWith(
                        color: paleta.frente,
                        fontWeight: FontWeight.w800,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      _eventoMultiDia(evento)
                          ? _formatarDataCurta(evento.fimEm!)
                          : 'início',
                      style: theme.textTheme.labelSmall?.copyWith(
                        color: paleta.frente.withValues(alpha: 0.8),
                        fontWeight: FontWeight.w500,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: PlacezTokens.espMd),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      evento.titulo,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.titleSmall?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Row(
                      children: [
                        Icon(
                          temLocal
                              ? Icons.location_on_outlined
                              : Icons.event_outlined,
                          size: 14,
                          color: theme.colorScheme.onSurfaceVariant,
                        ),
                        const SizedBox(width: 4),
                        Expanded(
                          child: Text(
                            _subtituloEvento(evento),
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: theme.textTheme.bodySmall?.copyWith(
                              color: theme.colorScheme.onSurfaceVariant,
                            ),
                          ),
                        ),
                      ],
                    ),
                    if (evento.contagem.vou > 0) ...[
                      const SizedBox(height: PlacezTokens.espSm),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 3,
                        ),
                        decoration: BoxDecoration(
                          color: theme.colorScheme.secondaryContainer,
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Text(
                          '${evento.contagem.vou} '
                          '${evento.contagem.vou == 1 ? 'vai' : 'vão'}',
                          style: theme.textTheme.labelSmall?.copyWith(
                            color: theme.colorScheme.onSecondaryContainer,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              if (evento.temImagem && evento.id != null) ...[
                const SizedBox(width: PlacezTokens.espSm),
                ImagemEvento(
                  auth: auth,
                  eventoId: evento.id!,
                  versao:
                      evento.imagemAtualizadaEm?.millisecondsSinceEpoch ?? 0,
                  width: 54,
                  height: 54,
                  borderRadius: PlacezTokens.bordaMd,
                ),
              ],
              Icon(
                Icons.chevron_right,
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

String _formatarHora(DateTime data) {
  final local = data.toLocal();
  final hora = local.hour.toString().padLeft(2, '0');
  final minuto = local.minute.toString().padLeft(2, '0');
  return '$hora:$minuto';
}

bool _eventoMultiDia(Evento evento) {
  final inicio = evento.inicioEm;
  final fim = evento.fimEm;
  if (inicio == null || fim == null) return false;
  final a = inicio.toLocal();
  final b = fim.toLocal();
  return DateTime(a.year, a.month, a.day) != DateTime(b.year, b.month, b.day);
}

String _formatarDataCurta(DateTime data) {
  final local = data.toLocal();
  final dia = local.day.toString().padLeft(2, '0');
  final mes = local.month.toString().padLeft(2, '0');
  return '$dia/$mes';
}

String _subtituloEvento(Evento evento) {
  final partes = <String>[
    if (!evento.participa && evento.criador?.nome != null)
      'Evento de ${evento.criador!.nome}',
    if (_eventoMultiDia(evento)) 'Até ${_formatarDataCurta(evento.fimEm!)}',
    if (evento.local?.nome != null)
      evento.local!.nome!
    else
      'Sem local definido',
  ];
  return partes.join(' · ');
}
