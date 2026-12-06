import 'package:flutter/widgets.dart';

/// Tracks open popup routes (dialogs, bottom sheets, date pickers) so floating
/// overlays mounted above the navigator can get out of the way.
class PopupRouteObserver extends NavigatorObserver {
  final ValueNotifier<int> openPopups = ValueNotifier<int>(0);

  void _bump(int delta) {
    // Route callbacks fire mid-frame; defer so listeners can rebuild safely.
    WidgetsBinding.instance.addPostFrameCallback((_) {
      final next = openPopups.value + delta;
      openPopups.value = next < 0 ? 0 : next;
    });
  }

  @override
  void didPush(Route<dynamic> route, Route<dynamic>? previousRoute) {
    if (route is PopupRoute) _bump(1);
  }

  @override
  void didPop(Route<dynamic> route, Route<dynamic>? previousRoute) {
    if (route is PopupRoute) _bump(-1);
  }

  @override
  void didRemove(Route<dynamic> route, Route<dynamic>? previousRoute) {
    if (route is PopupRoute) _bump(-1);
  }
}

final popupRouteObserver = PopupRouteObserver();
