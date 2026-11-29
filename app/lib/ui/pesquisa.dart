import 'package:flutter/material.dart';

import '../core/auth/auth_controller.dart';
import '../core/events/local_catalog.dart';
import '../core/locations/fotos_lugar.dart';
import '../core/locations/locations_repository.dart';
import '../data/models/local.dart';
import '../tema.dart';
import 'cores_categoria.dart';
import 'telas/localizacao_aproximada.dart';
import 'telas/lugar_detalhe.dart';
import 'widgets/avaliacao_estrelas.dart';
import 'widgets/campo_busca.dart';
import 'widgets/placez_componentes.dart';

class TelaPesquisa extends StatefulWidget {
  final AuthController authController;
  final bool modoSelecao;
  final ValueChanged<Local>? onSelecionar;

  const TelaPesquisa({
    super.key,
    required this.authController,
    this.modoSelecao = false,
    this.onSelecionar,
  });

  @override
  State<TelaPesquisa> createState() => _TelaPesquisaState();
}

class _TelaPesquisaState extends State<TelaPesquisa> {
  final _controller = TextEditingController();
  final _filtrosScroll = ScrollController();
  final _chipTipoKey = GlobalKey();
  final _chipComidaKey = GlobalKey();
  final _chipPrecoKey = GlobalKey();
  final _chipRestricaoKey = GlobalKey();
  LocationsRepository? _repositorio;
  late Future<List<Local>> _futuro;
  String _termoBusca = '';

  String? _categoria;
  String? _comida;
  int? _preco;
  String? _restricao;

  static const List<String> _categorias = [
    'Restaurante',
    'Café',
    'Mercado',
    'Parque',
    'Praça',
    'Museu',
    'Teatro',
    'Centro Cultural',
    'Shopping',
    'Feira',
    'Mirante',
    'Estádio',
  ];

  static const List<String> _comidas = [
    'Mineira',
    'Variada',
    'Comida de rua',
    'Hambúrguer',
    'Café',
  ];

  static const List<String> _restricoes = [
    'Vegetariano',
    'Vegano',
    'Sem glúten',
    'Sem lactose',
  ];

  static const List<(int, String)> _faixasPreco = [
    (0, 'Grátis'),
    (1, 'Até R\$ 30'),
    (2, 'R\$ 30–80'),
    (3, 'Acima de R\$ 80'),
  ];

  @override
  void initState() {
    super.initState();
    _carregarCatalogo();
    _controller.addListener(_onBusca);
  }

  void _carregarCatalogo({bool notificar = false}) {
    final auth = widget.authController;
    if (auth.autenticado) {
      _repositorio ??= LocationsRepository(
        tokenProvider: () async => auth.sessao?.token,
        onUnauthorized: auth.tratarNaoAutorizado,
      );
      _futuro = _repositorio!.listarCatalogo(
        categoria: _categoria,
        comida: _comida,
        preco: _preco,
        restricao: _restricao,
      );
    } else {
      _repositorio = null;
      _futuro = LocalCatalog.carregar();
    }
    if (notificar && mounted) setState(() {});
  }

  void _onBusca() {
    setState(() => _termoBusca = _controller.text.trim().toLowerCase());
  }

  @override
  void dispose() {
    _controller.removeListener(_onBusca);
    _controller.dispose();
    _filtrosScroll.dispose();
    super.dispose();
  }

  List<Local> _filtrar(List<Local> locais) {
    if (_termoBusca.isEmpty) return locais;
    return locais.where((local) {
      final campos = [
        local.nome,
        local.endereco,
        local.categoria,
        local.cidade,
        ...local.tiposComida,
        ...local.restricoes,
      ].whereType<String>().map((valor) => valor.toLowerCase());
      return campos.any((valor) => valor.contains(_termoBusca));
    }).toList();
  }

  Future<void> _abrirDetalhe(Local local) async {
    final selecionado = await Navigator.of(context).push<Local>(
      MaterialPageRoute(
        builder: (context) => TelaDetalheLugar(
          authController: widget.authController,
          lugarInicial: local,
          modoSelecao: widget.modoSelecao,
        ),
      ),
    );

    if (!mounted) return;
    if (selecionado != null) {
      widget.onSelecionar?.call(selecionado);
      return;
    }
    _carregarCatalogo(notificar: true);
  }

  Future<void> _definirLocalizacao() async {
    final alterou = await Navigator.of(context).push<bool>(
      MaterialPageRoute(
        builder: (context) =>
            TelaLocalizacaoAproximada(authController: widget.authController),
      ),
    );
    if (alterou == true && mounted) {
      _carregarCatalogo(notificar: true);
    }
  }

  bool get _temFiltro =>
      _categoria != null ||
      _comida != null ||
      _preco != null ||
      _restricao != null;

  Future<_Escolha<T>?> _abrirFiltro<T>({
    required String titulo,
    required String descricao,
    required List<(T, String)> opcoes,
    required T? selecionado,
  }) {
    return showModalBottomSheet<_Escolha<T>>(
      context: context,
      showDragHandle: true,
      isScrollControlled: true,
      builder: (context) => _SheetFiltro<T>(
        titulo: titulo,
        descricao: descricao,
        opcoes: opcoes,
        selecionado: selecionado,
      ),
    );
  }

  Future<void> _escolherCategoria() async {
    final escolha = await _abrirFiltro<String>(
      titulo: 'Tipo de lugar',
      descricao: 'Mostre apenas uma categoria do catálogo.',
      opcoes: [for (final categoria in _categorias) (categoria, categoria)],
      selecionado: _categoria,
    );
    if (escolha == null || !mounted) return;
    setState(() => _categoria = escolha.valor);
    _carregarCatalogo(notificar: true);
    _destacar(_chipTipoKey);
  }

  Future<void> _escolherComida() async {
    final escolha = await _abrirFiltro<String>(
      titulo: 'Tipo de comida',
      descricao: 'Filtre lugares que servem esse tipo de comida.',
      opcoes: [for (final comida in _comidas) (comida, comida)],
      selecionado: _comida,
    );
    if (escolha == null || !mounted) return;
    setState(() => _comida = escolha.valor);
    _carregarCatalogo(notificar: true);
    _destacar(_chipComidaKey);
  }

  Future<void> _escolherPreco() async {
    final escolha = await _abrirFiltro<int>(
      titulo: 'Faixa de preço',
      descricao: 'O filtro usa o teto da faixa de preço de cada lugar.',
      opcoes: _faixasPreco,
      selecionado: _preco,
    );
    if (escolha == null || !mounted) return;
    setState(() => _preco = escolha.valor);
    _carregarCatalogo(notificar: true);
    _destacar(_chipPrecoKey);
  }

  Future<void> _escolherRestricao() async {
    final escolha = await _abrirFiltro<String>(
      titulo: 'Restrição alimentar',
      descricao: 'Mostre lugares com opções para essa restrição.',
      opcoes: [for (final restricao in _restricoes) (restricao, restricao)],
      selecionado: _restricao,
    );
    if (escolha == null || !mounted) return;
    setState(() => _restricao = escolha.valor);
    _carregarCatalogo(notificar: true);
    _destacar(_chipRestricaoKey);
  }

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

  void _limparFiltros() {
    setState(() {
      _categoria = null;
      _comida = null;
      _preco = null;
      _restricao = null;
    });
    _carregarCatalogo(notificar: true);
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!_filtrosScroll.hasClients) return;
      _filtrosScroll.animateTo(
        0,
        duration: const Duration(milliseconds: 250),
        curve: Curves.easeOut,
      );
    });
  }

  Widget _barraFiltros(ThemeData theme) {
    return SizedBox(
      height: 46,
      child: Row(
        children: [
          Expanded(
            child: SingleChildScrollView(
              controller: _filtrosScroll,
              scrollDirection: Axis.horizontal,
              padding: const EdgeInsets.only(left: 16, right: 8),
              child: Row(
                children: [
                  _chipFiltro(
                    theme,
                    chave: _chipTipoKey,
                    rotulo: _categoria ?? 'Tipo',
                    icone: Icons.category_outlined,
                    ativo: _categoria != null,
                    onTap: _escolherCategoria,
                  ),
                  _chipFiltro(
                    theme,
                    chave: _chipComidaKey,
                    rotulo: _comida ?? 'Comida',
                    icone: Icons.restaurant_outlined,
                    ativo: _comida != null,
                    onTap: _escolherComida,
                  ),
                  _chipFiltro(
                    theme,
                    chave: _chipPrecoKey,
                    rotulo: _rotuloPreco ?? 'Preço',
                    icone: Icons.payments_outlined,
                    ativo: _preco != null,
                    onTap: _escolherPreco,
                  ),
                  _chipFiltro(
                    theme,
                    chave: _chipRestricaoKey,
                    rotulo: _restricao ?? 'Restrições',
                    icone: Icons.eco_outlined,
                    ativo: _restricao != null,
                    onTap: _escolherRestricao,
                  ),
                ],
              ),
            ),
          ),
          if (_temFiltro)
            Padding(
              padding: const EdgeInsets.only(right: 8),
              child: TextButton(
                style: TextButton.styleFrom(
                  minimumSize: const Size(0, 36),
                  padding: const EdgeInsets.symmetric(horizontal: 10),
                ),
                onPressed: _limparFiltros,
                child: const Text('Limpar'),
              ),
            ),
        ],
      ),
    );
  }

  String? get _rotuloPreco {
    for (final (valor, rotulo) in _faixasPreco) {
      if (valor == _preco) return rotulo;
    }
    return null;
  }

  Widget _chipFiltro(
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

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Column(
      children: [
        if (widget.modoSelecao)
          const Padding(
            padding: EdgeInsets.fromLTRB(16, 12, 16, 0),
            child: AvisoPlacez(
              'Escolha um lugar para o evento. Toque em um item para ver os '
              'detalhes e usar o local.',
              icone: Icons.touch_app_outlined,
            ),
          ),
        Padding(
          padding: const EdgeInsets.fromLTRB(16, 16, 16, 8),
          child: CampoBusca(
            controller: _controller,
            hintText: 'Buscar por nome, endereço ou categoria',
            helperText: 'Digite para filtrar o catálogo da região.',
            onChanged: (_) => _onBusca(),
            onSearch: _onBusca,
            onClear: _onBusca,
          ),
        ),
        if (widget.authController.autenticado)
          Padding(
            padding: const EdgeInsets.only(bottom: 4),
            child: _barraFiltros(theme),
          ),
        Expanded(
          child: FutureBuilder<List<Local>>(
            future: _futuro,
            builder: (context, snapshot) {
              if (snapshot.connectionState != ConnectionState.done) {
                return const Center(child: CircularProgressIndicator());
              }
              if (snapshot.hasError) {
                return Center(
                  child: Padding(
                    padding: const EdgeInsets.all(PlacezTokens.espXl),
                    child: Text(
                      'Não foi possível carregar os lugares.',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        color: Theme.of(context).colorScheme.error,
                      ),
                    ),
                  ),
                );
              }

              final todos = snapshot.data ?? const <Local>[];
              final locais = _filtrar(todos);
              final semLocalizacao =
                  widget.authController.autenticado &&
                  todos.isNotEmpty &&
                  todos.every((local) => local.distanciaMetros == null);

              return Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (semLocalizacao)
                    Padding(
                      padding: const EdgeInsets.fromLTRB(16, 4, 16, 8),
                      child: _SemLocalizacao(onDefinir: _definirLocalizacao),
                    ),
                  if (locais.isEmpty)
                    Expanded(
                      child: Center(
                        child: Padding(
                          padding: const EdgeInsets.all(PlacezTokens.espXl),
                          child: Text(
                            _termoBusca.isNotEmpty || _temFiltro
                                ? 'Nenhum lugar encontrado com esses filtros.'
                                : 'Nenhum lugar encontrado.',
                            textAlign: TextAlign.center,
                          ),
                        ),
                      ),
                    )
                  else
                    Expanded(
                      child: ListView.separated(
                        padding: const EdgeInsets.fromLTRB(16, 4, 16, 28),
                        keyboardDismissBehavior:
                            ScrollViewKeyboardDismissBehavior.onDrag,
                        itemCount: locais.length,
                        separatorBuilder: (context, index) =>
                            const SizedBox(height: 8),
                        itemBuilder: (context, index) => LugarPesquisa(
                          locais[index],
                          onTap: () => _abrirDetalhe(locais[index]),
                        ),
                      ),
                    ),
                ],
              );
            },
          ),
        ),
      ],
    );
  }
}

class _Escolha<T> {
  final T? valor;

  const _Escolha(this.valor);
}

class _SheetFiltro<T> extends StatelessWidget {
  final String titulo;
  final String descricao;
  final List<(T, String)> opcoes;
  final T? selecionado;

  const _SheetFiltro({
    required this.titulo,
    required this.descricao,
    required this.opcoes,
    required this.selecionado,
  });

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return SafeArea(
      child: ConstrainedBox(
        constraints: BoxConstraints(
          maxHeight: MediaQuery.sizeOf(context).height * 0.7,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: [
            Padding(
              padding: const EdgeInsets.fromLTRB(20, 0, 20, 8),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    titulo,
                    style: theme.textTheme.titleMedium?.copyWith(
                      fontWeight: FontWeight.w800,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    descricao,
                    style: theme.textTheme.bodySmall?.copyWith(
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                  ),
                ],
              ),
            ),
            Flexible(
              child: ListView(
                shrinkWrap: true,
                padding: const EdgeInsets.only(bottom: 8),
                children: [
                  _opcao(context, null, 'Todos'),
                  for (final (valor, rotulo) in opcoes)
                    _opcao(context, valor, rotulo),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _opcao(BuildContext context, T? valor, String rotulo) {
    final theme = Theme.of(context);
    final ativo = valor == selecionado;

    return ListTile(
      title: Text(rotulo),
      selected: ativo,
      trailing: ativo
          ? Icon(Icons.check, color: theme.colorScheme.primary)
          : null,
      onTap: () => Navigator.of(context).pop(_Escolha<T>(valor)),
    );
  }
}

class _SemLocalizacao extends StatelessWidget {
  final VoidCallback onDefinir;

  const _SemLocalizacao({required this.onDefinir});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    return Card(
      color: theme.colorScheme.secondaryContainer,
      child: Padding(
        padding: const EdgeInsets.fromLTRB(12, 10, 8, 10),
        child: Row(
          children: [
            Icon(
              Icons.near_me_outlined,
              color: theme.colorScheme.onSecondaryContainer,
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                'Defina sua localização aproximada para ver as distâncias e '
                'ordenar os lugares mais próximos.',
                style: theme.textTheme.bodySmall?.copyWith(
                  color: theme.colorScheme.onSecondaryContainer,
                ),
              ),
            ),
            TextButton(onPressed: onDefinir, child: const Text('Definir')),
          ],
        ),
      ),
    );
  }
}

class LugarPesquisa extends StatelessWidget {
  final Local lugar;
  final VoidCallback onTap;

  const LugarPesquisa(this.lugar, {super.key, required this.onTap});

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);
    final foto = FotosLugar.principal(lugar.categoria, lugar.nome);
    final paleta = paletaCategoria(theme.colorScheme, lugar.categoria);

    return Card(
      elevation: 0,
      margin: EdgeInsets.zero,
      clipBehavior: Clip.antiAlias,
      child: InkWell(
        onTap: onTap,
        child: Padding(
          padding: const EdgeInsets.all(PlacezTokens.espMd),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              ClipRRect(
                borderRadius: PlacezTokens.bordaMd,
                child: Image.asset(
                  foto,
                  width: 72,
                  height: 72,
                  fit: BoxFit.cover,
                  errorBuilder: (context, error, stack) => Container(
                    width: 72,
                    height: 72,
                    color: theme.colorScheme.surfaceContainerHigh,
                    child: Icon(
                      Icons.image_not_supported_outlined,
                      color: theme.colorScheme.onSurfaceVariant,
                    ),
                  ),
                ),
              ),
              const SizedBox(width: PlacezTokens.espMd),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      lugar.rotulo,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                      style: theme.textTheme.titleSmall?.copyWith(
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                    const SizedBox(height: 3),
                    Row(
                      children: [
                        if (lugar.categoria != null) ...[
                          Container(
                            width: 6,
                            height: 6,
                            decoration: BoxDecoration(
                              color: paleta.frente,
                              shape: BoxShape.circle,
                            ),
                          ),
                          const SizedBox(width: 4),
                          Flexible(
                            child: Text(
                              lugar.categoria!,
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: theme.textTheme.labelSmall?.copyWith(
                                color: paleta.frente,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                        ],
                        if (lugar.cidade != null)
                          Flexible(
                            child: Text(
                              '${lugar.categoria == null ? '' : ' · '}'
                              '${lugar.cidade!}',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: theme.textTheme.labelSmall?.copyWith(
                                color: theme.colorScheme.onSurfaceVariant,
                              ),
                            ),
                          ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Row(
                      children: [
                        if (lugar.avaliacaoMedia != null &&
                            lugar.avaliacaoMedia! > 0)
                          AvaliacaoEstrelas(
                            nota: lugar.avaliacaoMedia,
                            tamanho: 13,
                            mostrarValor: true,
                            cor: theme.colorScheme.acentoAmbar.frente,
                          ),
                        const Spacer(),
                        if (lugar.distanciaMetros != null) ...[
                          Icon(
                            Icons.near_me_outlined,
                            size: 13,
                            color: theme.colorScheme.acentoTeal.frente,
                          ),
                          const SizedBox(width: 3),
                          Text(
                            formatarDistancia(lugar.distanciaMetros),
                            style: theme.textTheme.labelSmall?.copyWith(
                              color: theme.colorScheme.acentoTeal.frente,
                              fontWeight: FontWeight.w600,
                            ),
                          ),
                        ],
                      ],
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 4),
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
