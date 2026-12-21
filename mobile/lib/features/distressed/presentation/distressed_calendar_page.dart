import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';
import 'package:url_launcher/url_launcher.dart';

import '../../../config/theme.dart';
import '../../../core/api/api_exception.dart';
import '../../../core/format.dart';
import '../data/distressed_extras_repository.dart';

class DistressedCalendarPage extends ConsumerWidget {
  const DistressedCalendarPage({super.key});

  String _ymd(DateTime d) =>
      '${d.year.toString().padLeft(4, '0')}${d.month.toString().padLeft(2, '0')}${d.day.toString().padLeft(2, '0')}';

  Future<void> _addToCalendar(BuildContext context, AuctionEntry a) async {
    final day = a.auctionDate;
    if (day == null) return;
    final start = DateTime(day.year, day.month, day.day);
    final end = start.add(const Duration(days: 1));
    final details = [
      if ((a.auctionTime ?? '').isNotEmpty) 'Time: ${a.auctionTime}',
      'Asking ${Fmt.money(a.askingPrice)}',
      if ((a.auctionType ?? '').isNotEmpty) a.auctionType!,
    ].join('\n');
    final uri = Uri.https('calendar.google.com', '/calendar/render', {
      'action': 'TEMPLATE',
      'text': 'Auction: ${a.title}',
      'dates': '${_ymd(start)}/${_ymd(end)}',
      'details': details,
      if ((a.venue ?? '').isNotEmpty) 'location': a.venue!,
    });
    final ok = await launchUrl(uri, mode: LaunchMode.externalApplication);
    if (!ok && context.mounted) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Could not open your calendar.')),
      );
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final auctions = ref.watch(distressedAuctionCalendarProvider);
    return Scaffold(
      appBar: AppBar(title: const Text('Auction calendar')),
      body: RefreshIndicator(
        onRefresh: () async =>
            ref.refresh(distressedAuctionCalendarProvider.future),
        child: auctions.when(
          loading: () => const Center(child: CircularProgressIndicator()),
          error: (e, _) => ListView(
            children: [
              const SizedBox(height: 120),
              Center(
                child: Padding(
                  padding: const EdgeInsets.all(24),
                  child: Text(
                    e is ApiException
                        ? e.message
                        : 'Could not load the auction calendar.',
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
                    child: Text(
                      'No auctions scheduled in the next 90 days.',
                      style: TextStyle(color: AppColors.textSecondary),
                    ),
                  ),
                ],
              );
            }
            return ListView.separated(
              padding: const EdgeInsets.all(16),
              itemCount: list.length,
              separatorBuilder: (_, __) => const SizedBox(height: 10),
              itemBuilder: (context, i) {
                final a = list[i];
                return Card(
                  child: ListTile(
                    onTap: () => context.push('/profile/distressed/${a.id}'),
                    title: Text(
                      a.title,
                      maxLines: 2,
                      overflow: TextOverflow.ellipsis,
                    ),
                    subtitle: Text(
                      [
                        Fmt.date(a.auctionDate),
                        if ((a.auctionTime ?? '').isNotEmpty) a.auctionTime!,
                        if (a.location.isNotEmpty) a.location,
                        Fmt.compactMoney(a.askingPrice),
                        if (a.trackedStage != null)
                          'Tracking: ${trackerStageLabel(a.trackedStage!)}',
                      ].join(' · '),
                    ),
                    trailing: IconButton(
                      tooltip: 'Add to calendar',
                      icon: const Icon(Icons.event_available_outlined),
                      onPressed: () => _addToCalendar(context, a),
                    ),
                  ),
                );
              },
            );
          },
        ),
      ),
    );
  }
}
