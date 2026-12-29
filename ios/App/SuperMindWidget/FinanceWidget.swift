import AppIntents
import SwiftUI
import WidgetKit

// Виджет «Финансы» (экран «Домой», все размеры): траты сегодня и за месяц, бюджет месяца. На среднем и большом
// «+ Трата» открывает клавиатуру прямо в виджете: сумма, категория, «Записать», «Отменить» — приложение не открывается
// (очередь действий и правила — WidgetCore.swift). На маленьком клавиатура не помещается — касание открывает приложение.
// Суммы считает и форматирует приложение (src/native/widgetCore.ts → поле fin общего JSON виджетов);
// день и месяц в данных — чтобы после полуночи не показывать вчерашние траты как сегодняшние.

struct WFinCat: Codable, Hashable {
    let id: String
    let e: String?
    let n: String?
    let c: String?
}

/// Что нужно для записи траты в виджете; нет — кнопка открывает приложение
struct WFinAdd: Codable {
    let acc: String
    let an: String?
    let dec: Int?
    let cats: [WFinCat]
}

struct WFin: Codable {
    let d: String
    let m: String
    /// последний день месяца, если он начинается со дня зарплаты
    let me: String?
    let cur: String
    let td: Double
    let mo: Double
    let tds: String
    let mos: String
    let zs: String?
    let lim: Double?
    let lims: String?
    let p: Double?
    let lfs: String?
    let over: Int?
    let lv: String?
    let add: WFinAdd?
}

struct FinPayload: Codable {
    var fin: WFin?
    var lang: String?
    var own: String?

    /// приложение открывали, человек не вышел из аккаунта (иначе нет ни fin, ни own)
    var hasData: Bool { own != nil || fin != nil }
}

struct FinEntry: TimelineEntry {
    let date: Date
    let payload: FinPayload?
    /// открытая клавиатура или «Отменить»
    var ui: SmUi?
}

struct FinProvider: TimelineProvider {
    static func load() -> FinPayload? {
        guard let raw = Store.defaults?.string(forKey: dataKey) else { return nil }
        return try? JSONDecoder().decode(FinPayload.self, from: Data(raw.utf8))
    }

    func placeholder(in context: Context) -> FinEntry { FinEntry(date: Date(), payload: nil) }

    func getSnapshot(in context: Context, completion: @escaping (FinEntry) -> Void) {
        let now = Date()
        completion(FinEntry(date: now, payload: Self.load(), ui: SmPending.ui(SmKind.finance, now: now)))
    }

    func getTimeline(in context: Context, completion: @escaping (Timeline<FinEntry>) -> Void) {
        let now = Date()
        let payload = Self.load()
        let ui = SmPending.ui(SmKind.finance, now: now)
        // клавиатура закрывается сама, после полуночи — «сегодня» с нуля
        let entries = SmDates.timeline(now, until: ui?.until).map { date -> FinEntry in
            let open = ui.map { $0.until > date.timeIntervalSince1970 } ?? false
            return FinEntry(date: date, payload: payload, ui: open ? ui : nil)
        }
        completion(Timeline(entries: entries, policy: .after(min(SmDates.midnight(after: now), now.addingTimeInterval(3 * 3600)))))
    }
}

struct FinanceHome: View {
    let entry: FinEntry
    let size: SmSize
    let width: CGFloat
    let height: CGFloat

    private var l: WidgetLang { WidgetLang.of(entry.payload?.lang) }
    private var fin: WFin? { entry.payload?.hasData == true ? entry.payload?.fin : nil }
    private var add: WFinAdd? {
        guard let a = fin?.add, !a.cats.isEmpty, !a.acc.isEmpty else { return nil }
        return a
    }
    private var day: String { ymd(entry.date) }
    private var sameDay: Bool { fin?.d == day }
    private var sameMonth: Bool { fin?.me.map { day <= $0 } ?? (fin?.m == String(day.prefix(7))) }
    private var today: String { fin.map { sameDay ? $0.tds : ($0.zs ?? "0") } ?? "—" }
    private var month: String { fin.map { sameMonth ? $0.mos : ($0.zs ?? "0") } ?? "—" }
    private var done: SmUi? { entry.ui?.mode == .done ? entry.ui : nil }

    var body: some View {
        if size != .small, let ui = entry.ui, ui.mode == .keypad, let add, let fin {
            FinKeypad(ui: ui, add: add, zs: fin.zs ?? "0", size: size, l: l)
                // клавишам нужно больше места, чем оставляют поля виджета
                .frame(width: width + 12, height: height + 12)
                .background(Catcher(intent: KeypadIntent("touch", uid: ui.uid)))
                .padding(-6)
        } else {
            Group {
                switch size {
                case .small: small
                case .medium: medium
                case .large: large
                }
            }
            .frame(width: width, height: height, alignment: .topLeading)
        }
    }

    // MARK: Размеры

    /// малый виджет нажимается целиком — сразу новая трата
    private var small: some View {
        VStack(alignment: .leading, spacing: 3) {
            HStack {
                header
                Spacer(minLength: 0)
                if entry.payload?.hasData == true {
                    Image(systemName: "plus.circle.fill").font(.system(size: 20)).foregroundStyle(Color.accentColor).widgetAccentable()
                }
            }
            Spacer(minLength: 0)
            Text(L(l, "Сегодня", "Today", "Бүгін", "Hoy")).font(.system(size: 11)).foregroundStyle(.secondary)
            amount(today, 22)
            Text(L(l, "Месяц", "Month", "Ай", "Mes") + ": " + month)
                .font(.system(size: 11, weight: .medium)).lineLimit(1).minimumScaleFactor(0.7)
            if fin?.lim != nil {
                budget(compact: true)
            }
        }
    }

    private var medium: some View {
        HStack(alignment: .top, spacing: 14) {
            VStack(alignment: .leading, spacing: 3) {
                header
                Spacer(minLength: 0)
                Text(L(l, "Сегодня", "Today", "Бүгін", "Hoy")).font(.system(size: 12)).foregroundStyle(.secondary)
                amount(today, 26)
                Text(L(l, "Этот месяц", "This month", "Осы ай", "Este mes") + ": " + month)
                    .font(.system(size: 12, weight: .medium)).lineLimit(1).minimumScaleFactor(0.7)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            VStack(alignment: .leading, spacing: 6) {
                if let done {
                    Label(L(l, "Записано", "Saved", "Жазылды", "Guardado"), systemImage: "checkmark.circle.fill")
                        .font(.system(size: 13, weight: .semibold)).foregroundStyle(Color.green).lineLimit(1)
                    Text(done.text).font(.system(size: 14, weight: .semibold)).lineLimit(2).minimumScaleFactor(0.7)
                    Spacer(minLength: 0)
                    HStack(spacing: 6) {
                        Button(intent: UndoIntent(kind: SmKind.finance, uid: done.uid)) {
                            Text(L(l, "Отменить", "Undo", "Болдырмау", "Deshacer"))
                                .font(.system(size: 13, weight: .semibold)).lineLimit(1).minimumScaleFactor(0.7)
                                .padding(.horizontal, 6)
                                .frame(maxWidth: .infinity, minHeight: 38)
                                .plate(radius: 12)
                        }
                        .buttonStyle(.plain)
                        addButton(short: true, height: 38).frame(width: 44)
                    }
                } else {
                    Spacer(minLength: 0)
                    budget()
                    addButton(height: 38)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        }
    }

    private var large: some View {
        VStack(alignment: .leading, spacing: 0) {
            HStack {
                header
                Spacer(minLength: 4)
                Text(SmDates.long(day, lang: l.code)).font(.system(size: 12, weight: .medium)).foregroundStyle(.secondary).lineLimit(1)
            }
            Spacer(minLength: 4)
            HStack(alignment: .bottom, spacing: 12) {
                VStack(alignment: .leading, spacing: 1) {
                    Text(L(l, "Сегодня", "Today", "Бүгін", "Hoy")).font(.system(size: 13)).foregroundStyle(.secondary)
                    amount(today, add == nil ? 44 : 32)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                VStack(alignment: .leading, spacing: 1) {
                    Text(L(l, "Этот месяц", "This month", "Осы ай", "Este mes")).font(.system(size: 13)).foregroundStyle(.secondary).lineLimit(1)
                    amount(month, add == nil ? 26 : 22)
                }
                .frame(maxWidth: width * 0.42, alignment: .leading)
            }
            Spacer(minLength: 4)
            budget()
            Spacer(minLength: 6)
            if let add {
                Text(L(l, "Быстрая трата", "Quick expense", "Жылдам шығын", "Gasto rápido"))
                    .font(.system(size: 13, weight: .semibold)).foregroundStyle(.secondary).lineLimit(1)
                    .padding(.bottom, 6)
                CatGrid(cats: add.cats, cols: 4, rows: 2, cell: height > 320 ? 54 : 38, selected: "") { "open:" + $0 }
                    .padding(.bottom, 8)
            }
            if let done {
                UndoBar(title: L(l, "Записано", "Saved", "Жазылды", "Guardado") + " " + done.text, kind: SmKind.finance, uid: done.uid, l: l, height: height > 320 ? 44 : 40)
            } else {
                addButton(height: height > 320 ? 44 : 40)
            }
        }
    }

    // MARK: Части

    private var header: some View {
        Label(L(l, "Финансы", "Finance", "Қаржы", "Finanzas"), systemImage: "creditcard.fill")
            .font(.system(size: 13, weight: .semibold))
            .foregroundStyle(.secondary)
            .lineLimit(1)
    }

    private func amount(_ s: String, _ size: CGFloat) -> some View {
        Text(s)
            .font(.system(size: size, weight: .bold).monospacedDigit())
            .lineLimit(1)
            .minimumScaleFactor(0.45)
    }

    /// «+ Трата»: клавиатура в виджете; нет счёта или категорий — приложение; нет данных — кнопки нет
    @ViewBuilder
    private func addButton(short: Bool = false, height: CGFloat) -> some View {
        let label = HStack(spacing: 5) {
            Image(systemName: "plus").font(.system(size: 14, weight: .bold))
            if !short { Text(L(l, "Трата", "Expense", "Шығын", "Gasto")).font(.system(size: 14, weight: .semibold)).lineLimit(1) }
        }
        .frame(maxWidth: .infinity, minHeight: height)
        .plate(on: true, radius: 12)
        .widgetAccentable()
        .accessibilityLabel(L(l, "Новая трата", "New expense", "Жаңа шығын", "Nuevo gasto"))
        if add != nil {
            Button(intent: KeypadIntent("open")) { label }.buttonStyle(.plain)
        } else if entry.payload?.hasData == true {
            Link(destination: link("add_expense")) { label }
        }
    }

    @ViewBuilder
    private func budget(compact: Bool = false) -> some View {
        if let fin, let lims = fin.lims {
            let p = sameMonth ? (fin.p ?? 0) : 0
            let over = sameMonth && fin.over == 1
            let tint: Color = over || (sameMonth && fin.lv == "over") ? .red : (sameMonth && fin.lv == "warn") ? .orange : .green
            let left = sameMonth ? (fin.lfs ?? lims) : lims
            VStack(alignment: .leading, spacing: 3) {
                if !compact {
                    Text(L(l, "Бюджет", "Budget", "Бюджет", "Presupuesto") + " · " + lims).font(.system(size: 11)).foregroundStyle(.secondary).lineLimit(1)
                }
                Bar(value: p, tint: tint).frame(height: size == .large ? 8 : 5)
                Text(over ? L(l, "Перерасход \(left)", "\(left) over budget", "Бюджеттен \(left) асып кетті", "Excedido en \(left)") : L(l, "Осталось \(left)", "\(left) left", "\(left) қалды", "Quedan \(left)"))
                    .font(.system(size: compact ? 10 : 11, weight: .medium))
                    .foregroundStyle(over ? Color.red : Color.secondary)
                    .lineLimit(1)
                    .minimumScaleFactor(0.7)
            }
        } else if !compact {
            Text(fin == nil ? L(l, "Откройте SuperMind, чтобы увидеть траты", "Open SuperMind to see your spending", "Шығындарды көру үшін SuperMind-ты ашыңыз", "Abre SuperMind para ver tus gastos") : L(l, "Бюджет на месяц не задан", "No monthly budget", "Айлық бюджет белгіленбеген", "Sin presupuesto mensual"))
                .font(.system(size: 11)).foregroundStyle(.secondary).lineLimit(2)
        }
    }
}

/// Полоса бюджета (системная ProgressView на картинках виджетов не рисуется)
struct Bar: View {
    let value: Double
    let tint: Color

    var body: some View {
        GeometryReader { g in
            ZStack(alignment: .leading) {
                Capsule().fill(Color.primary.opacity(0.12))
                Capsule().fill(tint).frame(width: g.size.width * CGFloat(min(1, max(0, value)))).widgetAccentable()
            }
        }
    }
}

/// Категории: эмодзи и короткое имя
struct CatGrid: View {
    let cats: [WFinCat]
    let cols: Int
    let rows: Int
    /// высота кнопки; nil — поровну на всю высоту
    var cell: CGFloat?
    let selected: String
    var uid = ""
    var gap: CGFloat = 5
    let op: (String) -> String

    var body: some View {
        let used = min(rows, (cats.count + cols - 1) / cols)
        VStack(spacing: gap) {
            ForEach(0..<used, id: \.self) { r in
                HStack(spacing: gap) {
                    ForEach(0..<cols, id: \.self) { c in
                        let i = r * cols + c
                        if i < cats.count {
                            button(cats[i])
                        } else {
                            Color.clear.frame(maxWidth: .infinity, maxHeight: cell ?? .infinity)
                        }
                    }
                }
            }
        }
    }

    private func button(_ cat: WFinCat) -> some View {
        let on = cat.id == selected
        let big = (cell ?? 0) >= 44
        return Button(intent: KeypadIntent(op(cat.id), uid: uid)) {
            VStack(spacing: 0) {
                Text(cat.e?.isEmpty == false ? cat.e! : "•").font(.system(size: big ? 19 : 13))
                Text(cat.n ?? "").font(.system(size: big ? 10.5 : 8.5, weight: on ? .bold : .medium)).lineLimit(1).minimumScaleFactor(0.75)
            }
            .padding(.horizontal, 2)
            .frame(maxWidth: .infinity)
            .frame(minHeight: cell, maxHeight: cell ?? .infinity)
            .plate(on: on, radius: 9)
            .widgetAccentable(on)
            .accessibilityElement(children: .ignore)
            .accessibilityLabel(cat.n ?? "")
            .accessibilityAddTraits(on ? .isSelected : [])
        }
        .buttonStyle(.plain)
    }
}

/// Клавиатура траты. Клавиши — в четыре столбца и три ряда: так зона касания больше
struct FinKeypad: View {
    let ui: SmUi
    let add: WFinAdd
    let zs: String
    let size: SmSize
    let l: WidgetLang

    private var dec: Int { (add.dec ?? 0) > 0 ? 2 : 0 }
    private var ready: Bool { SmAmount.value(ui.input, dec: dec) != nil && add.cats.contains { $0.id == ui.cat } }

    var body: some View {
        if size == .medium {
            GeometryReader { g in
                let left = (g.size.width - 8) / 2
                HStack(spacing: 8) {
                    VStack(spacing: 5) {
                        HStack(spacing: 6) {
                            close(30)
                            VStack(alignment: .trailing, spacing: 0) {
                                amount(19)
                                account(9)
                            }
                        }
                        .frame(height: 30)
                        cats(cols: 3, cell: nil, gap: 4)
                        save(height: 29, font: 13)
                    }
                    .frame(width: left)
                    keys(19)
                }
            }
        } else {
            VStack(spacing: 8) {
                HStack(spacing: 8) {
                    close(36)
                    VStack(alignment: .trailing, spacing: 0) {
                        amount(28)
                        account(11)
                    }
                }
                .frame(height: 48)
                cats(cols: 4, cell: 44, gap: 5)
                keys(22)
                save(height: 42, font: 16)
            }
        }
    }

    private func close(_ d: CGFloat) -> some View {
        Button(intent: KeypadIntent("close", uid: ui.uid)) { CloseLabel(l: l, size: d) }.buttonStyle(.plain)
    }

    private func amount(_ font: CGFloat) -> some View {
        Text(SmAmount.show(ui.input, zs: zs, point: SmAmount.point(l.code), sep: SmAmount.sep(l.code)))
            .font(.system(size: font, weight: .bold).monospacedDigit())
            .foregroundStyle(ui.input.isEmpty ? Color.secondary : Color.primary)
            .lineLimit(1)
            .minimumScaleFactor(0.5)
            .frame(maxWidth: .infinity, alignment: .trailing)
    }

    private func account(_ font: CGFloat) -> some View {
        Text(L(l, "Счёт", "Account", "Шот", "Cuenta") + ": " + (add.an ?? ""))
            .font(.system(size: font)).foregroundStyle(.secondary).lineLimit(1).minimumScaleFactor(0.8)
    }

    private func cats(cols: Int, cell: CGFloat?, gap: CGFloat) -> some View {
        // выбранная на большом виджете категория видна и на среднем, где их меньше
        var list = add.cats
        if let i = list.firstIndex(where: { $0.id == ui.cat }), i >= cols * 2 { list.swapAt(i, cols * 2 - 1) }
        return CatGrid(cats: list, cols: cols, rows: 2, cell: cell, selected: ui.cat, uid: ui.uid, gap: gap) { "cat:" + $0 }
    }

    private func keys(_ font: CGFloat) -> some View {
        let rows = [["1", "2", "3", "del"], ["4", "5", "6", dec > 0 ? "," : "00"], ["7", "8", "9", "0"]]
        return VStack(spacing: 5) {
            ForEach(rows, id: \.self) { row in
                HStack(spacing: 5) {
                    ForEach(row, id: \.self) { key in
                        Button(intent: KeypadIntent("key:" + key, uid: ui.uid)) {
                            keyLabel(key, font)
                                .frame(maxWidth: .infinity, maxHeight: .infinity)
                                .plate(radius: 9)
                        }
                        .buttonStyle(.plain)
                    }
                }
            }
        }
    }

    @ViewBuilder
    private func keyLabel(_ key: String, _ font: CGFloat) -> some View {
        if key == "del" {
            Image(systemName: "delete.left").font(.system(size: font - 3, weight: .medium)).accessibilityLabel(L(l, "Стереть", "Delete", "Өшіру", "Borrar"))
        } else {
            Text(key == "," ? SmAmount.point(l.code) : key).font(.system(size: font, weight: .medium))
        }
    }

    /// Пока не хватает суммы или категории, вместо кнопки — подсказка
    @ViewBuilder
    private func save(height: CGFloat, font: CGFloat) -> some View {
        if ready {
            Button(intent: KeypadIntent("save", uid: ui.uid)) {
                Text(L(l, "Записать", "Save", "Жазу", "Guardar"))
                    .font(.system(size: font, weight: .semibold)).lineLimit(1)
                    .frame(maxWidth: .infinity, minHeight: height, maxHeight: height)
                    .plate(on: true, radius: 11)
                    .widgetAccentable()
            }
            .buttonStyle(.plain)
        } else {
            Text(SmAmount.value(ui.input, dec: dec) == nil
                ? L(l, "Введите сумму", "Enter an amount", "Соманы енгізіңіз", "Escribe un monto")
                : L(l, "Выберите категорию", "Choose a category", "Санатты таңдаңыз", "Elige una categoría"))
                .font(.system(size: font - 1, weight: .medium)).foregroundStyle(.secondary)
                .lineLimit(1).minimumScaleFactor(0.7)
                .frame(maxWidth: .infinity, minHeight: height, maxHeight: height)
        }
    }
}

struct FinanceWidget: Widget {
    var body: some WidgetConfiguration {
        StaticConfiguration(kind: SmKind.finance, provider: FinProvider()) { entry in
            FinanceViewHost(entry: entry)
        }
        .configurationDisplayName(L(WidgetLang.system, "Финансы", "Finance", "Қаржы", "Finanzas"))
        .description(L(WidgetLang.system, "Траты за сегодня и месяц, бюджет и новая трата прямо в виджете (средний и большой размер).", "Today's and this month's spending, your budget, and new expenses right in the widget (medium and large).", "Бүгінгі және осы айғы шығындар, бюджет және виджеттің өзінде жаңа шығын (орташа және үлкен өлшем).", "Gastos de hoy y del mes, tu presupuesto y nuevos gastos directo en el widget (tamaño mediano y grande)."))
        .supportedFamilies([.systemSmall, .systemMedium, .systemLarge])
    }
}

/// Малый виджет — касание открывает новую трату, остальные — раздел «Финансы»
struct FinanceViewHost: View {
    @Environment(\.widgetFamily) var family
    let entry: FinEntry

    var body: some View {
        GeometryReader { g in
            FinanceHome(entry: entry, size: SmSize(family), width: g.size.width, height: g.size.height)
        }
        .containerBackground(for: .widget) { WidgetBack() }
        .widgetURL(family == .systemSmall && entry.payload?.hasData == true ? link("add_expense") : link("open_view", ["view": "finance"]))
    }
}
