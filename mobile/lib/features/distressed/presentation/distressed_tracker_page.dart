import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../../config/theme.dart';
import '../../../core/api/api_exception.dart';
import '../../../core/format.dart';
import '../data/distressed_extras_repository.dart';

class DistressedTrackerPage extends ConsumerWidget {
  const DistressedTrackerPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final deals = ref.watch(distressedTrackedDealsProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('My deal tracker')),
      body: RefreshIndicator(
        onRefresh: () async => ref.refresh(distressedTrackedDealsProvider.future),
        child: deals.when(
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (e, _) => ListView(
            children: [
              const SizedBox(height: 120),
              Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Text(
                    e is ApiException ? e.message : 'Could not load your deals.',
                    textAlign: TextAlign.center,
                  ),
                ),
              ),
            ],
          ),
          data: (list) {
            if (list.isEmpty) {
              return ListView(
                children: const [
                  SizedBox(height: 120),
                  Center(
                    child: Padding(
                      padding: EdgeInsets.all(24),
                      child: Text(
                        'You are not tracking any deals yet. Open a deal and '
                        'tap "Track this deal".',
                        textAlign: TextAlign.center,
                        style: TextStyle(color: AppColors.textSecondary),
                      ),
                    ),
                  ),
                ],
              );
            }
            return ListView(
              padding: const EdgeInsets.all(16),
              children: [
                for (final s in kTrackerStages)
                  ..._section(context, s.$1, s.$2, list),
              ],
            );
          },
        ),
      ),
    );
  }

  List<Widget> _section(
    BuildContext context,
    String stage,
    String label,
    List<TrackedDeal> all,
  ) {
    final items = all.where((d) => d.stage == stage).toList();
    if (items.isEmpty) return const [];
    return [
      Padding(
        padding: const EdgeInsets.only(top: 8, bottom: 6),
        child: Text(
          '$label (${items.length})',
          style: const TextStyle(
            fontWeight: FontWeight.w800,
            color: AppColors.textPrimary,
          ),
        ),
      ),
      for (final d in items)
        Card(
          child: ListTile(
            onTap: () => context.push('/profile/distressed/${d.listingId}'),
            title: Text(d.title, maxLines: 2, overflow: TextOverflow.ellipsis),
            subtitle: Text(
              [
                if (d.location.isNotEmpty) d.location,
                Fmt.compactMoney(d.askingPrice),
                if (d.maxBid != null) 'My max ${Fmt.compactMoney(d.maxBid!)}',
                if (d.auctionDate != null) 'Auction ${Fmt.date(d.auctionDate)}',
              ].join(' · '),
            ),
            trailing: d.aiGrade == null
                ? null
                : CircleAvatar(
                    radius: 14,
                    backgroundColor: AppColors.navy,
                    child: Text(
                      d.aiGrade!,
                      style: const TextStyle(color: Colors.white, fontSize: 12),
                    ),
                  ),
          ),
        ),
    ];
  }
}
