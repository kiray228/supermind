import Foundation

// Логика виджетов без WidgetKit: даты, ввод и вид суммы, очередь действий и её отмена, состояние панели
// и клавиатуры, расчёт строк по высоте. Входит и в приложение (очередь — Shared/SmPending.swift), и в расширение.
// Проверяется ios/scripts/widget-previews/Checks.swift (запуск — ios/scripts/widget-previews.sh).

// MARK: - Даты

enum SmDates {
    /// Дни считаются как в приложении: по григорианскому календарю и часам телефона
    static var cal: Calendar {
        var c = Calendar(identifier: .gregorian)
        c.timeZone = TimeZone.current
        return c
    }

    static func ymd(_ date: Date) -> String {
        let c = cal.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", c.year ?? 0, c.month ?? 0, c.day ?? 0)
    }

    static func time(_ date: Date) -> String {
        let c = cal.dateComponents([.hour, .minute], from: date)
        return String(format: "%02d:%02d", c.hour ?? 0, c.minute ?? 0)
    }

    /// Конец месяца со дня зарплаты на месяц позже — и так, пока в него не попадёт день: «2026-12-24» → «2027-01-24»
    static func monthLater(_ end: String, past day: String) -> String {
        guard var p = parts(end) else { return end }
        let want = p.d
        var out = end
        for _ in 0..<600 where out < day {
            p = p.m == 12 ? (p.y + 1, 1, want) : (p.y, p.m + 1, want)
            let first = cal.date(from: DateComponents(year: p.y, month: p.m, day: 1, hour: 12))
            let days = first.flatMap { cal.range(of: .day, in: .month, for: $0)?.count } ?? 28
            out = String(format: "%04d-%02d-%02d", p.y, p.m, min(want, days))
        }
        return out
    }

    static func plus(_ days: Int, _ date: Date) -> Date {
        cal.date(byAdding: .day, value: days, to: date) ?? date.addingTimeInterval(Double(days) * 86_400)
    }

    /// Ближайшая полночь (плюс минута, чтобы день точно сменился)
    static func midnight(after date: Date) -> Date {
        cal.startOfDay(for: plus(1, date)).addingTimeInterval(60)
    }

    /// Когда виджету перерисоваться: сейчас, при закрытии панели и после полуночи
    static func timeline(_ now: Date, until: Double?) -> [Date] {
        var out = [now, midnight(after: now)]
        if let until, until > now.timeIntervalSince1970 { out.append(Date(timeIntervalSince1970: until)) }
        return out.sorted()
    }

    private static func parts(_ day: String) -> (y: Int, m: Int, d: Int)? {
        let p = day.split(separator: "-").compactMap { Int($0) }
        guard p.count == 3, (1...12).contains(p[1]), (1...31).contains(p[2]) else { return nil }
        return (p[0], p[1], p[2])
    }

    private static let shortRu = ["янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек"]
    private static let shortEn = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
    private static let shortKk = ["қаң.", "ақп.", "нау.", "сәу.", "мам.", "мау.", "шіл.", "там.", "қыр.", "қаз.", "қар.", "жел."]
    private static let longRu = ["января", "февраля", "марта", "апреля", "мая", "июня", "июля", "августа", "сентября", "октября", "ноября", "декабря"]
    private static let longEn = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
    private static let longKk = ["қаңтар", "ақпан", "наурыз", "сәуір", "мамыр", "маусым", "шілде", "тамыз", "қыркүйек", "қазан", "қараша", "желтоқсан"]
    private static let shortEs = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"]
    private static let longEs = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"]
    private static let weekEs = ["Domingo", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado"]
    private static let wdEs = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"]
    private static let weekRu = ["Воскресенье", "Понедельник", "Вторник", "Среда", "Четверг", "Пятница", "Суббота"]
    private static let weekEn = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
    private static let weekKk = ["Жексенбі", "Дүйсенбі", "Сейсенбі", "Сәрсенбі", "Бейсенбі", "Жұма", "Сенбі"]

    private static let wdRu = ["Вс", "Пн", "Вт", "Ср", "Чт", "Пт", "Сб"]
    private static let wdEn = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
    private static let wdKk = ["Жс", "Дс", "Сс", "Ср", "Бс", "Жм", "Сн"]

    private static func pick<T>(_ lang: String, _ ru: T, _ en: T, _ kk: T, _ es: T) -> T {
        lang == "en" ? en : lang == "kk" ? kk : lang == "es" ? es : ru
    }

    /// «27 ноя», «Nov 27», «27 қар.», «27 nov»; другой год — «27.11.25»
    static func short(_ day: String, lang: String, today: String) -> String {
        guard let p = parts(day) else { return day }
        if LangMore.has(lang) { return local(day, lang, day.prefix(4) != today.prefix(4) ? "ddMMyy" : "dMMM") }
        if day.prefix(4) != today.prefix(4) { return String(format: "%02d.%02d.%02d", p.d, p.m, p.y % 100) }
        let m = pick(lang, shortRu, shortEn, shortKk, shortEs)[p.m - 1]
        return lang == "en" ? "\(m) \(p.d)" : "\(p.d) \(m)"
    }

    /// «30 ноября», «November 30», «30 қараша», «30 de noviembre»
    static func long(_ day: String, lang: String) -> String {
        guard let p = parts(day) else { return day }
        if LangMore.has(lang) { return local(day, lang, "dMMMM") }
        let m = month(day, lang: lang)
        if lang == "es" { return "\(p.d) de \(m)" }
        return lang == "en" ? "\(m) \(p.d)" : "\(p.d) \(m)"
    }

    static func month(_ day: String, lang: String) -> String {
        guard let p = parts(day) else { return "" }
        if LangMore.has(lang) { return local(day, lang, "LLLL") }
        return pick(lang, longRu, longEn, longKk, longEs)[p.m - 1]
    }

    /// Число месяца: «30»
    static func number(_ day: String) -> String { parts(day).map { "\($0.d)" } ?? "" }

    static func weekday(_ day: String, lang: String) -> String {
        LangMore.has(lang) ? cap(local(day, lang, "EEEE")) : name(day, pick(lang, weekRu, weekEn, weekKk, weekEs))
    }

    /// «Пн», «Mon», «Дс»
    static func weekdayShort(_ day: String, lang: String) -> String {
        LangMore.has(lang) ? cap(local(day, lang, "EEE")) : name(day, pick(lang, wdRu, wdEn, wdKk, wdEs))
    }

    /// Дата на языке из LangMore — по правилам системы
    private static func local(_ day: String, _ lang: String, _ template: String) -> String {
        guard let p = parts(day), let date = cal.date(from: DateComponents(year: p.y, month: p.m, day: p.d, hour: 12)) else { return day }
        return LangMore.date(lang, date, template, cal.timeZone)
    }

    private static func cap(_ s: String) -> String { s.prefix(1).uppercased() + s.dropFirst() }

    private static func name(_ day: String, _ names: [String]) -> String {
        guard let p = parts(day), let date = cal.date(from: DateComponents(year: p.y, month: p.m, day: p.d, hour: 12)) else { return "" }
        return names[cal.component(.weekday, from: date) - 1]
    }
}

// MARK: - Сумма

enum SmAmount {
    static let max: Double = 1_000_000_000_000

    static func round(_ x: Double, dec: Int) -> Double {
        dec > 0 ? (x * 100).rounded() / 100 : x.rounded()
    }

    /// Введённое на клавиатуре («4500,5») → сумма; nil — записать нельзя
    static func value(_ input: String, dec: Int) -> Double? {
        var s = input.replacingOccurrences(of: ",", with: ".")
        if s.hasSuffix(".") { s.removeLast() }
        guard let v = Double(s), v.isFinite else { return nil }
        let x = round(v, dec: dec)
        return x > 0 && x <= max ? x : nil
    }

    /// Нажатие клавиши: цифра, «00», «,» или «del»
    static func press(_ input: String, _ key: String, dec: Int) -> String {
        if key == "del" { return String(input.dropLast()) }
        if key == "," {
            if dec == 0 || input.contains(",") { return input }
            return (input.isEmpty ? "0" : input) + ","
        }
        guard !key.isEmpty, key.count <= 2, key.allSatisfy({ $0.isASCII && $0.isNumber }) else { return input }
        var out = input
        for c in key {
            if let i = out.firstIndex(of: ",") {
                if out.distance(from: i, to: out.endIndex) > dec { break }
                out.append(c)
            } else if out.isEmpty || out == "0" {
                out = String(c)
            } else {
                out.append(c)
            }
        }
        let n = Double(out.replacingOccurrences(of: ",", with: ".") + (out.hasSuffix(",") ? "0" : "")) ?? 0
        return n > max ? input : out
    }

    /// Разряды неразрывными пробелами: «1234567» → «1 234 567»; на языках LangMore — по правилам языка («1,234,567»)
    static func group(_ digits: String, _ sep: String = "\u{00A0}") -> String {
        var out = ""
        for (i, c) in digits.enumerated() {
            if i > 0, (digits.count - i) % 3 == 0 { out += sep }
            out.append(c)
        }
        return out
    }

    /// Дробная часть: по-английски точка, иначе запятая (как в приложении)
    static func point(_ lang: String?) -> String {
        if let lang, LangMore.has(lang) { return LangMore.point(lang) }
        return lang == "en" ? "." : ","
    }

    /// Знак между разрядами
    static func sep(_ lang: String?) -> String {
        if let lang, LangMore.has(lang) { return LangMore.group(lang) }
        return "\u{00A0}"
    }

    /// Число по образцу «0 ₸»
    private static func fill(_ zs: String, _ number: String) -> String {
        guard let r = zs.range(of: "0") else { return number }
        return zs.replacingCharacters(in: r, with: number)
    }

    /// Сумма как в приложении: «4 500 ₸», «4 500,50 ₸»
    static func money(_ x: Double, zs: String, point: String, sep: String = "\u{00A0}") -> String {
        let cents = (abs(x) * 100).rounded()
        guard cents.isFinite, cents < 9e15 else { return fill(zs, "\(x)") }
        let n = Int64(cents)
        var s = group(String(n / 100), sep)
        if n % 100 != 0 { s += point + String(format: "%02d", Int(n % 100)) }
        return fill(zs, (x < 0 && n > 0 ? "−" : "") + s)
    }

    /// Введённое — с разрядами и валютой, ровно столько знаков, сколько набрали
    static func show(_ input: String, zs: String, point: String, sep: String = "\u{00A0}") -> String {
        if input.isEmpty { return zs }
        let p = input.split(separator: ",", maxSplits: 1, omittingEmptySubsequences: false)
        var s = group(String(p[0]), sep)
        if p.count > 1 { s += point + String(p[1]) }
        return fill(zs, s)
    }
}

// MARK: - Очередь действий

enum SmQueue {
    static let limit = 200
    /// Переходы: только их можно выбросить, если очередь переполнена. Записи не выбрасываются никогда
    static let moves: Set<String> = [
        "open_task", "quick_add", "open_view", "open_map", "open_goal", "open_note",
        "search", "new_note", "voice", "new_map", "add_expense", "open",
    ]

    static func parse(_ raw: String?) -> [[String: Any]] {
        guard let raw, let list = (try? JSONSerialization.jsonObject(with: Data(raw.utf8))) as? [Any] else { return [] }
        return list.compactMap { $0 as? [String: Any] }
    }

    static func isMove(_ a: [String: Any]) -> Bool { moves.contains(a["type"] as? String ?? "") }

    static func contains(_ list: [[String: Any]], uid: String) -> Bool {
        !uid.isEmpty && list.contains { ($0["uid"] as? String) == uid }
    }

    /// Добавить действие. Лишние — самые старые переходы; только что нажатое остаётся
    static func append(_ list: [[String: Any]], _ action: [String: Any]) -> [[String: Any]] {
        var extra = list.count + 1 - limit
        var out: [[String: Any]] = []
        for a in list {
            if extra > 0, isMove(a) {
                extra -= 1
            } else {
                out.append(a)
            }
        }
        out.append(action)
        return out
    }
}

// MARK: - Панель и клавиатура

/// Что открыто в виджете (App Group, отдельно для каждого вида виджета)
struct SmUi: Codable, Equatable {
    enum Mode: String, Codable {
        /// «Сегодня»: частые задачи
        case panel
        /// «Финансы»: клавиатура траты
        case keypad
        /// действие сделано, можно отменить
        case done
    }

    var mode: Mode
    /// когда закроется само, секунды с 1970
    var until: Double
    /// чьи данные были в виджете (метка own из widget-json)
    var own = ""
    /// клавиатура: uid будущей траты; done — uid действия
    var uid = ""
    /// сумма, как её набирают: «4500,5»
    var input = ""
    var cat = ""
    /// панель: добавлять на завтра
    var tomorrow = false
    /// done: 'add_task', 'add_tx' или 'move_overdue' и подпись (название, сумма или количество)
    var what = ""
    var text = ""
}

/// Всё, что меняет кнопка виджета: очередь, данные виджетов и состояние панели. Читается и пишется под одной блокировкой
struct SmBox {
    var queue: [[String: Any]] { didSet { queueChanged = true } }
    var data: [String: Any]? { didSet { dataChanged = true } }
    var ui: SmUi? { didSet { uiChanged = true } }
    private(set) var queueChanged = false
    private(set) var dataChanged = false
    private(set) var uiChanged = false

    init(queue: [[String: Any]] = [], data: [String: Any]? = nil, ui: SmUi? = nil) {
        self.queue = queue
        self.data = data
        self.ui = ui
    }

    /// Метка владельца данных; нет — пустая строка
    var own: String { data?["own"] as? String ?? "" }

    /// Состояние прежнего владельца не используется
    var myUi: SmUi? { ui?.own == own ? ui : nil }
}

enum SmOps {
    /// Панель и клавиатура закрываются через 2 минуты без нажатий
    static let ttl: Double = 120

    static func newUid() -> String { UUID().uuidString.lowercased() }

    private static func num(_ v: Any?) -> Double { (v as? NSNumber)?.doubleValue ?? 0 }
    private static func r2(_ x: Double) -> Double { (x * 100).rounded() / 100 }
    private static func until(_ now: Date) -> Double { now.timeIntervalSince1970 + ttl }

    /// Данные есть: приложение открывали и человек не вышел из аккаунта. После выхода приложение присылает
    /// пустые данные без метки own (у прежних версий приложения её тоже нет — тогда смотрим, есть ли что-нибудь)
    static func hasData(_ data: [String: Any]?) -> Bool {
        guard let data, let tasks = data["tasks"] as? [Any] else { return false }
        if data["own"] != nil || data["fin"] != nil || !tasks.isEmpty { return true }
        let habits = (data["hab"] as? [String: Any])?["list"] as? [Any]
        return !(habits ?? []).isEmpty
    }

    // MARK: Следы действий в widget-json

    /// Показать действие в данных виджетов. Повторный вызов ничего не меняет
    static func apply(_ a: [String: Any], to data: inout [String: Any]) {
        switch a["type"] as? String ?? "" {
        case "add_task":
            guard a["src"] as? String == "widget", let uid = a["uid"] as? String, let title = a["title"] as? String,
                  let date = a["date"] as? String else { return }
            var tasks = data["tasks"] as? [[String: Any]] ?? []
            let id = "w-" + uid
            if tasks.contains(where: { $0["id"] as? String == id }) { return }
            tasks.append(["id": id, "t": title, "d": date])
            data["tasks"] = tasks
            shift(&data, date, 1)
        case "complete":
            guard let id = a["id"] as? String else { return }
            let date = a["date"] as? String ?? ""
            remove(&data) { t in
                guard t["id"] as? String == id else { return false }
                let day = t["d"] as? String ?? ""
                if date.isEmpty || day.isEmpty || day == date { return true }
                return t["od"] as? String == date
            }
        case "move_overdue":
            guard let to = a["to"] as? String, let ids = a["ids"] as? [String], var tasks = data["tasks"] as? [[String: Any]] else { return }
            let set = Set(ids)
            for i in tasks.indices {
                guard let id = tasks[i]["id"] as? String, set.contains(id), let d = tasks[i]["d"] as? String, d < to else { continue }
                // прежний день: для отмены и чтобы выполнить именно тот повтор
                if tasks[i]["od"] == nil { tasks[i]["od"] = d }
                tasks[i]["d"] = to
                shift(&data, d, -1)
                shift(&data, to, 1)
            }
            data["tasks"] = tasks
        case "habit":
            guard let id = a["id"] as? String, let date = a["date"] as? String,
                  var hab = data["hab"] as? [String: Any], var days = hab["days"] as? [String: Any],
                  var rows = days[date] as? [[Any]] else { return }
            for i in rows.indices where rows[i].count >= 2 && rows[i][0] as? String == id {
                rows[i][1] = Int(num(a["n"]))
            }
            days[date] = rows
            hab["days"] = days
            data["hab"] = hab
        case "add_tx":
            spend(&data, a, 1)
        default:
            break
        }
    }

    /// Убрать след отменённого действия
    static func revert(_ a: [String: Any], in data: inout [String: Any]) {
        switch a["type"] as? String ?? "" {
        case "add_task":
            guard let uid = a["uid"] as? String else { return }
            remove(&data) { $0["id"] as? String == "w-" + uid }
        case "move_overdue":
            guard let to = a["to"] as? String, let ids = a["ids"] as? [String], var tasks = data["tasks"] as? [[String: Any]] else { return }
            let set = Set(ids)
            for i in tasks.indices {
                guard let id = tasks[i]["id"] as? String, set.contains(id), tasks[i]["d"] as? String == to,
                      let od = tasks[i]["od"] as? String else { continue }
                tasks[i]["d"] = od
                tasks[i].removeValue(forKey: "od")
                shift(&data, to, -1)
                shift(&data, od, 1)
            }
            data["tasks"] = tasks
        case "add_tx":
            spend(&data, a, -1)
        default:
            break
        }
    }

    /// Новые данные от приложения: поверх них — действия, которые приложение ещё не забрало.
    /// Действия другого человека — нет, в том числе на пустые данные после выхода из аккаунта (без own)
    static func replay(_ queue: [[String: Any]], on data: inout [String: Any]) {
        let own = data["own"] as? String ?? ""
        for a in queue {
            if let o = a["own"] as? String, !o.isEmpty, o != own { continue }
            apply(a, to: &data)
        }
    }

    private static func remove(_ data: inout [String: Any], where match: ([String: Any]) -> Bool) {
        guard let tasks = data["tasks"] as? [[String: Any]] else { return }
        for t in tasks where match(t) { shift(&data, t["d"] as? String ?? "", -1) }
        data["tasks"] = tasks.filter { !match($0) }
    }

    /// Настоящие количества tn: [просрочено, сегодня] на день отправки данных
    private static func shift(_ data: inout [String: Any], _ day: String, _ by: Int) {
        guard !day.isEmpty, let tn = data["tn"] as? [Any], tn.count == 2, data["at"] != nil else { return }
        let sent = SmDates.ymd(Date(timeIntervalSince1970: num(data["at"]) / 1000))
        if day > sent { return }
        var n = tn.map { Int(num($0)) }
        let i = day < sent ? 0 : 1
        n[i] = Swift.max(0, n[i] + by)
        data["tn"] = n
    }

    /// Траты «сегодня» и «месяц» и бюджет: sign 1 — записали, -1 — отменили.
    /// fin.w — uid учтённых трат: второй раз не прибавляется, а неучтённая не вычитается
    private static func spend(_ data: inout [String: Any], _ a: [String: Any], _ sign: Double) {
        let x: Double = sign * num(a["amount"])
        let date = a["date"] as? String ?? ""
        let uid = a["uid"] as? String ?? ""
        guard x != 0, x.isFinite, date.count == 10, var fin = data["fin"] as? [String: Any] else { return }
        var counted = fin["w"] as? [String] ?? []
        let known = counted.contains(uid)
        if x > 0 {
            if known { return }
            counted.append(uid)
        } else {
            if !known { return }
            counted.removeAll { $0 == uid }
        }
        fin["w"] = counted
        let zs = fin["zs"] as? String ?? "0"
        let point = SmAmount.point(data["lang"] as? String)
        let sep = SmAmount.sep(data["lang"] as? String)
        let text = { (v: Double) -> String in SmAmount.money(v, zs: zs, point: point, sep: sep) }

        var day = fin["d"] as? String ?? ""
        var td = num(fin["td"])
        if x > 0, date > day {
            day = date
            td = 0
        }
        if date == day {
            td = Swift.max(0, r2(td + x))
            fin["d"] = day
            fin["td"] = td
            fin["tds"] = text(td)
        }

        let m = String(date.prefix(7))
        var month = fin["m"] as? String ?? ""
        var mo = num(fin["mo"])
        // месяц со дня зарплаты (me — его последний день): после него суммы с нуля и следующий такой же срок
        let end = fin["me"] as? String
        if x > 0, end.map({ date > $0 }) ?? (m > month) {
            month = m
            mo = 0
            if let end { fin["me"] = SmDates.monthLater(end, past: date) }
        }
        let inMonth = (fin["me"] as? String).map { date <= $0 } ?? (m == month)
        if inMonth, date >= (fin["ms"] as? String ?? "") {
            mo = Swift.max(0, r2(mo + x))
            fin["m"] = month
            fin["mo"] = mo
            fin["mos"] = text(mo)
            let lim = num(fin["lim"])
            if lim > 0 {
                let left = r2(lim - mo)
                let p = mo / lim
                fin["p"] = (p * 1000).rounded() / 1000
                fin["lfs"] = text(abs(left))
                fin.removeValue(forKey: "over")
                if left < 0 { fin["over"] = 1 }
                fin["lv"] = p > 1 ? "over" : p >= 0.8 ? "warn" : "ok"
            }
        }
        data["fin"] = fin
    }

    // MARK: Действия кнопок

    /// Положить действие в очередь и показать его в виджете. false — данных нет или действие с этим uid уже есть
    @discardableResult
    static func put(_ box: inout SmBox, _ action: [String: Any], uid: String, now: Date) -> Bool {
        guard hasData(box.data), var data = box.data else { return false }
        if SmQueue.contains(box.queue, uid: uid) {
            // процесс могли остановить между записью очереди и данных — тогда действия в данных ещё не видно
            replay(box.queue, on: &data)
            box.data = data
            return false
        }
        var a = action
        a["uid"] = uid
        a["at"] = Int((now.timeIntervalSince1970 * 1000).rounded())
        if !box.own.isEmpty { a["own"] = box.own }
        box.queue = SmQueue.append(box.queue, a)
        apply(a, to: &data)
        box.data = data
        return true
    }

    private static func done(_ box: inout SmBox, _ what: String, uid: String, text: String, tomorrow: Bool = false, now: Date) {
        box.ui = SmUi(mode: .done, until: until(now), own: box.own, uid: uid, tomorrow: tomorrow, what: what, text: text)
    }

    /// Панель «Новая задача»: open, close, today, tomorrow, touch (касание мимо кнопок)
    static func panel(_ box: inout SmBox, _ op: String, now: Date) {
        guard hasData(box.data), op != "close" else {
            box.ui = nil
            return
        }
        if op == "touch", box.myUi?.mode != .panel { return }
        var ui = box.myUi?.mode == .panel ? box.myUi! : SmUi(mode: .panel, until: 0, own: box.own)
        if op == "open", ui.until <= now.timeIntervalSince1970 { ui.tomorrow = false }
        if op == "today" { ui.tomorrow = false }
        if op == "tomorrow" { ui.tomorrow = true }
        ui.until = until(now)
        box.ui = ui
    }

    /// Частая задача одной кнопкой
    static func addTask(_ box: inout SmBox, uid: String, title: String, tomorrow: Bool, now: Date) {
        let title = title.trimmingCharacters(in: .whitespacesAndNewlines)
        // кнопка осталась на экране после выхода или смены аккаунта: этого названия в данных уже нет
        let quick = box.data?["qt"] as? [Any] ?? []
        guard quick.contains(where: { ($0 as? String)?.trimmingCharacters(in: .whitespacesAndNewlines) == title }) else { return }
        // повторное нажатие той же кнопки: запись уже есть (даже если приложение её забрало)
        if title.isEmpty || uid.isEmpty || (box.myUi?.mode == .done && box.myUi?.uid == uid) { return }
        let date = SmDates.ymd(tomorrow ? SmDates.plus(1, now) : now)
        if put(&box, ["type": "add_task", "src": "widget", "title": title, "date": date], uid: uid, now: now) {
            done(&box, "add_task", uid: uid, text: title, tomorrow: tomorrow, now: now)
        }
    }

    /// Выполнить. Если перенос этой задачи приложение ещё не забрало, он отменяется и отмечается прежний день:
    /// у повторяющейся задачи после переноса этого дня уже нет
    static func complete(_ box: inout SmBox, id: String, date: String, now: Date) {
        guard let tasks = box.data?["tasks"] as? [[String: Any]], let task = tasks.first(where: { $0["id"] as? String == id }) else { return }
        var day = date
        if let od = task["od"] as? String {
            var queue = box.queue
            for i in queue.indices where queue[i]["type"] as? String == "move_overdue" {
                guard let ids = queue[i]["ids"] as? [String], ids.contains(id) else { continue }
                queue[i]["ids"] = ids.filter { $0 != id }
                day = od
            }
            if day == od {
                box.queue = queue.filter { $0["type"] as? String != "move_overdue" || !(($0["ids"] as? [String])?.isEmpty ?? true) }
            }
        }
        put(&box, ["type": "complete", "id": id, "date": day], uid: newUid(), now: now)
        // отметили только что добавленную задачу — отменять её добавление уже незачем
        if let ui = box.ui, ui.mode == .done, "w-" + ui.uid == id { box.ui = nil }
    }

    static func habit(_ box: inout SmBox, id: String, date: String, n: Int, now: Date) {
        put(&box, ["type": "habit", "id": id, "date": date, "n": n], uid: newUid(), now: now)
    }

    /// «На сегодня»: то, что показано просроченным (shown — день виджета), — на день нажатия
    static func moveOverdue(_ box: inout SmBox, uid: String, shown: String, now: Date) {
        let to = SmDates.ymd(now)
        let before = Swift.min(shown.isEmpty ? to : shown, to)
        let tasks = box.data?["tasks"] as? [[String: Any]] ?? []
        let ids = tasks.compactMap { t -> String? in
            guard let d = t["d"] as? String, !d.isEmpty, d < before else { return nil }
            return t["id"] as? String
        }
        if ids.isEmpty || uid.isEmpty { return }
        if put(&box, ["type": "move_overdue", "ids": ids, "to": to], uid: uid, now: now) {
            done(&box, "move_overdue", uid: uid, text: "\(ids.count)", now: now)
        }
    }

    /// Можно ли записать трату в виджете: счёт и категории из fin.add
    static func finAdd(_ data: [String: Any]?) -> (acc: String, dec: Int, cats: [(id: String, name: String)])? {
        guard hasData(data), let fin = data?["fin"] as? [String: Any], let add = fin["add"] as? [String: Any],
              let acc = add["acc"] as? String, !acc.isEmpty, let list = add["cats"] as? [[String: Any]] else { return nil }
        let cats = list.compactMap { c -> (id: String, name: String)? in
            guard let id = c["id"] as? String else { return nil }
            return (id: id, name: c["n"] as? String ?? "")
        }
        if cats.isEmpty { return nil }
        return (acc: acc, dec: num(add["dec"]) > 0 ? 2 : 0, cats: cats)
    }

    /// Клавиатура траты: «open», «open:<категория>», «key:<клавиша>», «cat:<категория>», «save», «close»,
    /// «touch» (касание мимо кнопок).
    /// uid — клавиатура, которую видел человек: нажатие на прежнюю ничего не меняет
    static func keypad(_ box: inout SmBox, uid: String, _ op: String, now: Date, newId: () -> String = SmOps.newUid) {
        guard let add = finAdd(box.data) else {
            box.ui = nil
            return
        }
        var arg = ""
        if let colon = op.firstIndex(of: ":") { arg = String(op[op.index(after: colon)...]) }
        let known = add.cats.contains { $0.id == arg }
        if op == "open" || op.hasPrefix("open:") {
            // второе нажатие не стирает уже открытую клавиатуру
            var ui = SmUi(mode: .keypad, until: 0, own: box.own, uid: newId())
            if let cur = box.myUi, cur.mode == .keypad, cur.until > now.timeIntervalSince1970 { ui = cur }
            if known { ui.cat = arg }
            ui.until = until(now)
            box.ui = ui
            return
        }
        guard var ui = box.myUi, ui.mode == .keypad, ui.uid == uid else { return }
        ui.until = until(now)
        if op == "close" {
            box.ui = nil
            return
        }
        if op.hasPrefix("key:") {
            ui.input = SmAmount.press(ui.input, arg, dec: add.dec)
        } else if op.hasPrefix("cat:"), known {
            ui.cat = arg
        } else if op == "save", let amount = SmAmount.value(ui.input, dec: add.dec), let cat = add.cats.first(where: { $0.id == ui.cat }) {
            let tx: [String: Any] = [
                "type": "add_tx", "amount": amount, "categoryId": cat.id, "accountId": add.acc,
                "date": SmDates.ymd(now), "time": SmDates.time(now),
            ]
            put(&box, tx, uid: uid, now: now)
            // действие с этим uid уже могло быть в очереди (с прежней суммой): показывается то, что записано на самом деле
            let saved = box.queue.first(where: { $0["uid"] as? String == uid }) ?? tx
            let savedCat = saved["categoryId"] as? String ?? ""
            let name = add.cats.first(where: { $0.id == savedCat })?.name ?? ""
            let zs = (box.data?["fin"] as? [String: Any])?["zs"] as? String ?? "0"
            let lang = box.data?["lang"] as? String
            var text = SmAmount.money(num(saved["amount"]), zs: zs, point: SmAmount.point(lang), sep: SmAmount.sep(lang))
            if !name.isEmpty { text += " · " + name }
            done(&box, "add_tx", uid: uid, text: text, now: now)
            return
        }
        box.ui = ui
    }

    /// Отменить: только пока действие в очереди. Если приложение его уже забрало, false — и в виджете ничего не меняется
    @discardableResult
    static func undo(_ box: inout SmBox, uid: String, now: Date) -> Bool {
        // кнопка от прежнего действия не убирает полоску нового
        if box.ui?.mode == .done, box.ui?.uid == uid { box.ui = nil }
        guard !uid.isEmpty, let i = box.queue.firstIndex(where: { $0["uid"] as? String == uid }) else { return false }
        let action = box.queue[i]
        if let o = action["own"] as? String, !o.isEmpty, o != box.own { return false }
        var queue = box.queue
        queue.remove(at: i)
        if action["type"] as? String == "add_task" {
            // вместе с задачей — её отметка и перенос
            let id = "w-" + uid
            queue = queue.compactMap { (a: [String: Any]) -> [String: Any]? in
                if a["type"] as? String == "complete", a["id"] as? String == id { return nil }
                guard let ids = a["ids"] as? [String], ids.contains(id) else { return a }
                var b = a
                let rest = ids.filter { $0 != id }
                b["ids"] = rest
                return rest.isEmpty ? nil : b
            }
        }
        box.queue = queue
        if var data = box.data {
            revert(action, in: &data)
            // прежний перенос тех же задач ещё в очереди — вернуть его след
            replay(queue, on: &data)
            box.data = data
        }
        return true
    }

    /// Что показать сейчас: без чужого и истёкшего; «Отменить» — только пока действие в очереди
    static func visible(_ box: SmBox, now: Date) -> SmUi? {
        guard let ui = box.myUi, ui.until > now.timeIntervalSince1970, hasData(box.data) else { return nil }
        if ui.mode == .done, !SmQueue.contains(box.queue, uid: ui.uid) { return nil }
        if ui.mode == .keypad, finAdd(box.data) == nil { return nil }
        return ui
    }
}

// MARK: - Сколько строк помещается

enum SmSize {
    case small, medium, large
}

/// Что показать в списке виджета «Сегодня». Высоты — в пунктах; вместе они не больше высоты списка
struct SmLayout: Equatable {
    struct Input {
        var size: SmSize
        /// место под список (без шапки)
        var height: Double
        var overdue = 0
        var today = 0
        /// задачи следующих дней — для свободного места
        var later = 0
        /// задачи, которых нет в данных виджета (список урезан)
        var hidden = 0
        var habits = 0
        /// частые задачи для свободного места
        var chips = 0
        /// внизу полоска «Отменить»
        var bar = false
        /// увеличение из-за крупного системного шрифта
        var scale = 1.0
    }

    /// Высоты для размера виджета
    struct Metrics {
        /// заголовок «Просрочено» (на большом — с кнопкой) и остальные заголовки
        var over: Double, head: Double
        var more: Double
        var rowMin: Double, rowMax: Double
        /// ряд кружков привычек, строка привычки с названием, полоска «Отменить», сообщение «задач нет»
        var rings: Double, habit: Double, bar: Double, empty: Double
        /// кнопка частой задачи
        var chipMin: Double, chipMax: Double

        init(_ size: SmSize, _ k: Double) {
            switch size {
            case .small:
                over = 16 * k
                head = 16 * k
                more = 14 * k
                rowMin = 22 * k
                rowMax = 66 * k
                rings = 0
                habit = 0
                bar = 0
                empty = 40 * k
                chipMin = 0
                chipMax = 0
            case .medium:
                over = 16 * k
                head = 16 * k
                more = 15 * k
                rowMin = 24 * k
                rowMax = 34 * k
                rings = 32
                habit = 0
                bar = 32
                empty = 46 * k
                chipMin = 30 * k
                chipMax = 40 * k
            case .large:
                over = 30 * k
                head = 22 * k
                more = 18 * k
                rowMin = 27 * k
                rowMax = 46 * k
                rings = 42
                habit = 38 * k
                bar = 42
                empty = 84 * k
                chipMin = 40 * k
                chipMax = 56 * k
            }
        }
    }

    /// Высота шапки большого и маленького виджета (у среднего дата сбоку)
    static func header(_ size: SmSize, _ scale: Double) -> Double {
        switch size {
        case .small: return 22 * scale
        case .medium: return 0
        case .large: return 36 * scale
        }
    }

    /// заголовки блоков (на очень маленьком месте их нет — важнее сами задачи)
    var heads = true
    var overdue = 0
    var today = 0
    var later = 0
    /// «Ещё N»: 0 — строки нет
    var more = 0
    /// высота строки задачи
    var row = 0.0
    /// ряд кружков привычек внизу
    var rings = false
    /// строк привычек с названиями (по две в строке)
    var habitRows = 0
    var chipRows = 0
    var chipCols = 1
    var chip = 0.0
    /// осталось много места — спокойная подпись посередине (занимает то, что осталось)
    var calm = false

    static func make(_ q: Input) -> SmLayout {
        let m = Metrics(q.size, q.scale)
        let n = q.overdue + q.today
        let height = q.height - (q.bar ? m.bar : 0)
        func heads(_ o: Int, _ t: Int) -> Double { o > 0 ? m.over + (t > 0 ? m.head : 0) : 0 }

        var out = SmLayout()
        var base = heads(q.overdue, q.today)
        out.rings = q.habits > 0 && q.size != .small
        if out.rings, q.size == .medium {
            // на среднем кружки привычек — только если задачам хватает места
            let lines = n == 0 ? m.empty : base + Double(min(n, 3)) * m.rowMin
            let need = lines + (n > 3 || q.hidden > 0 ? m.more : 0)
            out.rings = need + m.rings <= height
        }
        let space = height - (out.rings ? m.rings : 0)

        var spare: Double
        if n == 0 {
            out.more = q.hidden
            out.row = min(q.size == .large ? 36 * q.scale : 28 * q.scale, m.rowMax)
            spare = space - m.empty - (q.hidden > 0 ? m.more : 0)
        } else if q.hidden == 0, base + Double(n) * m.rowMin <= space {
            out.overdue = q.overdue
            out.today = q.today
            out.row = min(m.rowMax, (space - base) / Double(n))
            spare = space - base - Double(n) * out.row
        } else {
            let wanted = q.overdue > 0 && q.today > 0 ? 2 : 1
            var cap = Int((space - base - m.more) / m.rowMin)
            if cap < min(wanted, n) {
                out.heads = false
                base = 0
                cap = Int((space - m.more) / m.rowMin)
            }
            cap = max(1, min(cap, n))
            // задачам на сегодня оставлено место, сколько бы ни было просроченных
            let reserve: Int = max(q.size == .large ? 2 : 1, cap / 2)
            let most: Int = q.overdue > 0 && cap > 1 ? cap - 1 : cap
            let t: Int = min(q.today, min(reserve, most))
            out.overdue = min(q.overdue, cap - t)
            out.today = min(q.today, cap - out.overdue)
            if out.heads { base = heads(out.overdue, out.today) }
            out.more = n - out.overdue - out.today + q.hidden
            let rows = Double(out.overdue + out.today)
            let moreRow: Double = out.more > 0 ? m.more : 0
            let free: Double = max(0, space - base - moreRow)
            out.row = min(m.rowMax, free / rows)
            spare = free - rows * out.row
        }
        if out.more > 0 { return out }
        if q.size == .small {
            out.calm = n > 0 && spare >= 48 * q.scale
            return out
        }

        // свободное место: привычки с названиями, задачи следующих дней, частые задачи
        if q.size == .large, out.rings {
            let rows = (q.habits + 1) / 2
            let need = m.head + Double(rows) * m.habit
            if spare + m.rings >= need {
                out.rings = false
                out.habitRows = rows
                spare += m.rings - need
            }
        }
        // высота строки может быть 0, если места нет совсем: делить на неё нельзя
        if q.later > 0, out.row > 0 {
            // строки могут стать ниже (не ниже удобной высоты), чтобы место внизу не пустовало
            let comfy = min(out.row, (q.size == .large ? 38 : 30) * q.scale)
            let room = Double(n) * out.row + spare - m.head
            let k = min(q.later, Int(room / comfy) - n)
            if k > 0 {
                out.later = k
                out.row = min(out.row, room / Double(n + k))
                spare = room - Double(n + k) * out.row
            }
        }
        if q.chips > 0, !q.bar {
            let room = spare - m.head
            if room >= m.chipMin {
                out.chipCols = room / Double(q.chips) >= m.chipMin ? 1 : 2
                out.chipRows = min((q.chips + out.chipCols - 1) / out.chipCols, Int(room / m.chipMin))
                out.chip = min(m.chipMax, room / Double(out.chipRows))
                spare -= m.head + Double(out.chipRows) * out.chip
            }
        }
        out.calm = n > 0 && spare >= (q.size == .large ? 90 : 60)
        return out
    }

    /// Сколько места занято (для проверок): не больше высоты списка
    func used(_ q: Input) -> Double {
        let m = Metrics(q.size, q.scale)
        var h = q.bar ? m.bar : 0
        if q.overdue + q.today == 0 { h += m.empty }
        if heads, overdue > 0 { h += m.over + (today > 0 ? m.head : 0) }
        h += Double(overdue + today) * row
        if more > 0 { h += m.more }
        if rings { h += m.rings }
        if habitRows > 0 { h += m.head + Double(habitRows) * m.habit }
        if later > 0 { h += m.head + Double(later) * row }
        if chipRows > 0 { h += m.head + Double(chipRows) * chip }
        return h
    }
}

/// Виджет «Привычки»: сетка по высоте, без пустоты и без жёсткого лимита
struct SmHabitGrid: Equatable {
    var cols = 1
    var rows = 0
    var row = 0.0
    var more = 0

    static func moreHeight(_ scale: Double) -> Double { 16 * scale }

    static func make(size: SmSize, height: Double, count: Int, scale: Double = 1) -> SmHabitGrid {
        guard count > 0, height > 0 else { return SmHabitGrid() }
        let low = (size == .large ? 36 : 28) * scale
        var g = SmHabitGrid()
        g.cols = size == .medium && count > 1 ? 2 : 1
        if size == .large, Double(count) * low > height { g.cols = 2 }
        g.rows = (count + g.cols - 1) / g.cols
        if Double(g.rows) * low > height {
            g.rows = max(1, Int((height - moreHeight(scale)) / low))
            g.more = max(0, count - g.rows * g.cols)
        }
        g.row = (height - (g.more > 0 ? moreHeight(scale) : 0)) / Double(g.rows)
        return g
    }
}

/// Панель «Новая задача»: частые задачи сеткой
struct SmPanelGrid: Equatable {
    var cols = 1
    var rows = 0

    /// На маленьком месте — две колонки; если задач мало, а места много — одна
    static func make(height: Double, count: Int, low: Double, gap: Double) -> SmPanelGrid {
        guard count > 0 else { return SmPanelGrid() }
        let fit = max(1, Int((height + gap) / (low + gap)))
        if count <= fit { return SmPanelGrid(cols: 1, rows: count) }
        return SmPanelGrid(cols: 2, rows: min(fit, (count + 1) / 2))
    }
}
