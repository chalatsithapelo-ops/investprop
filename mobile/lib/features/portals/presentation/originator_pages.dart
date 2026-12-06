import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../config/theme.dart';
import '../../../core/format.dart';
import '../../../widgets/async_value_widget.dart';
import '../data/portal_repository.dart';
import 'portal_widgets.dart';

const _stageLabels = {
  'APPROVAL_IN_PRINCIPLE': 'Approval in principle',
  'VALUATION': 'Property valuation',
  'GRANT_SIGNED': 'Bond grant signed',
  'LODGED': 'Lodged at Deeds Office',
  'REGISTERED': 'Bond registered',
  'PAID_OUT': 'Funds paid out',
};

void _refreshAll(WidgetRef ref) {
  ref.invalidate(originatorApplicationsProvider);
  ref.invalidate(originatorDashboardProvider);
  ref.invalidate(partnerLeadsProvider);
}

// ═════════════════════════════════════════════════════════════
//  Tab 1 — Application queue
// ═════════════════════════════════════════════════════════════
class OriginatorQueuePage extends ConsumerWidget {
  const OriginatorQueuePage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final apps = ref.watch(originatorApplicationsProvider);
    return PortalPage(
      title: 'Application queue',
      onRefresh: () async {
        _refreshAll(ref);
        await ref.read(originatorApplicationsProvider.future);
      },
      children: [
        AsyncValueView<Json>(
          value: apps,
          onRetry: () => ref.invalidate(originatorApplicationsProvider),
          loading: const Padding(
            padding: EdgeInsets.only(top: 80),
            child: Center(child: CircularProgressIndicator()),
          ),
          data: (data) {
            final rows = asJsonList(data['applications']);
            if (rows.isEmpty) {
              return const EmptyState(
                icon: Icons.inbox_outlined,
                title: 'No applications yet',
                subtitle: 'Applications routed to you appear here.',
              );
            }
            return Column(
              children: [for (final a in rows) _ApplicationCard(app: a)],
            );
          },
        ),
      ],
    );
  }
}

class _ApplicationCard extends ConsumerWidget {
  const _ApplicationCard({required this.app});
  final Json app;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final repo = ref.read(portalRepositoryProvider);
    final id = asInt(app['id']);
    final status = asString(app['status']);
    final closed = const ['ACCEPTED', 'WITHDRAWN', 'DECLINED'].contains(status);
    final offers = asJsonList(app['offers']);
    final docs = asJsonList(app['documents']);

    Future<void> run(Future<void> Function() action, String ok) async {
      try {
        await action();
        _refreshAll(ref);
        if (context.mounted) portalSnack(context, ok);
      } catch (e) {
        if (context.mounted) portalSnack(context, errorText(e), error: true);
      }
    }

    return PortalCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      asString(app['applicantName'], 'Applicant'),
                      style: const TextStyle(
                        fontWeight: FontWeight.w700,
                        fontSize: 15,
                      ),
                    ),
                    Text(
                      'Ref ${asString(app['referralReference'], '-')} · ${rand(app['requestedBondAmount'])}',
                      style: const TextStyle(
                        fontSize: 12,
                        color: AppColors.textSecondary,
                      ),
                    ),
                  ],
                ),
              ),
              Column(
                crossAxisAlignment: CrossAxisAlignment.end,
                children: [
                  Pill(titleCase(status), color: AppColors.navyLight),
                  if (app['bankStage'] != null) ...[
                    const SizedBox(height: 4),
                    Pill(
                      _stageLabels[asString(app['bankStage'])] ??
                          asString(app['bankStage']),
                      color: AppColors.gold,
                    ),
                  ],
                  if (app['slaBreached'] == true) ...[
                    const SizedBox(height: 4),
                    const Pill(
                      'Overdue to acknowledge',
                      color: AppColors.danger,
                    ),
                  ],
                ],
              ),
            ],
          ),
          const SizedBox(height: 8),
          KeyValueRow('Income / month', rand(app['grossMonthlyIncome'])),
          KeyValueRow('Deposit', rand(app['depositAmount'])),
          KeyValueRow('Property price', rand(app['propertyPrice'])),
          if (asString(app['applicantPhone']).isNotEmpty)
            KeyValueRow('Phone', asString(app['applicantPhone'])),
          if (docs.isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                'Documents: ${docs.map((d) => titleCase(asString(d['docType']))).join(', ')}',
                style: const TextStyle(
                  fontSize: 12,
                  color: AppColors.textSecondary,
                ),
              ),
            ),
          if (asString(app['docsRequestedNote']).isNotEmpty)
            Container(
              margin: const EdgeInsets.only(top: 8),
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(
                color: AppColors.warning.withValues(alpha: 0.1),
                borderRadius: BorderRadius.circular(8),
              ),
              child: Text(
                'Documents requested: ${asString(app['docsRequestedNote'])}',
                style: const TextStyle(fontSize: 12),
              ),
            ),
          for (final o in offers)
            Padding(
              padding: const EdgeInsets.only(top: 6),
              child: Text(
                '${asString(o['bankName'])} · ${rand(o['approvedAmount'])} @ ${asDouble(o['annualInterestRate'])}% (${titleCase(asString(o['status']))})',
                style: const TextStyle(fontSize: 12),
              ),
            ),
          if (!closed) ...[
            const SizedBox(height: 10),
            Wrap(
              spacing: 8,
              runSpacing: 4,
              children: [
                if (status == 'SUBMITTED')
                  FilledButton.tonal(
                    onPressed: () =>
                        run(() => repo.acknowledge(id), 'Acknowledged.'),
                    child: const Text('Acknowledge'),
                  ),
                FilledButton(
                  onPressed: () => _offerDialog(context, ref, id),
                  child: const Text('Add bank offer'),
                ),
                OutlinedButton(
                  onPressed: () => _docsDialog(context, ref, id),
                  child: const Text('Request docs'),
                ),
                OutlinedButton(
                  onPressed: () async {
                    final ok = await showDialog<bool>(
                      context: context,
                      builder: (ctx) => AlertDialog(
                        title: const Text('Decline application?'),
                        content: const Text(
                          'The applicant will be told the banks could not approve it.',
                        ),
                        actions: [
                          TextButton(
                            onPressed: () => Navigator.of(ctx).pop(false),
                            child: const Text('Cancel'),
                          ),
                          FilledButton(
                            onPressed: () => Navigator.of(ctx).pop(true),
                            child: const Text('Decline'),
                          ),
                        ],
                      ),
                    );
                    if (ok == true) {
                      await run(() => repo.decline(id), 'Marked as declined.');
                    }
                  },
                  child: const Text('Decline'),
                ),
              ],
            ),
          ],
          if (const ['OFFERS_IN', 'ACCEPTED'].contains(status))
            Align(
              alignment: Alignment.centerLeft,
              child: PopupMenuButton<String>(
                onSelected: (s) =>
                    run(() => repo.updateStage(id, s), 'Stage updated.'),
                itemBuilder: (_) => [
                  for (final e in _stageLabels.entries)
                    PopupMenuItem(value: e.key, child: Text(e.value)),
                ],
                child: const Padding(
                  padding: EdgeInsets.symmetric(vertical: 8),
                  child: Row(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      Icon(
                        Icons.timeline,
                        size: 18,
                        color: AppColors.navyLight,
                      ),
                      SizedBox(width: 6),
                      Text(
                        'Move to bank stage',
                        style: TextStyle(
                          color: AppColors.navyLight,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ],
                  ),
                ),
              ),
            ),
        ],
      ),
    );
  }

  Future<void> _docsDialog(BuildContext context, WidgetRef ref, int id) async {
    final c = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Request documents'),
        content: TextField(
          controller: c,
          maxLines: 3,
          decoration: const InputDecoration(
            hintText: 'e.g. Last 3 payslips and 3 months of bank statements',
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Send'),
          ),
        ],
      ),
    );
    final msg = c.text.trim();
    c.dispose();
    if (ok != true) return;
    if (msg.length < 5) {
      if (context.mounted) {
        portalSnack(context, 'Tell the applicant what you need.', error: true);
      }
      return;
    }
    try {
      await ref.read(portalRepositoryProvider).requestDocuments(id, msg);
      _refreshAll(ref);
      if (context.mounted)
        portalSnack(context, 'Request sent to the applicant.');
    } catch (e) {
      if (context.mounted) portalSnack(context, errorText(e), error: true);
    }
  }

  Future<void> _offerDialog(BuildContext context, WidgetRef ref, int id) async {
    final bank = TextEditingController();
    final amount = TextEditingController();
    final rate = TextEditingController(text: '11.75');
    final instalment = TextEditingController();
    final term = TextEditingController(text: '20');
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Bank offer'),
        content: SingleChildScrollView(
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              TextField(
                controller: bank,
                decoration: const InputDecoration(labelText: 'Bank'),
              ),
              TextField(
                controller: amount,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(
                  labelText: 'Approved amount (R)',
                ),
              ),
              TextField(
                controller: rate,
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                decoration: const InputDecoration(labelText: 'Interest rate %'),
              ),
              TextField(
                controller: instalment,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(
                  labelText: 'Instalment / month (R)',
                ),
              ),
              TextField(
                controller: term,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(labelText: 'Term (years)'),
              ),
            ],
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Send to applicant'),
          ),
        ],
      ),
    );
    final offer = <String, dynamic>{
      'bankName': bank.text.trim(),
      'approvedAmount': double.tryParse(amount.text.trim()) ?? 0,
      'annualInterestRate': double.tryParse(rate.text.trim()) ?? 0,
      'monthlyInstalment': double.tryParse(instalment.text.trim()) ?? 0,
      'loanTermYears': int.tryParse(term.text.trim()) ?? 20,
    };
    for (final c in [bank, amount, rate, instalment, term]) {
      c.dispose();
    }
    if (ok != true) return;
    if ((offer['bankName'] as String).isEmpty ||
        (offer['approvedAmount'] as num) <= 0) {
      if (context.mounted) {
        portalSnack(
          context,
          'Enter a bank and an approved amount.',
          error: true,
        );
      }
      return;
    }
    try {
      await ref.read(portalRepositoryProvider).submitOffer(id, offer);
      _refreshAll(ref);
      if (context.mounted)
        portalSnack(context, 'Offer sent - applicant notified.');
    } catch (e) {
      if (context.mounted) portalSnack(context, errorText(e), error: true);
    }
  }
}

// ═════════════════════════════════════════════════════════════
//  Tab 2 — Pipeline dashboard
// ═════════════════════════════════════════════════════════════
class OriginatorPipelinePage extends ConsumerWidget {
  const OriginatorPipelinePage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final dash = ref.watch(originatorDashboardProvider);
    return PortalPage(
      title: 'Pipeline & commission',
      onRefresh: () async {
        ref.invalidate(originatorDashboardProvider);
        await ref.read(originatorDashboardProvider.future);
      },
      children: [
        AsyncValueView<Json>(
          value: dash,
          onRetry: () => ref.invalidate(originatorDashboardProvider),
          data: (d) {
            final byStatus = Map<String, dynamic>.from(d['byStatus'] ?? {});
            final byStage = Map<String, dynamic>.from(d['byStage'] ?? {});
            final com = Map<String, dynamic>.from(d['commission'] ?? {});
            final avg = d['avgAcknowledgeHours'];
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                StatGrid(
                  stats: [
                    PortalStat(
                      label: 'Applications',
                      value: '${asInt(d['total'])}',
                    ),
                    PortalStat(
                      label: 'Pipeline value',
                      value: rand(d['pipelineValue']),
                    ),
                    PortalStat(
                      label: 'Conversion',
                      value: '${asInt(d['conversionRate'])}%',
                    ),
                    PortalStat(
                      label: 'Avg. acknowledge',
                      value: avg == null ? '-' : '${asDouble(avg)}h',
                    ),
                    PortalStat(
                      label: 'SLA breached (>24h)',
                      value: '${asInt(d['slaBreached'])}',
                      color: asInt(d['slaBreached']) > 0
                          ? AppColors.danger
                          : null,
                    ),
                    PortalStat(
                      label: 'Awaiting documents',
                      value: '${asInt(d['awaitingDocs'])}',
                    ),
                  ],
                ),
                const SectionTitle('By status'),
                PortalCard(
                  child: Column(
                    children: [
                      for (final e in byStatus.entries)
                        KeyValueRow(titleCase(e.key), '${e.value}'),
                      if (byStatus.isEmpty) const Text('No applications yet.'),
                    ],
                  ),
                ),
                const SectionTitle('Bank stages'),
                PortalCard(
                  child: Column(
                    children: [
                      for (final e in byStage.entries)
                        KeyValueRow(_stageLabels[e.key] ?? e.key, '${e.value}'),
                      if (byStage.isEmpty)
                        const Text('No applications at a bank stage.'),
                    ],
                  ),
                ),
                const SectionTitle('Commission'),
                PortalCard(
                  child: Column(
                    children: [
                      KeyValueRow(
                        'Converted leads',
                        '${asInt(com['convertedLeads'])}',
                      ),
                      KeyValueRow('Earned', rand(com['earned'])),
                      KeyValueRow('Settled', rand(com['settled'])),
                      KeyValueRow(
                        'Outstanding',
                        rand(com['outstanding']),
                        bold: true,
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
//  Tab 3 — Referral leads
// ═════════════════════════════════════════════════════════════
class PartnerLeadsPage extends ConsumerWidget {
  const PartnerLeadsPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final leads = ref.watch(partnerLeadsProvider);
    return PortalPage(
      title: 'Referral leads',
      onRefresh: () async {
        ref.invalidate(partnerLeadsProvider);
        await ref.read(partnerLeadsProvider.future);
      },
      children: [
        AsyncValueView<Json>(
          value: leads,
          onRetry: () => ref.invalidate(partnerLeadsProvider),
          data: (d) {
            final rows = asJsonList(d['leads']);
            if (rows.isEmpty) {
              return const EmptyState(
                icon: Icons.people_outline,
                title: 'No referral leads yet',
              );
            }
            return Column(
              children: [
                for (final l in rows)
                  PortalCard(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                asString(l['contactName'], '-'),
                                style: const TextStyle(
                                  fontWeight: FontWeight.w600,
                                ),
                              ),
                            ),
                            Pill(titleCase(asString(l['status']))),
                          ],
                        ),
                        Text(
                          '${asString(l['reference'], '-')} · ${l['estimatedValue'] != null ? rand(l['estimatedValue']) : '-'} · ${Fmt.date(asDate(l['createdAt']))}',
                          style: const TextStyle(
                            fontSize: 12,
                            color: AppColors.textSecondary,
                          ),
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
