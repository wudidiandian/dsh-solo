import 'package:flutter/material.dart';

import '../config/host_kind.dart';

class HostIcon extends StatelessWidget {
  const HostIcon(this.kind, {super.key, this.size = 24});

  final HostKind? kind;
  final double size;

  @override
  Widget build(BuildContext context) {
    final host = kind;
    if (host == null) return Icon(Icons.computer, size: size);
    return Tooltip(
      message: host.label,
      child: Container(
        width: size,
        height: size,
        clipBehavior: Clip.antiAlias,
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(size * .24),
        ),
        // Codex already includes a white margin. Match its visible glyph size.
        padding: EdgeInsets.all(host == HostKind.codex ? 0 : size * .11),
        child: Image.asset(
          'assets/hosts/${host.name}.png',
          semanticLabel: host.label,
          filterQuality: FilterQuality.medium,
          errorBuilder: (_, _, _) => Icon(Icons.computer, size: size * .75),
        ),
      ),
    );
  }
}
