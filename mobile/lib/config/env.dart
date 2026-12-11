/// Runtime configuration. The API base URL defaults to production but can be
/// overridden at build/run time for local development, e.g.:
///
///   flutter run --dart-define=API_BASE_URL=http://10.0.2.2:3000
///
/// (10.0.2.2 is the host machine as seen from the Android emulator.)
class Env {
  const Env._();

  static const String apiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: 'https://investprop.io',
  );

  /// Base path for all tRPC procedure calls.
  static String get trpcBaseUrl => '$apiBaseUrl/trpc';

  /// True for Google Play / App Store builds (`--dart-define=STORE_BUILD=true`).
  /// Store builds hide links that sell digital plans outside the store's billing.
  static const bool storeBuild = bool.fromEnvironment('STORE_BUILD');
}
