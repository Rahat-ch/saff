import AppIntents
import Foundation

/// Opens Saff at saff://pray, which starts a prayer recording.
///
/// Lives in _shared so it compiles into both the app and the widget
/// extension. With openAppWhenRun, the system runs perform() in the app
/// process, so the app target must contain the intent too.
@available(iOS 18.0, *)
struct StartPrayerIntent: AppIntent {
  static let title: LocalizedStringResource = "Start prayer"
  static let description = IntentDescription("Opens Saff and starts recording the prayer.")
  static let isDiscoverable = true
  static let openAppWhenRun: Bool = true

  @MainActor
  func perform() async throws -> some IntentResult & OpensIntent {
    .result(opensIntent: OpenURLIntent(URL(string: "saff://pray")!))
  }
}
