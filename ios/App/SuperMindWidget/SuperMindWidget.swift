import AppIntents
import SwiftUI
import WidgetKit

// Виджеты SuperMind для iPhone: «Сегодня» (задачи и привычки дня) и «Привычки» — на экране «Домой»
// и на экране блокировки; кнопки «Новая задача» и «Голосом» для экрана блокировки; таймер фокуса (Live Activity).
// Данные кладёт приложение (WidgetBridgePlugin.update) в общую группу App Group — тот же JSON, что у Android-виджетов.
// Нажатия сразу меняют виджет и копятся очередью действий: приложение применяет их, когда открывается
// (src/native/widget.ts → consumePending). Переходы в приложение — ссылки supermind://…
// Кнопки — WidgetActions.swift, вид «Сегодня» — TodayHome.swift, логика без WidgetKit — WidgetCore.swift.

let appGroup = "group.app.twomind.mindmap"
let dataKey = "widget-json"

// MARK: - Данные

struct WTask: Codable, Hashable {
    let id: String
    let t: String
    let d: String?
    let tm: String?
    let p: Int?
}

struct WHabit: Codable, Hashable {
    let id: String
    let n: String
    let e: String?
    let c: String?
    let tg: Int?
    let u: String?
}

struct WHabits: Codable {
    var list: [WHabit]
    /// день → строки [id, сделано, серия, 1 — серия в неделях]
    var days: [String: [[StringOrInt]]]
}

/// Элемент строки привычки: id — строка, остальное — числа
enum StringOrInt: Codable, Hashable {
    case s(String)
    case i(Int)

    init(from decoder: Decoder) throws {
        let c = try decoder.singleValueContainer()
        if let v = try? c.decode(Int.self) { self = .i(v) } else if let v = try? c.decode(Double.self) { self = .i(Int(v)) } else { self = .s(try c.decode(String.self)) }
    }

    func encode(to encoder: Encoder) throws {
        var c = encoder.singleValueContainer()
        switch self {
        case .s(let v): try c.encode(v)
        case .i(let v): try c.encode(v)
        }
    }

    var str: String { if case .s(let v) = self { return v }; return "" }
    var int: Int { if case .i(let v) = self { return v }; return 0 }
}

struct Payload: Codable {
    var tasks: [WTask]?
    var hab: WHabits?
    /// язык приложения: "ru" / "en" / "kk" / "es" / "de" / "ja"…
    var lang: String?
    /// чьи данные (метка без личных данных); после выхода из аккаунта её нет
    var own: String?
    /// когда приложение прислало данные, мс
    var at: Double?
    /// настоящие количества [просрочено, сегодня] на день отправки (список tasks может быть урезан)
    var tn: [Int]?
    /// частые задачи для панели «+»
    var qt: [String]?

    /// то же правило, что SmOps.hasData
    var hasData: Bool { tasks != nil && (own != nil || tasks?.isEmpty == false || hab?.list.isEmpty == false) }
}

/// Язык системы — до первого запуска приложения и для названий в галерее виджетов
let systemEn: Bool = {
    let ruLike: Set<String> = ["ru", "kk", "uk", "be", "uz", "ky", "tg", "hy", "az", "ka", "tk", "mn"]
    return !Locale.preferredLanguages.contains { ruLike.contains(String($0.prefix(2)).lowercased()) }
}()

/// Подпись на языке приложения: английский, русский, казахский или испанский (казахский и испанский — по словарям ниже, язык из данных виджетов)
func L(_ en: Bool, _ ru: String, _ eng: String) -> String {
    // испанский — по языку из данных виджетов (до первого запуска — по системе), прежде флага en:
    // на испанской системе systemEn тоже true
    let wl = widgetLang()
    if case .more(let c) = wl { return LangMore.tr(c, eng) }
    if wl == .es {
        if let s = esWidget[ru] { return s }
        if ru.hasPrefix("ещё ") { return "y " + String(ru.dropFirst(4)) + " más" }
        return eng
    }
    if en { return eng }
    guard wl == .kk else { return ru }
    if let k = kkWidget[ru] { return k }
    if ru.hasPrefix("ещё ") { return "тағы " + ru.dropFirst(4) }
    return ru
}

/// Казахские подписи прежних виджетов («Сегодня», «Привычки», кнопки экрана блокировки)
let kkWidget: [String: String] = [
    "Голосовая команда: задача, трата, заметка.": "Дауыстық команда: тапсырма, шығын, жазба.",
    "Голосом": "Дауыспен",
    "Добавить задачу с экрана блокировки.": "Құлып экранынан тапсырма қосу.",
    "Задач нет 🎉": "Тапсырма жоқ 🎉",
    "Задач нет": "Тапсырма жоқ",
    "Задачи и привычки на сегодня: отмечайте и добавляйте прямо на экране «Домой».": "Бүгінгі тапсырмалар мен әдеттер: «Үй» экранында белгілеп, жаңасын қосыңыз.",
    "На сегодня привычек нет": "Бүгінге әдет жоқ",
    "Новая задача": "Жаңа тапсырма",
    "Откройте SuperMind": "SuperMind-ты ашыңыз",
    "Привычки на сегодня: касание — отметка.": "Бүгінгі әдеттер: түрту — белгілеу.",
    "Привычки": "Әдеттер",
    "Сегодня": "Бүгін",
    "задачи": "тапсырма",
    "задача": "тапсырма",
]
/// Испанские подписи прежних виджетов (те же русские ключи, что у kkWidget)
let esWidget: [String: String] = [
    "Голосовая команда: задача, трата, заметка.": "Comando de voz: una tarea, un gasto o una nota.",
    "Голосом": "Por voz",
    "Добавить задачу с экрана блокировки.": "Agrega una tarea desde la pantalla de bloqueo.",
    "Задач нет 🎉": "Sin tareas 🎉",
    "Задач нет": "Sin tareas",
    "Задачи и привычки на сегодня: отмечайте и добавляйте прямо на экране «Домой».": "Tareas y hábitos de hoy: márcalos y agrega nuevos desde tu pantalla de inicio.",
    "На сегодня привычек нет": "Sin hábitos para hoy",
    "Новая задача": "Nueva tarea",
    "Откройте SuperMind": "Abre SuperMind",
    "Привычки на сегодня: касание — отметка.": "Hábitos de hoy: toca para marcar.",
    "Привычки": "Hábitos",
    "Сегодня": "Hoy",
    "задачи": "tareas",
    "задача": "tarea",
]
func isEn(_ p: Payload?) -> Bool { p?.lang.map { $0 == "en" } ?? systemEn }

/// Привычка на день: сколько сделано и серия
struct HabitDay: Hashable {
    let h: WHabit
    let count: Int
    let streak: Int
    var target: Int { max(1, h.tg ?? 1) }
    var done: Bool { count >= target }
}

enum Store {
    static var defaults: UserDefaults? { UserDefaults(suiteName: appGroup) }

    static func load() -> Payload? {
        guard let raw = defaults?.string(forKey: dataKey) else { return nil }
        return try? JSONDecoder().decode(Payload.self, from: Data(raw.utf8))
    }
}

func ymd(_ date: Date) -> String { SmDates.ymd(date) }

func habitsOn(_ p: Payload?, _ day: String) -> [HabitDay] {
    guard let hab = p?.hab, let rows = hab.days[day] else { return [] }
    let byId = Dictionary(hab.list.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
    return rows.compactMap { r in
        guard r.count >= 3, let h = byId[r[0].str] else { return nil }
        return HabitDay(h: h, count: r[1].int, streak: r[2].int)
    }
}

func color(_ hex: String?, _ fallback: Color = .green) -> Color {
    guard let hex, hex.hasPrefix("#"), hex.count == 7, let v = Int(hex.dropFirst(), radix: 16) else { return fallback }
    return Color(red: Double((v >> 16) & 255) / 255, green: Double((v >> 8) & 255) / 255, blue: Double(v & 255) / 255)
}

func link(_ type: String, _ q: [String: String] = [:]) -> URL {
    var c = URLComponents()
    c.scheme = "supermind"
    c.host = type
    if !q.isEmpty { c.queryItems = q.map { URLQueryItem(name: $0.key, value: $0.value) } }
    return c.url ?? URL(string: "supermind://open")!
}

// MARK: - Таймлайн

struct Entry: TimelineEntry {
    let date: Date
    let payload: Payload?
    /// открытая панель или «Отменить»
    var ui: SmUi?
    /// номера будущих действий: повторное нажатие той же кнопки ничего не удваивает (последний — для «На сегодня»)
    var uids: [String] = []
}

struct Provider: TimelineProvider {
    /// вид виджета, у которого есть панель
    var kind: String?

    func placeholder(in context: Context) -> Entry { Entry(date: Date(), payload: nil) }

    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) {
        let now = Date()
        completion(entry(now, Store.load(), kind.flatMap { SmPending.ui($0, now: now) }))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        let now = Date()
        let payload = Store.load()
        let ui = kind.flatMap { SmPending.ui($0, now: now) }
        // панель закрывается сама, а после полуночи «сегодня» виджет считает сам
        let entries = SmDates.timeline(now, until: ui?.until).map { entry($0, payload, ui) }
        completion(Timeline(entries: entries, policy: .after(min(SmDates.midnight(after: now), now.addingTimeInterval(3 * 3600)))))
    }

    private func entry(_ date: Date, _ payload: Payload?, _ ui: SmUi?) -> Entry {
        let open = ui.map { $0.until > date.timeIntervalSince1970 } ?? false
        return Entry(date: date, payload: payload, ui: open ? ui : nil, uids: kind == nil ? [] : (0..<9).map { _ in SmOps.newUid() })
    }
}

// MARK: - Вид

/// Кружок привычки: сколько сделано
struct HabitRing: View {
    let d: HabitDay
    let size: CGFloat

    var body: some View {
        let line = max(3, size * 0.11)
        ZStack {
            Circle().stroke(color(d.h.c).opacity(0.25), lineWidth: line)
            Circle().trim(from: 0, to: CGFloat(min(d.count, d.target)) / CGFloat(d.target))
                .stroke(color(d.h.c), style: StrokeStyle(lineWidth: line, lineCap: .round))
                .rotationEffect(.degrees(-90))
                .widgetAccentable()
            Text(d.h.e?.isEmpty == false ? d.h.e! : (d.done ? "✓" : ""))
                .font(.system(size: size * 0.46))
        }
        .padding(line / 2)
        .frame(width: size, height: size)
    }
}

struct HabitButton: View {
    enum Look {
        /// только кружок; кружок и название в строку; крупный кружок, название под ним
        case ring, row, tile
    }

    let d: HabitDay
    let day: String
    let l: WidgetLang
    var ring: CGFloat = 28
    var look = Look.row
    var scale = 1.0

    var body: some View {
        let next = d.done ? (d.target > 1 ? max(0, d.count - 1) : 0) : d.count + 1
        Button(intent: HabitIntent(id: d.h.id, date: day, n: next)) {
            switch look {
            case .ring:
                HabitRing(d: d, size: ring).contentShape(Rectangle())
            case .row:
                HStack(spacing: 8) {
                    HabitRing(d: d, size: ring)
                    texts(.leading)
                    Spacer(minLength: 0)
                }
                .frame(maxHeight: .infinity)
                .contentShape(Rectangle())
            case .tile:
                VStack(spacing: 8) {
                    HabitRing(d: d, size: ring)
                    texts(.center)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .contentShape(Rectangle())
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel(d.h.n + (d.target > 1 ? " \(d.count)/\(d.target)" : ""))
    }

    private func texts(_ align: HorizontalAlignment) -> some View {
        let font: Double = ring >= 40 ? 16 : 13
        let unit = d.h.u.map { " " + $0 } ?? ""
        let amount = "\(d.count) \(L(l, "из", "of", "/", "de")) \(d.target)\(unit)"
        return VStack(alignment: align, spacing: 1) {
            Text(d.h.n).font(.system(size: font * scale, weight: .medium)).lineLimit(1).minimumScaleFactor(0.8)
                .strikethrough(d.done && d.target == 1, color: .secondary)
                .foregroundStyle(d.done ? Color.secondary : Color.primary)
            if d.target > 1 {
                Text(amount)
                    .font(.system(size: (font - 2) * scale)).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.7)
            }
        }
    }
}

struct TodayView: View {
    @Environment(\.widgetFamily) var family
    let entry: Entry

    var body: some View {
        let data = TodayData(entry.payload, ymd(entry.date))
        let tasks = data.overdue + data.today
        let total = data.total
        let en = isEn(entry.payload)
        switch family {
        case .accessoryInline:
            Label(total == 0 ? L(en, "Задач нет", "No tasks") : tasksCount(total, WidgetLang.of(entry.payload?.lang)), systemImage: "checkmark.circle")
        case .accessoryCircular:
            ZStack {
                AccessoryWidgetBackground()
                VStack(spacing: 0) {
                    Text("\(total)").font(.system(size: 22, weight: .bold)).minimumScaleFactor(0.6)
                    Text(L(en, "задачи", "tasks")).font(.system(size: 9)).lineLimit(1)
                }
            }
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                Text(L(en, "Сегодня", "Today")).font(.headline).widgetAccentable()
                if tasks.isEmpty {
                    Text(entry.payload?.hasData != true ? L(en, "Откройте SuperMind", "Open SuperMind") : L(en, "Задач нет 🎉", "No tasks 🎉")).font(.caption)
                }
                ForEach(tasks.prefix(2), id: \.self) { t in
                    Text("○ " + t.t).font(.caption).lineLimit(1)
                }
                if total > 2 {
                    Text(L(en, "ещё \(total - 2)", "+\(total - 2) more")).font(.caption2).foregroundStyle(.secondary)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        default:
            GeometryReader { g in
                TodayHome(entry: entry, size: SmSize(family), width: g.size.width, height: g.size.height)
            }
        }
    }
}

struct HabitsView: View {
    @Environment(\.widgetFamily) var family
    let entry: Entry

    var body: some View {
        let day = ymd(entry.date)
        let habits = habitsOn(entry.payload, day)
        let doneH = habits.filter(\.done).count
        let en = isEn(entry.payload)
        switch family {
        case .accessoryInline:
            Label(L(en, "Привычки", "Habits") + " \(doneH)/\(habits.count)", systemImage: "flame")
        case .accessoryCircular:
            Gauge(value: Double(doneH), in: 0...Double(max(1, habits.count))) {
                Image(systemName: "flame")
            } currentValueLabel: {
                Text("\(doneH)/\(habits.count)")
            }
            .gaugeStyle(.accessoryCircularCapacity)
        case .accessoryRectangular:
            VStack(alignment: .leading, spacing: 1) {
                Text(L(en, "Привычки", "Habits") + " \(doneH)/\(habits.count)").font(.headline).widgetAccentable()
                if habits.isEmpty {
                    Text(entry.payload?.hasData != true ? L(en, "Откройте SuperMind", "Open SuperMind") : L(en, "На сегодня привычек нет", "No habits today")).font(.caption)
                }
                ForEach(habits.prefix(3), id: \.self) { h in
                    Text((h.done ? "✓ " : "○ ") + h.h.n).font(.caption).lineLimit(1)
                }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
        default:
            GeometryReader { g in
                HabitsHome(entry: entry, size: SmSize(family), width: g.size.width, height: g.size.height)
            }
        }
    }
}

/// «Привычки» на экране «Домой»: строки и плитки занимают всю высоту
struct HabitsHome: View {
    let entry: Entry
    let size: SmSize
    let width: CGFloat
    let height: CGFloat
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let l = WidgetLang.of(entry.payload?.lang)
        let day = ymd(entry.date)
        let habits = habitsOn(entry.payload, day)
        let k = widgetTextScale(typeSize)
        let head = 24 * k
        let g = SmHabitGrid.make(size: size, height: Double(height) - head, count: habits.count, scale: k)
        let shown = habits.count - g.more
        VStack(alignment: .leading, spacing: 0) {
            HStack(alignment: .top) {
                Text(L(l, "Привычки", "Habits", "Әдеттер", "Hábitos")).font(.system(size: 15 * k, weight: .bold)).lineLimit(1).minimumScaleFactor(0.7)
                Spacer(minLength: 4)
                if !habits.isEmpty {
                    Text("\(habits.filter(\.done).count)/\(habits.count)").font(.system(size: 13 * k, weight: .semibold)).foregroundStyle(.secondary)
                }
            }
            .frame(height: head, alignment: .top)
            if habits.isEmpty {
                VStack(spacing: 6) {
                    Image(systemName: "flame.fill").font(.system(size: size == .large ? 40 : 24)).foregroundStyle(Color.orange).widgetAccentable()
                    Text(entry.payload?.hasData != true
                        ? L(l, "Откройте SuperMind, чтобы виджет показал привычки", "Open SuperMind to see your habits here", "Виджет әдеттерді көрсетуі үшін SuperMind-ты ашыңыз", "Abre SuperMind para ver tus hábitos aquí")
                        : L(l, "На сегодня привычек нет", "No habits today", "Бүгінге әдет жоқ", "Sin hábitos para hoy"))
                        .font(.system(size: 12 * k)).foregroundStyle(.secondary)
                        .multilineTextAlignment(.center).lineLimit(4).minimumScaleFactor(0.7)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                ForEach(0..<g.rows, id: \.self) { r in
                    HStack(spacing: 10) {
                        ForEach(0..<g.cols, id: \.self) { c in
                            let i = r * g.cols + c
                            if i < shown {
                                cell(habits[i], day, l, g.row, k)
                            } else if g.cols > 1, habits.count > 1 {
                                Color.clear.frame(maxWidth: .infinity)
                            }
                        }
                    }
                    .frame(height: g.row)
                }
                if g.more > 0 {
                    Text(L(l, "Ещё \(g.more)", "\(g.more) more", "Тағы \(g.more)", "\(g.more) más"))
                        .font(.system(size: 11 * k, weight: .medium)).foregroundStyle(.secondary)
                        .frame(height: SmHabitGrid.moreHeight(k))
                }
            }
        }
        .frame(width: width, height: height, alignment: .topLeading)
    }

    @ViewBuilder
    private func cell(_ h: HabitDay, _ day: String, _ l: WidgetLang, _ row: Double, _ k: Double) -> some View {
        if row >= 88 * k {
            HabitButton(d: h, day: day, l: l, ring: CGFloat(min(96, row - 54 * k)), look: .tile, scale: k)
        } else {
            HabitButton(d: h, day: day, l: l, ring: CGFloat(min(52, row - 6)), look: .row, scale: k)
        }
    }
}

// MARK: - Виджеты

struct TodayWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: SmKind.today, provider: Provider(kind: SmKind.today)) { entry in
            TodayView(entry: entry)
                .containerBackground(for: .widget) { WidgetBack() }
                .widgetURL(link("open_view", ["view": "today"]))
        }
        .configurationDisplayName(L(systemEn, "Сегодня", "Today"))
        .description(L(systemEn, "Задачи и привычки на сегодня: отмечайте и добавляйте прямо на экране «Домой».", "Today's tasks and habits: check them off and add new ones right from your Home Screen."))
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

struct HabitsWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: SmKind.habits, provider: Provider()) { entry in
            HabitsView(entry: entry)
                .containerBackground(for: .widget) { WidgetBack() }
                .widgetURL(link("open_view", ["view": "habits"]))
        }
        .configurationDisplayName(L(systemEn, "Привычки", "Habits"))
        .description(L(systemEn, "Привычки на сегодня: касание — отметка.", "Today's habits: tap to check one off."))
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge, .accessoryCircular, .accessoryRectangular, .accessoryInline])
    }
}

/// Кнопка на экране блокировки: одно касание — сразу в нужное место приложения
struct ActionButtonView: View {
    let symbol: String
    var body: some View {
        ZStack {
            AccessoryWidgetBackground()
            Image(systemName: symbol).font(.system(size: 24, weight: .semibold))
        }
    }
}

struct QuickAddWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "SuperMindQuickAdd", provider: Provider()) { _ in
            ActionButtonView(symbol: "plus")
                .containerBackground(.fill.tertiary, for: .widget)
                .widgetURL(link("quick_add"))
        }
        .configurationDisplayName(L(systemEn, "Новая задача", "New task"))
        .description(L(systemEn, "Добавить задачу с экрана блокировки.", "Add a task from your Lock Screen."))
        .supportedFamilies([.accessoryCircular])
    }
}

struct VoiceWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: "SuperMindVoice", provider: Provider()) { _ in
            ActionButtonView(symbol: "mic.fill")
                .containerBackground(.fill.tertiary, for: .widget)
                .widgetURL(link("voice"))
        }
        .configurationDisplayName(L(systemEn, "Голосом", "By voice"))
        .description(L(systemEn, "Голосовая команда: задача, трата, заметка.", "Voice command: a task, an expense or a note."))
        .supportedFamilies([.accessoryCircular])
    }
}

// MARK: - Таймер фокуса (Live Activity)

func focusTint(_ s: FocusAttributes.ContentState) -> Color {
    s.stopwatch ? .orange : s.phase == "work" ? .purple : .green
}

func clock(_ sec: Double) -> String {
    let t = max(0, Int(sec))
    let h = t / 3600, m = (t % 3600) / 60, s = t % 60
    return h > 0 ? String(format: "%d:%02d:%02d", h, m, s) : String(format: "%02d:%02d", m, s)
}

struct FocusClock: View {
    let s: FocusAttributes.ContentState
    var body: some View {
        if s.running, s.stopwatch, let start = s.start {
            Text(start, style: .timer)
        } else if s.running, let end = s.endAt {
            Text(timerInterval: Date()...max(end, Date()), countsDown: true)
        } else {
            Text(clock(s.stopwatch ? (s.elapsed ?? 0) : (s.left ?? 0)))
        }
    }
}

struct FocusButtons: View {
    let s: FocusAttributes.ContentState
    let a: FocusAttributes
    var body: some View {
        // строгий фокус: без паузы и «Стоп» — иначе его можно обойти с экрана блокировки
        if s.strict != true {
            HStack(spacing: 8) {
                Button(intent: FocusControlIntent(action: s.running ? "pause" : "resume")) {
                    Label(s.running ? a.pauseLabel : a.resumeLabel, systemImage: s.running ? "pause.fill" : "play.fill")
                        .labelStyle(.iconOnly)
                        .frame(width: 36, height: 36)
                }
                .buttonStyle(.plain)
                .background(Circle().fill(Color.white.opacity(0.18)))
                Button(intent: FocusControlIntent(action: "stop")) {
                    Label(a.stopLabel, systemImage: "stop.fill")
                        .labelStyle(.iconOnly)
                        .frame(width: 36, height: 36)
                }
                .buttonStyle(.plain)
                .background(Circle().fill(Color.white.opacity(0.18)))
            }
        }
    }
}

struct FocusProgress: View {
    let s: FocusAttributes.ContentState
    var body: some View {
        if !s.stopwatch, s.total > 0 {
            if s.running, let end = s.endAt {
                ProgressView(timerInterval: end.addingTimeInterval(-s.total)...max(end, end.addingTimeInterval(-s.total + 1)), countsDown: false) { EmptyView() } currentValueLabel: { EmptyView() }
            } else {
                ProgressView(value: min(1, max(0, (s.total - (s.left ?? s.total)) / s.total)))
            }
        }
    }
}

struct FocusLiveWidget: Widget {
    var body: some WidgetConfiguration {
        ActivityConfiguration(for: FocusAttributes.self) { ctx in
            let s = ctx.state
            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .center, spacing: 12) {
                    Image(systemName: s.stopwatch ? "stopwatch" : "timer")
                        .font(.system(size: 22, weight: .semibold))
                        .foregroundStyle(focusTint(s))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(s.running ? s.title : s.title + " · " + ctx.attributes.pausedLabel).font(.headline).lineLimit(1)
                        if let task = s.task, !task.isEmpty {
                            Text(task).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
                        }
                    }
                    Spacer(minLength: 4)
                    FocusClock(s: s)
                        .font(.system(size: 30, weight: .semibold).monospacedDigit())
                        .multilineTextAlignment(.trailing)
                        .frame(maxWidth: 120, alignment: .trailing)
                    FocusButtons(s: s, a: ctx.attributes)
                }
                FocusProgress(s: s).tint(focusTint(s))
            }
            .padding(16)
            .widgetURL(link("open_view", ["view": "focus"]))
        } dynamicIsland: { ctx in
            let s = ctx.state
            return DynamicIsland {
                DynamicIslandExpandedRegion(.leading) {
                    Label(s.title, systemImage: s.stopwatch ? "stopwatch" : "timer")
                        .font(.subheadline.weight(.semibold))
                        .foregroundStyle(focusTint(s))
                        .lineLimit(1)
                }
                DynamicIslandExpandedRegion(.trailing) {
                    FocusClock(s: s)
                        .font(.title2.weight(.semibold).monospacedDigit())
                        .multilineTextAlignment(.trailing)
                        .frame(maxWidth: 110, alignment: .trailing)
                }
                DynamicIslandExpandedRegion(.bottom) {
                    HStack {
                        Text(s.task ?? (s.running ? "" : ctx.attributes.pausedLabel)).font(.subheadline).foregroundStyle(.secondary).lineLimit(1)
                        Spacer()
                        FocusButtons(s: s, a: ctx.attributes)
                    }
                }
            } compactLeading: {
                Image(systemName: s.stopwatch ? "stopwatch" : "timer").foregroundStyle(focusTint(s))
            } compactTrailing: {
                FocusClock(s: s)
                    .monospacedDigit()
                    .multilineTextAlignment(.trailing)
                    .frame(maxWidth: 52)
            } minimal: {
                Image(systemName: s.stopwatch ? "stopwatch" : "timer").foregroundStyle(focusTint(s))
            }
            .widgetURL(link("open_view", ["view": "focus"]))
        }
    }
}

// в режиме картинок (ios/scripts/widget-previews.sh) точка входа — маленький хост
#if !WIDGET_PREVIEW
@main
struct SuperMindWidgets: WidgetBundle {
    var body: some Widget {
        TodayWidget()
        HabitsWidget()
        QuickAddWidget()
        VoiceWidget()
        FocusLiveWidget()
        FinanceWidget()
        FocusWidget()
        #if canImport(AlarmKit)
        if #available(iOS 26.0, *) {
            AlarmLiveWidget()
        }
        #endif
        if #available(iOS 18.0, *) {
            SmNewTaskControl()
            SmVoiceControl()
            SmFocusControl()
        }
    }
}
#endif
