import 'package:flutter/material.dart';
import 'package:url_launcher/url_launcher.dart';

import '../config/env.dart';

Future<void> openLegalPage(BuildContext context, String path) async {
  final ok = await launchUrl(
    Uri.parse('${Env.apiBaseUrl}$path'),
    mode: LaunchMode.externalApplication,
  );
  if (!ok && context.mounted) {
    ScaffoldMessenger.of(
      context,
    ).showSnackBar(const SnackBar(content: Text('Could not open the page.')));
  }
}

/// "Terms of Use  ·  Privacy Policy" links shown where an account is created or used.
class LegalLinksRow extends StatelessWidget {
  const LegalLinksRow({super.key, this.color = Colors.white70});

  final Color color;

  @override
  Widget build(BuildContext context) {
    final style = TextStyle(
      color: color,
      fontSize: 12,
      decoration: TextDecoration.underline,
      decorationColor: color,
    );
    return Row(
      mainAxisAlignment: MainAxisAlignment.center,
      children: [
        InkWell(
          onTap: () => openLegalPage(context, '/legal/terms'),
          child: Padding(
            padding: const EdgeInsets.all(8),
            child: Text('Terms of Use', style: style),
          ),
        ),
        Text('·', style: TextStyle(color: color)),
        InkWell(
          onTap: () => openLegalPage(context, '/legal/privacy'),
          child: Padding(
            padding: const EdgeInsets.all(8),
            child: Text('Privacy Policy', style: style),
          ),
        ),
      ],
    );
  }
}
