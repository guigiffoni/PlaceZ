import 'dart:async';
import 'dart:convert';

import 'package:http/http.dart' as http;

import 'api_config.dart';
import 'api_exception.dart';

class ApiClient {
  final String baseUrl;
  final http.Client _httpClient;
  final Future<String?> Function()? tokenProvider;
  final Future<void> Function()? onUnauthorized;
  final bool compartilhado;

  ApiClient({
    String? baseUrl,
    http.Client? httpClient,
    this.tokenProvider,
    this.onUnauthorized,
    this.compartilhado = false,
  }) : baseUrl = baseUrl ?? ApiConfig.baseUrl,
       _httpClient = httpClient ?? http.Client();

  static Future<ApiClient> create({
    String? baseUrl,
    Future<String?> Function()? tokenProvider,
    Future<void> Function()? onUnauthorized,
    bool compartilhado = false,
  }) async {
    return ApiClient(
      baseUrl: baseUrl,
      tokenProvider: tokenProvider,
      onUnauthorized: onUnauthorized,
      compartilhado: compartilhado,
    );
  }

  Future<dynamic> get(String path, {Map<String, String>? query}) {
    return request('GET', path, query: query);
  }

  Future<dynamic> post(
    String path, {
    Object? body,
    Map<String, String>? query,
  }) {
    return request('POST', path, body: body, query: query);
  }

  Future<dynamic> put(String path, {Object? body, Map<String, String>? query}) {
    return request('PUT', path, body: body, query: query);
  }

  Future<dynamic> patch(
    String path, {
    Object? body,
    Map<String, String>? query,
  }) {
    return request('PATCH', path, body: body, query: query);
  }

  Future<dynamic> delete(String path, {Map<String, String>? query}) {
    return request('DELETE', path, query: query);
  }

  Future<dynamic> request(
    String method,
    String path, {
    Map<String, String>? query,
    Object? body,
  }) async {
    return _remoteRequest(method, path, query: query, body: body);
  }

  Future<dynamic> _remoteRequest(
    String method,
    String path, {
    Map<String, String>? query,
    Object? body,
  }) async {
    final headers = <String, String>{'Accept': 'application/json'};
    if (body != null) {
      headers['Content-Type'] = 'application/json';
    }

    final token = await tokenProvider?.call();
    if (token != null && token.isNotEmpty) {
      headers['Authorization'] = 'Bearer $token';
    }

    final uri = _montaUri(path, query);
    final requisicao = http.Request(method, uri);
    requisicao.headers.addAll(headers);
    if (body != null) {
      requisicao.body = jsonEncode(body);
    }

    late http.Response resposta;
    try {
      final streamed = await _httpClient
          .send(requisicao)
          .timeout(ApiConfig.requestTimeout);
      resposta = await http.Response.fromStream(streamed)
          .timeout(ApiConfig.requestTimeout);
    } on TimeoutException {
      throw const ApiException(
        code: 'TIMEOUT',
        message: 'A requisição demorou demais. Verifique sua conexão.',
      );
    } on http.ClientException catch (erro) {
      throw ApiException(
        code: 'REDE',
        message: 'Não foi possível conectar à API: ${erro.message}',
      );
    } on Exception catch (erro) {
      throw ApiException(code: 'REDE', message: 'Falha de rede: $erro');
    }

    final payload = _decodifica(resposta.body);

    if (resposta.statusCode == 401) {
      try {
        await onUnauthorized?.call();
      } catch (_) {
        // A Fase 1 conecta o tratamento visual da sessão expirada.
      }
    }

    if (resposta.statusCode < 200 || resposta.statusCode >= 300) {
      throw _erroDaResposta(resposta.statusCode, payload);
    }

    return payload;
  }

  Uri _montaUri(String path, Map<String, String>? query) {
    final base = baseUrl.endsWith('/')
        ? baseUrl.substring(0, baseUrl.length - 1)
        : baseUrl;
    final caminho = path.startsWith('/') ? path : '/$path';
    final uri = Uri.parse('$base$caminho');
    if (query == null || query.isEmpty) return uri;
    return uri.replace(queryParameters: {...uri.queryParameters, ...query});
  }

  dynamic _decodifica(String corpo) {
    if (corpo.trim().isEmpty) return null;
    try {
      return jsonDecode(corpo);
    } on FormatException {
      return corpo;
    }
  }

  ApiException _erroDaResposta(int status, dynamic payload) {
    if (payload is Map && payload['error'] is Map) {
      final erro = payload['error'] as Map;
      return ApiException(
        statusCode: status,
        code: (erro['code'] ?? 'ERRO_API').toString(),
        message: (erro['message'] ?? 'Falha na requisição.').toString(),
        details: erro['details'],
      );
    }

    final mensagem = payload is String && payload.trim().isNotEmpty
        ? payload
        : 'Falha na requisição.';
    return ApiException(
      statusCode: status,
      code: 'ERRO_API',
      message: mensagem,
    );
  }

  void close() {
    if (compartilhado) return;
    _httpClient.close();
  }

  /// Fecha o cliente mesmo quando ele é compartilhado.
  void descartar() {
    _httpClient.close();
  }
}
