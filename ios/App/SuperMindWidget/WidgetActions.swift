import AppIntents
import SwiftUI
import WidgetKit

// Кнопки виджетов (iOS 17+): приложение не открывается. Каждая меняет очередь, данные и состояние панели
// одной операцией (SmPending.transact), вся логика — в WidgetCore.swift. Виджет, в котором нажали,
// система перерисовывает сама; остальные того же вида просим обновиться после записи и отмены.

enum SmKind {
    static let today = "SuperMindToday"
    static let habits = "SuperMindHabits"
    static let finance = "SuperMindFinance"
}

// MARK: - Действия

struct CompleteTaskIntent: AppIntent {
    static var title: LocalizedStringResource = "Выполнить задачу"
    static var isDiscoverable: Bool = false
    @Parameter(title: "Задача") var id: String
    @Parameter(title: "Дата") var date: String

    init() {}
    init(id: String, date: String) {
        self.id = id
        self.date = date
    }

    func perform() async throws -> some IntentResult {
        let (id, date) = (self.id, self.date)
        SmPending.transact(SmKind.today) { SmOps.complete(&$0, id: id, date: date, now: Date()) }
        return .result()
    }
}

struct HabitIntent: AppIntent {
    static var title: LocalizedStringResource = "Отметить привычку"
    static var isDiscoverable: Bool = false
    @Parameter(title: "Привычка") var id: String
    @Parameter(title: "Дата") var date: String
    @Parameter(title: "Значение") var n: Int

    init() {}
    init(id: String, date: String, n: Int) {
        self.id = id
        self.date = date
        self.n = n
    }

    func perform() async throws -> some IntentResult {
        let (id, date, n) = (self.id, self.date, self.n)
        SmPending.transact { SmOps.habit(&$0, id: id, date: date, n: n, now: Date()) }
        // привычка есть в двух виджетах, а кнопка передаёт готовое число: в другом оно не должно остаться прежним
        WidgetCenter.shared.reloadTimelines(ofKind: SmKind.today)
        WidgetCenter.shared.reloadTimelines(ofKind: SmKind.habits)
        return .result()
    }
}

/// Панель «Новая задача» в виджете «Сегодня»: open, close, today, tomorrow
struct TodayPanelIntent: AppIntent {
    static var title: LocalizedStringResource = "Новая задача"
    static var isDiscoverable: Bool = false
    @Parameter(title: "Действие") var op: String

    init() {}
    init(_ op: String) { self.op = op }

    func perform() async throws -> some IntentResult {
        let op = self.op
        SmPending.transact(SmKind.today) { SmOps.panel(&$0, op, now: Date()) }
        return .result()
    }
}

/// Частая задача одной кнопкой
struct AddTaskIntent: AppIntent {
    static var title: LocalizedStringResource = "Добавить задачу"
    static var isDiscoverable: Bool = false
    @Parameter(title: "Номер") var uid: String
    @Parameter(title: "Название") var name: String
    @Parameter(title: "Завтра") var tomorrow: Bool

    init() {}
    init(uid: String, name: String, tomorrow: Bool) {
        self.uid = uid
        self.name = name
        self.tomorrow = tomorrow
    }

    func perform() async throws -> some IntentResult {
        let (uid, name, tomorrow) = (self.uid, self.name, self.tomorrow)
        SmPending.transact(SmKind.today) { SmOps.addTask(&$0, uid: uid, title: name, tomorrow: tomorrow, now: Date()) }
        WidgetCenter.shared.reloadTimelines(ofKind: SmKind.today)
        return .result()
    }
}

/// «На сегодня»: перенести все просроченные
struct MoveOverdueIntent: AppIntent {
    static var title: LocalizedStringResource = "Перенести на сегодня"
    static var isDiscoverable: Bool = false
    @Parameter(title: "Номер") var uid: String
    @Parameter(title: "Дата") var day: String

    init() {}
    init(uid: String, day: String) {
        self.uid = uid
        self.day = day
    }

    func perform() async throws -> some IntentResult {
        let (uid, day) = (self.uid, self.day)
        SmPending.transact(SmKind.today) { SmOps.moveOverdue(&$0, uid: uid, shown: day, now: Date()) }
        WidgetCenter.shared.reloadTimelines(ofKind: SmKind.today)
        return .result()
    }
}

/// Клавиатура траты: действия — в SmOps.keypad
struct KeypadIntent: AppIntent {
    static var title: LocalizedStringResource = "Новая трата"
    static var isDiscoverable: Bool = false
    @Parameter(title: "Номер") var uid: String
    @Parameter(title: "Действие") var op: String

    init() {}
    init(_ op: String, uid: String = "") {
        self.op = op
        // «open» номер не нужен, но пустой обязательный параметр система может не принять
        self.uid = uid.isEmpty ? "new" : uid
    }

    func perform() async throws -> some IntentResult {
        let (uid, op) = (self.uid, self.op)
        SmPending.transact(SmKind.finance) { SmOps.keypad(&$0, uid: uid, op, now: Date()) }
        if op == "save" { WidgetCenter.shared.reloadTimelines(ofKind: SmKind.finance) }
        return .result()
    }
}

/// «Отменить»: убрать действие из очереди, если приложение его ещё не забрало
struct UndoIntent: AppIntent {
    static var title: LocalizedStringResource = "Отменить"
    static var isDiscoverable: Bool = false
    @Parameter(title: "Виджет") var kind: String
    @Parameter(title: "Номер") var uid: String

    init() {}
    init(kind: String, uid: String) {
        self.kind = kind
        self.uid = uid
    }

    func perform() async throws -> some IntentResult {
        let (kind, uid) = (self.kind, self.uid)
        SmPending.transact(kind) { SmOps.undo(&$0, uid: uid, now: Date()) }
        WidgetCenter.shared.reloadTimelines(ofKind: kind)
        return .result()
    }
}

// MARK: - Общий вид

extension SmSize {
    init(_ family: WidgetFamily) {
        switch family {
        case .systemSmall: self = .small
        case .systemMedium: self = .medium
        default: self = .large
        }
    }
}

extension WidgetLang {
    var code: String {
        switch self {
        case .ru: return "ru"
        case .en: return "en"
        case .kk: return "kk"
        case .es: return "es"
        case .more(let c): return c
        }
    }
}

/// Фон как у виджетов Apple: белый, в тёмной теме — тёмно-серый. Цвета — не из системной палитры:
/// так картинки виджетов (ios/scripts/widget-previews.sh) не отличаются от настоящих
struct WidgetBack: View {
    @Environment(\.colorScheme) private var scheme
    var body: some View {
        scheme == .dark ? Color(red: 0.11, green: 0.11, blue: 0.118) : Color.white
    }
}

/// Крупный системный шрифт: текст растёт, но не настолько, чтобы виджет перестал помещаться
func widgetTextScale(_ size: DynamicTypeSize) -> Double {
    if size.isAccessibilitySize { return 1.3 }
    switch size {
    case .xLarge: return 1.06
    case .xxLarge: return 1.12
    case .xxxLarge: return 1.2
    default: return 1
    }
}

func priorityColor(_ p: Int?) -> Color {
    switch p ?? 0 {
    case 1: return Color(red: 0.94, green: 0.27, blue: 0.27)
    case 2: return Color(red: 0.98, green: 0.45, blue: 0.09)
    case 3: return Color(red: 0.23, green: 0.51, blue: 0.96)
    default: return Color.secondary
    }
}

/// Плашка кнопки. В тонированном режиме (iOS 18+) система красит всё одним цветом,
/// поэтому сплошной фон с белым текстом там заменяется полупрозрачным
struct Plate: ViewModifier {
    @Environment(\.widgetRenderingMode) private var mode
    var on = false
    var radius: CGFloat = 10
    var tint: Color = .accentColor

    func body(content: Content) -> some View {
        let full = mode == .fullColor
        let fill: Color = on ? (full ? tint : Color.primary.opacity(0.32)) : Color.primary.opacity(full ? 0.07 : 0.14)
        content
            .foregroundStyle(on && full ? Color.white : Color.primary)
            .background(RoundedRectangle(cornerRadius: radius, style: .continuous).fill(fill))
            .contentShape(Rectangle())
    }
}

extension View {
    func plate(on: Bool = false, radius: CGFloat = 10, tint: Color = .accentColor) -> some View {
        modifier(Plate(on: on, radius: radius, tint: tint))
    }
}

/// Полоска «Сделано … Отменить»
struct UndoBar: View {
    let title: String
    let kind: String
    let uid: String
    let l: WidgetLang
    var height: CGFloat = 36

    var body: some View {
        // подпись не влезла: на высокой полоске — в две строки, на низкой — мельче, а потом стрелка вместо слова
        let tall = height >= 34
        ViewThatFits(in: .horizontal) {
            bar(word: true, font: 13, lines: 1)
            bar(word: true, font: tall ? 13 : 11, lines: 1)
            bar(word: tall, font: tall ? 12 : 13, lines: tall ? 2 : 1)
        }
    }

    private func bar(word: Bool, font: Double, lines: Int) -> some View {
        let undo = L(l, "Отменить", "Undo", "Болдырмау", "Deshacer")
        return HStack(spacing: 8) {
            Image(systemName: "checkmark.circle.fill").font(.system(size: 15)).foregroundStyle(Color.green)
            Text(title).font(.system(size: font, weight: .medium)).lineLimit(lines).minimumScaleFactor(0.75)
                .multilineTextAlignment(.leading)
            Spacer(minLength: 4)
            Button(intent: UndoIntent(kind: kind, uid: uid)) {
                Group {
                    if word {
                        Text(undo).lineLimit(1).fixedSize().padding(.horizontal, 10)
                    } else {
                        Image(systemName: "arrow.uturn.backward").frame(width: 40)
                    }
                }
                .font(.system(size: 13, weight: .semibold))
                .frame(height: height - 6)
                .plate(radius: 9)
                .accessibilityLabel(undo)
            }
            .buttonStyle(.plain)
        }
        .padding(.leading, 10)
        .padding(.trailing, 3)
        .frame(height: height)
        .background(RoundedRectangle(cornerRadius: 12, style: .continuous).fill(Color.primary.opacity(0.06)))
    }
}

/// Промах между кнопками панели не открывает приложение: касание только продлевает её показ
struct Catcher<I: AppIntent>: View {
    let intent: I
    var body: some View {
        Button(intent: intent) {
            Color.clear.frame(maxWidth: .infinity, maxHeight: .infinity).contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .padding(-8)
        .accessibilityHidden(true)
    }
}

/// Круглая кнопка «закрыть» с большой зоной касания
struct CloseLabel: View {
    let l: WidgetLang
    var size: CGFloat = 32
    var body: some View {
        Image(systemName: "xmark")
            .font(.system(size: 12, weight: .bold))
            .frame(width: size, height: size)
            .plate(radius: size / 2)
            .accessibilityLabel(L(l, "Закрыть", "Close", "Жабу", "Cerrar"))
    }
}
