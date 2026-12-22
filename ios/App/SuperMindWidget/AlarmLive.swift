#if canImport(AlarmKit)
import ActivityKit
import AlarmKit
import SwiftUI
import WidgetKit

/// Отложенный будильник: отсчёт на экране блокировки и в Dynamic Island. Сам звонок рисует система.
/// Без этого вида нельзя: будильник с отсчётом система может молча снять, если приложению нечем его показать.
@available(iOS 26.0, *)
struct AlarmLiveWidget: Widget {
    private static func left(_ state: AlarmPresentationState) -> some View {
        Group {
            if case .countdown(let c) = state.mode {
                Text(timerInterval: Date.now ... max(Date.now, c.fireDate), countsDown: true)
            } else {
                Text(verbatim: "")
            }
        }
        .monospacedDigit()
    }

    var body: some WidgetConfiguration {
        ActivityConfiguration(for: AlarmAttributes<SmAlarmMeta>.self) { ctx in
            HStack(spacing: 12) {
                Image(systemName: "alarm")
                    .font(.system(size: 22, weight: .semibold))
                    .foregroundStyle(.orange)
                VStack(alignment: .leading, spacing: 2) {
                    Text(verbatim: ctx.attributes.metadata?.title ?? "SuperMind").font(.headline).lineLimit(1)
                    Text(verbatim: SmPending.tr("Отложено", "Snoozed", "Кейінге қалдырылды", es: "Pospuesta"))
                        .font(.subheadline).foregroundStyle(.secondary)
                }
                Spacer(minLength: 8)
                Self.left(ctx.state).font(.title2.weight(.semibold)).multilineTextAlignment(.trailing).frame(maxWidth: 90)
            }
            .padding(16)
        } dynamicIsland: { ctx in
            DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Image(systemName: "alarm").foregroundStyle(.orange)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    Self.left(ctx.state).frame(maxWidth: 70)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    Text(verbatim: ctx.attributes.metadata?.title ?? "SuperMind").lineLimit(1)
                }
            } compactLeading: {
                Image(systemName: "alarm").foregroundStyle(.orange)
            } compactTrailing: {
                Self.left(ctx.state).frame(maxWidth: 48)
            } minimal: {
                Image(systemName: "alarm").foregroundStyle(.orange)
            }
        }
    }
}
#endif
