import Capacitor
import Foundation
import SwiftUI
import UIKit
#if canImport(AlarmKit)
import ActivityKit
import AlarmKit
#endif

/// Напоминания-будильники на iPhone и iPad: AlarmKit (iOS 26+) — звонит по кругу и в беззвучном режиме, и в «Фокусе»,
/// при закрытом приложении. Тот же JS-интерфейс, что у Android (SmAlarmPlugin.java), вызывает src/tasks/sync.ts.
/// Нет iOS 26 или разрешения — sync отказывает, и JS ставит серию громких уведомлений.
/// Регистрируется в MainViewController.
@objc(SmAlarmPlugin)
public class SmAlarmPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SmAlarmPlugin"
    public let jsName = "SmAlarm"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "access", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestAccess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "sync", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "list", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "cancel", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takeActions", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "test", returnType: CAPPluginReturnPromise),
    ]

    /// «Готово» на экране звонка iPhone нет (система даёт «Стоп» и одну свою кнопку — «Отложить»)
    @objc func takeActions(_ call: CAPPluginCall) {
        call.resolve(["actions": [[String: Any]]()])
    }

    @objc func access(_ call: CAPPluginCall) {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            call.resolve(["supported": true, "state": SmAlarms.state()])
            return
        }
        #endif
        call.resolve(["supported": false, "state": "unsupported"])
    }

    @objc func requestAccess(_ call: CAPPluginCall) {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            Task {
                _ = try? await AlarmManager.shared.requestAuthorization()
                call.resolve(["state": SmAlarms.state()])
            }
            return
        }
        #endif
        call.resolve(["state": "unsupported"])
    }

    @objc func sync(_ call: CAPPluginCall) {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            guard SmAlarms.state() == "granted" else {
                call.reject("no-permission")
                return
            }
            let want = (call.getArray("alarms") ?? []).compactMap { SmAlarms.Item($0 as? [String: Any]) }
            Task {
                do {
                    let failed = try await SmAlarms.shared.sync(want)
                    call.resolve(["count": want.count, "set": want.count - failed.count, "failed": failed])
                } catch {
                    call.reject(error.localizedDescription)
                }
            }
            return
        }
        #endif
        call.reject("unsupported")
    }

    @objc func list(_ call: CAPPluginCall) {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            Task {
                do {
                    call.resolve(["alarms": try await SmAlarms.shared.list()])
                } catch {
                    call.reject(error.localizedDescription)
                }
            }
            return
        }
        #endif
        call.reject("unsupported")
    }

    @objc func cancel(_ call: CAPPluginCall) {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            let ids = (call.getArray("ids") ?? []).compactMap { ($0 as? NSNumber)?.intValue }
            Task {
                await SmAlarms.shared.cancel(ids)
                call.resolve()
            }
            return
        }
        #endif
        call.reject("unsupported")
    }

    /// Зазвонить через несколько секунд — проверка, как звучит будильник
    @objc func test(_ call: CAPPluginCall) {
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            Task {
                do {
                    try await SmAlarms.shared.test()
                    call.resolve()
                } catch {
                    call.reject(error.localizedDescription)
                }
            }
            return
        }
        #endif
        call.reject("unsupported")
    }
}

#if canImport(AlarmKit)
/// Будильники в AlarmKit. actor: пересчёты расписания идут по очереди, а не вперемешку
@available(iOS 26.0, *)
actor SmAlarms {
    static let shared = SmAlarms()
    private static let key = "sm-alarms"
    private static let snooze: TimeInterval = 10 * 60

    struct Item: Codable, Equatable {
        var id: Int
        var at: Double
        var title: String
        var body: String
        var taskId: String
        var date: String

        init?(_ o: [String: Any]?) {
            guard let o, let id = (o["id"] as? NSNumber)?.intValue, let at = (o["at"] as? NSNumber)?.doubleValue else { return nil }
            self.id = id
            self.at = at
            title = o["title"] as? String ?? ""
            body = o["body"] as? String ?? ""
            taskId = o["taskId"] as? String ?? ""
            date = o["date"] as? String ?? ""
        }
    }

    static func state() -> String {
        switch AlarmManager.shared.authorizationState {
        case .authorized: return "granted"
        case .denied: return "denied"
        case .notDetermined: return "prompt"
        @unknown default: return "denied"
        }
    }

    /// Номер напоминания ↔ номер будильника: один и тот же при каждом пересчёте
    private static func uuid(_ id: Int) -> UUID {
        UUID(uuidString: String(format: "534D414C-0000-4000-8000-%012llX", Int64(id))) ?? UUID()
    }

    private var saved: [Int: Item] {
        get {
            guard let d = UserDefaults.standard.data(forKey: Self.key), let list = try? JSONDecoder().decode([Item].self, from: d) else { return [:] }
            return Dictionary(list.map { ($0.id, $0) }, uniquingKeysWith: { _, last in last })
        }
        set {
            UserDefaults.standard.set(try? JSONEncoder().encode(Array(newValue.values)), forKey: Self.key)
        }
    }

    private static func attributes(_ item: Item) -> AlarmAttributes<SmAlarmMeta> {
        let name = item.title.isEmpty ? SmPending.tr("Задача", "Task", "Тапсырма", es: "Tarea") : item.title
        let title = LocalizedStringResource(stringLiteral: name)
        let later = AlarmButton(
            text: LocalizedStringResource(stringLiteral: SmPending.tr("Отложить 10 мин", "Snooze 10 min", "10 мин кейін", es: "Posponer 10 min")),
            textColor: .white,
            systemImageName: "zzz"
        )
        let alert: AlarmPresentation.Alert
        if #available(iOS 26.1, *) {
            alert = AlarmPresentation.Alert(title: title, secondaryButton: later, secondaryButtonBehavior: .countdown)
        } else {
            let stop = AlarmButton(
                text: LocalizedStringResource(stringLiteral: SmPending.tr("Выключить", "Stop", "Өшіру", es: "Detener")),
                textColor: .white,
                systemImageName: "stop.fill"
            )
            alert = AlarmPresentation.Alert(title: title, stopButton: stop, secondaryButton: later, secondaryButtonBehavior: .countdown)
        }
        return AlarmAttributes(
            presentation: AlarmPresentation(alert: alert, countdown: AlarmPresentation.Countdown(title: title, pauseButton: nil), paused: nil),
            metadata: SmAlarmMeta(title: name, body: item.body),
            tintColor: .orange
        )
    }

    private func schedule(_ item: Item) async throws {
        let config = AlarmManager.AlarmConfiguration<SmAlarmMeta>(
            countdownDuration: Alarm.CountdownDuration(preAlert: nil, postAlert: Self.snooze),
            schedule: .fixed(Date(timeIntervalSince1970: item.at / 1000)),
            attributes: Self.attributes(item),
            stopIntent: nil,
            secondaryIntent: nil,
            sound: .default
        )
        _ = try await AlarmManager.shared.schedule(id: Self.uuid(item.id), configuration: config)
    }

    /// Поставить расписание приложения. Возвращает номера, которые система не приняла (предел числа будильников).
    /// Звенящие и отложенные не трогаем: их время прошло, и в расписании их уже нет
    func sync(_ want: [Item]) async throws -> [Int] {
        let manager = AlarmManager.shared
        let now = Date().timeIntervalSince1970 * 1000
        let system = Dictionary(try manager.alarms.map { ($0.id, $0.state) }, uniquingKeysWith: { a, _ in a })
        var known = saved
        let wanted = Dictionary(want.map { ($0.id, $0) }, uniquingKeysWith: { _, last in last })
        for (id, old) in known {
            let state = system[Self.uuid(id)]
            if state == nil {
                known[id] = nil
            } else if state == .scheduled, wanted[id] != old {
                try? manager.cancel(id: Self.uuid(id))
                known[id] = nil
            }
        }
        var failed: [Int] = []
        // ближайшие — первыми: если упрёмся в предел, не поместятся самые дальние
        for item in wanted.values.sorted(by: { $0.at < $1.at }) where known[item.id] == nil && item.at > now {
            do {
                try await schedule(item)
                known[item.id] = item
            } catch {
                failed.append(item.id)
            }
        }
        saved = known
        return failed
    }

    func list() throws -> [[String: Any]] {
        let system = Dictionary(try AlarmManager.shared.alarms.map { ($0.id, $0.state) }, uniquingKeysWith: { a, _ in a })
        return saved.values.compactMap { item in
            guard let state = system[Self.uuid(item.id)] else { return nil }
            var o: [String: Any] = ["id": item.id, "at": item.at, "title": item.title, "body": item.body, "taskId": item.taskId, "date": item.date]
            // отложили на звонке: задачу выполнят — приложение снимет и такой
            if state != .scheduled { o["snooze"] = 1 }
            return o
        }
    }

    func cancel(_ ids: [Int]) {
        var known = saved
        for id in ids {
            try? AlarmManager.shared.cancel(id: Self.uuid(id))
            known[id] = nil
        }
        saved = known
    }

    func test() async throws {
        let title = SmPending.tr("Проверка будильника", "Alarm test", "Оятқышты тексеру", es: "Prueba de alarma")
        guard let item = Item(["id": 1, "at": (Date().timeIntervalSince1970 + 5) * 1000, "title": title]) else { return }
        try? AlarmManager.shared.cancel(id: Self.uuid(item.id))
        try await schedule(item)
    }
}
#endif
