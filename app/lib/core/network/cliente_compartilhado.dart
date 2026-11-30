import 'api_client.dart';

/// Mantém um [ApiClient] por repositório. Os métodos dos repositórios podem
/// continuar chamando `close()`; no cliente compartilhado a chamada é inofensiva.
mixin ClienteCompartilhado {
  ApiClient? _cliente;

  Future<ApiClient> criarClienteCompartilhado({
    Future<String?> Function()? tokenProvider,
    Future<void> Function()? onUnauthorized,
  }) async {
    final atual = _cliente;
    if (atual != null) return atual;

    final novo = await ApiClient.create(
      tokenProvider: tokenProvider,
      onUnauthorized: onUnauthorized,
      compartilhado: true,
    );
    _cliente = novo;
    return novo;
  }
}
