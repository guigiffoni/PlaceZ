/// Formata uma distância em metros para exibição compacta.
String formatarDistancia(double? metros) {
  if (metros == null) return 'Distância não informada';
  if (metros < 1000) return '${metros.round()} m';
  final km = metros / 1000;
  return '${km.toStringAsFixed(km >= 10 ? 0 : 1).replaceAll('.', ',')} km';
}
