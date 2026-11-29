import 'dart:typed_data';

import 'package:flutter/material.dart';

import '../../../core/auth/auth_controller.dart';
import '../../../core/locations/fotos_lugar.dart';
import '../../../data/models/evento.dart';
import '../../../data/models/local.dart';
import '../../../tema.dart';
import '../../widgets/imagem_evento.dart';

/// Seção de imagem do formulário de evento.
class CadastroSecaoImagem extends StatelessWidget {
  final AuthController auth;
  final Local? local;
  final Uint8List? imagemBytes;
  final bool imagemAtual;
  final bool modoEdicao;
  final Evento? eventoParaEditar;
  final bool imagemRemover;
  final bool carregando;
  final VoidCallback onRemover;
  final VoidCallback onUsarFotoLocal;
  final VoidCallback onGaleria;
  final VoidCallback onCamera;

  const CadastroSecaoImagem({
    super.key,
    required this.auth,
    required this.local,
    required this.imagemBytes,
    required this.imagemAtual,
    required this.modoEdicao,
    required this.eventoParaEditar,
    required this.imagemRemover,
    required this.carregando,
    required this.onRemover,
    required this.onUsarFotoLocal,
    required this.onGaleria,
    required this.onCamera,
  });

  String? get _sugestao {
    final categoria = local?.categoria;
    if (categoria == null) return null;
    return FotosLugar.principal(categoria, local?.nome);
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final sugestao = _sugestao;
    final temImagemAtual =
        imagemAtual &&
        modoEdicao &&
        eventoParaEditar?.id != null &&
        !imagemRemover;
    final mostrarSugestao =
        sugestao != null &&
        imagemBytes == null &&
        !temImagemAtual &&
        !imagemRemover;
    final temPreview = imagemBytes != null || temImagemAtual || mostrarSugestao;

    Widget preview() {
      if (imagemBytes != null) {
        return Image.memory(imagemBytes!, fit: BoxFit.cover);
      }
      if (temImagemAtual) {
        return ImagemEvento(
          auth: auth,
          eventoId: eventoParaEditar!.id!,
          versao:
              eventoParaEditar!.imagemAtualizadaEm?.millisecondsSinceEpoch ?? 0,
          fit: BoxFit.cover,
        );
      }
      if (mostrarSugestao) {
        return Image.asset(
          sugestao,
          fit: BoxFit.cover,
          errorBuilder: (context, error, stack) => Container(
            color: theme.colorScheme.surfaceContainerHigh,
            child: Icon(
              Icons.image_not_supported_outlined,
              color: theme.colorScheme.onSurfaceVariant,
            ),
          ),
        );
      }
      return Container(
        color: theme.colorScheme.surfaceContainerHigh,
        child: Column(
          mainAxisAlignment: MainAxisAlignment.center,
          children: [
            Icon(
              Icons.image_outlined,
              size: 36,
              color: theme.colorScheme.onSurfaceVariant,
            ),
            const SizedBox(height: 4),
            Text(
              'Nenhuma imagem escolhida',
              style: theme.textTheme.bodySmall?.copyWith(
                color: theme.colorScheme.onSurfaceVariant,
              ),
            ),
          ],
        ),
      );
    }

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Padding(
          padding: const EdgeInsets.only(bottom: PlacezTokens.espSm),
          child: Row(
            children: [
              Icon(
                Icons.image_outlined,
                size: 18,
                color: theme.colorScheme.acentoRosa.frente,
              ),
              const SizedBox(width: PlacezTokens.espSm),
              Text(
                'Imagem do evento',
                style: theme.textTheme.titleSmall?.copyWith(
                  fontWeight: FontWeight.w700,
                ),
              ),
            ],
          ),
        ),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(PlacezTokens.espMd),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                ClipRRect(
                  borderRadius: PlacezTokens.bordaMd,
                  child: SizedBox(
                    height: 180,
                    child: Stack(
                      fit: StackFit.expand,
                      children: [
                        preview(),
                        if (temPreview)
                          Positioned(
                            top: 6,
                            right: 6,
                            child: Material(
                              color: Colors.black.withValues(alpha: 0.55),
                              shape: const CircleBorder(),
                              child: IconButton(
                                tooltip: 'Remover imagem',
                                onPressed: carregando ? null : onRemover,
                                icon: const Icon(
                                  Icons.delete_outline,
                                  color: Colors.white,
                                  size: 20,
                                ),
                              ),
                            ),
                          ),
                        if (mostrarSugestao)
                          Positioned(
                            left: 8,
                            bottom: 8,
                            child: Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 8,
                                vertical: 3,
                              ),
                              decoration: BoxDecoration(
                                color: Colors.black.withValues(alpha: 0.6),
                                borderRadius: BorderRadius.circular(999),
                              ),
                              child: Text(
                                'Sugestão do local',
                                style: theme.textTheme.labelSmall?.copyWith(
                                  color: Colors.white,
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                          ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: PlacezTokens.espMd),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton.tonalIcon(
                    onPressed: sugestao != null && !carregando
                        ? onUsarFotoLocal
                        : null,
                    icon: const Icon(Icons.auto_awesome, size: 18),
                    label: const Text('Usar foto do local'),
                  ),
                ),
                const SizedBox(height: PlacezTokens.espSm),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: carregando ? null : onGaleria,
                        icon: const Icon(
                          Icons.photo_library_outlined,
                          size: 18,
                        ),
                        label: const Text('Galeria'),
                      ),
                    ),
                    const SizedBox(width: PlacezTokens.espSm),
                    Expanded(
                      child: OutlinedButton.icon(
                        onPressed: carregando ? null : onCamera,
                        icon: const Icon(Icons.photo_camera_outlined, size: 18),
                        label: const Text('Câmera'),
                      ),
                    ),
                  ],
                ),
                if (carregando) ...[
                  const SizedBox(height: PlacezTokens.espSm),
                  const LinearProgressIndicator(),
                ],
                const SizedBox(height: 6),
                Text(
                  'A imagem aparece no detalhe do evento e no calendário. '
                  'Máximo de 600 KB.',
                  style: theme.textTheme.labelSmall?.copyWith(
                    color: theme.colorScheme.onSurfaceVariant,
                  ),
                ),
              ],
            ),
          ),
        ),
      ],
    );
  }
}
