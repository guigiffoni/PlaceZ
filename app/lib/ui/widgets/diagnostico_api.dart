import 'package:flutter/material.dart';

import '../../core/network/api_client.dart';
import '../../core/network/api_config.dart';

class DiagnosticoApi extends StatefulWidget {
  const DiagnosticoApi({super.key});

  @override
  State<DiagnosticoApi> createState() => _DiagnosticoApiState();
}

class _DiagnosticoApiState extends State<DiagnosticoApi> {
  bool _testando = false;
  String? _resultado;
  bool _erro = false;

  Future<void> _testar() async {
    if (_testando) return;

    setState(() {
      _testando = true;
      _resultado = null;
      _erro = false;
    });

    final client = ApiClient();
    try {
      final resposta = await client.get('/health');
      if (!mounted) return;
      setState(() {
        _resultado = _formataResposta(resposta);
        _erro = false;
      });
    } catch (erro) {
      if (!mounted) return;
      setState(() {
        _resultado = erro.toString();
        _erro = true;
      });
    } finally {
      client.close();
      if (mounted) setState(() => _testando = false);
    }
  }

  String _formataResposta(dynamic resposta) {
    if (resposta is Map) {
      final status = resposta['status'] ?? 'desconhecido';
      final db = resposta['db'] ?? 'desconhecido';
      return 'status: $status · db: $db';
    }
    return resposta?.toString() ?? 'resposta vazia';
  }

  @override
  Widget build(BuildContext context) {
    final theme = Theme.of(context);

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        const Text(
          'Conexão com a API',
          style: TextStyle(fontWeight: FontWeight.bold),
        ),
        const SizedBox(height: 8),
        Text(
          'Base URL: ${ApiConfig.baseUrl}',
          style: theme.textTheme.bodySmall,
        ),
        const SizedBox(height: 12),
        OutlinedButton.icon(
          onPressed: _testando ? null : _testar,
          icon: _testando
              ? const SizedBox(
                  width: 16,
                  height: 16,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Icon(Icons.network_check),
          label: const Text('Testar /health'),
        ),
        if (_resultado != null) ...[
          const SizedBox(height: 8),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(
              color: _erro
                  ? theme.colorScheme.errorContainer
                  : theme.colorScheme.surfaceContainerHighest,
              borderRadius: BorderRadius.circular(8),
            ),
            child: Text(
              _resultado!,
              style: theme.textTheme.bodySmall?.copyWith(
                color: _erro ? theme.colorScheme.onErrorContainer : null,
              ),
            ),
          ),
        ],
      ],
    );
  }
}
