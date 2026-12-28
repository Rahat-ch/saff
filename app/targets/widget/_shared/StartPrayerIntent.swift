import AppIntents
import Foundation

/// Opens Saff at saff://pray, which starts a prayer recording.
///
/// Lives in _shared so it compiles into both the app and the widget
/// extension. With openAppWhenRun, the system runs perform() in the app
/// process, so the app target must contain the intent too.
/// saff://pray, or saff-dev://pray in Saff Dev (bundle id com.rahatcodes.saff.dev[.widget]), so each app's widget
/// opens its own app.
let prayURL = URL(string: (Bundle.main.bundleIdentifier ?? "").contains(".saff.dev") ? "saff-dev://pray" : "saff://pray")!

@available(iOS 18.0, *)
struct StartPrayerIntent: AppIntent {
  static let title: LocalizedStringResource = "Start prayer"
  static let description = IntentDescription("Opens Saff and starts recording the prayer.")
  static let isDiscoverable = true
  static let openAppWhenRun: Bool = true

  @MainActor
  func perform() async throws -> some IntentResult & OpensIntent {
    .result(opensIntent: OpenURLIntent(prayURL))
  }
}
