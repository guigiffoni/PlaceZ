import 'package:flutter/material.dart';

/// Mantém a logo do PlaceZ visível enquanto a primeira tela é montada e
/// carrega os dados iniciais, saindo com um fade curto.
class AberturaPlacez extends StatefulWidget {
  const AberturaPlacez({super.key, required this.child});

  final Widget child;

  @override
  State<AberturaPlacez> createState() => _AberturaPlacezState();
}

class _AberturaPlacezState extends State<AberturaPlacez> {
  static const Duration _permanencia = Duration(milliseconds: 900);
  static const Duration _fade = Duration(milliseconds: 350);

  bool _saindo = false;
  bool _visivel = true;

  @override
  void initState() {
    super.initState();
    _liberarAposAbertura();
  }

  Future<void> _liberarAposAbertura() async {
    // Em debug o primeiro frame pode demorar a ser rasterizado; esperar por
    // ele evita que o fade comece antes de a logo aparecer de fato.
    await WidgetsBinding.instance.waitUntilFirstFrameRasterized;
    await Future<void>.delayed(_permanencia);
    if (!mounted) return;
    setState(() => _saindo = true);
  }

  @override
  Widget build(BuildContext context) {
    return Stack(
      fit: StackFit.expand,
      children: [
        widget.child,
        if (_visivel)
          IgnorePointer(
            ignoring: _saindo,
            child: AnimatedOpacity(
              opacity: _saindo ? 0 : 1,
              duration: _fade,
              curve: Curves.easeOut,
              onEnd: () {
                if (_saindo && mounted) {
                  setState(() => _visivel = false);
                }
              },
              child: const _LogoAbertura(),
            ),
          ),
      ],
    );
  }
}

class _LogoAbertura extends StatelessWidget {
  const _LogoAbertura();

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return ColoredBox(
      color: theme.colorScheme.surface,
      child: Center(
        child: TweenAnimationBuilder<double>(
          tween: Tween(begin: 0.94, end: 1),
          duration: const Duration(milliseconds: 500),
          curve: Curves.easeOutCubic,
          builder: (context, escala, filho) {
            final opacidade = ((escala - 0.94) / 0.06).clamp(0.0, 1.0);
            return Opacity(
              opacity: opacidade,
              child: Transform.scale(scale: escala, child: filho),
            );
          },
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 32),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              children: [
                Image.asset(
                  'assets/logo_principal_transparente.png',
                  width: 280,
                  fit: BoxFit.contain,
                  semanticLabel: 'PlaceZ',
                ),
                const SizedBox(height: 28),
                const SizedBox(
                  width: 22,
                  height: 22,
                  child: CircularProgressIndicator(strokeWidth: 2.4),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
