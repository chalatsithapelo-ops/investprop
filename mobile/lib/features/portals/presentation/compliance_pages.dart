import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../config/theme.dart';
import '../../../core/format.dart';
import '../../../widgets/async_value_widget.dart';
import '../data/portal_repository.dart';
import 'portal_widgets.dart';
import 'trace_pages.dart';

String _isoDay(DateTime d) => d.toIso8601String().substring(0, 10);

// ═════════════════════════════════════════════════════════════
//  Tab 1 — Live audit (FSCA / FICA / POPIA findings)
// ═════════════════════════════════════════════════════════════
class ComplianceAuditPage extends ConsumerWidget {
  const ComplianceAuditPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final audit = ref.watch(complianceAuditProvider);
    return PortalPage(
      title: 'Compliance audit',
      onRefresh: () async {
        ref.invalidate(complianceAuditProvider);
        await ref.read(complianceAuditProvider.future);
      },
      children: [
        AsyncValueView<Json>(
          value: audit,
          onRetry: () => ref.invalidate(complianceAuditProvider),
          loading: const Padding(
            padding: EdgeInsets.only(top: 80),
            child: Center(child: CircularProgressIndicator()),
          ),
          data: (data) {
            final counts = Map<String, dynamic>.from(data['counts'] ?? {});
            final metrics = Map<String, dynamic>.from(data['metrics'] ?? {});
            final findings = asJsonList(data['findings']);
            final score = asInt(data['overallScore']);
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                StatGrid(
                  stats: [
                    PortalStat(
                      label: 'Compliance score',
                      value: '$score%',
                      color: score >= 80
                          ? AppColors.success
                          : score >= 50
                          ? AppColors.warning
                          : AppColors.danger,
                    ),
                    PortalStat(
                      label: 'Blockers',
                      value: '${asInt(counts['blockers'])}',
                      color: AppColors.danger,
                    ),
                    PortalStat(
                      label: 'Material',
                      value: '${asInt(counts['material'])}',
                      color: AppColors.warning,
                    ),
                    PortalStat(
                      label: 'Passed',
                      value:
                          '${asInt(counts['passed'])}/${asInt(counts['total'])}',
                      color: AppColors.success,
                    ),
                    PortalStat(
                      label: 'FICA verified',
                      value: '${asInt(metrics['kycCompliancePct'])}%',
                    ),
                    PortalStat(
                      label: 'Tax withheld',
                      value: rand(metrics['totalTaxWithheld']),
                    ),
                  ],
                ),
                const SectionTitle('Findings'),
                for (final f in findings) _FindingCard(finding: f),
              ],
            );
          },
        ),
      ],
    );
  }
}

class _FindingCard extends ConsumerWidget {
  const _FindingCard({required this.finding});
  final Json finding;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final status = asString(finding['status']);
    final sev = asString(finding['severity']);
    final pass = status == 'PASS';
    return PortalCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(
                pass ? Icons.check_circle : Icons.warning_amber_rounded,
                size: 20,
                color: pass ? AppColors.success : severityColor(sev),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  '${asString(finding['ref'])}. ${asString(finding['requirement'])}',
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
              ),
              Pill(titleCase(sev), color: severityColor(sev)),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            asString(finding['note']),
            style: const TextStyle(
              color: AppColors.textSecondary,
              fontSize: 13,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            '${asString(finding['area'])} · ${asString(finding['regulation'])}',
            style: const TextStyle(
              color: AppColors.textSecondary,
              fontSize: 11,
            ),
          ),
          if (!pass)
            Align(
              alignment: Alignment.centerRight,
              child: TextButton.icon(
                icon: const Icon(Icons.add_task, size: 16),
                label: const Text('Raise corrective action'),
                onPressed: () async {
                  try {
                    await ref
                        .read(portalRepositoryProvider)
                        .raiseAction(
                          title: asString(finding['requirement']),
                          area: asString(finding['area']),
                          severity: sev == 'PASS' ? 'RECOMMENDED' : sev,
                          sourceRef: asString(finding['ref']),
                          note: asString(finding['note']),
                        );
                    ref.invalidate(complianceActionsProvider);
                    if (context.mounted) {
                      portalSnack(
                        context,
                        'Action raised. See the Registers tab.',
                      );
                    }
                  } catch (e) {
                    if (context.mounted) {
                      portalSnack(context, errorText(e), error: true);
                    }
                  }
                },
              ),
            ),
        ],
      ),
    );
  }
}

// ═════════════════════════════════════════════════════════════
//  Tab 2 — Financial oversight (money in / out / between)
// ═════════════════════════════════════════════════════════════
class ComplianceFinancePage extends ConsumerStatefulWidget {
  const ComplianceFinancePage({super.key});

  @override
  ConsumerState<ComplianceFinancePage> createState() =>
      _ComplianceFinancePageState();
}

class _ComplianceFinancePageState extends ConsumerState<ComplianceFinancePage> {
  int _days = 90;
  bool _showFeed = false;
  final Set<String> _kinds = {};
  double? _minAmount;
  Future<Json>? _overview;
  Future<Json>? _feed;

  String get _from => _isoDay(DateTime.now().subtract(Duration(days: _days)));
  String get _to => _isoDay(DateTime.now());

  @override
  void initState() {
    super.initState();
    _load();
  }

  void _load() {
    final repo = ref.read(portalRepositoryProvider);
    setState(() {
      _overview = repo.financeOverview(from: _from, to: _to);
      _feed = repo.transactionFeed(
        from: _from,
        to: _to,
        kinds: _kinds.toList(),
        minAmount: _minAmount,
      );
    });
  }

  Future<void> _signOff() async {
    final result = await showModalBottomSheet<Map<String, String>>(
      context: context,
      isScrollControlled: true,
      builder: (_) => const _SignOffSheet(),
    );
    if (result == null) return;
    try {
      final res = await ref
          .read(portalRepositoryProvider)
          .signOff(
            from: _from,
            to: _to,
            opinion: result['opinion']!,
            notes: result['notes']!,
          );
      ref.invalidate(complianceReportsProvider);
      if (mounted) {
        portalSnack(
          context,
          'Opinion issued (control score ${asInt(res['controlScore'])}%).',
        );
      }
    } catch (e) {
      if (mounted) portalSnack(context, errorText(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    return PortalPage(
      title: 'Financial oversight',
      onRefresh: () async => _load(),
      actions: [
        IconButton(
          tooltip: 'Follow the money',
          icon: const Icon(Icons.manage_search),
          onPressed: () => Navigator.of(context).push(
            MaterialPageRoute<void>(builder: (_) => const MoneyTracePage()),
          ),
        ),
        IconButton(
          tooltip: 'Sign off period',
          icon: const Icon(Icons.draw_outlined),
          onPressed: _signOff,
        ),
      ],
      children: [
        Row(
          children: [
            for (final d in const [30, 90, 365])
              Padding(
                padding: const EdgeInsets.only(right: 8),
                child: ChoiceChip(
                  label: Text(d == 365 ? '12 months' : '$d days'),
                  selected: _days == d,
                  onSelected: (_) {
                    _days = d;
                    _load();
                  },
                ),
              ),
          ],
        ),
        const SizedBox(height: 8),
        SegmentedButton<bool>(
          segments: const [
            ButtonSegment(value: false, label: Text('Controls')),
            ButtonSegment(value: true, label: Text('Transactions')),
          ],
          selected: {_showFeed},
          onSelectionChanged: (s) => setState(() => _showFeed = s.first),
        ),
        const SizedBox(height: 8),
        if (!_showFeed) _overviewView() else _feedView(),
      ],
    );
  }

  Widget _overviewView() {
    return FutureBuilder<Json>(
      future: _overview,
      builder: (context, snap) {
        if (snap.connectionState != ConnectionState.done) {
          return const Padding(
            padding: EdgeInsets.only(top: 60),
            child: Center(child: CircularProgressIndicator()),
          );
        }
        if (snap.hasError) {
          return ErrorRetry(message: errorText(snap.error!), onRetry: _load);
        }
        final d = snap.data!;
        final totals = Map<String, dynamic>.from(d['totals'] ?? {});
        final inB = Map<String, dynamic>.from(d['inBetween'] ?? {});
        final moneyIn = Map<String, dynamic>.from(d['moneyIn'] ?? {});
        final moneyOut = Map<String, dynamic>.from(d['moneyOut'] ?? {});
        final counts = Map<String, dynamic>.from(d['counts'] ?? {});
        final exceptions = asJsonList(d['exceptions']);
        final score = asInt(d['controlScore']);
        Map<String, dynamic> m(dynamic v) => Map<String, dynamic>.from(v ?? {});
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            StatGrid(
              stats: [
                PortalStat(
                  label: 'Control score',
                  value: '$score%',
                  color: score >= 80
                      ? AppColors.success
                      : score >= 50
                      ? AppColors.warning
                      : AppColors.danger,
                ),
                PortalStat(
                  label: 'Client wallets held',
                  value: rand(m(inB['walletLiability'])['amount']),
                ),
                PortalStat(label: 'Money in', value: rand(totals['in'])),
                PortalStat(label: 'Money out', value: rand(totals['out'])),
              ],
            ),
            const SectionTitle('Money in'),
            PortalCard(
              child: Column(
                children: [
                  KeyValueRow(
                    'Investor contributions',
                    rand(m(moneyIn['investorContributions'])['amount']),
                  ),
                  KeyValueRow(
                    'Wallet deposits',
                    rand(m(moneyIn['walletDeposits'])['amount']),
                  ),
                  KeyValueRow(
                    'Subscriptions',
                    rand(m(moneyIn['subscriptions'])['amount']),
                  ),
                ],
              ),
            ),
            const SectionTitle('Money out'),
            PortalCard(
              child: Column(
                children: [
                  KeyValueRow(
                    'Distributions paid (net)',
                    rand(m(moneyOut['distributionPayouts'])['net']),
                  ),
                  KeyValueRow(
                    'Tax withheld',
                    rand(m(moneyOut['distributionPayouts'])['taxWithheld']),
                  ),
                  KeyValueRow(
                    'Withdrawals paid (net)',
                    rand(m(moneyOut['withdrawals'])['net']),
                  ),
                  KeyValueRow(
                    'Refunds',
                    rand(m(moneyOut['refunds'])['amount']),
                  ),
                ],
              ),
            ),
            const SectionTitle('In between (held now)'),
            PortalCard(
              child: Column(
                children: [
                  KeyValueRow(
                    'Investor wallets',
                    rand(m(inB['walletLiability'])['amount']),
                  ),
                  KeyValueRow(
                    'Withdrawals in flight',
                    rand(m(inB['withdrawalsInFlight'])['amount']),
                  ),
                  KeyValueRow(
                    'Trades in escrow',
                    rand(m(inB['settlementsInEscrow'])['amount']),
                  ),
                  KeyValueRow(
                    'Approved, awaiting payment',
                    rand(m(inB['contributionsAwaitingPayment'])['amount']),
                  ),
                  KeyValueRow(
                    'Payouts owed to investors',
                    rand(m(inB['payoutsPending'])['amount']),
                  ),
                  KeyValueRow(
                    'Conveyancer trust balance',
                    rand(m(inB['conveyancerTrustBalance'])['balance']),
                  ),
                  KeyValueRow(
                    'Partner commission receivable',
                    rand(m(inB['commissionsReceivable'])['amount']),
                  ),
                ],
              ),
            ),
            SectionTitle(
              'Control exceptions',
              trailing: Text(
                '${asInt(counts['blockers'])} blocker · ${asInt(counts['material'])} material',
                style: const TextStyle(
                  fontSize: 12,
                  color: AppColors.textSecondary,
                ),
              ),
            ),
            if (exceptions.isEmpty)
              const PortalCard(
                child: Row(
                  children: [
                    Icon(Icons.check_circle, color: AppColors.success),
                    SizedBox(width: 10),
                    Expanded(child: Text('All financial controls passed.')),
                  ],
                ),
              ),
            for (final e in exceptions) _ExceptionCard(exception: e),
          ],
        );
      },
    );
  }

  Widget _feedView() {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Wrap(
          spacing: 6,
          runSpacing: 6,
          children: [
            for (final k in const [
              'CONTRIBUTION',
              'DEPOSIT',
              'WITHDRAWAL',
              'PAYOUT',
              'TRADE',
              'REFUND',
            ])
              FilterChip(
                label: Text(titleCase(k)),
                selected: _kinds.contains(k),
                onSelected: (on) {
                  on ? _kinds.add(k) : _kinds.remove(k);
                  _load();
                },
              ),
            FilterChip(
              label: const Text('Large only'),
              selected: _minAmount != null,
              onSelected: (on) {
                _minAmount = on ? 50000 : null;
                _load();
              },
            ),
          ],
        ),
        FutureBuilder<Json>(
          future: _feed,
          builder: (context, snap) {
            if (snap.connectionState != ConnectionState.done) {
              return const Padding(
                padding: EdgeInsets.only(top: 60),
                child: Center(child: CircularProgressIndicator()),
              );
            }
            if (snap.hasError) {
              return ErrorRetry(
                message: errorText(snap.error!),
                onRetry: _load,
              );
            }
            final rows = asJsonList(snap.data!['rows']);
            final totals = Map<String, dynamic>.from(
              snap.data!['totals'] ?? {},
            );
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                SectionTitle(
                  '${rows.length} movements',
                  trailing: Text(
                    'In ${rand(totals['in'])} · Out ${rand(totals['out'])}',
                    style: const TextStyle(
                      fontSize: 12,
                      color: AppColors.textSecondary,
                    ),
                  ),
                ),
                if (rows.isEmpty)
                  const EmptyState(
                    icon: Icons.receipt_long_outlined,
                    title: 'No movements',
                    subtitle: 'Nothing matches the selected filters.',
                  ),
                for (final r in rows) _TxnTile(row: r),
              ],
            );
          },
        ),
      ],
    );
  }
}

class _ExceptionCard extends ConsumerWidget {
  const _ExceptionCard({required this.exception});
  final Json exception;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final sev = asString(exception['severity']);
    final samples = asJsonList(exception['samples']);
    return PortalCard(
      onTap: samples.isEmpty
          ? null
          : () => showModalBottomSheet<void>(
              context: context,
              isScrollControlled: true,
              builder: (_) => _SamplesSheet(exception: exception),
            ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Icon(
                Icons.warning_amber_rounded,
                color: severityColor(sev),
                size: 20,
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  asString(exception['title']),
                  style: const TextStyle(fontWeight: FontWeight.w600),
                ),
              ),
              Pill(titleCase(sev), color: severityColor(sev)),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            asString(exception['detail']),
            style: const TextStyle(
              color: AppColors.textSecondary,
              fontSize: 13,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            '${asInt(exception['count'])} item(s) · ${rand(exception['amount'])} · ${asString(exception['regulation'])}',
            style: const TextStyle(
              color: AppColors.textSecondary,
              fontSize: 11,
            ),
          ),
        ],
      ),
    );
  }
}

class _SamplesSheet extends ConsumerWidget {
  const _SamplesSheet({required this.exception});
  final Json exception;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final samples = asJsonList(exception['samples']);
    return SafeArea(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              asString(exception['title']),
              style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 16),
            ),
            const SizedBox(height: 8),
            Flexible(
              child: ListView(
                shrinkWrap: true,
                children: [
                  for (final s in samples)
                    Container(
                      margin: const EdgeInsets.only(bottom: 8),
                      padding: const EdgeInsets.all(10),
                      decoration: BoxDecoration(
                        color: AppColors.background,
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: Column(
                        children: [
                          for (final e in s.entries)
                            KeyValueRow(titleCase(e.key), '${e.value ?? '-'}'),
                        ],
                      ),
                    ),
                ],
              ),
            ),
            SizedBox(
              width: double.infinity,
              child: FilledButton.icon(
                icon: const Icon(Icons.add_task),
                label: const Text('Raise corrective action'),
                onPressed: () async {
                  try {
                    await ref
                        .read(portalRepositoryProvider)
                        .raiseAction(
                          title: asString(exception['title']),
                          area: asString(exception['area']),
                          severity: asString(exception['severity']),
                          sourceRef: asString(exception['code']).length > 20
                              ? asString(exception['code']).substring(0, 20)
                              : asString(exception['code']),
                          note:
                              '${asInt(exception['count'])} item(s), ${rand(exception['amount'])}. ${asString(exception['detail'])}',
                        );
                    ref.invalidate(complianceActionsProvider);
                    if (context.mounted) {
                      Navigator.of(context).pop();
                      portalSnack(context, 'Corrective action raised.');
                    }
                  } catch (e) {
                    if (context.mounted) {
                      portalSnack(context, errorText(e), error: true);
                    }
                  }
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _TxnTile extends StatelessWidget {
  const _TxnTile({required this.row});
  final Json row;

  @override
  Widget build(BuildContext context) {
    final dir = asString(row['direction']);
    final color = dir == 'IN'
        ? AppColors.success
        : dir == 'OUT'
        ? AppColors.danger
        : AppColors.textSecondary;
    final party = row['party'] is Map
        ? Map<String, dynamic>.from(row['party'])
        : null;
    final flagged = row['flagged'] == true;
    return PortalCard(
      onTap: () => Navigator.of(context).push(
        MaterialPageRoute<void>(
          builder: (_) => MoneyTracePage(initialQuery: asString(row['key'])),
        ),
      ),
      child: Row(
        children: [
          Icon(
            dir == 'IN'
                ? Icons.south_west
                : dir == 'OUT'
                ? Icons.north_east
                : Icons.swap_horiz,
            color: color,
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '${titleCase(asString(row['kind']))} · ${party?['name'] ?? '-'}',
                  style: const TextStyle(fontWeight: FontWeight.w600),
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                ),
                Text(
                  '${dateOf(row['date'])} · ${asString(row['status'])}'
                  '${party != null && party['ficaVerified'] != true ? ' · not FICA verified' : ''}',
                  style: const TextStyle(
                    fontSize: 12,
                    color: AppColors.textSecondary,
                  ),
                ),
                if (asString(row['reference']).isNotEmpty)
                  Text(
                    asString(row['reference']),
                    style: const TextStyle(
                      fontSize: 11,
                      color: AppColors.textSecondary,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
              ],
            ),
          ),
          Column(
            crossAxisAlignment: CrossAxisAlignment.end,
            children: [
              Text(
                '${dir == 'OUT' ? '-' : ''}${Fmt.money(asDouble(row['amount']), detailed: true)}',
                style: TextStyle(fontWeight: FontWeight.w700, color: color),
              ),
              if (flagged)
                const Icon(Icons.flag, size: 14, color: AppColors.warning),
            ],
          ),
        ],
      ),
    );
  }
}

class _SignOffSheet extends StatefulWidget {
  const _SignOffSheet();

  @override
  State<_SignOffSheet> createState() => _SignOffSheetState();
}

class _SignOffSheetState extends State<_SignOffSheet> {
  String _opinion = 'QUALIFIED';
  final _notes = TextEditingController();

  @override
  void dispose() {
    _notes.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return SafeArea(
      child: Padding(
        padding: EdgeInsets.fromLTRB(
          16,
          16,
          16,
          16 + MediaQuery.of(context).viewInsets.bottom,
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const Text(
              'Sign off this period',
              style: TextStyle(fontWeight: FontWeight.w700, fontSize: 18),
            ),
            const SizedBox(height: 4),
            const Text(
              'An unqualified opinion is blocked while any blocker exception is open.',
              style: TextStyle(color: AppColors.textSecondary, fontSize: 13),
            ),
            const SizedBox(height: 12),
            Wrap(
              spacing: 8,
              children: [
                for (final o in const [
                  'UNQUALIFIED',
                  'QUALIFIED',
                  'ADVERSE',
                  'DISCLAIMER',
                ])
                  ChoiceChip(
                    label: Text(titleCase(o)),
                    selected: _opinion == o,
                    onSelected: (_) => setState(() => _opinion = o),
                  ),
              ],
            ),
            const SizedBox(height: 12),
            TextField(
              controller: _notes,
              maxLines: 4,
              decoration: const InputDecoration(
                labelText: 'Basis for the opinion',
                border: OutlineInputBorder(),
              ),
            ),
            const SizedBox(height: 12),
            SizedBox(
              width: double.infinity,
              child: FilledButton(
                onPressed: () {
                  if (_notes.text.trim().length < 10) {
                    portalSnack(
                      context,
                      'Add at least a short basis for the opinion.',
                      error: true,
                    );
                    return;
                  }
                  Navigator.of(
                    context,
                  ).pop({'opinion': _opinion, 'notes': _notes.text.trim()});
                },
                child: const Text('Issue opinion'),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

// ═════════════════════════════════════════════════════════════
//  Tab 3 — Registers (actions, calendar, cases, reports)
// ═════════════════════════════════════════════════════════════
class ComplianceRegistersPage extends ConsumerStatefulWidget {
  const ComplianceRegistersPage({super.key});

  @override
  ConsumerState<ComplianceRegistersPage> createState() =>
      _ComplianceRegistersPageState();
}

class _ComplianceRegistersPageState
    extends ConsumerState<ComplianceRegistersPage> {
  String _section = 'actions';

  @override
  Widget build(BuildContext context) {
    return PortalPage(
      title: 'Compliance registers',
      onRefresh: () async {
        ref.invalidate(complianceActionsProvider);
        ref.invalidate(complianceObligationsProvider);
        ref.invalidate(complianceCasesProvider);
        ref.invalidate(complianceReportsProvider);
      },
      children: [
        SingleChildScrollView(
          scrollDirection: Axis.horizontal,
          child: SegmentedButton<String>(
            segments: const [
              ButtonSegment(value: 'actions', label: Text('Actions')),
              ButtonSegment(value: 'calendar', label: Text('Calendar')),
              ButtonSegment(value: 'cases', label: Text('Cases')),
              ButtonSegment(value: 'reports', label: Text('Reports')),
            ],
            selected: {_section},
            onSelectionChanged: (s) => setState(() => _section = s.first),
          ),
        ),
        const SizedBox(height: 12),
        switch (_section) {
          'calendar' => _calendar(),
          'cases' => _cases(),
          'reports' => _reports(),
          _ => _actions(),
        },
      ],
    );
  }

  Widget _actions() {
    final async = ref.watch(complianceActionsProvider);
    return AsyncValueView<Json>(
      value: async,
      onRetry: () => ref.invalidate(complianceActionsProvider),
      data: (d) {
        final rows = asJsonList(d['actions']);
        if (rows.isEmpty) {
          return const EmptyState(
            icon: Icons.task_alt,
            title: 'No corrective actions',
            subtitle: 'Raise one from an audit finding or a control exception.',
          );
        }
        return Column(
          children: [
            for (final a in rows)
              PortalCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            asString(a['title']),
                            style: const TextStyle(fontWeight: FontWeight.w600),
                          ),
                        ),
                        Pill(
                          titleCase(asString(a['severity'])),
                          color: severityColor(asString(a['severity'])),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '${asString(a['area'])}${a['dueDate'] != null ? ' · due ${dateOf(a['dueDate'])}' : ''}',
                      style: const TextStyle(
                        fontSize: 12,
                        color: AppColors.textSecondary,
                      ),
                    ),
                    Align(
                      alignment: Alignment.centerRight,
                      child: DropdownButton<String>(
                        value: asString(a['status']),
                        underline: const SizedBox.shrink(),
                        items: [
                          for (final s in const [
                            'OPEN',
                            'IN_PROGRESS',
                            'RESOLVED',
                            'ACCEPTED_RISK',
                          ])
                            DropdownMenuItem(
                              value: s,
                              child: Text(titleCase(s)),
                            ),
                        ],
                        onChanged: (s) async {
                          if (s == null) return;
                          try {
                            await ref
                                .read(portalRepositoryProvider)
                                .setActionStatus(a, s);
                            ref.invalidate(complianceActionsProvider);
                          } catch (e) {
                            if (mounted) {
                              portalSnack(context, errorText(e), error: true);
                            }
                          }
                        },
                      ),
                    ),
                  ],
                ),
              ),
          ],
        );
      },
    );
  }

  Widget _calendar() {
    final async = ref.watch(complianceObligationsProvider);
    return AsyncValueView<Json>(
      value: async,
      onRetry: () => ref.invalidate(complianceObligationsProvider),
      data: (d) {
        final rows = asJsonList(d['obligations']);
        if (rows.isEmpty) {
          return const EmptyState(
            icon: Icons.event_available,
            title: 'No obligations loaded',
            subtitle:
                'Load the default regulatory calendar from the web portal.',
          );
        }
        return Column(
          children: [
            for (final o in rows)
              PortalCard(
                child: Row(
                  children: [
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            asString(o['title']),
                            style: const TextStyle(fontWeight: FontWeight.w600),
                          ),
                          Text(
                            '${asString(o['regulation'])} · due ${dateOf(o['nextDueDate'])}',
                            style: const TextStyle(
                              fontSize: 12,
                              color: AppColors.textSecondary,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Pill(
                            titleCase(asString(o['computedStatus'])),
                            color: switch (asString(o['computedStatus'])) {
                              'OVERDUE' => AppColors.danger,
                              'DUE_SOON' => AppColors.warning,
                              _ => AppColors.success,
                            },
                          ),
                        ],
                      ),
                    ),
                    IconButton(
                      tooltip: 'Mark complete',
                      icon: const Icon(Icons.check_circle_outline),
                      onPressed: () async {
                        try {
                          await ref
                              .read(portalRepositoryProvider)
                              .completeObligation(asInt(o['id']));
                          ref.invalidate(complianceObligationsProvider);
                          if (mounted) {
                            portalSnack(
                              context,
                              'Completed - next due date rolled forward.',
                            );
                          }
                        } catch (e) {
                          if (mounted) {
                            portalSnack(context, errorText(e), error: true);
                          }
                        }
                      },
                    ),
                  ],
                ),
              ),
          ],
        );
      },
    );
  }

  Widget _cases() {
    final async = ref.watch(complianceCasesProvider);
    return AsyncValueView<Json>(
      value: async,
      onRetry: () => ref.invalidate(complianceCasesProvider),
      data: (d) {
        final rows = asJsonList(d['cases']);
        if (rows.isEmpty) {
          return const EmptyState(
            icon: Icons.fact_check_outlined,
            title: 'Register is empty',
            subtitle:
                'Complaints, breaches, data incidents and STRs appear here.',
          );
        }
        return Column(
          children: [
            for (final c in rows)
              PortalCard(
                onTap: () => Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => CaseFilePage(caseId: asInt(c['id'])),
                  ),
                ),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: Text(
                            asString(c['title']),
                            style: const TextStyle(fontWeight: FontWeight.w600),
                          ),
                        ),
                        if (asString(c['slaState']) == 'OVERDUE' ||
                            asString(c['slaState']) == 'ACK_OVERDUE')
                          Padding(
                            padding: const EdgeInsets.only(right: 6),
                            child: Pill(
                              asString(c['slaState']) == 'OVERDUE'
                                  ? 'Past deadline'
                                  : 'Not acknowledged',
                              color: AppColors.danger,
                            ),
                          ),
                        Pill(
                          titleCase(asString(c['severity'])),
                          color: severityColor(asString(c['severity'])),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '${titleCase(asString(c['caseType']))} · ${titleCase(asString(c['status']))} · raised ${dateOf(c['raisedAt'])}',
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
    );
  }

  Widget _reports() {
    final async = ref.watch(complianceReportsProvider);
    return AsyncValueView<List<Json>>(
      value: async,
      onRetry: () => ref.invalidate(complianceReportsProvider),
      data: (rows) {
        if (rows.isEmpty) {
          return const EmptyState(
            icon: Icons.description_outlined,
            title: 'No reports yet',
            subtitle: 'Sign off a period in Financial oversight to create one.',
          );
        }
        return Column(
          children: [
            for (final r in rows)
              PortalCard(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      asString(r['title']),
                      style: const TextStyle(fontWeight: FontWeight.w600),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      asString(r['summary']),
                      maxLines: 4,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 13,
                        color: AppColors.textSecondary,
                      ),
                    ),
                    const SizedBox(height: 6),
                    Row(
                      children: [
                        Pill('Score ${asInt(r['overallScore'])}%'),
                        const SizedBox(width: 6),
                        Pill(titleCase(asString(r['status']))),
                        const Spacer(),
                        Text(
                          dateOf(r['createdAt']),
                          style: const TextStyle(
                            fontSize: 11,
                            color: AppColors.textSecondary,
                          ),
                        ),
                      ],
                    ),
                  ],
                ),
              ),
          ],
        );
      },
    );
  }
}
