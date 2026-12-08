import CallKit
import Capacitor
import Foundation
import LocalAuthentication
import UIKit
import UserNotifications

/// Строгий фокус на iPhone (src/native/focusGuard.ts): замечает уход из приложения во время рабочей фазы.
/// Закрепить экран iPhone не даёт (pinned всегда false). Блокировку отличаем от ухода по защите данных: она включается
/// примерно через 10 с после блокировки — столько (и чуть дольше) приложение просит поработать в фоне.
/// Дальше приложение спит: что было после блокировки, неизвестно — это не уход.
/// Состояние пишется в UserDefaults — переживает закрытие приложения. Регистрируется в MainViewController.
@objc(FocusGuardPlugin)
public class FocusGuardPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "FocusGuardPlugin"
    public let jsName = "FocusGuard"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "pinned", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "takeLastAway", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "keepAwake", returnType: CAPPluginReturnPromise),
    ]

    /// Рабочая фаза (время — секунды)
    private struct Phase: Codable {
        var endAt: Double
        var grace: Double
        var title: String
        var body: String
    }

    /// Отсутствие, которое ещё не кончилось
    private struct Leave: Codable {
        var from: Double
        /// не уход: идёт звонок или нет код-пароля (блокировку не отличить)
        var excused: Bool
        /// экран заблокирован: сколько до этого длился уход
        var lockedAfter: Double?
        /// льготное время вышло — нарушение
        var broken: Bool
    }

    /// Отсутствие, о котором JS ещё не знает
    private struct Report: Codable {
        var endAt: Double
        var from: Double
        var to: Double
        var excused: Bool
    }

    private struct Saved: Codable {
        var phase: Phase?
        var leave: Leave?
        var last: Report?
    }

    private static let key = "sm-focus-guard"
    /// Номер, а не слово: плагин LocalNotifications ждёт в идентификаторе число
    private static let warnId = "777003"
    /// «Помодоро завершён» — src/tasks/focusTimer.ts
    private static let doneId = "777001"
    /// Защита данных включается примерно через столько после блокировки
    private static let lockDelay: Double = 10
    /// Точнее момент блокировки не узнать: уход короче — просто заблокировали телефон
    private static let lockNoise: Double = 3
    /// «Вернитесь» — чуть позже, чем придёт известие о блокировке, иначе экран загорался бы зря
    private static let warnAfter: Double = 12
    private static let lastMaxAge: Double = 7 * 24 * 3600

    private var saved = Saved()
    /// Когда ушёл по часам, которые не перевести (после перезапуска приложения — нет)
    private var leftClock: UInt64?
    private var decision: DispatchWorkItem?
    private var task: UIBackgroundTaskIdentifier = .invalid
    private var observers: [NSObjectProtocol] = []
    private lazy var callObserver = CXCallObserver()

    override public func load() {
        if let data = UserDefaults.standard.data(forKey: Self.key), let s = try? JSONDecoder().decode(Saved.self, from: data) {
            saved = s
        }
        on(UIApplication.didEnterBackgroundNotification) { $0.left(closing: false) }
        // закрыли из списка приложений, не уходя в фон
        on(UIApplication.willTerminateNotification) { $0.terminated() }
        on(UIApplication.willEnterForegroundNotification) { $0.returned() }
        // при запуске приложения willEnterForeground приходит раньше, чем загрузится плагин
        on(UIApplication.didBecomeActiveNotification) { $0.returned() }
        on(UIApplication.protectedDataWillBecomeUnavailableNotification) { $0.locked() }
    }

    private func on(_ name: Notification.Name, _ action: @escaping (FocusGuardPlugin) -> Void) {
        observers.append(NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { [weak self] _ in
            if let self { action(self) }
        })
    }

    deinit {
        for o in observers { NotificationCenter.default.removeObserver(o) }
    }

    // MARK: - Команды приложения

    @objc func start(_ call: CAPPluginCall) {
        guard let end = call.getDouble("endAt") else {
            call.reject("endAt required")
            return
        }
        let phase = Phase(
            endAt: end / 1000,
            grace: max(0, (call.getDouble("graceMs") ?? 20000) / 1000),
            title: call.getString("warnTitle") ?? "",
            body: call.getString("warnBody") ?? ""
        )
        DispatchQueue.main.async {
            self.endWatch()
            self.saved.leave = nil
            self.saved.phase = phase.endAt > Self.now() ? phase : nil
            // незабранное отсутствие другой фазы уже никому не нужно
            if let last = self.saved.last, last.endAt != phase.endAt { self.saved.last = nil }
            self.save()
            // CXCallObserver узнаёт о звонках не сразу — создать его заранее, а не в момент ухода
            _ = self.inCall()
            // фазу начали, когда приложение уже в фоне, — это отсутствие
            if UIApplication.shared.applicationState == .background { self.left(closing: false) }
            call.resolve(["pinned": false])
        }
    }

    @objc func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.endWatch()
            self.saved.leave = nil
            self.saved.phase = nil
            self.save()
            call.resolve()
        }
    }

    /// Экран не гаснет, пока идёт таймер фокуса
    @objc func keepAwake(_ call: CAPPluginCall) {
        let on = call.getBool("on") ?? false
        DispatchQueue.main.async {
            UIApplication.shared.isIdleTimerDisabled = on
            call.resolve()
        }
    }

    @objc func pinned(_ call: CAPPluginCall) {
        call.resolve(["pinned": false])
    }

    @objc func takeLastAway(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            // приложение только запускается и ещё не стало активным
            if UIApplication.shared.applicationState != .background { self.returned(deliver: false) }
            guard let last = self.saved.last else {
                call.resolve([:])
                return
            }
            self.saved.last = nil
            self.save()
            // данные из старой копии или часы перевели — не про эту сессию
            if abs(Self.now() - last.endAt) > Self.lastMaxAge {
                call.resolve([:])
            } else {
                call.resolve(["away": Self.json(last)])
            }
        }
    }

    // MARK: - Уход и возвращение (главный поток)

    private func left(closing: Bool) {
        guard let phase = saved.phase, saved.leave == nil, Self.now() < phase.endAt else { return }
        let excused = !Self.hasPasscode() || inCall()
        let locked = !UIApplication.shared.isProtectedDataAvailable
        leftClock = Self.ticks()
        saved.leave = Leave(from: Self.now(), excused: excused, lockedAfter: locked ? 0 : nil, broken: false)
        save()
        if closing || excused || locked { return }

        beginTask()
        scheduleWarning(phase)
        let work = DispatchWorkItem { [weak self] in self?.decide() }
        decision = work
        // небольшой запас: известие о блокировке опаздывает, а в фоне дают около 30 с
        DispatchQueue.main.asyncAfter(deadline: .now() + phase.grace + 3, execute: work)
    }

    /// Приложение закрывают: дождаться конца льготного времени уже некому. Откроют его вовремя — JS поставит уведомление снова
    private func terminated() {
        left(closing: true)
        guard let leave = saved.leave, !leave.excused, leave.lockedAfter == nil else { return }
        UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [Self.doneId])
    }

    /// Защита данных включилась: телефон заблокировали около 10 с назад
    private func locked() {
        guard var leave = saved.leave, !leave.excused, !leave.broken, leave.lockedAfter == nil else { return }
        leave.lockedAfter = max(0, gone(leave) - Self.lockDelay)
        saved.leave = leave
        save()
        endWatch()
    }

    /// Льготное время вышло, а человек не вернулся
    private func decide() {
        guard let phase = saved.phase, var leave = saved.leave, !leave.excused, !leave.broken, leave.lockedAfter == nil else {
            endTask()
            return
        }
        if inCall() {
            leave.excused = true
            clearWarning()
        } else if !UIApplication.shared.isProtectedDataAvailable {
            leave.lockedAfter = max(0, gone(leave) - Self.lockDelay)
            clearWarning()
        } else if leave.from + phase.grace < phase.endAt {
            leave.broken = true
            UNUserNotificationCenter.current().removePendingNotificationRequests(withIdentifiers: [Self.doneId])
        }
        saved.leave = leave
        save()
        // уведомление удаляется не сразу — дать системе закончить
        DispatchQueue.main.asyncAfter(deadline: .now() + 1) { [weak self] in self?.endTask() }
    }

    /// Человек вернулся. Нарушение: to — возвращение; без нарушения to — конец самого ухода
    /// (блокировка и время после конца фазы не входят), поэтому to - from не больше льготного времени
    private func returned(deliver: Bool = true) {
        guard let phase = saved.phase, let leave = saved.leave else { return }
        let total = gone(leave)
        endWatch()
        leftClock = nil
        saved.leave = nil
        if Self.now() >= phase.endAt { saved.phase = nil }

        var to = leave.from + total
        var excused = leave.excused
        if leave.broken {
            to = max(to, leave.from + phase.grace + 0.01)
        } else if !excused {
            if let before = leave.lockedAfter, before <= Self.lockNoise {
                excused = true
            } else {
                let real = min(leave.lockedAfter ?? total, max(0, phase.endAt - leave.from))
                if real <= phase.grace { to = leave.from + real }
            }
        }
        let report = Report(endAt: phase.endAt, from: leave.from, to: to, excused: excused)
        // приложение только запускается — оно заберёт отсутствие через takeLastAway
        if deliver, hasListeners("away") {
            notifyListeners("away", data: Self.json(report))
        } else {
            saved.last = report
        }
        save()
    }

    /// Больше не следим за отсутствием
    private func endWatch() {
        decision?.cancel()
        decision = nil
        clearWarning()
        endTask()
    }

    private func scheduleWarning(_ phase: Phase) {
        guard !phase.title.isEmpty else { return }
        let content = UNMutableNotificationContent()
        content.title = phase.title
        content.body = phase.body
        content.sound = .default
        let delay = max(1, min(Self.warnAfter, phase.grace - 3))
        let trigger = UNTimeIntervalNotificationTrigger(timeInterval: delay, repeats: false)
        UNUserNotificationCenter.current().add(UNNotificationRequest(identifier: Self.warnId, content: content, trigger: trigger))
    }

    private func clearWarning() {
        let center = UNUserNotificationCenter.current()
        center.removePendingNotificationRequests(withIdentifiers: [Self.warnId])
        center.removeDeliveredNotifications(withIdentifiers: [Self.warnId])
    }

    private func beginTask() {
        endTask()
        task = UIApplication.shared.beginBackgroundTask(withName: "focus-guard") { [weak self] in
            self?.endTask()
        }
    }

    private func endTask() {
        guard task != .invalid else { return }
        UIApplication.shared.endBackgroundTask(task)
        task = .invalid
    }

    // MARK: - Помощники

    private func save() {
        if let data = try? JSONEncoder().encode(saved) { UserDefaults.standard.set(data, forKey: Self.key) }
    }

    /// Сколько человека нет: в том же запуске перевод часов не мешает
    private func gone(_ leave: Leave) -> Double {
        if let start = leftClock { return Double(Self.ticks() &- start) / 1_000_000_000 }
        return max(0, Self.now() - leave.from)
    }

    /// Идёт или поступает звонок. В Китае Apple не разрешает приложениям CallKit — там звонки не проверяем
    private func inCall() -> Bool {
        if Locale.current.region?.identifier == "CN" { return false }
        return callObserver.calls.contains { !$0.hasEnded }
    }

    private static func hasPasscode() -> Bool {
        var error: NSError?
        if LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error: &error) { return true }
        return error?.code != LAError.Code.passcodeNotSet.rawValue
    }

    private static func now() -> Double { Date().timeIntervalSince1970 }

    /// Идут и во сне телефона
    private static func ticks() -> UInt64 { clock_gettime_nsec_np(CLOCK_MONOTONIC) }

    private static func json(_ r: Report) -> [String: Any] {
        ["from": (r.from * 1000).rounded(), "to": (r.to * 1000).rounded(), "excused": r.excused]
    }
}
