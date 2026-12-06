import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:go_router/go_router.dart';

import '../../config/theme.dart';
import '../auth/application/auth_controller.dart';
import '../notifications/data/notifications_repository.dart';

/// Bottom-navigation scaffold that hosts the main tabs. The
/// [StatefulNavigationShell] preserves each tab's navigation state. Labels
/// adapt to the signed-in user's role (investor vs property owner).
class HomeShell extends ConsumerWidget {
  const HomeShell({super.key, required this.navigationShell});

  final StatefulNavigationShell navigationShell;

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final unread = ref.watch(unreadCountProvider);
    final user = ref.watch(authControllerProvider).user;
    final isOwner = user?.isPropertyOwner == true;

    // Role portals reuse the same three tabs with their own labels.
    final List<(IconData, IconData, String)> tabs =
        user?.isComplianceOfficer == true
        ? [
            (Icons.shield_outlined, Icons.shield, 'Audit'),
            (Icons.account_balance_outlined, Icons.account_balance, 'Finance'),
            (Icons.fact_check_outlined, Icons.fact_check, 'Registers'),
          ]
        : user?.isConveyancer == true
        ? [
            (Icons.gavel_outlined, Icons.gavel, 'Matters'),
            (Icons.savings_outlined, Icons.savings, 'Trust'),
            (Icons.event_outlined, Icons.event, 'Deadlines'),
          ]
        : user?.isBondOriginator == true
        ? [
            (Icons.inbox_outlined, Icons.inbox, 'Queue'),
            (Icons.trending_up_outlined, Icons.trending_up, 'Pipeline'),
            (Icons.people_outline, Icons.people, 'Leads'),
          ]
        : [
            (Icons.dashboard_outlined, Icons.dashboard, 'Home'),
            (
              isOwner ? Icons.sell_outlined : Icons.explore_outlined,
              isOwner ? Icons.sell : Icons.explore,
              isOwner ? 'Sell' : 'Invest',
            ),
            (
              isOwner ? Icons.receipt_long_outlined : Icons.pie_chart_outline,
              isOwner ? Icons.receipt_long : Icons.pie_chart,
              isOwner ? 'My deals' : 'Portfolio',
            ),
          ];

    return Scaffold(
      body: navigationShell,
      bottomNavigationBar: NavigationBar(
        selectedIndex: navigationShell.currentIndex,
        onDestinationSelected: (index) => navigationShell.goBranch(
          index,
          initialLocation: index == navigationShell.currentIndex,
        ),
        indicatorColor: AppColors.gold.withValues(alpha: 0.25),
        destinations: [
          for (final t in tabs)
            NavigationDestination(
              icon: Icon(t.$1),
              selectedIcon: Icon(t.$2),
              label: t.$3,
            ),
          NavigationDestination(
            icon: _NotificationIcon(unread: unread, filled: false),
            selectedIcon: _NotificationIcon(unread: unread, filled: true),
            label: 'Alerts',
          ),
          const NavigationDestination(
            icon: Icon(Icons.person_outline),
            selectedIcon: Icon(Icons.person),
            label: 'Profile',
          ),
        ],
      ),
    );
  }
}

class _NotificationIcon extends StatelessWidget {
  const _NotificationIcon({required this.unread, required this.filled});

  final int unread;
  final bool filled;

  @override
  Widget build(BuildContext context) {
    final icon = Icon(
      filled ? Icons.notifications : Icons.notifications_outlined,
    );
    if (unread <= 0) return icon;
    return Badge(
      label: Text(unread > 99 ? '99+' : '$unread'),
      backgroundColor: AppColors.danger,
      child: icon,
    );
  }
}
