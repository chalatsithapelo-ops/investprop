import 'package:flutter_riverpod/flutter_riverpod.dart';

import '../../../core/api/trpc_client.dart';
import '../../../core/providers.dart';

typedef Json = Map<String, dynamic>;

Json _asMap(dynamic v) => v is Map ? Map<String, dynamic>.from(v) : <String, dynamic>{};

List<Json> asJsonList(dynamic v) =>
    v is List ? v.map(_asMap).toList() : const <Json>[];

/// Thin wrapper over the role-portal tRPC procedures (compliance officer,
/// conveyancer, bond originator). Payloads stay as JSON maps because the
/// screens only render them.
class PortalRepository {
  PortalRepository(this._client);

  final TrpcClient _client;

  Future<Json> _q(String proc, [Json? input]) async =>
      _asMap(await _client.query(proc, input: input));

  Future<dynamic> _m(String proc, Json input) =>
      _client.mutation(proc, input: input);

  // ── Compliance officer ──
  Future<Json> complianceAudit() => _q('getComplianceAudit');

  Future<Json> financeOverview({required String from, required String to}) =>
      _q('getComplianceFinanceOverview', {'from': from, 'to': to});

  Future<Json> transactionFeed({
    required String from,
    required String to,
    List<String> kinds = const [],
    double? minAmount,
    String? search,
  }) => _q('getComplianceTransactionFeed', {
    'from': from,
    'to': to,
    'limit': 150,
    if (kinds.isNotEmpty) 'kinds': kinds,
    if (minAmount != null) 'minAmount': minAmount,
    if (search != null && search.trim().isNotEmpty) 'search': search.trim(),
  });

  Future<Json> signOff({
    required String from,
    required String to,
    required String opinion,
    required String notes,
  }) async => _asMap(
    await _m('signOffFinancialPeriod', {
      'from': from,
      'to': to,
      'opinion': opinion,
      'notes': notes,
    }),
  );

  Future<Json> actions() => _q('getComplianceActions', {'status': 'ALL'});

  Future<void> setActionStatus(Json action, String status) => _m(
    'upsertComplianceAction',
    {
      'id': action['id'],
      'title': action['title'],
      'area': action['area'],
      'severity': action['severity'],
      'status': status,
      if (action['sourceRef'] != null) 'sourceRef': action['sourceRef'],
      if (action['owner'] != null) 'owner': action['owner'],
      if (action['dueDate'] != null) 'dueDate': action['dueDate'],
      if (action['note'] != null) 'note': action['note'],
    },
  );

  Future<void> raiseAction({
    required String title,
    required String area,
    required String severity,
    String? sourceRef,
    String? note,
  }) => _m('upsertComplianceAction', {
    'title': title,
    'area': area,
    'severity': severity,
    'status': 'OPEN',
    if (sourceRef != null) 'sourceRef': sourceRef,
    if (note != null) 'note': note,
  });

  Future<Json> obligations() => _q('getComplianceObligations');

  Future<void> completeObligation(int id) =>
      _m('completeComplianceObligation', {'id': id});

  Future<Json> cases() => _q('getComplianceCases', {'caseType': 'ALL'});

  // ── Follow the money & complaints ──
  Future<Json> traceMoney(String query) => _q('traceMoney', {'query': query});

  Future<Json> caseDetail(int caseId) =>
      _q('getComplianceCaseDetail', {'caseId': caseId});

  Future<void> addCaseEvent({
    required int caseId,
    required String kind,
    String message = '',
    bool visibleToInvestor = false,
    String? status,
    Json? linkRef,
  }) => _m('addComplianceCaseEvent', {
    'caseId': caseId,
    'kind': kind,
    'message': message,
    'visibleToInvestor': visibleToInvestor,
    if (status != null) 'status': status,
    if (linkRef != null) 'linkRef': linkRef,
  });

  Future<Json> myMoneyReferences() => _q('getMyMoneyReferences');

  Future<Json> myComplaints() => _q('getMyComplaints');

  Future<void> submitComplaint({
    required String title,
    required String description,
    required String category,
    double? amountDisputed,
    List<Json> relatedRefs = const [],
  }) => _m('submitComplaint', {
    'title': title,
    'description': description,
    'category': category,
    'channel': 'APP',
    if (amountDisputed != null) 'amountDisputed': amountDisputed,
    'relatedRefs': relatedRefs,
  });

  Future<void> replyToComplaint(int caseId, String message) =>
      _m('replyToComplaint', {'caseId': caseId, 'message': message});

  Future<List<Json>> reports() async {
    final raw = await _client.query('getComplianceReports');
    return asJsonList(raw);
  }

  // ── Conveyancer ──
  Future<Json> conveyancingQueue() => _q('getConveyancingQueue');

  Future<Json> conveyancingMatter(int id) =>
      _q('getConveyancingMatter', {'acquisitionId': id});

  Future<void> setChecklistStatus(int itemId, String status) =>
      _m('updateConveyancingChecklistItem', {
        'itemId': itemId,
        'status': status,
      });

  Future<Json> recordTrust({
    required int acquisitionId,
    required String direction,
    required double amount,
    required String reference,
    String? payee,
  }) async => _asMap(
    await _m('recordConveyancingTrustMovement', {
      'acquisitionId': acquisitionId,
      'direction': direction,
      'amount': amount,
      'reference': reference,
      if (payee != null && payee.isNotEmpty) 'payee': payee,
    }),
  );

  Future<void> setMatterStatus(int acquisitionId, String status) =>
      _m('updateConveyancingMatter', {
        'acquisitionId': acquisitionId,
        'transferStatus': status,
      });

  // ── Bond originator ──
  Future<Json> originatorApplications() => _q('getOriginatorApplications');

  Future<Json> originatorDashboard() => _q('getOriginatorDashboard');

  Future<Json> partnerLeads() => _q('getMyPartnerLeads');

  Future<void> acknowledge(int id) =>
      _m('originatorAcknowledgeApplication', {'id': id});

  Future<void> decline(int id) =>
      _m('originatorSubmitOffers', {'id': id, 'decline': true});

  Future<void> submitOffer(int id, Json offer) => _m('originatorSubmitOffers', {
    'id': id,
    'offers': [offer],
  });

  Future<void> requestDocuments(int id, String message) =>
      _m('originatorRequestDocuments', {'id': id, 'message': message});

  Future<void> updateStage(int id, String stage, {String? note}) =>
      _m('originatorUpdateStage', {
        'id': id,
        'stage': stage,
        if (note != null && note.trim().isNotEmpty) 'note': note.trim(),
      });
}

final portalRepositoryProvider = Provider<PortalRepository>(
  (ref) => PortalRepository(ref.watch(trpcClientProvider)),
);

// Compliance
final complianceAuditProvider = FutureProvider.autoDispose<Json>(
  (ref) => ref.watch(portalRepositoryProvider).complianceAudit(),
);
final complianceActionsProvider = FutureProvider.autoDispose<Json>(
  (ref) => ref.watch(portalRepositoryProvider).actions(),
);
final complianceObligationsProvider = FutureProvider.autoDispose<Json>(
  (ref) => ref.watch(portalRepositoryProvider).obligations(),
);
final complianceCasesProvider = FutureProvider.autoDispose<Json>(
  (ref) => ref.watch(portalRepositoryProvider).cases(),
);
final complianceReportsProvider = FutureProvider.autoDispose<List<Json>>(
  (ref) => ref.watch(portalRepositoryProvider).reports(),
);
final myComplaintsProvider = FutureProvider.autoDispose<Json>(
  (ref) => ref.watch(portalRepositoryProvider).myComplaints(),
);
final myMoneyReferencesProvider = FutureProvider.autoDispose<Json>(
  (ref) => ref.watch(portalRepositoryProvider).myMoneyReferences(),
);

// Conveyancer
final conveyancingQueueProvider = FutureProvider.autoDispose<Json>(
  (ref) => ref.watch(portalRepositoryProvider).conveyancingQueue(),
);
final conveyancingMatterProvider = FutureProvider.autoDispose.family<Json, int>(
  (ref, id) => ref.watch(portalRepositoryProvider).conveyancingMatter(id),
);

// Originator
final originatorApplicationsProvider = FutureProvider.autoDispose<Json>(
  (ref) => ref.watch(portalRepositoryProvider).originatorApplications(),
);
final originatorDashboardProvider = FutureProvider.autoDispose<Json>(
  (ref) => ref.watch(portalRepositoryProvider).originatorDashboard(),
);
final partnerLeadsProvider = FutureProvider.autoDispose<Json>(
  (ref) => ref.watch(portalRepositoryProvider).partnerLeads(),
);
