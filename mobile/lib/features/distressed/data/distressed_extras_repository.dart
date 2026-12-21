import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api/trpc_client.dart';
import '../../../core/format.dart';
import '../../../core/providers.dart';

const kTrackerStages = <(String, String)>[
  ('INTERESTED', 'Interested'),
  ('VIEWING', 'Viewing'),
  ('DUE_DILIGENCE', 'Due diligence'),
  ('BID_PLACED', 'Bid placed'),
  ('WON', 'Won'),
  ('LOST', 'Lost'),
  ('PASSED', 'Passed'),
];

String trackerStageLabel(String stage) => kTrackerStages
    .firstWhere((s) => s.$1 == stage, orElse: () => (stage, stage))
    .$2;

List<String> _strings(dynamic v) =>
    v is List ? v.map((e) => e.toString()).toList() : <String>[];

class DistressedSavedSearch {
  DistressedSavedSearch({
    required this.id,
    required this.name,
    required this.provinces,
    required this.propertyTypes,
    required this.maxPrice,
    required this.minDiscountPct,
    required this.minAIGrade,
    required this.alertsEnabled,
  });

  final int id;
  final String name;
  final List<String> provinces;
  final List<String> propertyTypes;
  final double? maxPrice;
  final double? minDiscountPct;
  final String? minAIGrade;
  final bool alertsEnabled;

  factory DistressedSavedSearch.fromJson(Map<String, dynamic> json) =>
      DistressedSavedSearch(
        id: asInt(json['id']),
        name: asString(json['name'], 'Saved search'),
        provinces: _strings(json['provinces']),
        propertyTypes: _strings(json['propertyTypes']),
        maxPrice: json['maxPrice'] == null ? null : asDouble(json['maxPrice']),
        minDiscountPct: json['minDiscountPct'] == null
            ? null
            : asDouble(json['minDiscountPct']),
        minAIGrade: json['minAIGrade'] as String?,
        alertsEnabled: json['alertsEnabled'] != false,
      );
}

class TrackedDeal {
  TrackedDeal({
    required this.listingId,
    required this.stage,
    required this.notes,
    required this.maxBid,
    required this.title,
    required this.location,
    required this.askingPrice,
    required this.aiGrade,
    required this.auctionDate,
  });

  final int listingId;
  final String stage;
  final String? notes;
  final double? maxBid;
  final String title;
  final String location;
  final double askingPrice;
  final String? aiGrade;
  final DateTime? auctionDate;

  factory TrackedDeal.fromJson(Map<String, dynamic> json) {
    final l = json['listing'] is Map
        ? Map<String, dynamic>.from(json['listing'] as Map)
        : <String, dynamic>{};
    return TrackedDeal(
      listingId: asInt(json['listingId']),
      stage: asString(json['stage'], 'INTERESTED'),
      notes: json['notes'] as String?,
      maxBid: json['maxBid'] == null ? null : asDouble(json['maxBid']),
      title: asString(l['title'], 'Distressed listing'),
      location: [l['suburb'], l['city']]
          .where((s) => s is String && s.isNotEmpty)
          .join(', '),
      askingPrice: asDouble(l['askingPrice']),
      aiGrade: l['aiGrade'] as String?,
      auctionDate: asDate(l['auctionDate']),
    );
  }
}

class AuctionEntry {
  AuctionEntry({
    required this.id,
    required this.title,
    required this.location,
    required this.askingPrice,
    required this.aiGrade,
    required this.auctionDate,
    required this.auctionTime,
    required this.venue,
    required this.auctionType,
    required this.trackedStage,
  });

  final int id;
  final String title;
  final String location;
  final double askingPrice;
  final String? aiGrade;
  final DateTime? auctionDate;
  final String? auctionTime;
  final String? venue;
  final String? auctionType;
  final String? trackedStage;

  factory AuctionEntry.fromJson(Map<String, dynamic> json) => AuctionEntry(
    id: asInt(json['id']),
    title: asString(json['title'], 'Distressed listing'),
    location: [json['suburb'], json['city']]
        .where((s) => s is String && s.isNotEmpty)
        .join(', '),
    askingPrice: asDouble(json['askingPrice']),
    aiGrade: json['aiGrade'] as String?,
    auctionDate: asDate(json['auctionDate']),
    auctionTime: json['auctionTime'] as String?,
    venue: json['auctionVenue'] as String?,
    auctionType: json['auctionType'] as String?,
    trackedStage: json['trackedStage'] as String?,
  );
}

class PhotoCheck {
  PhotoCheck({
    required this.score,
    required this.label,
    required this.summary,
    required this.issues,
    required this.renovationLow,
    required this.renovationHigh,
    required this.caveat,
  });

  final int score;
  final String label;
  final String summary;
  final List<String> issues;
  final double? renovationLow;
  final double? renovationHigh;
  final String caveat;

  factory PhotoCheck.fromJson(Map<String, dynamic> json) => PhotoCheck(
    score: asInt(json['conditionScore']),
    label: asString(json['conditionLabel'], ''),
    summary: asString(json['summary'], ''),
    issues: _strings(json['issues']),
    renovationLow: json['estimatedRenovationLow'] == null
        ? null
        : asDouble(json['estimatedRenovationLow']),
    renovationHigh: json['estimatedRenovationHigh'] == null
        ? null
        : asDouble(json['estimatedRenovationHigh']),
    caveat: asString(json['caveat'], ''),
  );
}

class DistressedExtrasRepository {
  DistressedExtrasRepository(this._client);

  final TrpcClient _client;

  Map<String, dynamic> _map(dynamic data) =>
      data is Map ? Map<String, dynamic>.from(data) : <String, dynamic>{};

  Future<List<DistressedSavedSearch>> savedSearches() async {
    final data = _map(await _client.query('getMyDistressedSavedSearches'));
    final raw = data['searches'];
    return raw is List
        ? raw
              .whereType<Map>()
              .map(
                (e) => DistressedSavedSearch.fromJson(
                  Map<String, dynamic>.from(e),
                ),
              )
              .toList()
        : [];
  }

  Future<void> saveSearch({
    int? id,
    required String name,
    List<String> provinces = const [],
    List<String> propertyTypes = const [],
    double? maxPrice,
    double? minDiscountPct,
    String? minAIGrade,
    bool alertsEnabled = true,
  }) async {
    await _client.mutation(
      'saveDistressedSearch',
      input: {
        if (id != null) 'id': id,
        'name': name,
        'provinces': provinces,
        'propertyTypes': propertyTypes,
        'maxPrice': maxPrice,
        'minDiscountPct': minDiscountPct,
        'minAIGrade': minAIGrade,
        'alertsEnabled': alertsEnabled,
      },
    );
  }

  Future<void> deleteSearch(int id) async {
    await _client.mutation('deleteDistressedSearch', input: {'id': id});
  }

  Future<List<TrackedDeal>> trackedDeals() async {
    final data = _map(await _client.query('getMyDistressedTrackedDeals'));
    final raw = data['deals'];
    return raw is List
        ? raw
              .whereType<Map>()
              .map((e) => TrackedDeal.fromJson(Map<String, dynamic>.from(e)))
              .toList()
        : [];
  }

  Future<Map<String, dynamic>?> trackedDeal(int listingId) async {
    final data = _map(
      await _client.query(
        'getMyDistressedTrackedDeal',
        input: {'listingId': listingId},
      ),
    );
    final deal = data['deal'];
    return deal is Map ? Map<String, dynamic>.from(deal) : null;
  }

  Future<void> upsertTracked({
    required int listingId,
    required String stage,
    String? notes,
    double? maxBid,
  }) async {
    await _client.mutation(
      'upsertDistressedTrackedDeal',
      input: {
        'listingId': listingId,
        'stage': stage,
        'notes': (notes ?? '').trim().isEmpty ? null : notes!.trim(),
        'maxBid': maxBid,
      },
    );
  }

  Future<void> removeTracked(int listingId) async {
    await _client.mutation(
      'removeDistressedTrackedDeal',
      input: {'listingId': listingId},
    );
  }

  Future<List<AuctionEntry>> auctionCalendar({int days = 90}) async {
    final data = _map(
      await _client.query(
        'getDistressedAuctionCalendar',
        input: {'days': days},
      ),
    );
    final raw = data['auctions'];
    return raw is List
        ? raw
              .whereType<Map>()
              .map((e) => AuctionEntry.fromJson(Map<String, dynamic>.from(e)))
              .toList()
        : [];
  }

  Future<PhotoCheck> checkPhoto(int listingId) async {
    final data = await _client.mutation(
      'assessSubscriberDistressedPhoto',
      input: {'listingId': listingId},
    );
    return PhotoCheck.fromJson(_map(data));
  }
}

final distressedExtrasRepositoryProvider = Provider<DistressedExtrasRepository>(
  (ref) => DistressedExtrasRepository(ref.watch(trpcClientProvider)),
);

final distressedSavedSearchesProvider =
    FutureProvider.autoDispose<List<DistressedSavedSearch>>(
      (ref) => ref.watch(distressedExtrasRepositoryProvider).savedSearches(),
    );

final distressedTrackedDealsProvider =
    FutureProvider.autoDispose<List<TrackedDeal>>(
      (ref) => ref.watch(distressedExtrasRepositoryProvider).trackedDeals(),
    );

final distressedAuctionCalendarProvider =
    FutureProvider.autoDispose<List<AuctionEntry>>(
      (ref) => ref.watch(distressedExtrasRepositoryProvider).auctionCalendar(),
    );
