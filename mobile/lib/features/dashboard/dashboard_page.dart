import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_svg/flutter_svg.dart';
import 'package:go_router/go_router.dart';

import '../../config/build_info.dart';
import '../../config/env.dart';
import '../../config/theme.dart';
import '../../core/format.dart';
import '../auth/application/auth_controller.dart';
import '../opportunities/data/opportunities_repository.dart';
import '../opportunities/presentation/opportunity_card.dart';
import '../owner/data/owner_repository.dart';
import '../owner/domain/sale_proposal.dart';
import '../portfolio/data/portfolio_repository.dart';
import '../portals/presentation/compliance_pages.dart';
import '../portals/presentation/conveyancer_pages.dart';
import '../portals/presentation/originator_pages.dart';

class DashboardPage extends ConsumerWidget {
  const DashboardPage({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final user = ref.watch(authControllerProvider).user;
    if (user?.isComplianceOfficer == true) return const ComplianceAuditPage();
    if (user?.isConveyancer == true) return const ConveyancerMattersPage();
    if (user?.isBondOriginator == true) return const OriginatorQueuePage();
    if (user?.isPropertyOwner == true) {
      return const _OwnerDashboard();
    }
    final portfolio = ref.watch(portfolioProvider);
    final opportunities = ref.watch(opportunitiesProvider);

    return Scaffold(
      body: RefreshIndicator(
        onRefresh: () async {
          ref.invalidate(portfolioProvider);
          ref.invalidate(opportunitiesProvider);
          await Future.wait([
            ref.read(portfolioProvider.future),
            ref.read(opportunitiesProvider.future),
          ]);
        },
        child: CustomScrollView(
          slivers: [
            SliverAppBar(
              pinned: true,
              backgroundColor: AppColors.navy,
              leading: const Padding(
                padding: EdgeInsets.only(left: 12),
                child: _AppBarLogo(),
              ),
              title: Text('Hi, ${_firstName(user?.name)}'),
              actions: const [_BuildBadge()],
            ),
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    portfolio.when(
                      data: (summary) => _ValueCard(
                        value: Fmt.money(summary.totalValue),
                        invested: summary.totalInvested,
                        distributed: summary.totalDistributed,
                      ),
                      loading: () => const _ValueCardSkeleton(),
                      error: (_, __) => const _ValueCard(
                        value: 'R0',
                        invested: 0,
                        distributed: 0,
                      ),
                    ),
                    const SizedBox(height: 16),
                    _MarketQuickAction(
                      onTap: () => context.push('/portfolio/marketplace'),
                    ),
                    const SizedBox(height: 12),
                    _MarketQuickAction(
                      onTap: () => context.push('/profile/distressed'),
                      icon: Icons.gavel,
                      title: 'Distressed Property Finder',
                      subtitle:
                          'Auction and sheriff-sale deals, saved searches with alerts.',
                    ),
                    const SizedBox(height: 8),
                    Row(
                      children: [
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: () =>
                                context.push('/profile/distressed-tracker'),
                            icon: const Icon(Icons.work_outline, size: 18),
                            label: const Text('Deal tracker'),
                          ),
                        ),
                        const SizedBox(width: 8),
                        Expanded(
                          child: OutlinedButton.icon(
                            onPressed: () =>
                                context.push('/profile/distressed-calendar'),
                            icon: const Icon(Icons.event_outlined, size: 18),
                            label: const Text('Auction calendar'),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 12),
                    Card(
                      child: Column(
                        children: [
                          ListTile(
                            leading: const Icon(Icons.account_balance_outlined),
                            title: const Text('Home-loan prequalification'),
                            subtitle: const Text(
                              'Check affordability and apply to major banks',
                            ),
                            trailing: const Icon(Icons.chevron_right),
                            onTap: () => context.push('/profile/prequalify'),
                          ),
                          ListTile(
                            leading: const Icon(Icons.folder_outlined),
                            title: const Text('My home-loan applications'),
                            trailing: const Icon(Icons.chevron_right),
                            onTap: () => context.push('/profile/home-loan'),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 24),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text(
                          'Featured opportunities',
                          style: TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.w700,
                            color: AppColors.textPrimary,
                          ),
                        ),
                        TextButton(
                          onPressed: () => context.go('/opportunities'),
                          child: const Text('See all'),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    opportunities.when(
                      data: (items) {
                        if (items.isEmpty) {
                          return const Padding(
                            padding: EdgeInsets.symmetric(vertical: 24),
                            child: Text(
                              'No open opportunities right now.',
                              style: TextStyle(color: AppColors.textSecondary),
                            ),
                          );
                        }
                        final featured = items.take(3).toList();
                        return Column(
                          children: [
                            for (final opp in featured)
                              Padding(
                                padding: const EdgeInsets.only(bottom: 16),
                                child: OpportunityCard(
                                  opportunity: opp,
                                  onTap: () =>
                                      context.push('/opportunities/${opp.id}'),
                                ),
                              ),
                          ],
                        );
                      },
                      loading: () => const Padding(
                        padding: EdgeInsets.symmetric(vertical: 40),
                        child: Center(child: CircularProgressIndicator()),
                      ),
                      error: (e, __) => Padding(
                        padding: const EdgeInsets.symmetric(vertical: 24),
                        child: Text(
                          '$e',
                          style: const TextStyle(
                            color: AppColors.textSecondary,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  String _firstName(String? name) {
    if (name == null || name.trim().isEmpty) return 'there';
    return name.trim().split(RegExp(r'\s+')).first;
  }
}

/// Home screen shown to property owners: welcome, deal summary and a CTA to
/// submit a new property for sale.
class _OwnerDashboard extends ConsumerWidget {
  const _OwnerDashboard();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final user = ref.watch(authControllerProvider).user;
    final proposals = ref.watch(myProposalsProvider);
    return Scaffold(
      body: RefreshIndicator(
        onRefresh: () => ref.refresh(myProposalsProvider.future),
        child: CustomScrollView(
          slivers: [
            SliverAppBar(
              pinned: true,
              backgroundColor: AppColors.navy,
              leading: const Padding(
                padding: EdgeInsets.only(left: 12),
                child: _AppBarLogo(),
              ),
              title: Text('Hi, ${_first(user?.name)}'),
              actions: const [_BuildBadge()],
            ),
            SliverToBoxAdapter(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Container(
                      width: double.infinity,
                      padding: const EdgeInsets.all(20),
                      decoration: BoxDecoration(
                        gradient: const LinearGradient(
                          colors: [AppColors.navy, AppColors.navyLight],
                          begin: Alignment.topLeft,
                          end: Alignment.bottomRight,
                        ),
                        borderRadius: BorderRadius.circular(20),
                      ),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text(
                            'Sell your property to Investprop',
                            style: TextStyle(
                              color: Colors.white,
                              fontSize: 20,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const SizedBox(height: 8),
                          const Text(
                            'Submit a property or land for a cash offer, joint '
                            'venture or development partnership.',
                            style: TextStyle(
                              color: Colors.white70,
                              height: 1.4,
                            ),
                          ),
                          const SizedBox(height: 16),
                          FilledButton.icon(
                            style: FilledButton.styleFrom(
                              backgroundColor: AppColors.gold,
                              foregroundColor: AppColors.navy,
                            ),
                            onPressed: () => context.go('/opportunities'),
                            icon: const Icon(Icons.add_business),
                            label: const Text('Submit a property'),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 16),
                    InkWell(
                      onTap: () => context.push('/land-partnership'),
                      borderRadius: BorderRadius.circular(16),
                      child: Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(16),
                        decoration: BoxDecoration(
                          color: AppColors.surface,
                          borderRadius: BorderRadius.circular(16),
                          border: Border.all(color: AppColors.gold),
                        ),
                        child: Row(
                          children: [
                            Container(
                              width: 44,
                              height: 44,
                              decoration: BoxDecoration(
                                color: AppColors.gold.withValues(alpha: 0.18),
                                borderRadius: BorderRadius.circular(12),
                              ),
                              child: const Icon(
                                Icons.landscape,
                                color: AppColors.gold,
                              ),
                            ),
                            const SizedBox(width: 14),
                            const Expanded(
                              child: Column(
                                crossAxisAlignment: CrossAxisAlignment.start,
                                children: [
                                  Text(
                                    'Partner My Property',
                                    style: TextStyle(
                                      fontSize: 15,
                                      fontWeight: FontWeight.w700,
                                      color: AppColors.textPrimary,
                                    ),
                                  ),
                                  SizedBox(height: 3),
                                  Text(
                                    'Keep 20% equity — contribute your property '
                                    'or land into an SPV to develop, renovate '
                                    'or flip. We fund and do everything.',
                                    style: TextStyle(
                                      fontSize: 12.5,
                                      color: AppColors.textSecondary,
                                    ),
                                  ),
                                ],
                              ),
                            ),
                            const SizedBox(width: 8),
                            const Icon(
                              Icons.chevron_right,
                              color: AppColors.gold,
                            ),
                          ],
                        ),
                      ),
                    ),
                    const SizedBox(height: 24),
                    Row(
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        const Text(
                          'Your recent deals',
                          style: TextStyle(
                            fontSize: 18,
                            fontWeight: FontWeight.w700,
                            color: AppColors.textPrimary,
                          ),
                        ),
                        TextButton(
                          onPressed: () => context.go('/portfolio'),
                          child: const Text('See all'),
                        ),
                      ],
                    ),
                    const SizedBox(height: 8),
                    proposals.when(
                      data: (items) {
                        if (items.isEmpty) {
                          return const Padding(
                            padding: EdgeInsets.symmetric(vertical: 24),
                            child: Text(
                              'You have not submitted any properties yet.',
                              style: TextStyle(color: AppColors.textSecondary),
                            ),
                          );
                        }
                        return Column(
                          children: [
                            for (final p in items.take(3))
                              _OwnerDealTile(proposal: p),
                          ],
                        );
                      },
                      loading: () => const Padding(
                        padding: EdgeInsets.symmetric(vertical: 40),
                        child: Center(child: CircularProgressIndicator()),
                      ),
                      error: (e, __) => Padding(
                        padding: const EdgeInsets.symmetric(vertical: 24),
                        child: Text(
                          '$e',
                          style: const TextStyle(
                            color: AppColors.textSecondary,
                          ),
                        ),
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }

  String _first(String? name) {
    if (name == null || name.trim().isEmpty) return 'there';
    return name.trim().split(RegExp(r'\s+')).first;
  }
}

/// Small build-ID chip in the dashboard app bar so you can confirm at a glance
/// which APK build is installed. The value is stamped by build-mobile.ps1.
class _BuildBadge extends StatelessWidget {
  const _BuildBadge();

  @override
  Widget build(BuildContext context) {
    if (Env.storeBuild) return const SizedBox.shrink();
    return Center(
      child: Padding(
        padding: const EdgeInsets.only(right: 14),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
          decoration: BoxDecoration(
            color: Colors.white.withValues(alpha: 0.14),
            borderRadius: BorderRadius.circular(999),
          ),
          child: Text(
            kBuildId,
            style: const TextStyle(
              color: Colors.white,
              fontSize: 11,
              fontWeight: FontWeight.w600,
              letterSpacing: 0.2,
            ),
          ),
        ),
      ),
    );
  }
}

class _AppBarLogo extends StatelessWidget {
  const _AppBarLogo();

  @override
  Widget build(BuildContext context) {
    return Center(
      child: Container(
        height: 34,
        width: 34,
        padding: const EdgeInsets.all(4),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(9),
        ),
        child: SvgPicture.asset(
          'assets/investprop-icon.svg',
          semanticsLabel: 'InvestProp',
        ),
      ),
    );
  }
}

class _OwnerDealTile extends StatelessWidget {
  const _OwnerDealTile({required this.proposal});

  final SaleProposal proposal;

  Color get _statusColor => switch (proposal.status) {
    SaleProposalStatus.accepted => AppColors.success,
    SaleProposalStatus.rejected => AppColors.danger,
    SaleProposalStatus.withdrawn => AppColors.textSecondary,
    SaleProposalStatus.underReview => AppColors.gold,
    SaleProposalStatus.pending => AppColors.navyLight,
  };

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: AppColors.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: AppColors.border),
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  proposal.title,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: const TextStyle(
                    fontWeight: FontWeight.w700,
                    color: AppColors.textPrimary,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  Fmt.money(proposal.askingPrice),
                  style: const TextStyle(color: AppColors.textSecondary),
                ),
              ],
            ),
          ),
          Container(
            padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
            decoration: BoxDecoration(
              color: _statusColor.withValues(alpha: 0.15),
              borderRadius: BorderRadius.circular(20),
            ),
            child: Text(
              proposal.status.label,
              style: TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w700,
                color: _statusColor,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _MarketQuickAction extends StatelessWidget {
  const _MarketQuickAction({
    required this.onTap,
    this.icon = Icons.storefront,
    this.title = 'Live Share Market',
    this.subtitle =
        'See shares on sale now — buy, place an offer or sell yours.',
  });

  final VoidCallback onTap;
  final IconData icon;
  final String title;
  final String subtitle;

  @override
  Widget build(BuildContext context) {
    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(14),
        child: Ink(
          decoration: BoxDecoration(
            gradient: const LinearGradient(
              colors: [AppColors.navy, AppColors.navyLight],
            ),
            borderRadius: BorderRadius.circular(14),
          ),
          padding: const EdgeInsets.all(16),
          child: Row(
            children: [
              Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(
                  color: AppColors.gold.withValues(alpha: 0.2),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Icon(icon, color: AppColors.gold),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      title,
                      style: const TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                        color: Colors.white,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      subtitle,
                      style: const TextStyle(
                        fontSize: 12,
                        color: Colors.white70,
                        height: 1.3,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              const Icon(Icons.chevron_right, color: Colors.white70),
            ],
          ),
        ),
      ),
    );
  }
}

class _ValueCard extends StatelessWidget {
  const _ValueCard({
    required this.value,
    required this.invested,
    required this.distributed,
  });

  final String value;
  final double invested;
  final double distributed;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        gradient: const LinearGradient(
          colors: [AppColors.navy, AppColors.navyLight],
          begin: Alignment.topLeft,
          end: Alignment.bottomRight,
        ),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          const Text(
            'Portfolio value',
            style: TextStyle(color: Colors.white70),
          ),
          const SizedBox(height: 6),
          Text(
            value,
            style: const TextStyle(
              color: Colors.white,
              fontSize: 30,
              fontWeight: FontWeight.w800,
            ),
          ),
          const Divider(color: Colors.white24, height: 28),
          Row(
            children: [
              Expanded(
                child: _MiniStat(
                  label: 'Invested',
                  value: Fmt.compactMoney(invested),
                ),
              ),
              Expanded(
                child: _MiniStat(
                  label: 'Distributed',
                  value: Fmt.compactMoney(distributed),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }
}

class _MiniStat extends StatelessWidget {
  const _MiniStat({required this.label, required this.value});

  final String label;
  final String value;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          value,
          style: const TextStyle(
            color: Colors.white,
            fontSize: 18,
            fontWeight: FontWeight.w700,
          ),
        ),
        const SizedBox(height: 2),
        Text(
          label,
          style: const TextStyle(color: Colors.white60, fontSize: 12),
        ),
      ],
    );
  }
}

class _ValueCardSkeleton extends StatelessWidget {
  const _ValueCardSkeleton();

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      height: 150,
      decoration: BoxDecoration(
        color: AppColors.navyLight,
        borderRadius: BorderRadius.circular(20),
      ),
      child: const Center(
        child: CircularProgressIndicator(color: Colors.white),
      ),
    );
  }
}
