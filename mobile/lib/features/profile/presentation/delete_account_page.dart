import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../config/theme.dart';
import '../../../core/providers.dart';
import '../../auth/application/auth_controller.dart';

final _deletionStatusProvider = FutureProvider.autoDispose<Map<String, dynamic>>((
  ref,
) async {
  final raw = await ref
      .watch(trpcClientProvider)
      .query('getAccountDeletionStatus');
  return Map<String, dynamic>.from(raw as Map);
});

/// In-app account deletion, required by Google Play and the App Store.
class DeleteAccountPage extends ConsumerStatefulWidget {
  const DeleteAccountPage({super.key});

  @override
  ConsumerState<DeleteAccountPage> createState() => _DeleteAccountPageState();
}

class _DeleteAccountPageState extends ConsumerState<DeleteAccountPage> {
  final _password = TextEditingController();
  final _confirm = TextEditingController();
  bool _busy = false;

  @override
  void dispose() {
    _password.dispose();
    _confirm.dispose();
    super.dispose();
  }

  Future<void> _delete() async {
    setState(() => _busy = true);
    try {
      await ref
          .read(trpcClientProvider)
          .mutation(
            'deleteMyAccount',
            input: {'password': _password.text, 'confirmation': 'DELETE'},
          );
      if (!mounted) return;
      await ref.read(authControllerProvider.notifier).logout();
    } catch (e) {
      if (!mounted) return;
      final msg = e.toString().replaceFirst(RegExp(r'^(Exception|ApiException): ?'), '');
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(msg), backgroundColor: AppColors.danger),
      );
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    final status = ref.watch(_deletionStatusProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Delete account')),
      body: ListView(
        padding: const EdgeInsets.all(20),
        children: [
          const Text(
            'Deleting your account signs you out for good and removes your notifications, AI conversations, saved alerts and preferences.',
          ),
          const SizedBox(height: 12),
          const Text(
            'By law we must keep your identity and verification records, your transaction records and your name on the securities register for at least five years. They are locked and used only to meet legal duties.',
            style: TextStyle(color: AppColors.textSecondary),
          ),
          const SizedBox(height: 20),
          status.when(
            loading: () => const Center(child: CircularProgressIndicator()),
            error: (e, _) => Text('Could not check your account: $e'),
            data: (s) {
              final blockers = (s['blockers'] as List? ?? const [])
                  .map((e) => '$e')
                  .toList();
              if (s['canDelete'] != true) {
                return Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Your account cannot be deleted yet:',
                      style: TextStyle(
                        fontWeight: FontWeight.w700,
                        color: AppColors.danger,
                      ),
                    ),
                    const SizedBox(height: 8),
                    for (final b in blockers)
                      Padding(
                        padding: const EdgeInsets.only(bottom: 6),
                        child: Text('\u2022 $b'),
                      ),
                  ],
                );
              }
              return Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  const Text(
                    'This cannot be undone.',
                    style: TextStyle(fontWeight: FontWeight.w700),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _password,
                    obscureText: true,
                    decoration: const InputDecoration(
                      labelText: 'Your password',
                      border: OutlineInputBorder(),
                    ),
                    onChanged: (_) => setState(() {}),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _confirm,
                    decoration: const InputDecoration(
                      labelText: 'Type DELETE to confirm',
                      border: OutlineInputBorder(),
                    ),
                    onChanged: (_) => setState(() {}),
                  ),
                  const SizedBox(height: 16),
                  FilledButton(
                    style: FilledButton.styleFrom(
                      backgroundColor: AppColors.danger,
                    ),
                    onPressed:
                        _busy || _password.text.isEmpty || _confirm.text != 'DELETE'
                        ? null
                        : _delete,
                    child: _busy
                        ? const SizedBox(
                            height: 20,
                            width: 20,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Text('Delete my account'),
                  ),
                ],
              );
            },
          ),
        ],
      ),
    );
  }
}
