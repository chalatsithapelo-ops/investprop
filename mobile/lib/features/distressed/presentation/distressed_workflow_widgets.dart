import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:flutter/services.dart';

import '../../../config/theme.dart';
import '../../../core/api/api_exception.dart';
import '../../../core/format.dart';
import '../data/distressed_extras_repository.dart';
import '../domain/distressed_deal.dart';

String _err(Object e, String fallback) =>
    e is ApiException ? e.message : fallback;

void _toast(BuildContext context, String msg) =>
    ScaffoldMessenger.of(context).showSnackBar(SnackBar(content: Text(msg)));

class DistressedDisclaimer extends StatelessWidget {
  const DistressedDisclaimer({super.key});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: AppColors.gold.withValues(alpha: 0.12),
        borderRadius: BorderRadius.circular(10),
      ),
      child: const Text(
        'Grades, valuations and projections are automated research aids, not '
        'financial advice or a formal valuation. Comparables are other '
        "listings' asking prices, not deeds-office sale prices. Always "
        'inspect the property and read the conditions of sale before you bid.',
        style: TextStyle(
          fontSize: 11,
          height: 1.35,
          color: AppColors.textSecondary,
        ),
      ),
    );
  }
}

/// Saved searches (with alerts) as a horizontal chip row above the deal list.
class SavedSearchesBar extends ConsumerWidget {
  const SavedSearchesBar({
    super.key,
    required this.filter,
    required this.onApply,
  });

  final DistressedFilter filter;
  final ValueChanged<DistressedFilter> onApply;

  DistressedFilter _toFilter(DistressedSavedSearch s) => DistressedFilter(
    province: s.provinces.isNotEmpty ? s.provinces.first : null,
    propertyType: s.propertyTypes.isNotEmpty ? s.propertyTypes.first : null,
    maxPrice: s.maxPrice,
    minDiscountPct: s.minDiscountPct,
    minAIGrade: s.minAIGrade,
  );

  Future<void> _save(BuildContext context, WidgetRef ref) async {
    final name = await showDialog<String>(
      context: context,
      builder: (_) => const _NameDialog(),
    );
    if (name == null || name.trim().isEmpty) return;
    try {
      await ref
          .read(distressedExtrasRepositoryProvider)
          .saveSearch(
            name: name.trim(),
            provinces: (filter.province ?? '').isNotEmpty
                ? [filter.province!]
                : const [],
            propertyTypes: (filter.propertyType ?? '').isNotEmpty
                ? [filter.propertyType!]
                : const [],
            maxPrice: (filter.maxPrice ?? 0) > 0 ? filter.maxPrice : null,
            minDiscountPct: (filter.minDiscountPct ?? 0) > 0
                ? filter.minDiscountPct
                : null,
            minAIGrade: filter.minAIGrade,
          );
      ref.invalidate(distressedSavedSearchesProvider);
      if (context.mounted) {
        _toast(context, "Search saved. You'll get alerts for new matches.");
      }
    } catch (e) {
      if (context.mounted) _toast(context, _err(e, 'Could not save search.'));
    }
  }

  Future<void> _toggle(
    BuildContext context,
    WidgetRef ref,
    DistressedSavedSearch s,
  ) async {
    try {
      await ref
          .read(distressedExtrasRepositoryProvider)
          .saveSearch(
            id: s.id,
            name: s.name,
            provinces: s.provinces,
            propertyTypes: s.propertyTypes,
            maxPrice: s.maxPrice,
            minDiscountPct: s.minDiscountPct,
            minAIGrade: s.minAIGrade,
            alertsEnabled: !s.alertsEnabled,
          );
      ref.invalidate(distressedSavedSearchesProvider);
    } catch (e) {
      if (context.mounted) _toast(context, _err(e, 'Could not update alerts.'));
    }
  }

  Future<void> _delete(
    BuildContext context,
    WidgetRef ref,
    DistressedSavedSearch s,
  ) async {
    try {
      await ref.read(distressedExtrasRepositoryProvider).deleteSearch(s.id);
      ref.invalidate(distressedSavedSearchesProvider);
    } catch (e) {
      if (context.mounted) _toast(context, _err(e, 'Could not delete.'));
    }
  }

  Future<void> _manage(
    BuildContext context,
    WidgetRef ref,
    DistressedSavedSearch s,
  ) async {
    await showModalBottomSheet<void>(
      context: context,
      builder: (sheetCtx) => SafeArea(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            ListTile(
              leading: const Icon(Icons.search),
              title: const Text('Apply this search'),
              onTap: () {
                Navigator.pop(sheetCtx);
                onApply(_toFilter(s));
              },
            ),
            ListTile(
              leading: Icon(
                s.alertsEnabled
                    ? Icons.notifications_off_outlined
                    : Icons.notifications_active_outlined,
              ),
              title: Text(s.alertsEnabled ? 'Turn alerts off' : 'Turn alerts on'),
              onTap: () {
                Navigator.pop(sheetCtx);
                _toggle(context, ref, s);
              },
            ),
            ListTile(
              leading: const Icon(Icons.delete_outline, color: AppColors.danger),
              title: const Text('Delete'),
              onTap: () {
                Navigator.pop(sheetCtx);
                _delete(context, ref, s);
              },
            ),
          ],
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final searches =
        ref.watch(distressedSavedSearchesProvider).valueOrNull ?? const [];
    return SizedBox(
      height: 44,
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 16),
        children: [
          ActionChip(
            avatar: const Icon(
              Icons.bookmark_add_outlined,
              size: 18,
              color: AppColors.navy,
            ),
            label: const Text('Save search + alerts'),
            onPressed: () => _save(context, ref),
          ),
          for (final s in searches) ...[
            const SizedBox(width: 8),
            InputChip(
              avatar: Icon(
                s.alertsEnabled
                    ? Icons.notifications_active
                    : Icons.notifications_off_outlined,
                size: 16,
                color: s.alertsEnabled ? AppColors.goldDark : null,
              ),
              label: Text(s.name),
              onPressed: () => onApply(_toFilter(s)),
              onDeleted: () => _manage(context, ref, s),
              deleteIcon: const Icon(Icons.more_horiz, size: 18),
            ),
          ],
        ],
      ),
    );
  }
}

class _NameDialog extends StatefulWidget {
  const _NameDialog();

  @override
  State<_NameDialog> createState() => _NameDialogState();
}

class _NameDialogState extends State<_NameDialog> {
  final _c = TextEditingController();

  @override
  void dispose() {
    _c.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Name this search'),
      content: TextField(
        controller: _c,
        autofocus: true,
        maxLength: 60,
        decoration: const InputDecoration(hintText: 'e.g. Gauteng under R500k'),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.pop(context),
          child: const Text('Cancel'),
        ),
        FilledButton(
          onPressed: () => Navigator.pop(context, _c.text),
          child: const Text('Save'),
        ),
      ],
    );
  }
}

/// Personal tracking (stage, own max bid, notes) for one listing.
class TrackDealCard extends ConsumerStatefulWidget {
  const TrackDealCard({super.key, required this.deal});

  final DistressedDeal deal;

  @override
  ConsumerState<TrackDealCard> createState() => _TrackDealCardState();
}

class _TrackDealCardState extends ConsumerState<TrackDealCard> {
  final _notes = TextEditingController();
  final _maxBid = TextEditingController();
  String _stage = 'INTERESTED';
  bool _tracked = false;
  bool _loading = true;
  bool _busy = false;

  @override
  void initState() {
    super.initState();
    _load();
  }

  @override
  void dispose() {
    _notes.dispose();
    _maxBid.dispose();
    super.dispose();
  }

  Future<void> _load() async {
    try {
      final d = await ref
          .read(distressedExtrasRepositoryProvider)
          .trackedDeal(widget.deal.id);
      if (!mounted) return;
      setState(() {
        _tracked = d != null;
        _stage = (d?['stage'] as String?) ?? 'INTERESTED';
        _notes.text = (d?['notes'] as String?) ?? '';
        final mb = d?['maxBid'];
        _maxBid.text = mb == null ? '' : asDouble(mb).toStringAsFixed(0);
        _loading = false;
      });
    } catch (_) {
      if (mounted) setState(() => _loading = false);
    }
  }

  Future<void> _save() async {
    setState(() => _busy = true);
    try {
      await ref
          .read(distressedExtrasRepositoryProvider)
          .upsertTracked(
            listingId: widget.deal.id,
            stage: _stage,
            notes: _notes.text,
            maxBid: double.tryParse(_maxBid.text.trim()),
          );
      ref.invalidate(distressedTrackedDealsProvider);
      if (!mounted) return;
      setState(() => _tracked = true);
      _toast(context, 'Saved to your deal tracker.');
    } catch (e) {
      if (mounted) _toast(context, _err(e, 'Could not save.'));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _remove() async {
    setState(() => _busy = true);
    try {
      await ref
          .read(distressedExtrasRepositoryProvider)
          .removeTracked(widget.deal.id);
      ref.invalidate(distressedTrackedDealsProvider);
      if (!mounted) return;
      setState(() {
        _tracked = false;
        _stage = 'INTERESTED';
        _notes.clear();
        _maxBid.clear();
      });
    } catch (e) {
      if (mounted) _toast(context, _err(e, 'Could not remove.'));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _copySummary() async {
    final d = widget.deal;
    final text =
        '${d.title} (${d.location}) asking ${Fmt.money(d.askingPrice)}'
        '${d.hasGrade ? ', AI grade ${d.aiGrade}' : ''}'
        '${(d.sourceUrl ?? '').isNotEmpty ? '\n${d.sourceUrl}' : ''}';
    await Clipboard.setData(ClipboardData(text: text));
    if (mounted) _toast(context, 'Deal summary copied.');
  }

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: _loading
            ? const Center(child: CircularProgressIndicator())
            : Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      const Icon(
                        Icons.work_outline,
                        size: 18,
                        color: AppColors.navy,
                      ),
                      const SizedBox(width: 8),
                      const Expanded(
                        child: Text(
                          'My deal tracker',
                          style: TextStyle(
                            fontWeight: FontWeight.w800,
                            color: AppColors.textPrimary,
                          ),
                        ),
                      ),
                      IconButton(
                        tooltip: 'Copy summary',
                        onPressed: _copySummary,
                        icon: const Icon(Icons.copy, size: 18),
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  DropdownButtonFormField<String>(
                    value: _stage,
                    decoration: const InputDecoration(
                      labelText: 'Stage',
                      isDense: true,
                      border: OutlineInputBorder(),
                    ),
                    items: [
                      for (final s in kTrackerStages)
                        DropdownMenuItem(value: s.$1, child: Text(s.$2)),
                    ],
                    onChanged: (v) => setState(() => _stage = v ?? _stage),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _maxBid,
                    keyboardType: TextInputType.number,
                    decoration: const InputDecoration(
                      labelText: 'My maximum bid (R)',
                      isDense: true,
                      border: OutlineInputBorder(),
                    ),
                  ),
                  const SizedBox(height: 12),
                  TextField(
                    controller: _notes,
                    maxLines: 3,
                    maxLength: 4000,
                    decoration: const InputDecoration(
                      labelText: 'Notes',
                      alignLabelWithHint: true,
                      border: OutlineInputBorder(),
                    ),
                  ),
                  Row(
                    children: [
                      FilledButton(
                        onPressed: _busy ? null : _save,
                        style: FilledButton.styleFrom(
                          backgroundColor: AppColors.navy,
                        ),
                        child: Text(_tracked ? 'Update' : 'Track this deal'),
                      ),
                      if (_tracked) ...[
                        const SizedBox(width: 8),
                        TextButton(
                          onPressed: _busy ? null : _remove,
                          child: const Text('Remove'),
                        ),
                      ],
                      const Spacer(),
                      TextButton(
                        onPressed: () =>
                            context.push('/profile/distressed-tracker'),
                        child: const Text('Open tracker'),
                      ),
                    ],
                  ),
                ],
              ),
      ),
    );
  }
}

/// AI condition screen of the listing photo with a rough renovation range.
class PhotoCheckCard extends ConsumerStatefulWidget {
  const PhotoCheckCard({super.key, required this.deal});

  final DistressedDeal deal;

  @override
  ConsumerState<PhotoCheckCard> createState() => _PhotoCheckCardState();
}

class _PhotoCheckCardState extends ConsumerState<PhotoCheckCard> {
  PhotoCheck? _result;
  bool _busy = false;

  Future<void> _run() async {
    setState(() => _busy = true);
    try {
      final r = await ref
          .read(distressedExtrasRepositoryProvider)
          .checkPhoto(widget.deal.id);
      if (mounted) setState(() => _result = r);
    } catch (e) {
      if (mounted) _toast(context, _err(e, 'The photo check failed.'));
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    if ((widget.deal.imageUrl ?? '').isEmpty) return const SizedBox.shrink();
    final r = _result;
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(14),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Icon(
                  Icons.photo_camera_outlined,
                  size: 18,
                  color: AppColors.navy,
                ),
                const SizedBox(width: 8),
                const Expanded(
                  child: Text(
                    'Photo condition check',
                    style: TextStyle(
                      fontWeight: FontWeight.w800,
                      color: AppColors.textPrimary,
                    ),
                  ),
                ),
                if (r == null)
                  OutlinedButton(
                    onPressed: _busy ? null : _run,
                    child: _busy
                        ? const SizedBox(
                            width: 16,
                            height: 16,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Text('Check photo'),
                  ),
              ],
            ),
            if (r == null)
              const Padding(
                padding: EdgeInsets.only(top: 6),
                child: Text(
                  'AI looks at the listing photo and gives a rough condition '
                  'score and renovation range.',
                  style: TextStyle(color: AppColors.textSecondary, fontSize: 13),
                ),
              )
            else ...[
              const SizedBox(height: 10),
              Text(
                '${r.score}/10 · ${r.label}',
                style: const TextStyle(
                  fontWeight: FontWeight.w800,
                  color: AppColors.navy,
                ),
              ),
              if (r.renovationLow != null && r.renovationHigh != null)
                Padding(
                  padding: const EdgeInsets.only(top: 4),
                  child: Text(
                    'Est. renovation ${Fmt.compactMoney(r.renovationLow!)} to '
                    '${Fmt.compactMoney(r.renovationHigh!)}',
                    style: const TextStyle(fontWeight: FontWeight.w600),
                  ),
                ),
              const SizedBox(height: 6),
              Text(r.summary),
              for (final i in r.issues)
                Padding(
                  padding: const EdgeInsets.only(top: 3),
                  child: Text('• $i'),
                ),
              const SizedBox(height: 6),
              Text(
                r.caveat,
                style: const TextStyle(
                  fontSize: 11,
                  color: AppColors.textSecondary,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
