import 'package:flutter/material.dart';

const List<(int, String)> faixasPrecoCatalogo = [
  (0, 'Grátis'),
  (1, 'Até R\$ 30'),
  (2, 'R\$ 30–80'),
  (3, 'Acima de R\$ 80'),
];

/// Barra horizontal de filtros do catálogo.
class BarraFiltrosCatalogo extends StatefulWidget {
  final String? categoria;
  final String? comida;
  final int? preco;
  final String? restricao;
  final VoidCallback onTipo;
  final VoidCallback onComida;
  final VoidCallback onPreco;
  final VoidCallback onRestricao;
  final VoidCallback onLimpar;

  const BarraFiltrosCatalogo({
    super.key,
    required this.categoria,
    required this.comida,
    required this.preco,
    required this.restricao,
    required this.onTipo,
    required this.onComida,
    required this.onPreco,
    required this.onRestricao,
    required this.onLimpar,
  });

  @override
  State<BarraFiltrosCatalogo> createState() => _BarraFiltrosCatalogoState();
}

class _BarraFiltrosCatalogoState extends State<BarraFiltrosCatalogo> {
  final _scroll = ScrollController();
  final _tipoKey = GlobalKey();
  final _comidaKey = GlobalKey();
  final _precoKey = GlobalKey();
  final _restricaoKey = GlobalKey();

  bool get _ativo =>
      widget.categoria != null ||
      widget.comida != null ||
      widget.preco != null ||
      widget.restricao != null;

  @override
  void didUpdateWidget(covariant BarraFiltrosCatalogo oldWidget) {
    super.didUpdateWidget(oldWidget);

    if (!_ativo && _ativoEm(oldWidget)) {
      _resetar();
      return;
    }

    final chave = widget.categoria != oldWidget.categoria
        ? _tipoKey
        : widget.comida != oldWidget.comida
        ? _comidaKey
        : widget.preco != oldWidget.preco
        ? _precoKey
        : widget.restricao != oldWidget.restricao
        ? _restricaoKey
        : null;
    if (chave != null) _destacar(chave);
  }

  bool _ativoEm(BarraFiltrosCatalogo barra) =>
      barra.categoria != null ||
      barra.comida != null ||
      barra.preco != null ||
      barra.restricao != null;

  void _destacar(GlobalKey chave) {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final contexto = chave.currentContext;
      if (contexto == null) return;
      Scrollable.ensureVisible(
        contexto,
        alignment: 0.5,
        duration: const Duration(milliseconds: 250),
        curve: Curves.easeOut,
      );
    });
  }

  void _resetar() {
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_scroll.hasClients) return;
      _scroll.animateTo(
        0,
        duration: const Duration(milliseconds: 250),
        curve: Curves.easeOut,
      );
    });
  }

  String? get _rotuloPreco {
    for (final (valor, rotulo) in faixasPrecoCatalogo) {
      if (valor == widget.preco) return rotulo;
    }
    return null;
  }

  @override
  void dispose() {
    _scroll.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return SizedBox(
      height: 46,
      child: Row(
        children: [
          Expanded(
            child: SingleChildScrollView(
              controller: _scroll,
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.only(left: 16, right: 8),
              child: Row(
                children: [
                  _chip(
                    theme,
                    chave: _tipoKey,
                    rotulo: widget.categoria ?? 'Tipo',
                    icone: Icons.category_outlined,
                    ativo: widget.categoria != null,
                    onTap: widget.onTipo,
                  ),
                  _chip(
                    theme,
                    chave: _comidaKey,
                    rotulo: widget.comida ?? 'Comida',
                    icone: Icons.restaurant_outlined,
                    ativo: widget.comida != null,
                    onTap: widget.onComida,
                  ),
                  _chip(
                    theme,
                    chave: _precoKey,
                    rotulo: _rotuloPreco ?? 'Preço',
                    icone: Icons.payments_outlined,
                    ativo: widget.preco != null,
                    onTap: widget.onPreco,
                  ),
                  _chip(
                    theme,
                    chave: _restricaoKey,
                    rotulo: widget.restricao ?? 'Restrições',
                    icone: Icons.eco_outlined,
                    ativo: widget.restricao != null,
                    onTap: widget.onRestricao,
                  ),
                ],
              ),
            ),
          ),
          if (_ativo)
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: TextButton(
                style: TextButton.styleFrom(
                  minimumSize: const Size(0, 36),
                  padding: const EdgeInsets.symmetric(horizontal: 10),
                ),
                onPressed: widget.onLimpar,
                child: const Text('Limpar'),
              ),
            ),
        ],
      ),
    );
  }

  Widget _chip(
    ThemeData theme, {
    required GlobalKey chave,
    required String rotulo,
    required IconData icone,
    required bool ativo,
    required VoidCallback onTap,
  }) {
    return Padding(
      key: chave,
      padding: const EdgeInsets.only(right: 8),
      child: FilterChip(
        selected: ativo,
        showCheckmark: false,
        avatar: Icon(
          icone,
          size: 16,
          color: ativo
              ? theme.colorScheme.onPrimaryContainer
              : theme.colorScheme.onSurfaceVariant,
        ),
        label: Text(rotulo),
        onSelected: (_) => onTap(),
      ),
    );
  }
}
