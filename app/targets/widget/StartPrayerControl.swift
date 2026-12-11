import AppIntents
import SwiftUI
import WidgetKit

/// Control Center / Lock Screen / Action Button control.
/// Tapping it opens the app into saff://pray (no background recording).
@available(iOS 18.0, *)
struct StartPrayerControl: ControlWidget {
  static let kind = "com.rahatcodes.saff.control.start-prayer"

  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: Self.kind) {
      ControlWidgetButton(action: StartPrayerIntent()) {
        Label("Start prayer", systemImage: "waveform")
      }
    }
    .displayName("Start prayer")
    .description("Open Saff and start recording the prayer.")
  }
}
