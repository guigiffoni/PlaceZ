import 'api_client.dart';
import 'api_preferences.dart';

/// Mantém um [ApiClient] por repositório, recriando-o apenas quando o modo
/// remoto/mock muda. Os métodos dos repositórios podem continuar chamando
/// `close()`; no cliente compartilhado essa chamada é inofensiva.
mixin ClienteCompartilhado {
  ApiClient? _cliente;

  Future<ApiClient> criarClienteCompartilhado({
    Future<String?> Function()? tokenProvider,
    Future<void> Function()? onUnauthorized,
  }) async {
    final modo = await ApiPreferences.carregaModo();
    final atual = _cliente;
    if (atual != null && atual.mode == modo) return atual;

    atual?.descartar();
    final novo = await ApiClient.create(
      tokenProvider: tokenProvider,
      onUnauthorized: onUnauthorized,
      compartilhado: true,
    );
    _cliente = novo;
    return novo;
  }
}
