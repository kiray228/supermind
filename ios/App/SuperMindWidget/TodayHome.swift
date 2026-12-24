import AppIntents
import SwiftUI
import WidgetKit

// Виджет «Сегодня» на экране «Домой». Размер передаётся явно (его же используют картинки виджетов без Xcode);
// сколько строк показать, считает SmLayout по высоте, поэтому высота каждой части задана точно.

/// Задачи дня по блокам
struct TodayData {
    var overdue: [WTask] = []
    var today: [WTask] = []
    var later: [WTask] = []
    var overdueTotal = 0
    var todayTotal = 0
    /// частые задачи, которых ещё нет на сегодня
    var quick: [String] = []

    var total: Int { overdueTotal + todayTotal }

    /// first — только что добавленная задача: показать первой, чтобы её было видно
    init(_ p: Payload?, _ day: String, first: String = "") {
        let dated = (p?.tasks ?? []).enumerated().filter { $0.element.d != nil }
        let sorted = dated.sorted { a, b in
            let (x, y) = (a.element, b.element)
            if x.d != y.d { return (x.d ?? "") < (y.d ?? "") }
            if x.tm != y.tm { return (x.tm ?? "99") < (y.tm ?? "99") }
            return a.offset < b.offset
        }.map(\.element)
        overdue = sorted.filter { ($0.d ?? "") < day }
        today = sorted.filter { $0.d == day }
        later = sorted.filter { ($0.d ?? "") > day }
        if let i = today.firstIndex(where: { $0.id == first }) { today.insert(today.remove(at: i), at: 0) }
        if let i = later.firstIndex(where: { $0.id == first }) { later.insert(later.remove(at: i), at: 0) }
        overdueTotal = overdue.count
        todayTotal = today.count
        // список урезан приложением: настоящие количества верны только в день отправки
        if let tn = p?.tn, tn.count == 2, let at = p?.at, ymd(Date(timeIntervalSince1970: at / 1000)) == day {
            overdueTotal = max(overdueTotal, tn[0])
            todayTotal = max(todayTotal, tn[1])
        }
        let names = Set(today.map { $0.t.lowercased() })
        quick = Array((p?.qt ?? []).filter { !$0.isEmpty && !names.contains($0.lowercased()) }.prefix(8))
    }
}

struct TodayHome: View {
    let entry: Entry
    let size: SmSize
    let width: CGFloat
    let height: CGFloat
    @Environment(\.dynamicTypeSize) private var typeSize

    private var l: WidgetLang { WidgetLang.of(entry.payload?.lang) }
    private var day: String { ymd(entry.date) }
    private var hasData: Bool { entry.payload?.hasData == true }
    /// без частых задач (старая версия приложения) «+» открывает приложение, как раньше
    private var hasPanel: Bool { hasData && !(entry.payload?.qt ?? []).isEmpty }

    var body: some View {
        if size != .small, entry.ui?.mode == .panel, hasPanel {
            TodayPanel(entry: entry, size: size, l: l)
                // клавишам нужно больше места, чем оставляют поля виджета
                .frame(width: width + 12, height: height + 12)
                .background(Catcher(intent: TodayPanelIntent("touch")))
                .padding(-6)
        } else {
            content
        }
    }

    private var content: some View {
        let k = widgetTextScale(typeSize)
        let done = entry.ui?.mode == .done && size != .small ? entry.ui : nil
        let data = TodayData(entry.payload, day, first: entry.ui?.what == "add_task" ? "w-" + (entry.ui?.uid ?? "") : "")
        let habits = habitsOn(entry.payload, day)
        let input = SmLayout.Input(
            size: size, height: Double(height) - SmLayout.header(size, k),
            overdue: data.overdue.count, today: data.today.count, later: data.later.count,
            hidden: max(0, data.total - data.overdue.count - data.today.count),
            habits: habits.count, chips: hasPanel ? data.quick.count : 0, bar: done != nil, scale: k
        )
        let narrow: CGFloat = min(96, max(76, width * 0.27))
        let side: CGFloat = k > 1.2 ? narrow * 1.1 : narrow
        return Group {
            if size == .medium {
                HStack(alignment: .top, spacing: 12) {
                    sideDate(data, habits, k).frame(width: side, height: height, alignment: .topLeading)
                    list(input, data, habits, done, k, width - side - 12).frame(height: height, alignment: .top)
                }
            } else {
                VStack(alignment: .leading, spacing: 0) {
                    header(data, k).frame(height: CGFloat(SmLayout.header(size, k)), alignment: .top)
                    list(input, data, habits, done, k, width)
                }
                .frame(height: height, alignment: .top)
            }
        }
        .frame(width: width, alignment: .leading)
    }

    // MARK: Шапка

    private func counter(_ data: TodayData, _ k: Double) -> some View {
        Text(data.total == 0 ? L(l, "Задач нет", "No tasks", "Тапсырма жоқ", "Sin tareas") : tasksCount(data.total, l))
            .font(.system(size: 12 * k, weight: .medium))
            .foregroundStyle(.secondary)
            .lineLimit(1)
            .minimumScaleFactor(0.7)
    }

    @ViewBuilder
    private func plus(_ d: CGFloat) -> some View {
        let icon = Image(systemName: "plus")
            .font(.system(size: d * 0.45, weight: .semibold))
            .frame(width: d, height: d)
            .plate(on: true, radius: d / 2)
            .widgetAccentable()
            .accessibilityLabel(L(l, "Новая задача", "New task", "Жаңа тапсырма", "Nueva tarea"))
        if hasPanel {
            Button(intent: TodayPanelIntent("open")) { icon }.buttonStyle(.plain)
        } else if hasData {
            Link(destination: link("quick_add")) { icon }
        }
    }

    @ViewBuilder
    private func header(_ data: TodayData, _ k: Double) -> some View {
        let week = SmDates.weekday(day, lang: l.code)
        if size == .small {
            HStack(spacing: 4) {
                Text(SmDates.short(day, lang: l.code, today: day))
                    .font(.system(size: 14 * k, weight: .bold))
                    .lineLimit(1)
                    .layoutPriority(1)
                Text(SmDates.weekdayShort(day, lang: l.code)).font(.system(size: 13 * k, weight: .semibold)).foregroundStyle(Color.red).lineLimit(1)
                Spacer(minLength: 2)
                if data.total > 0 {
                    Text("\(data.total)").font(.system(size: 14 * k, weight: .bold)).foregroundStyle(.secondary).layoutPriority(1)
                }
            }
        } else {
            HStack(alignment: .top, spacing: 8) {
                VStack(alignment: .leading, spacing: 0) {
                    Text(week.uppercased()).font(.system(size: 10.5 * k, weight: .semibold)).foregroundStyle(Color.red).lineLimit(1).widgetAccentable()
                    Text(SmDates.long(day, lang: l.code)).font(.system(size: 18 * k, weight: .bold)).lineLimit(1).minimumScaleFactor(0.7)
                }
                Spacer(minLength: 4)
                if hasData { counter(data, k).frame(height: 32) }
                plus(32)
            }
        }
    }

    /// Средний виджет: дата сбоку, как у «Календаря»
    private func sideDate(_ data: TodayData, _ habits: [HabitDay], _ k: Double) -> some View {
        let full = height >= 125
        return VStack(alignment: .leading, spacing: 0) {
            Text(SmDates.weekday(day, lang: l.code).uppercased())
                .font(.system(size: 10.5, weight: .semibold)).foregroundStyle(Color.red)
                .lineLimit(1).minimumScaleFactor(0.6).widgetAccentable()
            Text(SmDates.number(day)).font(.system(size: full ? 34 : 28, weight: .semibold)).lineLimit(1)
                .frame(height: full ? 38 : 31)
            if hasData {
                counter(data, min(k, 1.1))
                if !habits.isEmpty, full {
                    Text(L(l, "Привычки", "Habits", "Әдеттер", "Hábitos") + " \(habits.filter(\.done).count)/\(habits.count)")
                        .font(.system(size: 11)).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.6)
                        .padding(.top, 1)
                }
            }
            Spacer(minLength: 0)
            plus(36)
        }
    }

    // MARK: Список

    private func list(_ input: SmLayout.Input, _ data: TodayData, _ habits: [HabitDay], _ done: SmUi?, _ k: Double, _ w: CGFloat) -> some View {
        let lay = SmLayout.make(input)
        let m = SmLayout.Metrics(size, k)
        let headers = lay.heads && lay.overdue > 0
        let none = input.overdue + input.today == 0
        let alone = none && lay.later == 0 && lay.chipRows == 0 && lay.habitRows == 0
        let fill = none && !lay.calm
        return VStack(alignment: .leading, spacing: 0) {
            Group {
                if none {
                    empty(k, alone: alone, fill: fill, low: m.empty)
                }
                if headers {
                    overdueHead(data, k).frame(height: m.over)
                }
                rows(data.overdue.prefix(lay.overdue), lay.row, k, headed: headers)
                if headers, lay.today > 0 {
                    head(L(l, "Сегодня", "Today", "Бүгін", "Hoy"), data.todayTotal, k).frame(height: m.head, alignment: .bottom)
                }
                rows(data.today.prefix(lay.today), lay.row, k)
                if lay.more > 0 {
                    Text(L(l, "Ещё \(lay.more)", "\(lay.more) more", "Тағы \(lay.more)", "\(lay.more) más"))
                        .font(.system(size: 11 * k, weight: .medium)).foregroundStyle(.secondary).lineLimit(1)
                        .frame(height: m.more)
                }
            }
            if lay.habitRows > 0 {
                head(L(l, "Привычки", "Habits", "Әдеттер", "Hábitos") + " · \(habits.filter(\.done).count)/\(habits.count)", 0, k)
                    .frame(height: m.head, alignment: .bottom)
                habitList(Array(habits.prefix(lay.habitRows * 2)), m.habit, k, w)
            }
            if lay.later > 0 {
                head(L(l, "Следующие дни", "Coming up", "Алдағы күндер", "Próximos días"), 0, k).frame(height: m.head, alignment: .bottom)
                rows(data.later.prefix(lay.later), lay.row, k)
            }
            if lay.chipRows > 0 {
                head(L(l, "Добавить на сегодня", "Add for today", "Бүгінге қосу", "Agregar para hoy"), 0, k).frame(height: m.head, alignment: .bottom)
                QuickGrid(titles: data.quick, uids: entry.uids, cols: lay.chipCols, rows: lay.chipRows, height: lay.chip * Double(lay.chipRows), gap: 5, font: 13 * k, tomorrow: false)
            }
            if lay.calm {
                calm(k)
            } else if !fill {
                Spacer(minLength: 0)
            }
            if lay.rings {
                rings(habits, m.rings, w)
            }
            if let done {
                UndoBar(title: doneTitle(done), kind: SmKind.today, uid: done.uid, l: l, height: m.bar - 6)
                    .frame(height: m.bar, alignment: .bottom)
            }
        }
        .frame(width: w, alignment: .leading)
    }

    private var headFont: Double { size == .large ? 13 : 11 }

    private func doneTitle(_ ui: SmUi) -> String {
        if size == .medium, !ui.tomorrow {
            // места мало: галочка слева уже говорит, что готово
            return ui.what == "move_overdue" ? L(l, "Перенесено: \(ui.text)", "Moved: \(ui.text)", "Ауыстырылды: \(ui.text)", "Movida: \(ui.text)") : ui.text
        }
        if ui.what == "move_overdue" {
            return L(l, "Перенесено на сегодня: \(ui.text)", "Moved to today: \(ui.text)", "Бүгінге ауыстырылды: \(ui.text)", "Movida a hoy: \(ui.text)")
        }
        return ui.tomorrow
            ? L(l, "На завтра: \(ui.text)", "Tomorrow: \(ui.text)", "Ертеңге: \(ui.text)", "Para mañana: \(ui.text)")
            : L(l, "Добавлено: \(ui.text)", "Added: \(ui.text)", "Қосылды: \(ui.text)", "Agregada: \(ui.text)")
    }

    private func head(_ title: String, _ n: Int, _ k: Double) -> some View {
        Text(n > 0 ? "\(title) · \(n)" : title)
            .font(.system(size: headFont * k, weight: .semibold))
            .foregroundStyle(.secondary)
            .lineLimit(1)
            .minimumScaleFactor(0.7)
            .padding(.bottom, 2)
    }

    private func overdueHead(_ data: TodayData, _ k: Double) -> some View {
        HStack(spacing: 6) {
            Text(L(l, "Просрочено", "Overdue", "Мерзімі өткен", "Vencidas") + " · \(data.overdueTotal)")
                .font(.system(size: headFont * k, weight: .semibold))
                .foregroundStyle(Color.red)
                .lineLimit(1)
                .minimumScaleFactor(0.7)
            Spacer(minLength: 0)
            if size == .large, let uid = entry.uids.last {
                Button(intent: MoveOverdueIntent(uid: uid, day: day)) {
                    Text(L(l, "На сегодня", "Move to today", "Бүгінге", "Para hoy"))
                        .font(.system(size: 12 * k, weight: .semibold))
                        .lineLimit(1)
                        .padding(.horizontal, 10)
                        .frame(height: 24 * k)
                        .plate(radius: 12 * k)
                        .frame(height: 30 * k)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .fixedSize()
            }
        }
    }

    private func rows(_ tasks: ArraySlice<WTask>, _ row: Double, _ k: Double, headed: Bool = false) -> some View {
        let list = Array(tasks)
        return ForEach(list.indices, id: \.self) { i in
            TaskRow(t: list[i], day: day, l: l, height: row, size: size, scale: k, line: size == .large && i < list.count - 1, headed: headed)
        }
    }

    private func empty(_ k: Double, alone: Bool, fill: Bool, low: Double) -> some View {
        let big = size == .large
        let icon: Double = big ? (alone ? 46 : 30) : (alone ? 26 : 16)
        let title: Double = big ? 16 : 13
        let small: Double = big ? 13 : 11
        let sub = !hasData
            ? L(l, "Откройте SuperMind, чтобы виджет показал ваш день", "Open SuperMind to see your day here", "Виджет күніңізді көрсетуі үшін SuperMind-ты ашыңыз", "Abre SuperMind para ver tu día aquí")
            : size == .small ? "" : L(l, "Нажмите +, чтобы добавить задачу", "Tap + to add a task", "Тапсырма қосу үшін + түймесін басыңыз", "Toca + para agregar una tarea")
        return VStack(spacing: big ? 6 : 3) {
            Image(systemName: hasData ? "checkmark.circle.fill" : "sparkles")
                .font(.system(size: icon * k))
                .foregroundStyle(hasData ? Color.green : Color.accentColor)
                .widgetAccentable()
            if hasData {
                Text(L(l, "На сегодня всё", "All clear today", "Бүгінге тапсырма жоқ", "Todo listo por hoy"))
                    .font(.system(size: title * k, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.7)
            }
            if !sub.isEmpty, alone || big {
                Text(sub)
                    .font(.system(size: small * k)).foregroundStyle(.secondary)
                    .multilineTextAlignment(.center).lineLimit(hasData ? 1 : 4).minimumScaleFactor(0.7)
            }
        }
        .frame(maxWidth: .infinity)
        .frame(minHeight: CGFloat(low), maxHeight: fill ? .infinity : CGFloat(low))
    }

    private func calm(_ k: Double) -> some View {
        VStack(spacing: 6) {
            Image(systemName: "sun.max.fill").font(.system(size: size == .large ? 26 : 18)).foregroundStyle(Color.orange).widgetAccentable()
            Text(L(l, "Больше дел на сегодня нет", "Nothing else today", "Бүгінге басқа тапсырма жоқ", "No hay más tareas para hoy"))
                .font(.system(size: (headFont - 1) * k)).foregroundStyle(.secondary)
                .multilineTextAlignment(.center).lineLimit(size == .small ? 2 : 1).minimumScaleFactor(0.7)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    // MARK: Привычки

    private func rings(_ habits: [HabitDay], _ height: Double, _ w: CGFloat) -> some View {
        let ring: CGFloat = size == .large ? 32 : 26
        let gap: CGFloat = 8
        let fit = max(1, Int((w + gap) / (ring + gap)))
        let shown = habits.count > fit ? max(1, fit - 1) : habits.count
        return HStack(spacing: gap) {
            ForEach(habits.prefix(shown), id: \.self) { h in
                HabitButton(d: h, day: day, l: l, ring: ring, look: .ring)
            }
            if habits.count > shown {
                Text("+\(habits.count - shown)").font(.system(size: 12, weight: .semibold)).foregroundStyle(.secondary)
                    .frame(width: ring)
            }
        }
        .frame(height: height, alignment: .bottom)
    }

    private func habitList(_ habits: [HabitDay], _ row: Double, _ k: Double, _ w: CGFloat) -> some View {
        let pairs = stride(from: 0, to: habits.count, by: 2).map { Array(habits[$0..<min($0 + 2, habits.count)]) }
        return VStack(alignment: .leading, spacing: 0) {
            ForEach(pairs.indices, id: \.self) { i in
                HStack(spacing: 10) {
                    ForEach(pairs[i], id: \.self) { h in
                        HabitButton(d: h, day: day, l: l, ring: 28, look: .row, scale: k)
                            .frame(width: (w - 10) / 2, height: row, alignment: .leading)
                    }
                }
            }
        }
        .frame(width: w, alignment: .leading)
    }
}

/// 1 задача / 2 задачи / 5 задач — на языке приложения
func tasksCount(_ n: Int, _ l: WidgetLang) -> String {
    let a = n % 100, b = n % 10
    var ru = "задач"
    if a < 11 || a > 19 {
        if b == 1 { ru = "задача" }
        if b > 1, b < 5 { ru = "задачи" }
    }
    return L(l, "\(n) \(ru)", n == 1 && !LangMore.has(l.code) ? "1 task" : "\(n) tasks", "\(n) тапсырма", "\(n) " + (n == 1 ? "tarea" : "tareas"))
}

struct TaskRow: View {
    let t: WTask
    let day: String
    let l: WidgetLang
    let height: Double
    let size: SmSize
    var scale = 1.0
    /// тонкая линия под строкой
    var line = false
    /// строка под заголовком «Просрочено»
    var headed = false

    var body: some View {
        // строки выше — текст крупнее
        let font: Double = TaskRow.fontSize(height / scale) * scale
        let circle: Double = max(8, min(size == .large ? 24 : 20, height - 6))
        let zone: CGFloat = size == .large ? 36 : size == .medium ? 32 : 26
        // на маленьком важнее название: дату просрочки заменяет заголовок или красный текст, время в высокой строке — под названием
        let late = size == .small && (t.d ?? day) < day
        let below = size == .small && !late && height >= 44 * scale
        let lines = height >= (below ? 56 : 44) * scale ? 2 : 1
        HStack(spacing: 0) {
            Button(intent: CompleteTaskIntent(id: t.id, date: t.d ?? day)) {
                Image(systemName: "circle")
                    .font(.system(size: circle))
                    .foregroundStyle(priorityColor(t.p))
                    .frame(width: zone, height: height, alignment: .leading)
                    .contentShape(Rectangle())
                    .accessibilityLabel(L(l, "Выполнить", "Complete", "Орындау", "Completar") + ": " + t.t)
            }
            .buttonStyle(.plain)
            Link(destination: link("open_task", ["id": t.id])) {
                HStack(spacing: 6) {
                    VStack(alignment: .leading, spacing: 1) {
                        Text(t.t)
                            .font(.system(size: font))
                            .foregroundStyle(late && !headed ? Color.red : Color.primary)
                            .lineLimit(lines)
                            .multilineTextAlignment(.leading)
                        if below { when(font) }
                    }
                    .frame(maxWidth: .infinity, alignment: .leading)
                    if !late && !below { when(font) }
                }
                .frame(height: height)
                .contentShape(Rectangle())
            }
            .foregroundStyle(Color.primary)
        }
        .frame(height: height)
        .overlay(alignment: .bottom) {
            if line {
                Rectangle().fill(Color.primary.opacity(0.09)).frame(height: 0.5).padding(.leading, zone)
            }
        }
    }

    static func fontSize(_ height: Double) -> Double {
        if height < 25 { return 12.5 }
        if height < 30 { return 13.5 }
        return height < 36 ? 14.5 : 15.5
    }

    @ViewBuilder
    private func when(_ font: Double) -> some View {
        let d = t.d ?? day
        if d < day {
            Text(SmDates.short(d, lang: l.code, today: day)).font(.system(size: font - 2.5)).foregroundStyle(Color.red).fixedSize()
        } else if d > day {
            Text(SmDates.short(d, lang: l.code, today: day)).font(.system(size: font - 2.5)).foregroundStyle(.secondary).fixedSize()
        } else if let tm = t.tm {
            Text(tm).font(.system(size: font - 2.5).monospacedDigit()).foregroundStyle(.secondary).fixedSize()
        }
    }
}

// MARK: - Панель «Новая задача»

/// Частые задачи сеткой: одно касание — задача добавлена
struct QuickGrid: View {
    let titles: [String]
    let uids: [String]
    let cols: Int
    let rows: Int
    let height: Double
    let gap: Double
    let font: Double
    let tomorrow: Bool

    var body: some View {
        let n = min(titles.count, uids.count, cols * rows)
        let gaps: Double = gap * Double(rows - 1)
        let cell: Double = rows > 0 ? (height - gaps) / Double(rows) : 0
        VStack(spacing: gap) {
            ForEach(0..<rows, id: \.self) { r in
                HStack(spacing: gap) {
                    ForEach(0..<cols, id: \.self) { c in
                        let i = r * cols + c
                        if i < n {
                            Button(intent: AddTaskIntent(uid: uids[i], name: titles[i], tomorrow: tomorrow)) {
                                HStack(spacing: 6) {
                                    Image(systemName: "plus").font(.system(size: font - 2, weight: .bold)).foregroundStyle(Color.accentColor).widgetAccentable()
                                    Text(titles[i])
                                        .font(.system(size: font, weight: .medium))
                                        .lineLimit(cell >= font * 2.1 ? 2 : 1)
                                        .minimumScaleFactor(0.75)
                                        .multilineTextAlignment(.leading)
                                        .frame(maxWidth: .infinity, alignment: .leading)
                                }
                                .padding(.horizontal, 8)
                                .frame(maxWidth: .infinity)
                                .frame(height: max(0, cell))
                                .plate()
                            }
                            .buttonStyle(.plain)
                        } else {
                            Color.clear.frame(maxWidth: .infinity).frame(height: max(0, cell))
                        }
                    }
                }
            }
        }
        .frame(height: max(0, height))
    }
}

/// Панель внутри виджета: поля ввода в виджетах нет, поэтому «Написать…» и «Голосом» честно ведут в приложение
struct TodayPanel: View {
    let entry: Entry
    let size: SmSize
    let l: WidgetLang

    var body: some View {
        let data = TodayData(entry.payload, ymd(entry.date))
        let tomorrow = size == .large && entry.ui?.tomorrow == true
        // на завтра можно добавить и то, что уже есть сегодня
        let titles = tomorrow ? Array((entry.payload?.qt ?? []).prefix(8)) : data.quick
        GeometryReader { g in
            // большой: без шапки (34), выбора дня (36), кнопок (46) и трёх промежутков
            let rest: CGFloat = max(0, g.size.height - 140)
            if size == .medium {
                HStack(spacing: 6) {
                    grid(titles, g.size.height, 36, tomorrow)
                    VStack(spacing: 6) {
                        app("square.and.pencil", L(l, "Написать…", "Type…", "Мәтінмен…", "Escribir…"), "quick_add")
                        app("mic.fill", L(l, "Голосом", "By voice", "Дауыспен", "Por voz"), "voice")
                        Button(intent: TodayPanelIntent("close")) {
                            Label(L(l, "Закрыть", "Close", "Жабу", "Cerrar"), systemImage: "xmark")
                                .font(.system(size: 12, weight: .semibold))
                                .lineLimit(1)
                                .minimumScaleFactor(0.7)
                                .padding(.horizontal, 4)
                                .frame(maxWidth: .infinity, maxHeight: .infinity)
                                .plate()
                        }
                        .buttonStyle(.plain)
                    }
                    .frame(width: 104)
                }
            } else {
                VStack(spacing: 8) {
                    HStack {
                        Text(L(l, "Новая задача", "New task", "Жаңа тапсырма", "Nueva tarea"))
                            .font(.system(size: 17, weight: .bold)).lineLimit(1).minimumScaleFactor(0.7)
                        Spacer(minLength: 4)
                        Button(intent: TodayPanelIntent("close")) { CloseLabel(l: l, size: 34) }.buttonStyle(.plain)
                    }
                    .frame(height: 34)
                    HStack(spacing: 6) {
                        choice("today", L(l, "Сегодня", "Today", "Бүгін", "Hoy"), on: !tomorrow)
                        choice("tomorrow", L(l, "Завтра", "Tomorrow", "Ертең", "Mañana"), on: tomorrow)
                    }
                    .frame(height: 36)
                    grid(titles, rest, 36, tomorrow)
                        .frame(height: rest, alignment: .top)
                    HStack(spacing: 6) {
                        app("square.and.pencil", L(l, "Написать…", "Type…", "Мәтінмен…", "Escribir…"), "quick_add",
                            tomorrow ? ["date": SmDates.ymd(SmDates.plus(1, entry.date))] : [:])
                        app("mic.fill", L(l, "Голосом", "By voice", "Дауыспен", "Por voz"), "voice")
                    }
                    .frame(height: 46)
                }
            }
        }
    }

    @ViewBuilder
    private func grid(_ titles: [String], _ height: CGFloat, _ low: Double, _ tomorrow: Bool) -> some View {
        let gap = 6.0
        let uids = Array(entry.uids.dropLast())
        if titles.isEmpty {
            Text(L(l, "Частые задачи уже добавлены", "Your frequent tasks are already added", "Жиі тапсырмалар қосылып қойған", "Tus tareas frecuentes ya están agregadas"))
                .font(.system(size: 13)).foregroundStyle(.secondary).multilineTextAlignment(.center)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
        } else {
            let fit = SmPanelGrid.make(height: Double(height), count: min(titles.count, uids.count), low: low, gap: gap)
            // кнопки во всю высоту, но не выше 64
            let tallest: Double = Double(fit.rows) * (64 + gap) - gap
            let full: Double = min(Double(height), max(0, tallest))
            QuickGrid(titles: titles, uids: uids, cols: fit.cols, rows: fit.rows, height: full, gap: gap, font: fit.cols == 1 ? 14 : 12.5, tomorrow: tomorrow)
        }
    }

    private func choice(_ op: String, _ title: String, on: Bool) -> some View {
        Button(intent: TodayPanelIntent(op)) {
            Text(title)
                .font(.system(size: 14, weight: .semibold))
                .lineLimit(1)
                .frame(maxWidth: .infinity, maxHeight: .infinity)
                .plate(on: on)
                .widgetAccentable(on)
        }
        .buttonStyle(.plain)
    }

    private func app(_ icon: String, _ title: String, _ type: String, _ q: [String: String] = [:]) -> some View {
        Link(destination: link(type, q)) {
            HStack(spacing: 6) {
                Image(systemName: icon).font(.system(size: 14, weight: .semibold)).foregroundStyle(Color.accentColor)
                VStack(alignment: .leading, spacing: 0) {
                    Text(title).font(.system(size: 12.5, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.7)
                    Text(L(l, "в приложении", "in the app", "қолданбада", "en la app")).font(.system(size: 9.5)).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.7)
                }
            }
            .padding(.horizontal, 6)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            .plate()
        }
    }
}
