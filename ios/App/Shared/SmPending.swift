import AppIntents
import Foundation

/// Очередь действий для приложения (та же, что у виджетов: App Group, ключ "widget-pending") — общая для приложения
/// (Siri, Spotlight) и расширения виджетов (кнопки Пункта управления). JS применяет её в applyPending
/// (src/native/widget.ts). Если приложение запущено, оно узнаёт о новом действии сразу — через уведомление changed
/// (его слушает SmSystemPlugin и передаёт в JS событие 'pending').
/// Здесь только хранение под общей блокировкой; сама логика — в SuperMindWidget/WidgetCore.swift (она тоже в обеих целях).
enum SmPending {
    static let group = "group.app.twomind.mindmap"
    static let key = "widget-pending"
    static let dataKey = "widget-json"
    static let changed = Notification.Name("SmPendingChanged")

    static var defaults: UserDefaults? { UserDefaults(suiteName: group) }

    /// Очередь и данные меняют разные процессы (приложение, виджеты, «Поделиться»): читать и писать — по очереди.
    /// Та же блокировка — в ShareExtension/ShareViewController.swift (этого файла в нём нет).
    /// Внутри нельзя вызывать другие методы с блокировкой — она не вложенная.
    private static func locked<T>(_ body: () -> T) -> T {
        guard let dir = FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) else { return body() }
        var out: [T] = []
        var error: NSError?
        NSFileCoordinator(filePresenter: nil).coordinate(writingItemAt: dir.appendingPathComponent("widget.lock"), options: [], error: &error) { _ in
            out.append(body())
        }
        // блокировку не дали — лучше записать без неё, чем потерять нажатие
        return out.first ?? body()
    }

    private static func write(_ list: [[String: Any]], _ d: UserDefaults) {
        if let data = try? JSONSerialization.data(withJSONObject: list), let s = String(data: data, encoding: .utf8) {
            d.set(s, forKey: key)
        }
    }

    private static func json(_ d: UserDefaults) -> [String: Any]? {
        guard let raw = d.string(forKey: dataKey) else { return nil }
        return (try? JSONSerialization.jsonObject(with: Data(raw.utf8))) as? [String: Any]
    }

    /// notify: false — приложение узнает о действии, когда откроется (кнопки таймера фокуса)
    static func push(_ action: [String: Any], notify: Bool = true) {
        guard let d = defaults else { return }
        locked {
            d.synchronize()
            var a = action
            // записи (не переходы): чьи они и свой номер — чтобы не попали другому человеку и не повторились
            if !SmQueue.isMove(a) {
                if a["uid"] == nil { a["uid"] = SmOps.newUid() }
                if a["own"] == nil, let own = json(d)?["own"] as? String, !own.isEmpty { a["own"] = own }
            }
            write(SmQueue.append(SmQueue.parse(d.string(forKey: key)), a), d)
            d.synchronize()
        }
        if notify { DispatchQueue.main.async { NotificationCenter.default.post(name: changed, object: nil) } }
    }

    /// Забрать всю очередь (приложение)
    static func take() -> [[String: Any]] {
        guard let d = defaults else { return [] }
        return locked {
            d.synchronize()
            let list = SmQueue.parse(d.string(forKey: key))
            d.removeObject(forKey: key)
            d.synchronize()
            return list
        }
    }

    /// Новые данные виджетов от приложения. Нажатое в виджете, но ещё не забранное приложением, остаётся видно
    static func update(_ raw: String) {
        guard let d = defaults else { return }
        locked {
            d.synchronize()
            var out = raw
            let queue = SmQueue.parse(d.string(forKey: key))
            if !queue.isEmpty, var obj = (try? JSONSerialization.jsonObject(with: Data(raw.utf8))) as? [String: Any] {
                SmOps.replay(queue, on: &obj)
                if let data = try? JSONSerialization.data(withJSONObject: obj), let s = String(data: data, encoding: .utf8) { out = s }
            }
            d.set(out, forKey: dataKey)
            d.synchronize()
        }
    }

    private static func uiKey(_ kind: String) -> String { "widget-ui-" + kind }

    private static func box(_ kind: String?, _ d: UserDefaults) -> SmBox {
        var ui: SmUi?
        if let kind, let saved = d.data(forKey: uiKey(kind)) { ui = try? JSONDecoder().decode(SmUi.self, from: saved) }
        return SmBox(queue: SmQueue.parse(d.string(forKey: key)), data: json(d), ui: ui)
    }

    /// Кнопка виджета: очередь, данные и состояние панели этого вида виджета меняются вместе.
    /// Сначала сохраняется очередь: если процесс остановят посередине, запись не потеряется и не повторится (uid)
    static func transact(_ kind: String? = nil, _ body: (inout SmBox) -> Void) {
        guard let d = defaults else { return }
        locked {
            d.synchronize()
            var b = box(kind, d)
            body(&b)
            if b.queueChanged {
                write(b.queue, d)
                d.synchronize()
            }
            if b.dataChanged, let obj = b.data, let data = try? JSONSerialization.data(withJSONObject: obj), let s = String(data: data, encoding: .utf8) {
                d.set(s, forKey: dataKey)
            }
            if b.uiChanged, let kind {
                if let ui = b.ui, let data = try? JSONEncoder().encode(ui) {
                    d.set(data, forKey: uiKey(kind))
                } else {
                    d.removeObject(forKey: uiKey(kind))
                }
            }
            d.synchronize()
        }
    }

    /// Что открыто в виджете сейчас (панель, клавиатура, «Отменить»)
    static func ui(_ kind: String, now: Date = Date()) -> SmUi? {
        guard let d = defaults else { return nil }
        return SmOps.visible(box(kind, d), now: now)
    }

    /// Данные, которые приложение отдаёт виджетам (задачи, привычки, язык)
    static func data() -> [String: Any]? {
        guard let d = defaults else { return nil }
        return json(d)
    }

    /// Язык приложения ("ru" | "en" | "kk" | "es"); до первого запуска — язык системы
    static func lang() -> String {
        if let l = data()?["lang"] as? String, ["ru", "en", "kk", "es"].contains(l) { return l }
        let ruLike: Set<String> = ["ru", "uk", "be", "uz", "ky", "tg", "hy", "az", "ka", "tk", "mn"]
        var sawEn = false
        for p in Locale.preferredLanguages {
            let c = String(p.prefix(2)).lowercased()
            if c == "kk" { return "kk" }
            if ruLike.contains(c) { return "ru" }
            if c == "es" && !sawEn { return "es" }
            if c == "en" { sawEn = true }
        }
        return "en"
    }

    /// Подпись на языке приложения
    static func tr(_ ru: String, _ en: String, _ kk: String, es: String? = nil) -> String {
        switch lang() {
        case "en": return en
        case "kk": return kk
        case "es": return es ?? en
        default: return ru
        }
    }

    /// Действие кнопки (Пункт управления, кнопка «Действие», Siri) → элемент очереди
    static func action(for name: String) -> [String: Any] {
        switch name {
        case "voice": return ["type": "voice"]
        case "focus": return ["type": "open_view", "view": "focus"]
        case "focus_start": return ["type": "focus", "action": "start", "at": Date().timeIntervalSince1970 * 1000]
        case "today": return ["type": "open_view", "view": "today"]
        case "new_note": return ["type": "new_note"]
        default: return ["type": "quick_add"]
        }
    }
}

/// Открыть приложение и выполнить в нём действие (кнопки Пункта управления и экрана блокировки, Siri).
/// Файл общий для приложения и виджетов: с openAppWhenRun система выполняет намерение в приложении.
struct SmOpenAppIntent: AppIntent {
    static var title: LocalizedStringResource = "Open SuperMind"
    static var isDiscoverable: Bool = false
    static var openAppWhenRun: Bool = true
    @Parameter(title: "Action") var action: String

    init() {}
    init(action: String) { self.action = action }

    func perform() async throws -> some IntentResult {
        SmPending.push(SmPending.action(for: action))
        return .result()
    }
}
