import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../config/theme.dart';
import '../../../core/format.dart';
import '../../../widgets/async_value_widget.dart';
import '../data/portal_repository.dart';
import 'portal_widgets.dart';

const _steps = [
  'AUCTION_WON',
  'DEPOSIT_PAID',
  'SPV_ASSIGNED',
  'CESSION_EXECUTED',
  'CONVEYANCING_IN_PROGRESS',
  'REGISTERED_AT_DEEDS',
  'TRANSFER_COMPLETE',
];

Future<void> _refreshQueue(WidgetRef ref) async {
  ref.invalidate(conveyancingQueueProvider);
  await ref.read(conveyancingQueueProvider.future);
}

// ═════════════════════════════════════════════════════════════
//  Tab 1 — Matters
// ═════════════════════════════════════════════════════════════
class ConveyancerMattersPage extends ConsumerStatefulWidget {
  const ConveyancerMattersPage({super.key});

  @override
  ConsumerState<ConveyancerMattersPage> createState() =>
      _ConveyancerMattersPageState();
}

class _ConveyancerMattersPageState
    extends ConsumerState<ConveyancerMattersPage> {
  String _filter = 'ACTIVE';

  @override
  Widget build(BuildContext context) {
    final queue = ref.watch(conveyancingQueueProvider);
    return PortalPage(
      title: 'Transfer matters',
      onRefresh: () => _refreshQueue(ref),
      children: [
        AsyncValueView<Json>(
          value: queue,
          onRetry: () => ref.invalidate(conveyancingQueueProvider),
          loading: const Padding(
            padding: EdgeInsets.only(top: 80),
            child: Center(child: CircularProgressIndicator()),
          ),
          data: (data) {
            final summary = Map<String, dynamic>.from(data['summary'] ?? {});
            final all = asJsonList(data['rows']);
            final rows = all.where((r) {
              final done = asString(r['transferStatus']) == 'TRANSFER_COMPLETE';
              return switch (_filter) {
                'ACTIVE' => !done,
                'ALERTS' => asJsonList(r['alerts']).isNotEmpty,
                'DONE' => done,
                _ => true,
              };
            }).toList();
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                StatGrid(
                  stats: [
                    PortalStat(
                      label: 'In progress',
                      value: '${asInt(summary['inProgress'])}',
                    ),
                    PortalStat(
                      label: 'Need attention',
                      value: '${asInt(summary['withAlerts'])}',
                      color: asInt(summary['withAlerts']) > 0
                          ? AppColors.danger
                          : null,
                    ),
                    PortalStat(
                      label: 'Awaiting cession',
                      value: '${asInt(summary['awaitingCession'])}',
                    ),
                    PortalStat(
                      label: 'Trust funds held',
                      value: rand(summary['trustHeld']),
                    ),
                  ],
                ),
                const SizedBox(height: 12),
                Wrap(
                  spacing: 8,
                  children: [
                    for (final f in const [
                      ['ACTIVE', 'In progress'],
                      ['ALERTS', 'Needs attention'],
                      ['DONE', 'Completed'],
                      ['ALL', 'All'],
                    ])
                      ChoiceChip(
                        label: Text(f[1]),
                        selected: _filter == f[0],
                        onSelected: (_) => setState(() => _filter = f[0]),
                      ),
                  ],
                ),
                const SizedBox(height: 12),
                if (rows.isEmpty)
                  const EmptyState(
                    icon: Icons.gavel_outlined,
                    title: 'No matters here',
                    subtitle:
                        'Acquisitions appear once recorded by the deal team.',
                  ),
                for (final r in rows) _MatterCard(matter: r),
              ],
            );
          },
        ),
      ],
    );
  }
}

class _MatterCard extends StatelessWidget {
  const _MatterCard({required this.matter});
  final Json matter;

  @override
  Widget build(BuildContext context) {
    final alerts = asJsonList(matter['alerts']);
    final status = asString(matter['transferStatus']);
    final step = _steps.indexOf(status);
    return PortalCard(
      onTap: () => Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => MatterDetailPage(matter: matter),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  asString(matter['propertyTitle']),
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
              ),
              Pill(
                titleCase(status),
                color: status == 'TRANSFER_COMPLETE'
                    ? AppColors.success
                    : AppColors.navyLight,
              ),
            ],
          ),
          Text(
            '${asString(matter['location'])}'
            '${asString(matter['spvName']).isNotEmpty ? ' · ${asString(matter['spvName'])}' : ''}',
            style: const TextStyle(
              fontSize: 12,
              color: AppColors.textSecondary,
            ),
          ),
          const SizedBox(height: 8),
          LinearProgressIndicator(
            value: (step + 1) / _steps.length,
            minHeight: 6,
            borderRadius: BorderRadius.circular(6),
            backgroundColor: AppColors.border,
            color: AppColors.navyLight,
          ),
          const SizedBox(height: 8),
          Wrap(
            spacing: 12,
            children: [
              Text(
                'Checklist ${asInt(matter['checklistDone'])}/${asInt(matter['checklistTotal'])}',
                style: const TextStyle(fontSize: 12),
              ),
              Text(
                'Trust ${rand(matter['trustBalance'])}',
                style: const TextStyle(fontSize: 12),
              ),
              Text(
                'Price ${rand(matter['purchasePrice'])}',
                style: const TextStyle(fontSize: 12),
              ),
            ],
          ),
          if (alerts.isNotEmpty) ...[
            const SizedBox(height: 8),
            Wrap(
              spacing: 6,
              runSpacing: 6,
              children: [
                for (final a in alerts)
                  Pill(
                    asString(a['text']),
                    color: severityColor(asString(a['severity'])),
                  ),
              ],
            ),
          ],
        ],
      ),
    );
  }
}

// ═════════════════════════════════════════════════════════════
//  Matter file — checklist, trust account, status
// ═════════════════════════════════════════════════════════════
class MatterDetailPage extends ConsumerWidget {
  const MatterDetailPage({super.key, required this.matter});
  final Json matter;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final id = asInt(matter['id']);
    final detail = ref.watch(conveyancingMatterProvider(id));
    final queue = ref.watch(conveyancingQueueProvider);
    // Use the freshest copy of the matter after trust / status updates.
    final live = queue.valueOrNull == null
        ? matter
        : asJsonList(
            queue.valueOrNull!['rows'],
          ).firstWhere((r) => asInt(r['id']) == id, orElse: () => matter);
    final repo = ref.read(portalRepositoryProvider);

    Future<void> run(Future<void> Function() action) async {
      try {
        await action();
        ref.invalidate(conveyancingMatterProvider(id));
        ref.invalidate(conveyancingQueueProvider);
      } catch (e) {
        if (context.mounted) portalSnack(context, errorText(e), error: true);
      }
    }

    return Scaffold(
      appBar: AppBar(title: Text(asString(live['propertyTitle']))),
      body: ListView(
        padding: const EdgeInsets.fromLTRB(16, 12, 16, 32),
        children: [
          PortalCard(
            child: Column(
              children: [
                KeyValueRow('Purchase price', rand(live['purchasePrice'])),
                KeyValueRow('Transfer duty', rand(live['transferDuty'])),
                KeyValueRow(
                  'Conveyancing fees',
                  rand(live['conveyancingFees']),
                ),
                KeyValueRow(
                  'Deeds Office ref',
                  asString(live['deedsOfficeRef'], '-'),
                ),
                KeyValueRow(
                  'Expected transfer',
                  dateOf(live['expectedTransferDate']),
                ),
                KeyValueRow(
                  'Rates clearance valid to',
                  dateOf(live['ratesClearanceExpiry']),
                ),
              ],
            ),
          ),
          const SectionTitle('Status'),
          PortalCard(
            child: DropdownButton<String>(
              isExpanded: true,
              value: asString(live['transferStatus']),
              underline: const SizedBox.shrink(),
              items: [
                for (final s in _steps)
                  DropdownMenuItem(value: s, child: Text(titleCase(s))),
              ],
              onChanged: (s) {
                if (s == null) return;
                run(() => repo.setMatterStatus(id, s));
              },
            ),
          ),
          const SectionTitle('Trust account'),
          PortalCard(
            child: Column(
              children: [
                KeyValueRow('Received', rand(live['trustFundsReceived'])),
                KeyValueRow('Disbursed', rand(live['trustFundsDisbursed'])),
                KeyValueRow('Balance', rand(live['trustBalance']), bold: true),
                const SizedBox(height: 8),
                Row(
                  children: [
                    Expanded(
                      child: OutlinedButton(
                        onPressed: () =>
                            _trustDialog(context, ref, id, 'RECEIVED'),
                        child: const Text('Money in'),
                      ),
                    ),
                    const SizedBox(width: 8),
                    Expanded(
                      child: OutlinedButton(
                        onPressed: () =>
                            _trustDialog(context, ref, id, 'DISBURSED'),
                        child: const Text('Money out'),
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
          const SectionTitle('Transfer checklist'),
          AsyncValueView<Json>(
            value: detail,
            onRetry: () => ref.invalidate(conveyancingMatterProvider(id)),
            loading: const Padding(
              padding: EdgeInsets.all(24),
              child: Center(child: CircularProgressIndicator()),
            ),
            data: (d) {
              final items = asJsonList(d['checklist']);
              return Column(
                children: [
                  for (final c in items)
                    PortalCard(
                      child: Row(
                        children: [
                          Icon(
                            asString(c['status']) == 'DONE'
                                ? Icons.check_circle
                                : Icons.radio_button_unchecked,
                            color: asString(c['status']) == 'DONE'
                                ? AppColors.success
                                : AppColors.textSecondary,
                          ),
                          const SizedBox(width: 10),
                          Expanded(
                            child: Text(
                              '${asString(c['label'])}${c['required'] == true ? ' *' : ''}',
                              style: const TextStyle(fontSize: 13),
                            ),
                          ),
                          PopupMenuButton<String>(
                            tooltip: 'Set status',
                            icon: Text(
                              titleCase(asString(c['status'])),
                              style: const TextStyle(
                                fontSize: 12,
                                color: AppColors.navyLight,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            onSelected: (s) => run(
                              () => repo.setChecklistStatus(asInt(c['id']), s),
                            ),
                            itemBuilder: (_) => [
                              for (final s in const [
                                'PENDING',
                                'IN_PROGRESS',
                                'DONE',
                                'NOT_APPLICABLE',
                              ])
                                if (!(c['required'] == true &&
                                    s == 'NOT_APPLICABLE'))
                                  PopupMenuItem(
                                    value: s,
                                    child: Text(titleCase(s)),
                                  ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  const Padding(
                    padding: EdgeInsets.only(top: 4),
                    child: Text(
                      '* Required before the matter can be registered or completed.',
                      style: TextStyle(
                        fontSize: 11,
                        color: AppColors.textSecondary,
                      ),
                    ),
                  ),
                  const SectionTitle('Activity'),
                  for (final t in asJsonList(d['timeline']))
                    ListTile(
                      dense: true,
                      contentPadding: EdgeInsets.zero,
                      title: Text(titleCase(asString(t['action']))),
                      subtitle: Text(
                        '${asString(t['actor'])} · ${Fmt.dateTime(asDate(t['createdAt']))}',
                      ),
                    ),
                ],
              );
            },
          ),
        ],
      ),
    );
  }

  Future<void> _trustDialog(
    BuildContext context,
    WidgetRef ref,
    int id,
    String direction,
  ) async {
    final amount = TextEditingController();
    final reference = TextEditingController();
    final payee = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(
          direction == 'RECEIVED' ? 'Funds received' : 'Funds disbursed',
        ),
        content: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            TextField(
              controller: amount,
              keyboardType: const TextInputType.numberWithOptions(
                decimal: true,
              ),
              decoration: const InputDecoration(labelText: 'Amount (R)'),
            ),
            TextField(
              controller: reference,
              decoration: const InputDecoration(labelText: 'Bank reference'),
            ),
            if (direction == 'DISBURSED')
              TextField(
                controller: payee,
                decoration: const InputDecoration(labelText: 'Payee'),
              ),
          ],
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Record'),
          ),
        ],
      ),
    );
    final value = double.tryParse(amount.text.trim());
    final ref0 = reference.text.trim();
    final payee0 = payee.text.trim();
    amount.dispose();
    reference.dispose();
    payee.dispose();
    if (ok != true) return;
    if (value == null || value <= 0 || ref0.length < 2) {
      if (context.mounted) {
        portalSnack(context, 'Enter an amount and a reference.', error: true);
      }
      return;
    }
    try {
      await ref
          .read(portalRepositoryProvider)
          .recordTrust(
            acquisitionId: id,
            direction: direction,
            amount: value,
            reference: ref0,
            payee: payee0,
          );
      ref.invalidate(conveyancingQueueProvider);
      if (context.mounted) portalSnack(context, 'Trust movement recorded.');
    } catch (e) {
      if (context.mounted) portalSnack(context, errorText(e), error: true);
    }
  }
}

// ═════════════════════════════════════════════════════════════
//  Tab 2 — Trust accounts overview
// ═════════════════════════════════════════════════════════════
class ConveyancerTrustPage extends ConsumerWidget {
  const ConveyancerTrustPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final queue = ref.watch(conveyancingQueueProvider);
    return PortalPage(
      title: 'Trust accounts',
      onRefresh: () => _refreshQueue(ref),
      children: [
        AsyncValueView<Json>(
          value: queue,
          onRetry: () => ref.invalidate(conveyancingQueueProvider),
          data: (data) {
            final rows = asJsonList(data['rows'])
                .where(
                  (r) =>
                      asDouble(r['trustFundsReceived']) > 0 ||
                      asDouble(r['trustFundsDisbursed']) > 0,
                )
                .toList();
            final held = rows.fold<double>(
              0,
              (s, r) => s + asDouble(r['trustBalance']),
            );
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                StatGrid(
                  stats: [
                    PortalStat(label: 'Total held in trust', value: rand(held)),
                    PortalStat(
                      label: 'Matters with funds',
                      value: '${rows.length}',
                    ),
                  ],
                ),
                const SectionTitle('By matter'),
                if (rows.isEmpty)
                  const EmptyState(
                    icon: Icons.account_balance_outlined,
                    title: 'No trust activity yet',
                    subtitle:
                        'Record funds received on a matter to see it here.',
                  ),
                for (final r in rows)
                  PortalCard(
                    onTap: () => Navigator.of(context).push(
                      MaterialPageRoute<void>(
                        builder: (_) => MatterDetailPage(matter: r),
                      ),
                    ),
                    child: Column(
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                asString(r['propertyTitle']),
                                style: const TextStyle(
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                            Text(
                              rand(r['trustBalance']),
                              style: TextStyle(
                                fontWeight: FontWeight.w700,
                                color: asDouble(r['trustBalance']) < 0
                                    ? AppColors.danger
                                    : AppColors.textPrimary,
                              ),
                            ),
                          ],
                        ),
                        KeyValueRow('Received', rand(r['trustFundsReceived'])),
                        KeyValueRow(
                          'Disbursed',
                          rand(r['trustFundsDisbursed']),
                        ),
                      ],
                    ),
                  ),
              ],
            );
          },
        ),
      ],
    );
  }
}

// ═════════════════════════════════════════════════════════════
//  Tab 3 — Deadlines and alerts
// ═════════════════════════════════════════════════════════════
class ConveyancerDeadlinesPage extends ConsumerWidget {
  const ConveyancerDeadlinesPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final queue = ref.watch(conveyancingQueueProvider);
    return PortalPage(
      title: 'Deadlines & alerts',
      onRefresh: () => _refreshQueue(ref),
      children: [
        AsyncValueView<Json>(
          value: queue,
          onRetry: () => ref.invalidate(conveyancingQueueProvider),
          data: (data) {
            final open =
                asJsonList(data['rows'])
                    .where(
                      (r) =>
                          asString(r['transferStatus']) != 'TRANSFER_COMPLETE',
                    )
                    .toList()
                  ..sort((a, b) {
                    final da = asDate(a['expectedTransferDate']);
                    final db = asDate(b['expectedTransferDate']);
                    if (da == null && db == null) return 0;
                    if (da == null) return 1;
                    if (db == null) return -1;
                    return da.compareTo(db);
                  });
            if (open.isEmpty) {
              return const EmptyState(
                icon: Icons.event_available,
                title: 'Nothing outstanding',
                subtitle: 'All matters are complete.',
              );
            }
            return Column(
              children: [
                for (final r in open)
                  PortalCard(
                    onTap: () => Navigator.of(context).push(
                      MaterialPageRoute<void>(
                        builder: (_) => MatterDetailPage(matter: r),
                      ),
                    ),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Text(
                          asString(r['propertyTitle']),
                          style: const TextStyle(fontWeight: FontWeight.w600),
                        ),
                        const SizedBox(height: 4),
                        KeyValueRow(
                          'Expected transfer',
                          dateOf(r['expectedTransferDate']),
                        ),
                        KeyValueRow('Lodged', dateOf(r['lodgementDate'])),
                        KeyValueRow(
                          'Rates clearance valid to',
                          dateOf(r['ratesClearanceExpiry']),
                        ),
                        const SizedBox(height: 4),
                        Wrap(
                          spacing: 6,
                          runSpacing: 6,
                          children: [
                            for (final a in asJsonList(r['alerts']))
                              Pill(
                                asString(a['text']),
                                color: severityColor(asString(a['severity'])),
                              ),
                          ],
                        ),
                      ],
                    ),
                  ),
              ],
            );
          },
        ),
      ],
    );
  }
}
