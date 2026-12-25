#if canImport(AlarmKit)
import AlarmKit
import Foundation

/// Данные будильника SuperMind для AlarmKit. Файл входит и в приложение (SmAlarmPlugin ставит будильник),
/// и в расширение виджетов (AlarmLive рисует отсчёт, когда будильник отложили).
@available(iOS 26.0, *)
struct SmAlarmMeta: AlarmMetadata {
    var title: String
    var body: String
}
#endif
