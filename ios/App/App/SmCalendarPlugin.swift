import Capacitor
import EventKit
import EventKitUI
import UIKit

/// Календарь iPhone и iPad (EventKit): запись задач SuperMind как событий и чтение событий для вида «Календарь».
/// Тот же JS-интерфейс, что у Android (SmCalendarPlugin.java), вызывает src/tasks/sync.ts.
/// Только для iPhone: openSettings — страница SuperMind в «Настройках».
/// Регистрируется в MainViewController.
@objc(SmCalendarPlugin)
public class SmCalendarPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "SmCalendarPlugin"
    public let jsName = "SmCalendar"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "checkAccess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestAccess", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "openSettings", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "listCalendars", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "upsertEvent", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "deleteEvents", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "listEvents", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "ownEvents", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "readEvents", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "insertWithPrompt", returnType: CAPPluginReturnPromise),
    ]

    /// Подпись в описании событий (src/tasks/ics.ts): по ней узнаём свои, если сервер календаря не хранит ссылку
    private static let mark = "— SuperMind"

    /// Вся работа с календарём — по очереди и не на общей очереди плагинов: запись сотен задач её бы заняла
    private let queue = DispatchQueue(label: "app.twomind.mindmap.calendar", qos: .userInitiated)
    /// Создаётся при первом обращении, только на queue
    private var opened: EKEventStore?
    private var observer: NSObjectProtocol?

    deinit {
        if let observer { NotificationCenter.default.removeObserver(observer) }
    }

    /// Хранилище событий; звать только на queue
    private func eventStore() -> EKEventStore {
        if let opened { return opened }
        let s = EKEventStore()
        opened = s
        observer = NotificationCenter.default.addObserver(forName: .EKEventStoreChanged, object: s, queue: .main) { [weak self] _ in
            self?.notifyListeners("changed", data: [:])
        }
        return s
    }

    // MARK: - Доступ

    /// granted — полный доступ; prompt — ещё не спрашивали; denied, restricted, writeOnly — событий мы не видим
    private static func access() -> String {
        let s = EKEventStore.authorizationStatus(for: .event)
        if #available(iOS 17.0, *) {
            if s == .fullAccess { return "granted" }
            if s == .writeOnly { return "writeOnly" }
        } else if s == .authorized {
            return "granted"
        }
        switch s {
        case .notDetermined: return "prompt"
        case .restricted: return "restricted"
        default: return "denied"
        }
    }

    private static func accessResult() -> [String: Any] {
        let a = access()
        return ["granted": a == "granted", "state": a]
    }

    @objc func checkAccess(_ call: CAPPluginCall) {
        call.resolve(Self.accessResult())
    }

    /// Системный вопрос появляется один раз; после отказа iOS сразу отвечает «нет» — путь только через «Настройки»
    @objc func requestAccess(_ call: CAPPluginCall) {
        if Self.access() == "granted" {
            call.resolve(Self.accessResult())
            return
        }
        queue.async {
            let store = self.eventStore()
            let done: (Bool, Error?) -> Void = { _, _ in
                self.queue.async {
                    // хранилище, открытое до разрешения, календарей не видит
                    if Self.access() == "granted" { store.reset() }
                    call.resolve(Self.accessResult())
                }
            }
            if #available(iOS 17.0, *) {
                store.requestFullAccessToEvents(completion: done)
            } else {
                store.requestAccess(to: .event, completion: done)
            }
        }
    }

    /// Страница SuperMind в «Настройках»: там «Календари» → «Полный доступ»
    @objc func openSettings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let url = URL(string: UIApplication.openSettingsURLString) else {
                call.reject("no-settings")
                return
            }
            UIApplication.shared.open(url) { _ in call.resolve() }
        }
    }

    /// Работа с событиями: только с доступом, на своей очереди; ошибка — отказ вызову
    private func run(_ call: CAPPluginCall, _ work: @escaping (EKEventStore) throws -> [String: Any]) {
        guard Self.access() == "granted" else {
            call.reject("no-permission")
            return
        }
        queue.async {
            let store = self.eventStore()
            do {
                call.resolve(try work(store))
            } catch {
                // несохранённое не должно попасть в следующую запись
                store.reset()
                call.reject(error.localizedDescription)
            }
        }
    }

    // MARK: - Календари

    @objc func listCalendars(_ call: CAPPluginCall) {
        run(call) { store in
            let primary = store.defaultCalendarForNewEvents?.calendarIdentifier
            let list: [[String: Any]] = store.calendars(for: .event).map { c in
                [
                    "id": c.calendarIdentifier,
                    "name": c.title,
                    "account": c.source?.title ?? "",
                    "color": Self.hex(c.cgColor),
                    "writable": c.allowsContentModifications,
                    "visible": true,
                    "primary": c.calendarIdentifier == primary,
                ]
            }
            return ["calendars": list]
        }
    }

    /// Выбранный календарь, если он есть на этом устройстве и в него можно писать; иначе — основной;
    /// совсем без календарей — свой «SuperMind»
    private func target(_ store: EKEventStore, _ id: String?) throws -> EKCalendar {
        if let id, !id.isEmpty, let c = store.calendar(withIdentifier: id), c.allowsContentModifications { return c }
        if let c = store.defaultCalendarForNewEvents, c.allowsContentModifications { return c }
        if let c = store.calendars(for: .event).first(where: { $0.allowsContentModifications }) { return c }
        guard let source = store.sources.first(where: { $0.sourceType == .local }) ?? store.sources.first(where: { $0.sourceType == .calDAV }) else {
            throw Failure.noCalendar
        }
        let c = EKCalendar(for: .event, eventStore: store)
        c.title = "SuperMind"
        c.source = source
        c.cgColor = UIColor(red: 0x10 / 255, green: 0xB9 / 255, blue: 0x81 / 255, alpha: 1).cgColor
        try store.saveCalendar(c, commit: true)
        return c
    }

    private enum Failure: LocalizedError {
        case noCalendar
        case badRule
        var errorDescription: String? {
            switch self {
            case .noCalendar: return "no-calendar"
            case .badRule: return "bad-rule"
            }
        }
    }

    private static func hex(_ color: CGColor?) -> String {
        guard let color, let srgb = CGColorSpace(name: CGColorSpace.sRGB),
              let p = color.converted(to: srgb, intent: .defaultIntent, options: nil)?.components, p.count >= 3 else { return "#64748B" }
        let v = p.prefix(3).map { Int((min(max($0, 0), 1) * 255).rounded()) }
        return String(format: "#%02X%02X%02X", v[0], v[1], v[2])
    }

    // MARK: - Наши события

    /// Ссылка в событии: нажатие в «Календаре» открывает задачу (src/native/widgetUrl.ts)
    private static func link(_ taskId: String) -> URL? {
        var c = URLComponents()
        c.scheme = "supermind"
        c.host = "open_task"
        c.queryItems = [URLQueryItem(name: "id", value: taskId)]
        return c.url
    }

    /// Номер задачи, из которой создано событие; nil — ссылки нет или она не наша
    private static func taskId(_ e: EKEvent) -> String? {
        guard let u = e.url, u.scheme == "supermind", u.host == "open_task" else { return nil }
        return URLComponents(url: u, resolvingAgainstBaseURL: false)?.queryItems?.first { $0.name == "id" }?.value
    }

    private static func marked(_ e: EKEvent) -> Bool {
        (e.notes ?? "").trimmingCharacters(in: .whitespacesAndNewlines).hasSuffix(mark)
    }

    /// Событие создано SuperMind — только такие меняем и удаляем
    private static func owned(_ e: EKEvent) -> Bool { taskId(e) != nil || marked(e) }

    // MARK: - Даты
    // Событие «на весь день» в JS — полночь UTC нужного числа (как в Android), в EventKit — местная полночь

    private static let utc: Calendar = {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone(secondsFromGMT: 0) ?? .current
        return c
    }()

    private static var local: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = .current
        return c
    }

    private static func date(_ ms: Double) -> Date { Date(timeIntervalSince1970: ms / 1000) }
    private static func ms(_ d: Date) -> Double { (d.timeIntervalSince1970 * 1000).rounded() }

    private static func localDay(_ utcMs: Double) -> Date {
        let d = date(utcMs)
        return local.date(from: utc.dateComponents([.year, .month, .day], from: d)) ?? d
    }

    private static func utcDay(_ d: Date) -> Double {
        ms(utc.date(from: local.dateComponents([.year, .month, .day], from: d)) ?? d)
    }

    /// Начало и конец события для JS: конец «на весь день» — полночь следующего числа
    private static func span(_ e: EKEvent) -> (begin: Double, end: Double) {
        let s: Date = e.startDate
        let f: Date = e.endDate ?? s
        guard e.isAllDay else { return (ms(s), ms(f)) }
        return (utcDay(s), utcDay(max(s, f.addingTimeInterval(-1))) + 86_400_000)
    }

    /// 20261020T040000Z → время, 20261020 → местная полночь
    private static func stamp(_ s: String) -> Date? {
        let digits = s.compactMap { $0.wholeNumberValue }
        guard digits.count == 8 || digits.count == 14 else { return nil }
        func num(_ from: Int, _ n: Int) -> Int { digits[from ..< from + n].reduce(0) { $0 * 10 + $1 } }
        var c = DateComponents(year: num(0, 4), month: num(4, 2), day: num(6, 2))
        guard digits.count == 14 else { return local.date(from: c) }
        c.hour = num(8, 2)
        c.minute = num(10, 2)
        c.second = num(12, 2)
        return utc.date(from: c)
    }

    // MARK: - Повторы

    /// Правило повтора из toRRule (src/tasks/ics.ts): FREQ, INTERVAL, BYDAY, BYMONTHDAY, BYMONTH, BYSETPOS, COUNT, UNTIL
    private static func rule(_ text: String) throws -> EKRecurrenceRule {
        var p: [String: String] = [:]
        for part in text.split(separator: ";") {
            let kv = part.split(separator: "=", maxSplits: 1)
            if kv.count == 2 { p[String(kv[0])] = String(kv[1]) }
        }
        let freq: EKRecurrenceFrequency
        switch p["FREQ"] {
        case "DAILY": freq = .daily
        case "WEEKLY": freq = .weekly
        case "MONTHLY": freq = .monthly
        case "YEARLY": freq = .yearly
        default: throw Failure.badRule
        }
        func numbers(_ key: String) -> [NSNumber]? {
            let n = (p[key] ?? "").split(separator: ",").compactMap { Int($0) }.map { NSNumber(value: $0) }
            return n.isEmpty ? nil : n
        }
        let names: [String: EKWeekday] = ["SU": .sunday, "MO": .monday, "TU": .tuesday, "WE": .wednesday, "TH": .thursday, "FR": .friday, "SA": .saturday]
        let days: [EKRecurrenceDayOfWeek] = (p["BYDAY"] ?? "").split(separator: ",").compactMap { d in
            guard let wd = names[String(d.suffix(2))] else { return nil }
            // «1MO» — первый понедельник месяца, «-1FR» — последняя пятница
            if let n = Int(d.dropLast(2)), n != 0 { return EKRecurrenceDayOfWeek(wd, weekNumber: n) }
            return EKRecurrenceDayOfWeek(wd)
        }
        var end: EKRecurrenceEnd?
        if let n = p["COUNT"].flatMap({ Int($0) }), n > 0 {
            end = EKRecurrenceEnd(occurrenceCount: n)
        } else if let u = p["UNTIL"], let d = stamp(u) {
            end = EKRecurrenceEnd(end: d)
        }
        return EKRecurrenceRule(
            recurrenceWith: freq,
            interval: max(1, p["INTERVAL"].flatMap { Int($0) } ?? 1),
            daysOfTheWeek: days.isEmpty ? nil : days,
            daysOfTheMonth: numbers("BYMONTHDAY"),
            monthsOfTheYear: numbers("BYMONTH"),
            weeksOfTheYear: nil,
            daysOfTheYear: nil,
            setPositions: numbers("BYSETPOS"),
            end: end
        )
    }

    /// Пропущенные повторы: у EventKit нет списка исключений — убираем сами повторения
    private func skip(_ store: EKEventStore, _ event: EKEvent, _ list: String) throws {
        guard let id = event.eventIdentifier, let cal = event.calendar else { return }
        var removed = false
        for part in list.split(separator: ",") {
            // у события «на весь день» время в метке не значит ничего — только число
            guard let at = Self.stamp(event.isAllDay ? String(part.prefix(8)) : String(part)) else { continue }
            let found = store.events(matching: store.predicateForEvents(withStart: at, end: at.addingTimeInterval(event.isAllDay ? 43_200 : 60), calendars: [cal]))
            for e in found where e.eventIdentifier == id && abs(e.startDate.timeIntervalSince(at)) < 1 {
                try store.remove(e, span: .thisEvent, commit: false)
                removed = true
            }
        }
        if removed { try store.commit() }
    }

    // MARK: - Запись

    private static func fill(_ e: EKEvent, _ call: CAPPluginCall) throws {
        let start = call.getDouble("start") ?? 0
        let end = call.getDouble("end") ?? start + 1_800_000
        e.title = call.getString("title") ?? ""
        e.notes = call.getString("description") ?? ""
        e.isAllDay = call.getBool("allDay") ?? false
        if e.isAllDay {
            e.timeZone = nil
            e.startDate = localDay(start)
            e.endDate = localDay(max(start, end - 1))
        } else {
            e.timeZone = .current
            e.startDate = date(start)
            e.endDate = date(max(start, end))
        }
        if let r = call.getString("rrule"), !r.isEmpty {
            e.recurrenceRules = [try rule(r)]
        } else {
            e.recurrenceRules = nil
        }
    }

    /// Создать или обновить событие (поля — как в Android: start/end в миллисекундах, rrule, exdate).
    /// Событие, которое человек перенёс в другой календарь, обновляется там, где лежит.
    /// Повторяющееся пишем заново: от прежней серии остались бы убранные и сдвинутые повторения
    @objc func upsertEvent(_ call: CAPPluginCall) {
        run(call) { store in
            var old: EKEvent?
            if let id = call.getString("id"), !id.isEmpty, let e = store.event(withIdentifier: id), Self.owned(e) { old = e }
            let series = old?.hasRecurrenceRules == true
            let event: EKEvent
            if let old, !series, old.calendar?.allowsContentModifications == true {
                event = old
            } else {
                event = EKEvent(eventStore: store)
                event.calendar = try self.target(store, call.getString("calendarId"))
            }
            try Self.fill(event, call)
            if let task = call.getString("taskId"), !task.isEmpty { event.url = Self.link(task) }
            try store.save(event, span: .futureEvents, commit: false)
            if let old, series { try store.remove(old, span: .futureEvents, commit: false) }
            try store.commit()
            if event.hasRecurrenceRules, let ex = call.getString("exdate"), !ex.isEmpty { try self.skip(store, event, ex) }
            return ["id": event.eventIdentifier ?? "", "calendarId": event.calendar?.calendarIdentifier ?? ""]
        }
    }

    @objc func deleteEvents(_ call: CAPPluginCall) {
        let ids = call.getArray("ids", String.self) ?? []
        run(call) { store in
            var n = 0
            for id in ids {
                // удаляем только свои события; у повторяющегося — всю серию
                guard let e = store.event(withIdentifier: id), Self.owned(e), e.calendar?.allowsContentModifications == true else { continue }
                try store.remove(e, span: .futureEvents, commit: false)
                n += 1
            }
            if n > 0 { try store.commit() }
            return ["deleted": n]
        }
    }

    // MARK: - Чтение

    /// События (с развёрнутыми повторами) в интервале [from, to]
    @objc func listEvents(_ call: CAPPluginCall) {
        let from = Self.date(call.getDouble("from") ?? 0)
        let to = Self.date(call.getDouble("to") ?? 0)
        run(call) { store in
            let found = to > from ? store.events(matching: store.predicateForEvents(withStart: from, end: to, calendars: nil)) : []
            let list: [[String: Any]] = found.filter { $0.status != .canceled }.map { e in
                let s = Self.span(e)
                var o: [String: Any] = [
                    "eventId": e.eventIdentifier ?? "",
                    "title": e.title ?? "",
                    "begin": s.begin,
                    "end": s.end,
                    "allDay": e.isAllDay,
                    "color": Self.hex(e.calendar?.cgColor),
                    "calendar": e.calendar?.title ?? "",
                    "location": e.location ?? "",
                    "calendarId": e.calendar?.calendarIdentifier ?? "",
                ]
                if let t = Self.taskId(e) { o["taskId"] = t }
                if Self.marked(e) { o["mark"] = true }
                return o
            }
            return ["events": list]
        }
    }

    /// Наши события в интервале, повторяющееся — один раз. uid — номер события на сервере календаря,
    /// одинаковый на всех устройствах с этим аккаунтом
    @objc func ownEvents(_ call: CAPPluginCall) {
        let from = Self.date(call.getDouble("from") ?? 0)
        // EventKit ищет не дальше четырёх лет от начала
        let to = min(Self.date(call.getDouble("to") ?? 0), from.addingTimeInterval(4 * 365 * 86_400))
        run(call) { store in
            let writable = store.calendars(for: .event).filter { $0.allowsContentModifications }
            guard to > from, !writable.isEmpty else { return ["events": [[String: Any]]()] }
            var seen: [String: [String: Any]] = [:]
            store.enumerateEvents(matching: store.predicateForEvents(withStart: from, end: to, calendars: writable)) { e, _ in
                guard let id = e.eventIdentifier, !e.isDetached, Self.owned(e) else { return }
                let begin = Self.span(e).begin
                if let known = seen[id]?["begin"] as? Double, known <= begin { return }
                var o: [String: Any] = ["id": id, "title": e.title ?? "", "begin": begin, "allDay": e.isAllDay]
                if let t = Self.taskId(e) { o["taskId"] = t }
                if let u = e.calendarItemExternalIdentifier { o["uid"] = u }
                seen[id] = o
            }
            return ["events": Array(seen.values)]
        }
    }

    /// Записанные нами события, как они есть сейчас, — узнать, что поменяли в «Календаре». Удалённых в ответе нет.
    /// У повторяющегося событие — первое повторение серии
    @objc func readEvents(_ call: CAPPluginCall) {
        let ids = call.getArray("ids", String.self) ?? []
        run(call) { store in
            let list: [[String: Any]] = ids.compactMap { id in
                guard let e = store.event(withIdentifier: id), e.status != .canceled else { return nil }
                let s = Self.span(e)
                return [
                    "id": id,
                    "title": e.title ?? "",
                    "begin": s.begin,
                    "end": s.end,
                    "allDay": e.isAllDay,
                    "repeats": e.hasRecurrenceRules,
                    "calendarId": e.calendar?.calendarIdentifier ?? "",
                ]
            }
            return ["events": list]
        }
    }

    // MARK: - Окно «Новое событие»

    /// Системное окно с заполненными полями. С iOS 17 работает без доступа к календарю;
    /// на iOS 16 ему нужны разрешения на календарь и контакты — там задача уходит файлом .ics
    @objc func insertWithPrompt(_ call: CAPPluginCall) {
        guard #available(iOS 17.0, *) else {
            call.reject("unsupported")
            return
        }
        DispatchQueue.main.async {
            guard var host = self.bridge?.viewController else {
                call.reject("no-window")
                return
            }
            while let next = host.presentedViewController { host = next }
            let store = EKEventStore()
            let event = EKEvent(eventStore: store)
            do {
                try Self.fill(event, call)
            } catch {
                call.reject(error.localizedDescription)
                return
            }
            let editor = EKEventEditViewController()
            editor.eventStore = store
            editor.event = event
            editor.editViewDelegate = self
            host.present(editor, animated: true) { call.resolve() }
        }
    }
}

extension SmCalendarPlugin: EKEventEditViewDelegate {
    public func eventEditViewController(_ controller: EKEventEditViewController, didCompleteWith action: EKEventEditViewAction) {
        controller.dismiss(animated: true)
    }
}
