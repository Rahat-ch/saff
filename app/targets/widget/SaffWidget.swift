import SwiftUI
import WidgetKit

let prayURL = URL(string: "saff://pray")!

struct SaffEntry: TimelineEntry {
  let date: Date
}

/// The widget is static: one entry, never refreshed.
struct SaffProvider: TimelineProvider {
  func placeholder(in context: Context) -> SaffEntry { SaffEntry(date: .now) }

  func getSnapshot(in context: Context, completion: @escaping (SaffEntry) -> Void) {
    completion(SaffEntry(date: .now))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<SaffEntry>) -> Void) {
    completion(Timeline(entries: [SaffEntry(date: .now)], policy: .never))
  }
}

struct SaffWidgetView: View {
  @Environment(\.widgetFamily) private var family
  let entry: SaffEntry

  var body: some View {
    switch family {
    case .accessoryCircular:
      ZStack {
        AccessoryWidgetBackground()
        Image(systemName: "waveform")
          .font(.title2.weight(.semibold))
      }
      .widgetAccentable()
    case .accessoryRectangular:
      VStack(alignment: .leading, spacing: 2) {
        Text("Saff")
          .font(.headline)
          .widgetAccentable()
        Label("Start prayer", systemImage: "waveform")
          .font(.subheadline)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    case .accessoryInline:
      Label("Start prayer", systemImage: "waveform")
    case .systemMedium:
      HStack(spacing: 16) {
        VStack(alignment: .leading, spacing: 6) {
          Text("Saff")
            .font(.custom("Baskerville", size: 28, relativeTo: .title))
            .foregroundStyle(Color("saffCream"))
          Text("Record the prayer. See which ayahs the imam recited.")
            .font(.caption)
            .foregroundStyle(Color("saffCream").opacity(0.7))
            .fixedSize(horizontal: false, vertical: true)
          Spacer(minLength: 0)
        }
        Spacer(minLength: 0)
        StartButton(large: true)
      }
    default:
      VStack(alignment: .leading, spacing: 0) {
        Text("Saff")
          .font(.custom("Baskerville", size: 22, relativeTo: .title2))
          .foregroundStyle(Color("saffCream"))
        Spacer(minLength: 0)
        StartButton(large: false)
      }
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }
}

/// Visual call to action. The whole widget is the tap target (widgetURL),
/// so this is a shape, not a Link.
struct StartButton: View {
  let large: Bool

  var body: some View {
    if large {
      VStack(spacing: 8) {
        Image(systemName: "waveform")
          .font(.title.weight(.semibold))
        Text("Start prayer")
          .font(.subheadline.weight(.semibold))
      }
      .foregroundStyle(Color("saffButtonText"))
      .frame(width: 112, height: 112)
      .background(Color("saffAccent"), in: RoundedRectangle(cornerRadius: 20, style: .continuous))
    } else {
      HStack(spacing: 6) {
        Image(systemName: "waveform")
        Text("Start prayer")
      }
      .font(.subheadline.weight(.semibold))
      .foregroundStyle(Color("saffButtonText"))
      .padding(.vertical, 10)
      .frame(maxWidth: .infinity)
      .background(Color("saffAccent"), in: Capsule())
    }
  }
}

struct SaffWidget: Widget {
  let kind = "com.rahatcodes.saff.widget.start-prayer"

  var body: some WidgetConfiguration {
    StaticConfiguration(kind: kind, provider: SaffProvider()) { entry in
      SaffWidgetView(entry: entry)
        .widgetURL(prayURL)
        .containerBackground(for: .widget) {
          Color("saffBackground")
        }
    }
    .configurationDisplayName("Start prayer")
    .description("Tap to open Saff and start recording the prayer.")
    .supportedFamilies([
      .systemSmall,
      .systemMedium,
      .accessoryCircular,
      .accessoryRectangular,
      .accessoryInline,
    ])
  }
}
