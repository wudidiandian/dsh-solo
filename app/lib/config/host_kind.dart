enum HostKind {
  deepseek('deepseek-harness', 'DeepSeek Harness'),
  codex('codex', 'Codex'),
  antigravity('antigravity', 'Antigravity');

  const HostKind(this.id, this.label);
  final String id;
  final String label;

  static HostKind? parse(Object? id) =>
      values.where((kind) => kind.id == id).firstOrNull;

  static HostKind? fromSnapshot(Map<String, dynamic> payload) {
    if (payload.containsKey('hostKind')) return parse(payload['hostKind']);
    // Earlier Harness plugins sent this capability pair. Neither CLI does.
    final caps = payload['capabilities'];
    if (caps is Map &&
        caps['fileUpload'] == true &&
        const {'all', 'own-only'}.contains(caps['session.delete'])) {
      return deepseek;
    }
    return null;
  }
}
