import SwiftUI
import WidgetKit

@main
struct SaffWidgetBundle: WidgetBundle {
  var body: some Widget {
    SaffWidget()
    // Control widgets are not picked up from _shared; list them here.
    if #available(iOS 18.0, *) {
      StartPrayerControl()
    }
  }
}
