import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../config/theme.dart';
import '../../../core/format.dart';
import '../../../widgets/async_value_widget.dart';
import '../data/portal_repository.dart';
import 'portal_widgets.dart';

// ═════════════════════════════════════════════════════════════
//  Follow the money, compliance case files and investor complaints
// ═════════════════════════════════════════════════════════════

String _dt(dynamic v) {
  final d = asDate(v);
  return d == null ? '' : Fmt.date(d);
}

/// Renders the chains returned by `traceMoney` / `getComplianceCaseDetail`.
class TraceChainsView extends StatelessWidget {
  const TraceChainsView({super.key, required this.chains, this.emptyText});
  final List<Json> chains;
  final String? emptyText;

  @override
  Widget build(BuildContext context) {
    if (chains.isEmpty) {
      return Padding(
        padding: const EdgeInsets.symmetric(vertical: 24),
        child: Center(
          child: Text(
            emptyText ?? 'Nothing found.',
            style: const TextStyle(color: AppColors.textSecondary),
          ),
        ),
      );
    }
    return Column(children: [for (final c in chains) _ChainCard(chain: c)]);
  }
}

class _ChainCard extends StatelessWidget {
  const _ChainCard({required this.chain});
  final Json chain;

  @override
  Widget build(BuildContext context) {
    final root = chain['root'] is Map
        ? Map<String, dynamic>.from(chain['root'])
        : <String, dynamic>{};
    final gaps = (chain['gaps'] is List)
        ? (chain['gaps'] as List).map((e) => '$e').toList()
        : <String>[];
    final nodes = asJsonList(chain['nodes']);
    final audit = asJsonList(chain['audit']);
    return PortalCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  asString(root['label']),
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
              ),
              Pill(
                gaps.isEmpty ? 'Chain complete' : '${gaps.length} gap(s)',
                color: gaps.isEmpty ? AppColors.success : AppColors.warning,
              ),
            ],
          ),
          if (gaps.isNotEmpty) ...[
            const SizedBox(height: 8),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(8),
              decoration: BoxDecoration(
                color: AppColors.warning.withValues(alpha: 0.1),
                borderRadius: BorderRadius.circular(8),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  for (final g in gaps)
                    Padding(
                      padding: const EdgeInsets.symmetric(vertical: 2),
                      child: Text(
                        '\u2022 $g',
                        style: const TextStyle(fontSize: 12),
                      ),
                    ),
                ],
              ),
            ),
          ],
          const SizedBox(height: 10),
          for (final n in nodes) _nodeRow(n),
          const Divider(),
          Text(
            'Audit log (${audit.length})',
            style: const TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w700,
              color: AppColors.textSecondary,
            ),
          ),
          if (audit.isEmpty)
            const Text(
              'No audit-log entries exist for this record.',
              style: TextStyle(fontSize: 12, color: AppColors.warning),
            ),
          for (final a in audit)
            Padding(
              padding: const EdgeInsets.only(top: 3),
              child: Text(
                '${_dt(a['date'])} \u00b7 ${asString(a['action'])} \u00b7 ${asString(a['actor'], 'unknown')}',
                style: const TextStyle(
                  fontSize: 11,
                  color: AppColors.textSecondary,
                ),
              ),
            ),
        ],
      ),
    );
  }

  Widget _nodeRow(Json n) {
    final dir = asString(n['direction']);
    final color = dir == 'IN'
        ? AppColors.success
        : dir == 'OUT'
        ? AppColors.danger
        : AppColors.textSecondary;
    final meta = [
      asString(n['actor']),
      _dt(n['date']),
      if (asString(n['reference']).isNotEmpty)
        'Ref ${asString(n['reference'])}',
    ].where((s) => s.isNotEmpty).join(' \u00b7 ');
    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Icon(
            dir == 'IN'
                ? Icons.south_west
                : dir == 'OUT'
                ? Icons.north_east
                : Icons.circle_outlined,
            size: 16,
            color: color,
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Row(
                  children: [
                    Expanded(
                      child: Text(
                        asString(n['stage']) +
                            (asString(n['status']).isNotEmpty
                                ? '  [${asString(n['status'])}]'
                                : ''),
                        style: const TextStyle(
                          fontWeight: FontWeight.w600,
                          fontSize: 13,
                        ),
                      ),
                    ),
                    if (n['amount'] != null)
                      Text(
                        Fmt.money(asDouble(n['amount']), detailed: true),
                        style: TextStyle(
                          fontWeight: FontWeight.w700,
                          fontSize: 13,
                          color: color,
                        ),
                      ),
                  ],
                ),
                if (meta.isNotEmpty)
                  Text(
                    meta,
                    style: const TextStyle(
                      fontSize: 11,
                      color: AppColors.textSecondary,
                    ),
                  ),
                if (asString(n['note']).isNotEmpty)
                  Text(
                    asString(n['note']),
                    style: const TextStyle(fontSize: 12),
                  ),
              ],
            ),
          ),
        ],
      ),
    );
  }
}

// ─── Follow the money ────────────────────────────────────────
class MoneyTracePage extends ConsumerStatefulWidget {
  const MoneyTracePage({super.key, this.initialQuery});
  final String? initialQuery;

  @override
  ConsumerState<MoneyTracePage> createState() => _MoneyTracePageState();
}

class _MoneyTracePageState extends ConsumerState<MoneyTracePage> {
  late final TextEditingController _q = TextEditingController(
    text: widget.initialQuery ?? '',
  );
  Future<Json>? _result;

  @override
  void initState() {
    super.initState();
    if ((widget.initialQuery ?? '').isNotEmpty) _run();
  }

  @override
  void dispose() {
    _q.dispose();
    super.dispose();
  }

  void _run() {
    final q = _q.text.trim();
    if (q.isEmpty) return;
    setState(() => _result = ref.read(portalRepositoryProvider).traceMoney(q));
  }

  @override
  Widget build(BuildContext context) {
    return PortalPage(
      title: 'Follow the money',
      onRefresh: () async => _run(),
      children: [
        TextField(
          controller: _q,
          textInputAction: TextInputAction.search,
          onSubmitted: (_) => _run(),
          decoration: InputDecoration(
            labelText: 'Reference or record id',
            helperText:
                'e.g. a Paystack/bank reference, C12, W45, WD3, P8, T5, S2',
            helperMaxLines: 2,
            border: const OutlineInputBorder(),
            suffixIcon: IconButton(
              icon: const Icon(Icons.search),
              onPressed: _run,
            ),
          ),
        ),
        const SizedBox(height: 12),
        if (_result == null)
          const Padding(
            padding: EdgeInsets.only(top: 40),
            child: Center(
              child: Text(
                'Trace who paid, who approved, the fees taken and where the money went next.',
                textAlign: TextAlign.center,
                style: TextStyle(color: AppColors.textSecondary),
              ),
            ),
          )
        else
          FutureBuilder<Json>(
            future: _result,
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
                  onRetry: _run,
                );
              }
              return TraceChainsView(
                chains: asJsonList(snap.data!['chains']),
                emptyText: 'No record matches that reference or id.',
              );
            },
          ),
      ],
    );
  }
}

// ─── Case file (compliance officer) ──────────────────────────
class CaseFilePage extends ConsumerStatefulWidget {
  const CaseFilePage({super.key, required this.caseId});
  final int caseId;

  @override
  ConsumerState<CaseFilePage> createState() => _CaseFilePageState();
}

class _CaseFilePageState extends ConsumerState<CaseFilePage> {
  Future<Json>? _detail;
  final _note = TextEditingController();
  bool _visible = false;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _note.dispose();
    super.dispose();
  }

  void _load() {
    setState(
      () => _detail = ref
          .read(portalRepositoryProvider)
          .caseDetail(widget.caseId),
    );
  }

  Future<void> _run(Future<void> Function() fn, String ok) async {
    setState(() => _busy = true);
    try {
      await fn();
      ref.invalidate(complianceCasesProvider);
      if (mounted) portalSnack(context, ok);
      _load();
    } catch (e) {
      if (mounted) portalSnack(context, errorText(e), error: true);
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _resolve() async {
    final c = TextEditingController();
    final text = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Resolve with outcome'),
        content: TextField(
          controller: c,
          maxLines: 4,
          decoration: const InputDecoration(
            hintText:
                'What was found, any refund or correction, evidence reference',
            border: OutlineInputBorder(),
          ),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, c.text.trim()),
            child: const Text('Resolve'),
          ),
        ],
      ),
    );
    c.dispose();
    if (text == null) return;
    if (text.length < 10) {
      if (mounted)
        portalSnack(
          context,
          'Describe the outcome (10+ characters).',
          error: true,
        );
      return;
    }
    await _run(
      () => ref
          .read(portalRepositoryProvider)
          .addCaseEvent(
            caseId: widget.caseId,
            kind: 'RESOLUTION',
            message: text,
          ),
      'Case resolved.',
    );
  }

  Future<void> _link() async {
    String type = 'CONTRIBUTION';
    final idCtl = TextEditingController();
    final ok = await showDialog<bool>(
      context: context,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => AlertDialog(
          title: const Text('Link a money record'),
          content: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              DropdownButtonFormField<String>(
                value: type,
                items: const [
                  DropdownMenuItem(
                    value: 'CONTRIBUTION',
                    child: Text('Investment (C)'),
                  ),
                  DropdownMenuItem(
                    value: 'WALLET_TXN',
                    child: Text('Wallet txn (W)'),
                  ),
                  DropdownMenuItem(
                    value: 'WITHDRAWAL',
                    child: Text('Withdrawal (WD)'),
                  ),
                  DropdownMenuItem(value: 'PAYOUT', child: Text('Payout (P)')),
                  DropdownMenuItem(value: 'TRADE', child: Text('Trade (T)')),
                  DropdownMenuItem(
                    value: 'SUBSCRIPTION',
                    child: Text('Subscription (S)'),
                  ),
                ],
                onChanged: (v) => setS(() => type = v ?? type),
              ),
              const SizedBox(height: 8),
              TextField(
                controller: idCtl,
                keyboardType: TextInputType.number,
                decoration: const InputDecoration(
                  labelText: 'Record id',
                  border: OutlineInputBorder(),
                ),
              ),
            ],
          ),
          actions: [
            TextButton(
              onPressed: () => Navigator.pop(ctx, false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.pop(ctx, true),
              child: const Text('Link'),
            ),
          ],
        ),
      ),
    );
    final id = int.tryParse(idCtl.text.trim());
    idCtl.dispose();
    if (ok != true || id == null) return;
    await _run(
      () => ref
          .read(portalRepositoryProvider)
          .addCaseEvent(
            caseId: widget.caseId,
            kind: 'LINK',
            linkRef: {'type': type, 'id': id},
          ),
      'Record linked.',
    );
  }

  @override
  Widget build(BuildContext context) {
    return PortalPage(
      title: 'Case #${widget.caseId}',
      onRefresh: () async => _load(),
      children: [
        FutureBuilder<Json>(
          future: _detail,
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
            final d = snap.data!;
            final c = Map<String, dynamic>.from(d['case'] ?? {});
            final sla = Map<String, dynamic>.from(d['sla'] ?? {});
            final investor = d['investor'] is Map
                ? Map<String, dynamic>.from(d['investor'])
                : null;
            final events = asJsonList(d['events']);
            final traces = asJsonList(d['traces']);
            final status = asString(c['status']);
            final closed = status == 'RESOLVED' || status == 'CLOSED';
            final isComplaint = asString(c['caseType']) == 'COMPLAINT';
            final slaState = asString(sla['state']);
            return Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  asString(c['title']),
                  style: const TextStyle(
                    fontSize: 18,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    Pill(titleCase(status)),
                    Pill(
                      '${asInt(sla['ageDays'])}d old \u00b7 ${titleCase(slaState)}',
                      color: slaState == 'OVERDUE'
                          ? AppColors.danger
                          : slaState == 'ACK_OVERDUE'
                          ? AppColors.warning
                          : AppColors.success,
                    ),
                    if (c['amountDisputed'] != null)
                      Pill(
                        'Disputed ${rand(c['amountDisputed'])}',
                        color: AppColors.danger,
                      ),
                  ],
                ),
                const SizedBox(height: 8),
                if (investor != null)
                  Text(
                    'Complainant: ${asString(investor['name'])} (${asString(investor['investorCode'], '-')}) \u00b7 ${asString(investor['email'])}'
                    '${investor['ficaVerified'] == true ? '' : ' \u00b7 not FICA verified'}',
                    style: const TextStyle(
                      fontSize: 13,
                      color: AppColors.textSecondary,
                    ),
                  ),
                const SizedBox(height: 8),
                PortalCard(child: Text(asString(c['description']))),
                if (asString(c['resolution']).isNotEmpty)
                  PortalCard(
                    child: Text('Outcome: ${asString(c['resolution'])}'),
                  ),
                SectionTitle(
                  'Money records',
                  trailing: closed
                      ? null
                      : TextButton.icon(
                          onPressed: _busy ? null : _link,
                          icon: const Icon(Icons.link, size: 16),
                          label: const Text('Link'),
                        ),
                ),
                TraceChainsView(
                  chains: traces,
                  emptyText: 'No money records linked yet.',
                ),
                const SectionTitle('Timeline'),
                for (final e in events)
                  PortalCard(
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            Expanded(
                              child: Text(
                                '${titleCase(asString(e['kind']))} \u00b7 ${asString(e['actor'])}',
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: AppColors.textSecondary,
                                ),
                              ),
                            ),
                            Icon(
                              e['visibleToInvestor'] == true
                                  ? Icons.visibility
                                  : Icons.visibility_off,
                              size: 14,
                              color: AppColors.textSecondary,
                            ),
                          ],
                        ),
                        const SizedBox(height: 2),
                        Text(asString(e['message'])),
                        Text(
                          _dt(e['date']),
                          style: const TextStyle(
                            fontSize: 11,
                            color: AppColors.textSecondary,
                          ),
                        ),
                      ],
                    ),
                  ),
                if (!closed) ...[
                  const SectionTitle('Actions'),
                  TextField(
                    controller: _note,
                    maxLines: 2,
                    decoration: const InputDecoration(
                      labelText: 'Note / update',
                      border: OutlineInputBorder(),
                    ),
                  ),
                  if (c['investorId'] != null)
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('Visible to complainant'),
                      value: _visible,
                      onChanged: (v) => setState(() => _visible = v),
                    ),
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    children: [
                      FilledButton(
                        onPressed: _busy
                            ? null
                            : () {
                                final m = _note.text.trim();
                                if (m.length < 2) {
                                  portalSnack(
                                    context,
                                    'Write a note first.',
                                    error: true,
                                  );
                                  return;
                                }
                                _run(() async {
                                  await ref
                                      .read(portalRepositoryProvider)
                                      .addCaseEvent(
                                        caseId: widget.caseId,
                                        kind: 'NOTE',
                                        message: m,
                                        visibleToInvestor: _visible,
                                      );
                                  _note.clear();
                                }, 'Note added.');
                              },
                        child: const Text('Add note'),
                      ),
                      if (isComplaint && c['acknowledgedAt'] == null)
                        OutlinedButton(
                          onPressed: _busy
                              ? null
                              : () => _run(
                                  () => ref
                                      .read(portalRepositoryProvider)
                                      .addCaseEvent(
                                        caseId: widget.caseId,
                                        kind: 'ACKNOWLEDGED',
                                        message: _note.text.trim(),
                                      ),
                                  'Complaint acknowledged.',
                                ),
                          child: const Text('Acknowledge'),
                        ),
                      if (status == 'OPEN')
                        OutlinedButton(
                          onPressed: _busy
                              ? null
                              : () => _run(
                                  () => ref
                                      .read(portalRepositoryProvider)
                                      .addCaseEvent(
                                        caseId: widget.caseId,
                                        kind: 'STATUS',
                                        status: 'INVESTIGATING',
                                        message: 'Investigation started.',
                                      ),
                                  'Status updated.',
                                ),
                          child: const Text('Start investigation'),
                        ),
                      FilledButton.tonal(
                        onPressed: _busy ? null : _resolve,
                        child: const Text('Resolve'),
                      ),
                    ],
                  ),
                ],
              ],
            );
          },
        ),
      ],
    );
  }
}

// ─── Investor / owner complaints ─────────────────────────────
class ComplaintsPage extends ConsumerStatefulWidget {
  const ComplaintsPage({super.key});

  @override
  ConsumerState<ComplaintsPage> createState() => _ComplaintsPageState();
}

class _ComplaintsPageState extends ConsumerState<ComplaintsPage> {
  final _title = TextEditingController();
  final _desc = TextEditingController();
  final _amount = TextEditingController();
  String _category = 'PAYMENT';
  final Set<String> _picked = {};
  bool _sending = false;

  static const _categories = {
    'PAYMENT': 'A payment I made',
    'WITHDRAWAL': 'A withdrawal',
    'DISTRIBUTION': 'A distribution / income payout',
    'TRADE': 'A share trade',
    'FEES': 'Fees or charges',
    'SERVICE': 'Service or conduct',
    'OTHER': 'Something else',
  };

  @override
  void dispose() {
    _title.dispose();
    _desc.dispose();
    _amount.dispose();
    super.dispose();
  }

  Future<void> _pickRefs() async {
    final data = await ref.read(myMoneyReferencesProvider.future);
    final items = asJsonList(data['items']);
    if (!mounted) return;
    await showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (ctx) => StatefulBuilder(
        builder: (ctx, setS) => SafeArea(
          child: Padding(
            padding: const EdgeInsets.all(16),
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                const Text(
                  'Which transactions is this about?',
                  style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16),
                ),
                const SizedBox(height: 8),
                Flexible(
                  child: ListView(
                    shrinkWrap: true,
                    children: [
                      if (items.isEmpty)
                        const Padding(
                          padding: EdgeInsets.all(16),
                          child: Text('No transactions found on your account.'),
                        ),
                      for (final i in items)
                        CheckboxListTile(
                          dense: true,
                          value: _picked.contains('${i['type']}:${i['id']}'),
                          title: Text(asString(i['label'])),
                          subtitle: Text(
                            '${_dt(i['date'])} \u00b7 ${Fmt.money(asDouble(i['amount']).abs(), detailed: true)}',
                          ),
                          onChanged: (on) {
                            final k = '${i['type']}:${i['id']}';
                            setS(
                              () => on == true
                                  ? _picked.add(k)
                                  : _picked.remove(k),
                            );
                            setState(() {});
                          },
                        ),
                    ],
                  ),
                ),
                SizedBox(
                  width: double.infinity,
                  child: FilledButton(
                    onPressed: () => Navigator.pop(ctx),
                    child: Text('Done (${_picked.length} selected)'),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Future<void> _submit() async {
    if (_title.text.trim().length < 3 || _desc.text.trim().length < 10) {
      portalSnack(
        context,
        'Add a title and describe what went wrong (10+ characters).',
        error: true,
      );
      return;
    }
    setState(() => _sending = true);
    try {
      final refsData = await ref.read(myMoneyReferencesProvider.future);
      final refs = asJsonList(refsData['items'])
          .where((i) => _picked.contains('${i['type']}:${i['id']}'))
          .map<Json>(
            (i) => {
              'type': i['type'],
              'id': asInt(i['id']),
              if (asString(i['reference']).isNotEmpty)
                'reference': asString(i['reference']),
            },
          )
          .toList();
      await ref
          .read(portalRepositoryProvider)
          .submitComplaint(
            title: _title.text.trim(),
            description: _desc.text.trim(),
            category: _category,
            amountDisputed: double.tryParse(_amount.text.trim()),
            relatedRefs: refs,
          );
      _title.clear();
      _desc.clear();
      _amount.clear();
      _picked.clear();
      ref.invalidate(myComplaintsProvider);
      if (mounted) {
        portalSnack(
          context,
          'Complaint lodged. We will acknowledge it within 5 days.',
        );
      }
    } catch (e) {
      if (mounted) portalSnack(context, errorText(e), error: true);
    } finally {
      if (mounted) setState(() => _sending = false);
    }
  }

  Future<void> _reply(int id, bool reopen) async {
    final c = TextEditingController();
    final text = await showDialog<String>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: Text(reopen ? 'Reopen complaint' : 'Add detail'),
        content: TextField(
          controller: c,
          maxLines: 4,
          decoration: const InputDecoration(border: OutlineInputBorder()),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.pop(ctx),
            child: const Text('Cancel'),
          ),
          FilledButton(
            onPressed: () => Navigator.pop(ctx, c.text.trim()),
            child: const Text('Send'),
          ),
        ],
      ),
    );
    c.dispose();
    if (text == null || text.length < 2) return;
    try {
      await ref.read(portalRepositoryProvider).replyToComplaint(id, text);
      ref.invalidate(myComplaintsProvider);
    } catch (e) {
      if (mounted) portalSnack(context, errorText(e), error: true);
    }
  }

  @override
  Widget build(BuildContext context) {
    final mine = ref.watch(myComplaintsProvider);
    return PortalPage(
      title: 'Complaints',
      onRefresh: () async => ref.invalidate(myComplaintsProvider),
      children: [
        const Text(
          'Tell us when something about your money looks wrong. We acknowledge within 5 days and aim to resolve within 6 weeks; you may escalate to the FAIS Ombud if unhappy.',
          style: TextStyle(color: AppColors.textSecondary, fontSize: 13),
        ),
        const SizedBox(height: 12),
        PortalCard(
          child: Column(
            children: [
              DropdownButtonFormField<String>(
                value: _category,
                decoration: const InputDecoration(border: OutlineInputBorder()),
                items: [
                  for (final e in _categories.entries)
                    DropdownMenuItem(value: e.key, child: Text(e.value)),
                ],
                onChanged: (v) => setState(() => _category = v ?? _category),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _title,
                maxLength: 200,
                decoration: const InputDecoration(
                  labelText: 'Short title',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 4),
              TextField(
                controller: _desc,
                maxLines: 4,
                decoration: const InputDecoration(
                  labelText: 'What happened, when, and what outcome you expect',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 10),
              TextField(
                controller: _amount,
                keyboardType: const TextInputType.numberWithOptions(
                  decimal: true,
                ),
                decoration: const InputDecoration(
                  labelText: 'Amount in dispute (R, optional)',
                  border: OutlineInputBorder(),
                ),
              ),
              const SizedBox(height: 10),
              Row(
                children: [
                  Expanded(
                    child: OutlinedButton.icon(
                      onPressed: _pickRefs,
                      icon: const Icon(Icons.receipt_long_outlined, size: 18),
                      label: Text(
                        _picked.isEmpty
                            ? 'Link transactions'
                            : '${_picked.length} transaction(s) linked',
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 10),
              SizedBox(
                width: double.infinity,
                child: FilledButton(
                  onPressed: _sending ? null : _submit,
                  child: _sending
                      ? const SizedBox(
                          height: 18,
                          width: 18,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Text('Lodge complaint'),
                ),
              ),
            ],
          ),
        ),
        const SectionTitle('Your complaints'),
        AsyncValueView<Json>(
          value: mine,
          onRetry: () => ref.invalidate(myComplaintsProvider),
          data: (d) {
            final rows = asJsonList(d['complaints']);
            if (rows.isEmpty) {
              return const EmptyState(
                icon: Icons.fact_check_outlined,
                title: 'No complaints',
                subtitle: 'Anything you lodge will be tracked here.',
              );
            }
            return Column(children: [for (final c in rows) _complaintCard(c)]);
          },
        ),
      ],
    );
  }

  Widget _complaintCard(Json c) {
    final status = asString(c['status']);
    final closed = status == 'RESOLVED' || status == 'CLOSED';
    final events = asJsonList(c['events']);
    return PortalCard(
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  '#${asInt(c['id'])} ${asString(c['title'])}',
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
              ),
              Pill(
                titleCase(status),
                color: closed ? AppColors.success : AppColors.warning,
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            'Lodged ${_dt(c['raisedAt'])}'
            '${c['amountDisputed'] != null ? ' \u00b7 ${rand(c['amountDisputed'])} in dispute' : ''}'
            '${c['acknowledgedAt'] != null ? ' \u00b7 acknowledged ${_dt(c['acknowledgedAt'])}' : ' \u00b7 awaiting acknowledgement'}',
            style: const TextStyle(
              fontSize: 12,
              color: AppColors.textSecondary,
            ),
          ),
          if (asString(c['resolution']).isNotEmpty) ...[
            const SizedBox(height: 6),
            Text(
              'Outcome: ${asString(c['resolution'])}',
              style: const TextStyle(color: AppColors.success),
            ),
          ],
          const SizedBox(height: 6),
          for (final e in events)
            Padding(
              padding: const EdgeInsets.only(top: 4),
              child: Text(
                '${_dt(e['date'])} \u00b7 ${asString(e['kind']) == 'INVESTOR_REPLY'
                    ? 'You'
                    : asString(e['kind']) == 'SUBMITTED'
                    ? 'Lodged'
                    : 'Compliance'}: ${asString(e['message'])}',
                style: const TextStyle(fontSize: 12),
              ),
            ),
          Align(
            alignment: Alignment.centerRight,
            child: TextButton(
              onPressed: () => _reply(asInt(c['id']), closed),
              child: Text(closed ? 'Not satisfied? Reopen' : 'Add detail'),
            ),
          ),
        ],
      ),
    );
  }
}
