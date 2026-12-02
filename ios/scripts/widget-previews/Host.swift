import SwiftUI
import UIKit
import WidgetKit

// Картинки виджетов без Xcode: маленькое приложение для симулятора рисует те же виды, что и расширение
// (собирает и запускает ios/scripts/widget-previews.sh с -D WIDGET_PREVIEW), и сохраняет PNG @3x в свою папку Documents.
// Данные проходят тот же путь, что на телефоне: JSON → Payload, а состояния получаются теми же действиями SmOps.
// В конце пишет _done.txt (сколько картинок) или _error.txt (всё, что не получилось; остальные картинки рисуются).

@main
struct PreviewHost: App {
    var body: some Scene {
        WindowGroup {
            Text("SuperMind widgets").task { await Previews.run() }
        }
    }
}

struct PreviewError: Error, CustomStringConvertible {
    let description: String
}

struct Shot {
    let name: String
    let lang: String
    let sizes: [SmSize]
    var type = DynamicTypeSize.large
    /// только часть устройств и тем (для других языков и крупного шрифта)
    var short = false
    let view: (SmSize, CGFloat, CGFloat) -> AnyView
}

/// вне Previews: значения по умолчанию вычисляются не на главном акторе
let allSizes: [SmSize] = [.small, .medium, .large]
let wideSizes: [SmSize] = [.medium, .large]

@MainActor
enum Previews {
    static let now: Date = SmDates.cal.date(from: DateComponents(year: 2026, month: 11, day: 30, hour: 10, minute: 15))!
    static var day: String { SmDates.ymd(now) }

    static func run() async {
        let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        var count = 0
        var problems: [String] = []
        do {
            for shot in try shots() {
                count += draw(shot, dir, &problems)
                // главный поток свободен между сценами: иначе система может счесть хост зависшим и закрыть его
                try await Task.sleep(nanoseconds: 20_000_000)
            }
        } catch {
            problems.append("\(error)")
        }
        let file = problems.isEmpty ? "_done.txt" : "_error.txt"
        let text = problems.isEmpty ? String(count) : problems.joined(separator: "\n")
        try? text.write(to: dir.appendingPathComponent(file), atomically: true, encoding: .utf8)
    }

    // MARK: Рисование

    /// Одна сцена на всех размерах и темах; ошибка в одной картинке не мешает остальным
    static func draw(_ shot: Shot, _ dir: URL, _ problems: inout [String]) -> Int {
        let devices: [(name: String, small: CGFloat, width: CGFloat, large: CGFloat)] = [("promax", 170, 364, 382), ("se", 148, 322, 324)]
        var count = 0
        for device in devices {
            for size in shot.sizes {
                let w = size == .small ? device.small : device.width
                let h = size == .large ? device.large : device.small
                for dark in [false, true] {
                    // сокращённые сцены: большой телефон — светлая тема, маленький — тёмная
                    if shot.short, dark != (device.name == "se") { continue }
                    let theme = dark ? "dark" : "light"
                    let name = "\(shot.name)-\(size)-\(device.name)-\(theme)-\(shot.lang).png"
                    do {
                        try picture(shot, size, w, h, dark, name, dir)
                        count += 1
                    } catch {
                        problems.append("\(error)")
                    }
                }
            }
        }
        return count
    }

    static func picture(_ shot: Shot, _ size: SmSize, _ w: CGFloat, _ h: CGFloat, _ dark: Bool, _ name: String, _ dir: URL) throws {
        let scheme: ColorScheme = dark ? .dark : .light
        // поля 16, которые система добавляет вокруг содержимого виджета
        let content: AnyView = shot.view(size, w - 32, h - 32)
        let view = ZStack {
            WidgetBack()
            content.frame(width: w - 32, height: h - 32)
        }
        .frame(width: w, height: h)
        .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
        .environment(\.dynamicTypeSize, shot.type)
        .environment(\.colorScheme, scheme)
        let renderer = ImageRenderer(content: view)
        renderer.scale = 3
        renderer.proposedSize = ProposedViewSize(width: w, height: h)
        guard let image = renderer.cgImage else { throw PreviewError(description: "\(name): не нарисовалось") }
        guard let png = UIImage(cgImage: image).pngData() else { throw PreviewError(description: "\(name): нет PNG") }
        // сначала сохранить: по неудачной картинке видно, что не так
        try png.write(to: dir.appendingPathComponent(name))
        try verify(image, Int(w * 3), Int(h * 3), name)
    }

    /// Размер верный, картинка не пустая и без жёлтых заглушек, которыми ImageRenderer заменяет то, что не умеет рисовать
    static func verify(_ image: CGImage, _ w: Int, _ h: Int, _ name: String) throws {
        guard abs(image.width - w) <= 1, abs(image.height - h) <= 1 else {
            throw PreviewError(description: "\(name): размер \(image.width)×\(image.height) вместо \(w)×\(h)")
        }
        var px = [UInt8](repeating: 0, count: w * h * 4)
        let ok = px.withUnsafeMutableBytes { buf -> Bool in
            guard let ctx = CGContext(
                data: buf.baseAddress, width: w, height: h, bitsPerComponent: 8, bytesPerRow: w * 4,
                space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
            ) else { return false }
            ctx.draw(image, in: CGRect(x: 0, y: 0, width: w, height: h))
            return true
        }
        guard ok else { throw PreviewError(description: "\(name): не удалось проверить") }
        // фон — точка в верхнем поле посередине
        let b = (8 * w + w / 2) * 4
        guard px[b + 3] == 255 else { throw PreviewError(description: "\(name): прозрачный фон") }
        let (backR, backG, backB) = (Int(px[b]), Int(px[b + 1]), Int(px[b + 2]))
        var total = 0, ink = 0, stub = 0
        for y in stride(from: 0, to: h, by: 2) {
            for x in stride(from: 0, to: w, by: 2) {
                let i = (y * w + x) * 4
                if px[i + 3] < 255 { continue }
                total += 1
                let r = Int(px[i])
                let g = Int(px[i + 1])
                let bl = Int(px[i + 2])
                var diff: Int = abs(r - backR)
                diff += abs(g - backG)
                diff += abs(bl - backB)
                if diff > 60 { ink += 1 }
                if r > 240, g > 190, g < 225, bl < 40 { stub += 1 }
            }
        }
        if ink * 250 < total { throw PreviewError(description: "\(name): картинка пустая") }
        if stub * 30 > total { throw PreviewError(description: "\(name): вместо части вида — заглушка") }
    }

    // MARK: Данные

    static func pick(_ lang: String, _ ru: [String], _ en: [String], _ kk: [String]) -> [String] {
        lang == "en" ? en : lang == "kk" ? kk : ru
    }

    static func titles(_ lang: String) -> [String] {
        pick(lang, [
            "Назначь встречу", "Отдел продаж организовать", "Стратегический план развития", "Презентация внутри тарифов",
            "Презентация проектов как пользоваться", "Поставить на дверь кабинета баннер", "Начать соц сети",
            "Позвонить бухгалтеру", "Обновить договор аренды", "Проверить отчёт за октябрь",
        ], [
            "Schedule a meeting", "Organise the sales team", "Strategic growth plan", "Pricing presentation",
            "Project walkthrough presentation", "Put a banner on the office door", "Start social media",
            "Call the accountant", "Renew the lease", "Review the October report",
        ], [
            "Кездесу белгілеу", "Сату бөлімін ұйымдастыру", "Дамудың стратегиялық жоспары", "Тарифтер презентациясы",
            "Жобаларды пайдалану презентациясы", "Кабинет есігіне баннер ілу", "Әлеуметтік желілерді бастау",
            "Бухгалтерге қоңырау шалу", "Жалға алу шартын жаңарту", "Қазан айының есебін тексеру",
        ])
    }

    static func base(_ lang: String, overdue: Int = 0, today: Int = 0, later: Int = 0, habits: Int = 0) -> [String: Any] {
        let names = titles(lang)
        var tasks: [[String: Any]] = []
        for i in 0..<(overdue + today + later) {
            var shift = 0
            if i < overdue {
                shift = -3 - (overdue - 1 - i) / 3
            } else if i >= overdue + today {
                shift = 1 + (i - overdue - today) / 2
            }
            var t: [String: Any] = ["id": "t\(i)", "t": names[i % names.count], "d": SmDates.ymd(SmDates.plus(shift, now))]
            if i % 4 != 3 { t["p"] = i % 4 + 1 }
            if shift >= 0, i % 2 == 0 { t["tm"] = String(format: "%02d:30", 9 + (i % 9)) }
            tasks.append(t)
        }
        let habitNames = pick(lang, ["Вода", "Зарядка", "Чтение", "Английский", "Прогулка", "Сон до 23:00"],
                              ["Water", "Workout", "Reading", "English", "Walk", "Sleep by 11 pm"],
                              ["Су ішу", "Жаттығу", "Кітап оқу", "Ағылшын тілі", "Серуен", "23:00-ге дейін ұйықтау"])
        let emoji = ["💧", "🏃", "📚", "🇬🇧", "🚶", "😴"]
        let colors = ["#3b82f6", "#f97316", "#8b5cf6", "#10b981", "#eab308", "#6366f1"]
        var list: [[String: Any]] = []
        var rows: [[Any]] = []
        for i in 0..<habits {
            let k = i % 6
            let target = k == 0 ? 8 : 1
            let made = k == 0 ? 5 : i % 2
            list.append(["id": "h\(i)", "n": habitNames[k], "e": emoji[k], "c": colors[k], "tg": target])
            rows.append(["h\(i)", made, 3, 0])
        }
        let cats = pick(lang, ["Продукты", "Кафе", "Транспорт", "Дом", "Здоровье", "Одежда", "Связь", "Развлечения"],
                        ["Groceries", "Eating out", "Transport", "Home", "Health", "Clothes", "Phone", "Fun"],
                        ["Азық-түлік", "Кафе", "Көлік", "Үй", "Денсаулық", "Киім", "Байланыс", "Ойын-сауық"])
        let icons = ["🛒", "☕️", "🚕", "🏠", "💊", "👕", "📱", "🎬"]
        let quick = pick(lang, ["Позвонить", "Купить продукты", "Ответить на письма", "Оплатить счета", "Полить цветы", "Отправить отчёт"],
                         ["Make a call", "Buy groceries", "Reply to emails", "Pay the bills", "Water the plants", "Send the report"],
                         ["Қоңырау шалу", "Азық-түлік сатып алу", "Хаттарға жауап беру", "Шоттарды төлеу", "Гүлдерді суару", "Есепті жіберу"])
        let money = { (x: Double) -> String in SmAmount.money(x, zs: "0 ₸", point: SmAmount.point(lang)) }
        var catList: [[String: String]] = []
        for i in cats.indices { catList.append(["id": "c\(i)", "e": icons[i], "n": cats[i]]) }
        let add: [String: Any] = ["acc": "a1", "an": "Kaspi Gold", "dec": 0, "cats": catList]
        var fin: [String: Any] = ["d": day, "m": String(day.prefix(7)), "cur": "KZT", "zs": "0 ₸", "add": add]
        fin["td"] = 12500
        fin["tds"] = money(12500)
        fin["mo"] = 184300
        fin["mos"] = money(184300)
        fin["lim"] = 250000
        fin["lims"] = money(250000)
        fin["p"] = 0.737
        fin["lfs"] = money(65700)
        fin["lv"] = "ok"
        let hab: [String: Any] = ["list": list, "days": [day: rows]]
        var out: [String: Any] = ["v": 2, "lang": lang, "own": "demo", "tasks": tasks, "qt": quick, "hab": hab, "fin": fin]
        out["at"] = now.timeIntervalSince1970 * 1000
        return out
    }

    static func decode<T: Decodable>(_ data: [String: Any]?) throws -> T? {
        guard let data else { return nil }
        return try JSONDecoder().decode(T.self, from: JSONSerialization.data(withJSONObject: data))
    }

    // MARK: Сцены

    static func today(_ name: String, _ data: [String: Any]?, lang: String = "ru", sizes: [SmSize] = allSizes, type: DynamicTypeSize = .large,
                      short: Bool = false, _ change: (inout SmBox) -> Void = { _ in }) throws -> Shot {
        var box = SmBox(data: data)
        change(&box)
        let payload: Payload? = try decode(box.data)
        let entry = Entry(date: now, payload: payload, ui: SmOps.visible(box, now: now), uids: (0..<9).map { "demo-\($0)" })
        return Shot(name: "today-" + name, lang: lang, sizes: sizes, type: type, short: short) { size, w, h in
            AnyView(TodayHome(entry: entry, size: size, width: w, height: h))
        }
    }

    static func habits(_ n: Int, short: Bool = false, type: DynamicTypeSize = .large) throws -> Shot {
        let payload: Payload? = try decode(base("ru", habits: n))
        let entry = Entry(date: now, payload: payload)
        return Shot(name: "habits-\(n)" + (type == .large ? "" : "-bigfont"), lang: "ru", sizes: allSizes, type: type, short: short) { size, w, h in
            AnyView(HabitsHome(entry: entry, size: size, width: w, height: h))
        }
    }

    static func finance(_ name: String, _ ops: [String] = [], lang: String = "ru", sizes: [SmSize] = wideSizes, short: Bool = false,
                        data: [String: Any]? = nil) throws -> Shot {
        var box = SmBox(data: data ?? base(lang))
        for op in ops { SmOps.keypad(&box, uid: "demo-tx", op, now: now, newId: { "demo-tx" }) }
        let payload: FinPayload? = try decode(box.data)
        let entry = FinEntry(date: now, payload: payload, ui: SmOps.visible(box, now: now))
        return Shot(name: "finance-" + name, lang: lang, sizes: sizes, short: short) { size, w, h in
            AnyView(FinanceHome(entry: entry, size: size, width: w, height: h))
        }
    }

    static func shots() throws -> [Shot] {
        let amount = ["open", "key:4", "key:5", "key:0", "key:0"]
        let chosen = amount + ["cat:c0"]
        var out: [Shot] = []
        out.append(try today("overdue10", base("ru", overdue: 10)))
        out.append(try today("overdue10-habits", base("ru", overdue: 10, habits: 4)))
        out.append(try today("mixed", base("ru", overdue: 3, today: 5, later: 4, habits: 5)))
        out.append(try today("one", base("ru", today: 1)))
        out.append(try today("one-later", base("ru", today: 1, later: 4, habits: 3)))
        out.append(try today("empty", base("ru")))
        out.append(try today("many30", base("ru", overdue: 18, today: 12, habits: 4)))
        out.append(try today("nodata", nil, short: true))
        let eight = base("ru", overdue: 3, today: 5)
        out.append(try today("panel", eight, sizes: wideSizes) { SmOps.panel(&$0, "open", now: now) })
        out.append(try today("panel-tomorrow", eight, sizes: [.large], short: true) { SmOps.panel(&$0, "tomorrow", now: now) })
        out.append(try today("added", base("ru", overdue: 10, today: 3, habits: 4)) {
            SmOps.addTask(&$0, uid: "demo-add", title: "Купить продукты", tomorrow: false, now: now)
        })
        out.append(try today("moved", base("ru", overdue: 4, today: 2), sizes: wideSizes) {
            SmOps.moveOverdue(&$0, uid: "demo-move", shown: day, now: now)
        })
        out.append(try today("bigfont", base("ru", overdue: 3, today: 5, habits: 5), type: .accessibility3, short: true))
        for n in [1, 2, 14] { out.append(try habits(n, short: true)) }
        out.append(try habits(5))
        out.append(try habits(5, short: true, type: .accessibility3))
        out.append(try finance("normal", sizes: allSizes))
        out.append(try finance("amount", amount))
        out.append(try finance("category", chosen))
        out.append(try finance("saved", chosen + ["save"], sizes: allSizes))
        var old = base("ru")
        if var fin = old["fin"] as? [String: Any] {
            fin.removeValue(forKey: "add")
            fin.removeValue(forKey: "lims")
            old["fin"] = fin
        }
        old.removeValue(forKey: "qt")
        out.append(try finance("old-data", short: true, data: old))
        out.append(try today("old-data", old, short: true))
        for lang in ["en", "kk"] {
            out.append(try today("mixed", base(lang, overdue: 3, today: 5, habits: 5), lang: lang, short: true))
            out.append(try today("empty", base(lang), lang: lang, short: true))
            out.append(try today("panel", base(lang, overdue: 3, today: 5), lang: lang, sizes: wideSizes, short: true) { SmOps.panel(&$0, "open", now: now) })
            out.append(try finance("normal", lang: lang, sizes: allSizes, short: true))
            out.append(try finance("amount", amount, lang: lang, short: true))
            out.append(try finance("category", chosen, lang: lang, short: true))
            out.append(try finance("saved", chosen + ["save"], lang: lang, short: true))
        }
        return out
    }
}
