import Foundation

// Проверки логики виджетов (WidgetCore.swift) без телефона: запускает ios/scripts/widget-previews.sh.
// Любая ошибка — код выхода 1.

@main
enum Checks {
    static var failed = 0
    static var passed = 0

    static func check(_ ok: Bool, _ what: String, line: Int = #line) {
        if ok {
            passed += 1
        } else {
            failed += 1
            // одна ошибка в расчёте строк повторяется тысячи раз — в журнале хватит первых
            if failed <= 60 { print("ОШИБКА (Checks.swift:\(line)): \(what)") }
        }
    }

    static func equal<T: Equatable>(_ a: T, _ b: T, _ what: String, line: Int = #line) {
        check(a == b, "\(what): «\(a)» вместо «\(b)»", line: line)
    }

    static let now: Date = SmDates.cal.date(from: DateComponents(year: 2026, month: 11, day: 30, hour: 10, minute: 5))!
    static let day = "2026-11-30"
    static let zs = "0\u{00A0}₸"

    static func main() {
        dates()
        amounts()
        queue()
        tasks()
        overdue()
        keypad()
        owners()
        layout()
        habits()
        print("Проверки логики виджетов: \(passed) верно, \(failed) с ошибкой")
        exit(failed == 0 ? 0 : 1)
    }

    static func num(_ v: Any?) -> Double { (v as? NSNumber)?.doubleValue ?? -1 }

    /// Как на телефоне: данные проходят через JSON
    static func parse(_ text: String) -> [String: Any] {
        try! JSONSerialization.jsonObject(with: Data(text.utf8)) as! [String: Any]
    }

    static func data() -> [String: Any] {
        let text = """
        {"v":2,"at":\(Int(now.timeIntervalSince1970 * 1000)),"lang":"ru","own":"me","tn":[12,3],"maps":[{"id":"m"}],"qt":["Позвонить завтра в 10","Купить","Моё"],
        "tasks":[{"id":"a","t":"А","d":"2026-11-27"},{"id":"b","t":"Б","d":"2026-11-28","tm":"10:00"},
        {"id":"c","t":"В","d":"2026-11-30"},{"id":"e","t":"Г","d":"2026-12-01"}],
        "hab":{"list":[{"id":"h","n":"Вода"}],"days":{"2026-11-30":[["h",1,4,0]]}},
        "fin":{"d":"2026-11-30","m":"2026-11","cur":"KZT","td":1000,"mo":9000,"tds":"1 000 ₸","mos":"9 000 ₸","zs":"\(zs)",
        "lim":10000,"lims":"10 000 ₸","p":0.9,"lfs":"1 000 ₸","lv":"warn",
        "add":{"acc":"acc1","an":"Kaspi","dec":0,"cats":[{"id":"food","e":"🛒","n":"Продукты"},{"id":"x","e":"","n":"Дом"}]}}}
        """
        return parse(text)
    }

    static func list(_ box: SmBox) -> [[String: Any]] { box.data?["tasks"] as? [[String: Any]] ?? [] }
    static func date(_ box: SmBox, _ id: String) -> String? { list(box).first { $0["id"] as? String == id }?["d"] as? String }
    static func tn(_ box: SmBox) -> [Int] { (box.data?["tn"] as? [Any] ?? []).map { Int(num($0)) } }
    static func fin(_ box: SmBox) -> [String: Any] { box.data?["fin"] as? [String: Any] ?? [:] }

    static func dates() {
        equal(SmDates.ymd(now), day, "день")
        equal(SmDates.time(now), "10:05", "время")
        equal(SmDates.ymd(SmDates.plus(1, now)), "2026-12-01", "завтра")
        equal(SmDates.short("2026-11-27", lang: "ru", today: day), "27 ноя", "короткая дата")
        equal(SmDates.short("2026-11-27", lang: "en", today: day), "Nov 27", "короткая дата en")
        equal(SmDates.short("2026-11-27", lang: "kk", today: day), "27 қар.", "короткая дата kk")
        equal(SmDates.short("2026-11-27", lang: "es", today: day), "27 nov", "короткая дата es")
        equal(SmDates.short("2025-12-05", lang: "ru", today: day), "05.12.25", "прошлый год")
        equal(SmDates.long(day, lang: "ru"), "30 ноября", "дата")
        equal(SmDates.long(day, lang: "es"), "30 de noviembre", "дата es")
        equal(SmDates.weekday(day, lang: "ru"), "Понедельник", "день недели")
        equal(SmDates.weekday(day, lang: "kk"), "Дүйсенбі", "день недели kk")
        equal(SmDates.weekdayShort(day, lang: "ru"), "Пн", "короткий день недели")
        // языки LangMore: перевод по английской строке, даты и суммы — по правилам языка
        equal(LangMore.system(["pl-PL", "en-US"]), "pl", "язык системы pl")
        equal(LangMore.system(["en-US", "de-DE"]), "en", "английский стоит раньше")
        equal(LangMore.system(["en-US", "uk-UA"]), "uk", "украинский — на любом месте")
        equal(LangMore.system(["zh-Hant-TW"]), "zh", "язык системы zh")
        equal(LangMore.tr("de", "Today"), "Heute", "перевод de")
        equal(LangMore.tr("de", "Focus 25 min"), "Fokus 25 Min.", "число в подписи de")
        equal(LangMore.tr("ja", "Lunch at 13:00"), "13:00にLunch", "вставки в другом порядке ja")
        equal(LangMore.tr("de", "Moved: 2 eggs left"), "Verschoben: 2 eggs left", "слова человека не переводятся")
        equal(LangMore.tr("de", "No such label"), "No such label", "нет перевода — английская")
        equal(SmDates.long("2026-12-24", lang: "de"), "24. Dezember", "дата de")
        equal(SmDates.short("2026-12-24", lang: "ja", today: day), "12月24日", "короткая дата ja")
        equal(SmDates.weekday("2026-12-24", lang: "fr"), "Jeudi", "день недели fr")
        equal(SmAmount.money(57966, zs: "¥0", point: SmAmount.point("ja"), sep: SmAmount.sep("ja")), "¥57,966", "сумма ja")
        equal(SmAmount.money(1234.5, zs: "0 €", point: SmAmount.point("de"), sep: SmAmount.sep("de")), "1.234,50 €", "сумма de")
        equal(SmDates.weekdayShort(day, lang: "kk"), "Дс", "короткий день недели kk")
        equal(SmDates.weekdayShort("2026-12-05", lang: "kk"), "Сн", "суббота kk")
        equal(SmDates.weekday(day, lang: "es"), "Lunes", "день недели es")
        equal(SmDates.weekdayShort("2026-12-05", lang: "es"), "Sáb", "суббота es")
        let t = now.timeIntervalSince1970
        equal(SmDates.timeline(now, until: t + 120).count, 3, "панель закроется записью таймлайна")
        equal(SmDates.timeline(now, until: t - 1).count, 2, "истёкшая панель не нужна")
        check(SmDates.ymd(SmDates.timeline(now, until: nil)[1]) == "2026-12-01", "запись после полуночи")
        let late = SmDates.cal.date(from: DateComponents(year: 2026, month: 11, day: 30, hour: 23, minute: 59))!
        let line = SmDates.timeline(late, until: late.timeIntervalSince1970 + 120)
        check(line == line.sorted(), "записи таймлайна по порядку")
    }

    static func typed(_ keys: [String], dec: Int) -> String { keys.reduce("") { SmAmount.press($0, $1, dec: dec) } }

    static func amounts() {
        equal(typed(["4", "5", "00"], dec: 0), "4500", "ввод")
        equal(typed(["0", "0", "00", "7"], dec: 0), "7", "ведущие нули")
        equal(typed([",", "5"], dec: 2), "0,5", "запятая первой")
        equal(typed(["1", ",", "2", ",", "3", "4"], dec: 2), "1,23", "две запятые и лишний знак")
        equal(typed(["1", ",", "2"], dec: 0), "12", "без дробной части запятой нет")
        equal(typed(["1", "2", "del"], dec: 0), "1", "стереть")
        equal(typed(["del"], dec: 0), "", "стереть пустое")
        equal(typed(Array(repeating: "9", count: 20), dec: 0).count, 12, "не больше 1e12")
        equal(typed(["1", "save", "", "٣"], dec: 0), "1", "посторонние клавиши")
        equal(SmAmount.value("4500", dec: 0), 4500, "сумма")
        equal(SmAmount.value("4500,", dec: 2), 4500, "сумма с запятой на конце")
        equal(SmAmount.value("0,1", dec: 2), 0.1, "дробная сумма")
        equal(SmAmount.value("1000000000000", dec: 0), 1e12, "предел включительно")
        for bad in ["", "0", "0,", "0,00", "abc", "1000000000001", "inf", "nan"] {
            check(SmAmount.value(bad, dec: 2) == nil, "нельзя записать «\(bad)»")
        }
        equal(SmAmount.money(4500, zs: zs, point: ","), "4\u{00A0}500\u{00A0}₸", "вид суммы")
        equal(SmAmount.money(1234567.5, zs: "0 $", point: "."), "1\u{00A0}234\u{00A0}567.50 $", "вид дробной суммы")
        equal(SmAmount.money(0, zs: zs, point: ","), zs, "ноль")
        equal(SmAmount.money(999, zs: "₸ 0", point: ","), "₸ 999", "валюта впереди")
        equal(SmAmount.show("", zs: zs, point: ","), zs, "пустой ввод")
        equal(SmAmount.show("1234,5", zs: zs, point: "."), "1\u{00A0}234.5\u{00A0}₸", "ввод с разрядами")
        equal(SmAmount.show("1234,", zs: zs, point: ","), "1\u{00A0}234,\u{00A0}₸", "ввод с запятой")
    }

    static func queue() {
        var q: [[String: Any]] = []
        for i in 0..<150 { q = SmQueue.append(q, ["type": "add_tx", "uid": "tx\(i)"]) }
        for i in 0..<100 { q = SmQueue.append(q, ["type": "open_task", "id": "\(i)"]) }
        equal(q.count, 200, "лишние переходы выброшены")
        equal(q.filter { $0["type"] as? String == "add_tx" }.count, 150, "траты целы")
        equal(q.last?["id"] as? String, "99", "последний переход остался")
        for type in ["add_task", "add_note", "add_tx", "share", "complete", "habit", "move_overdue", "focus"] {
            check(!SmQueue.isMove(["type": type]), "\(type) — не переход")
            for i in 0..<30 { q = SmQueue.append(q, ["type": type, "n": i]) }
        }
        equal(q.filter { !SmQueue.isMove($0) }.count, 150 + 240, "записи не выбрасываются")
        q = SmQueue.append(q, ["type": "voice"])
        equal(q.last?["type"] as? String, "voice", "новый переход остаётся, даже если очередь полна")
        equal(SmQueue.parse("[{\"type\":\"voice\"},5,\"x\"]").count, 1, "мусор в очереди не мешает остальному")
        equal(SmQueue.parse("{").count, 0, "испорченная очередь")
        check(!SmQueue.contains([["type": "voice"]], uid: ""), "пустой uid не совпадает")
    }

    static func tasks() {
        var box = SmBox(data: data())
        check(!box.dataChanged && !box.queueChanged && !box.uiChanged, "без действий ничего не меняется")
        SmOps.panel(&box, "touch", now: now)
        check(box.ui == nil, "касание закрытой панели её не открывает")
        SmOps.panel(&box, "open", now: now)
        equal(box.ui?.mode, .panel, "панель открыта")
        equal(box.ui?.until, now.timeIntervalSince1970 + 120, "панель на 2 минуты")
        SmOps.panel(&box, "tomorrow", now: now.addingTimeInterval(60))
        equal(box.ui?.tomorrow, true, "завтра")
        check(SmOps.visible(box, now: now.addingTimeInterval(170)) != nil, "нажатие продлевает панель")
        check(SmOps.visible(box, now: now.addingTimeInterval(181)) == nil, "панель закрылась сама")
        SmOps.panel(&box, "open", now: now.addingTimeInterval(500))
        equal(box.ui?.tomorrow, false, "новая панель — снова «Сегодня»")
        SmOps.panel(&box, "close", now: now)
        check(box.ui == nil, "панель закрыта")

        SmOps.addTask(&box, uid: "u1", title: " Позвонить завтра в 10 ", tomorrow: false, now: now)
        SmOps.addTask(&box, uid: "u1", title: "Позвонить завтра в 10", tomorrow: false, now: now)
        equal(box.queue.count, 1, "двойное нажатие — одна задача")
        let a = box.queue[0]
        equal(a["type"] as? String, "add_task", "тип")
        equal(a["src"] as? String, "widget", "src")
        equal(a["title"] as? String, "Позвонить завтра в 10", "название буквально")
        equal(a["date"] as? String, day, "дата")
        equal(a["uid"] as? String, "u1", "uid")
        equal(a["own"] as? String, "me", "own")
        equal(num(a["at"]), (now.timeIntervalSince1970 * 1000).rounded(), "at в миллисекундах")
        equal(date(box, "w-u1"), day, "задача сразу видна")
        equal(tn(box), [12, 4], "количество на сегодня выросло")
        equal(SmOps.visible(box, now: now)?.what, "add_task", "можно отменить")

        // приложение прислало данные, не забрав очередь: задача остаётся видна и не удваивается
        var fresh = data()
        SmOps.replay(box.queue, on: &fresh)
        SmOps.replay(box.queue, on: &fresh)
        equal((fresh["tasks"] as? [[String: Any]])?.filter { $0["id"] as? String == "w-u1" }.count, 1, "повтор действий поверх новых данных")

        var taken = box
        taken.queue = []
        check(SmOps.visible(taken, now: now) == nil, "приложение забрало — «Отменить» не показывается")
        check(!SmOps.undo(&taken, uid: "u1", now: now), "забранное не отменить")
        equal(date(taken, "w-u1"), day, "забранная задача остаётся видна")
        taken = box
        taken.queue = []
        SmOps.addTask(&taken, uid: "u1", title: "Позвонить завтра в 10", tomorrow: false, now: now)
        equal(taken.queue.count, 0, "повтор нажатия после того, как приложение забрало запись")

        check(SmOps.undo(&box, uid: "u1", now: now), "отмена")
        check(box.queue.isEmpty && date(box, "w-u1") == nil && box.ui == nil, "отмена убирает следы")
        equal(tn(box), [12, 3], "количество вернулось")

        // процесс остановили после записи очереди: повторное нажатие показывает задачу, но не удваивает её
        var cut = SmBox(data: data())
        SmOps.addTask(&cut, uid: "u3", title: "Купить", tomorrow: false, now: now)
        cut = SmBox(queue: cut.queue, data: data())
        SmOps.addTask(&cut, uid: "u3", title: "Купить", tomorrow: false, now: now)
        equal(cut.queue.count, 1, "после остановки — одна задача")
        equal(date(cut, "w-u3"), day, "после остановки задача видна")
        equal(tn(cut), [12, 4], "после остановки количество верное")

        // отметить добавленную и всё равно отменить добавление
        SmOps.addTask(&box, uid: "u2", title: "Купить", tomorrow: true, now: now)
        equal(date(box, "w-u2"), "2026-12-01", "задача на завтра")
        equal(tn(box), [12, 3], "завтрашняя не считается сегодняшней")
        SmOps.complete(&box, id: "w-u2", date: "2026-12-01", now: now)
        equal(box.queue.map { $0["type"] as? String ?? "" }, ["add_task", "complete"], "порядок действий")
        check(box.ui == nil && date(box, "w-u2") == nil, "отмеченная задача исчезла")
        check(SmOps.undo(&box, uid: "u2", now: now) && box.queue.isEmpty, "с добавлением отменяется и отметка")

        SmOps.complete(&box, id: "c", date: day, now: now)
        equal(box.queue.last?["date"] as? String, day, "дата отметки")
        equal(tn(box), [12, 2], "выполненная не считается")
        let before = box.queue.count
        SmOps.complete(&box, id: "c", date: day, now: now)
        equal(box.queue.count, before, "второе касание уже выполненной")
        SmOps.habit(&box, id: "h", date: day, n: 2, now: now)
        let rows = ((box.data?["hab"] as? [String: Any])?["days"] as? [String: Any])?[day] as? [[Any]]
        equal(num(rows?.first?[1]), 2, "привычка отмечена")
        check(box.data?["maps"] is [Any], "поля других виджетов целы")
        check(JSONSerialization.isValidJSONObject(box.data!) && JSONSerialization.isValidJSONObject(box.queue), "данные сохраняются как JSON")
    }

    static func overdue() {
        var box = SmBox(data: data())
        SmOps.moveOverdue(&box, uid: "m1", shown: day, now: now)
        SmOps.moveOverdue(&box, uid: "m1", shown: day, now: now)
        equal(box.queue.count, 1, "один перенос")
        equal(box.queue[0]["ids"] as? [String], ["a", "b"], "только просроченные")
        equal(box.queue[0]["to"] as? String, day, "на день нажатия")
        equal([date(box, "a"), date(box, "b"), date(box, "e")], [day, day, "2026-12-01"], "перенесены в виджете")
        equal(tn(box), [10, 5], "количества после переноса")
        equal(SmOps.visible(box, now: now)?.text, "2", "сколько перенесено")

        // выполнить перенесённую: перенос этой задачи отменяется, отмечается прежний день
        var done = box
        SmOps.complete(&done, id: "a", date: day, now: now)
        equal(done.queue[0]["ids"] as? [String], ["b"], "перенос только второй")
        equal(done.queue[1]["date"] as? String, "2026-11-27", "отмечен прежний день")
        SmOps.complete(&done, id: "b", date: day, now: now)
        equal(done.queue.map { $0["type"] as? String ?? "" }, ["complete", "complete"], "пустой перенос убран")
        equal(tn(done), [10, 3], "количества после отметок")
        var fresh = data()
        SmOps.replay(done.queue, on: &fresh)
        check((fresh["tasks"] as? [Any])?.count == 2, "отметки видны поверх новых данных")
        // приложение уже забрало перенос — отмечается день, который видно
        var taken = box
        taken.queue = []
        SmOps.complete(&taken, id: "a", date: day, now: now)
        equal(taken.queue[0]["date"] as? String, day, "после переноса в приложении")

        check(SmOps.undo(&box, uid: "m1", now: now), "отмена переноса")
        check(date(box, "a") == "2026-11-27" && date(box, "b") == "2026-11-28", "даты вернулись")
        equal(tn(box), [12, 3], "количества вернулись")

        // виджет вчерашний: «сегодняшние» вчера задачи не переносятся
        let next = SmDates.plus(1, now)
        SmOps.moveOverdue(&box, uid: "m2", shown: day, now: next)
        equal(box.queue[0]["ids"] as? [String], ["a", "b"], "переносится показанное просроченным")
        equal(box.queue[0]["to"] as? String, "2026-12-01", "на настоящий день нажатия")
        // перенос в два разных дня, второй отменён: первый остаётся, отмечается исходный день
        var twice = SmBox(data: data())
        SmOps.moveOverdue(&twice, uid: "d1", shown: day, now: now)
        SmOps.moveOverdue(&twice, uid: "d2", shown: "2026-12-01", now: next)
        equal(date(twice, "a"), "2026-12-01", "второй перенос")
        check(SmOps.undo(&twice, uid: "d2", now: next), "отмена второго переноса")
        equal([date(twice, "a"), date(twice, "b")], [day, day], "первый перенос остался")
        SmOps.complete(&twice, id: "a", date: day, now: next)
        equal(twice.queue.first(where: { $0["type"] as? String == "complete" })?["date"] as? String, "2026-11-27", "отмечен исходный день")
        check(!twice.queue.contains { ($0["ids"] as? [String])?.contains("a") == true }, "и перенос этой задачи убран")

        // приложение убирает половинки эмодзи (widgetJson): показать, читает ли такой JSON система
        let half = Data("{\"a\":\"x\\ud83d…\"}".utf8)
        print("JSON с половиной эмодзи: " + ((try? JSONSerialization.jsonObject(with: half)) == nil ? "не читается" : "читается"))

        var none = SmBox(data: parse("{\"own\":\"me\",\"tasks\":[{\"id\":\"c\",\"t\":\"В\",\"d\":\"2026-11-30\"}]}"))
        SmOps.moveOverdue(&none, uid: "m3", shown: day, now: now)
        check(none.queue.isEmpty && none.ui == nil, "переносить нечего")
    }

    static func keypad() {
        var box = SmBox(data: data())
        func go(_ op: String, _ uid: String = "k1", _ t: Date = Checks.now) { SmOps.keypad(&box, uid: uid, op, now: t, newId: { "k1" }) }
        go("key:5")
        go("touch")
        check(box.ui == nil, "без клавиатуры клавиши не работают")
        go("open:food", "")
        check(box.ui?.uid == "k1" && box.ui?.cat == "food", "клавиатура с категорией")
        for key in ["4", "5", "0", "0"] { go("key:" + key) }
        go("key:9", "old")
        equal(box.ui?.input, "4500", "чужая клавиатура не меняет сумму")
        go("open", "")
        check(box.ui?.input == "4500" && box.ui?.uid == "k1", "второе «+ Трата» не стирает ввод")
        go("cat:нет")
        equal(box.ui?.cat, "food", "неизвестная категория не выбирается")
        check(SmOps.visible(box, now: now.addingTimeInterval(121)) == nil, "клавиатура закрылась сама")

        go("save")
        go("save")
        equal(box.queue.count, 1, "двойное «Записать» — одна трата")
        let a = box.queue[0]
        equal(num(a["amount"]), 4500, "сумма траты")
        for (key, want) in [("type", "add_tx"), ("categoryId", "food"), ("accountId", "acc1"), ("date", day), ("time", "10:05"), ("uid", "k1"), ("own", "me")] {
            equal(a[key] as? String, want, "трата: \(key)")
        }
        equal(fin(box)["tds"] as? String, "5\u{00A0}500\u{00A0}₸", "сегодня выросло")
        equal(fin(box)["mos"] as? String, "13\u{00A0}500\u{00A0}₸", "месяц вырос")
        equal([num(fin(box)["over"]), num(fin(box)["p"])], [1, 1.35], "бюджет превышен")
        equal(fin(box)["lv"] as? String, "over", "уровень бюджета")
        equal(fin(box)["lfs"] as? String, "3\u{00A0}500\u{00A0}₸", "перерасход")
        equal(SmOps.visible(box, now: now)?.text, "4\u{00A0}500\u{00A0}₸ · Продукты", "что записано")
        var fresh = data()
        SmOps.replay(box.queue, on: &fresh)
        equal(num((fresh["fin"] as? [String: Any])?["td"]), 5500, "трата видна поверх новых данных")

        // приложение забрало запись, а человек ещё раз нажал «Записать»
        var taken = box
        taken.queue = []
        SmOps.keypad(&taken, uid: "k1", "save", now: now)
        equal(taken.queue.count, 0, "повторной записи нет")
        check(!SmOps.undo(&taken, uid: "k1", now: now) && num(fin(taken)["td"]) == 5500, "забранную трату не отменить")

        // процесс остановили сразу после записи очереди: состояние клавиатуры прежнее, и человек изменил сумму
        var half = box
        half.ui = SmUi(mode: .keypad, until: now.timeIntervalSince1970 + 60, own: "me", uid: "k1", input: "9999", cat: "x")
        SmOps.keypad(&half, uid: "k1", "save", now: now)
        equal(half.queue.count, 1, "действие с этим uid уже есть")
        equal(half.ui?.text, "4\u{00A0}500\u{00A0}₸ · Продукты", "показано то, что записано на самом деле")
        check(!SmOps.undo(&half, uid: "old", now: now), "отменять нечего")
        equal(half.ui?.mode, .done, "прежняя «Отменить» не убирает новую полоску")
        // в данных траты ещё нет: повторное «Записать» её учитывает, а отмена не вычитает лишнего
        half = SmBox(queue: box.queue, data: data())
        half.ui = SmUi(mode: .keypad, until: now.timeIntervalSince1970 + 60, own: "me", uid: "k1", input: "9999", cat: "x")
        SmOps.keypad(&half, uid: "k1", "save", now: now)
        equal([num(fin(half)["td"]), num(fin(half)["mo"])], [5500, 13500], "после остановки трата учтена один раз")
        check(SmOps.undo(&half, uid: "k1", now: now), "отмена после остановки")
        equal([num(fin(half)["td"]), num(fin(half)["mo"])], [1000, 9000], "суммы после отмены")
        half = SmBox(queue: box.queue, data: data())
        check(SmOps.undo(&half, uid: "k1", now: now), "отмена неучтённой траты")
        equal([num(fin(half)["td"]), num(fin(half)["mo"])], [1000, 9000], "неучтённая трата не вычитается")
        SmOps.replay(box.queue, on: &fresh)
        equal(num((fresh["fin"] as? [String: Any])?["td"]), 5500, "повтор траты поверх данных ничего не меняет")

        check(SmOps.undo(&box, uid: "k1", now: now) && box.queue.isEmpty, "отмена траты")
        equal([num(fin(box)["td"]), num(fin(box)["mo"]), num(fin(box)["p"])], [1000, 9000, 0.9], "суммы вернулись")
        check(fin(box)["over"] == nil, "перерасхода нет")
        equal(fin(box)["lv"] as? String, "warn", "бюджет вернулся")

        go("open", "")
        go("key:5")
        go("save")
        check(box.queue.isEmpty && box.ui?.mode == .keypad, "без категории не записывается")
        go("cat:x")
        go("key:del")
        go("save")
        check(box.queue.isEmpty, "без суммы не записывается")
        go("close")
        check(box.ui == nil, "клавиатура закрыта")

        // новый месяц: суммы начинаются с нуля
        let next = SmDates.cal.date(from: DateComponents(year: 2026, month: 12, day: 1, hour: 0, minute: 30))!
        go("open:x", "", next)
        go("key:7", "k1", next)
        go("save", "k1", next)
        equal([num(fin(box)["td"]), num(fin(box)["mo"])], [7, 7], "новый день и месяц")
        equal([fin(box)["d"] as? String, fin(box)["m"] as? String], ["2026-12-01", "2026-12"], "день и месяц в данных")
        equal([box.queue.last?["date"] as? String, box.queue.last?["time"] as? String], ["2026-12-01", "00:30"], "момент записи")

        // месяц со дня зарплаты: 1 декабря — ещё прежний, после последнего дня — с нуля и с новым сроком
        equal(SmDates.monthLater("2026-12-24", past: "2026-12-25"), "2027-01-24", "следующий срок")
        equal(SmDates.monthLater("2027-01-30", past: "2027-03-01"), "2027-03-30", "через короткий февраль")
        var pay = data()
        var payFin = pay["fin"] as! [String: Any]
        payFin["ms"] = "2026-11-02"
        payFin["me"] = "2026-12-01"
        pay["fin"] = payFin
        let expense: ([String: Any], String, String) -> [String: Any] = { d, date, uid in
            var d = d
            SmOps.apply(["type": "add_tx", "uid": uid, "amount": 7.0, "date": date], to: &d)
            return d
        }
        let same = expense(pay, "2026-12-01", "p1")["fin"] as? [String: Any] ?? [:]
        equal([num(same["td"]), num(same["mo"])], [7, 9007], "последний день месяца со дня зарплаты")
        let after = expense(pay, "2026-12-02", "p2")["fin"] as? [String: Any] ?? [:]
        equal([num(after["td"]), num(after["mo"])], [7, 7], "новый месяц со дня зарплаты")
        equal(after["me"] as? String, "2027-01-01", "его последний день")

        // дробная часть
        var cents = data()
        var f = cents["fin"] as! [String: Any]
        var add = f["add"] as! [String: Any]
        add["dec"] = 2
        f["add"] = add
        f["td"] = 0.1
        cents["fin"] = f
        cents["lang"] = "en"
        var c = SmBox(data: cents)
        for op in ["open:food", "key:0", "key:,", "key:2", "save"] { SmOps.keypad(&c, uid: "k2", op, now: now, newId: { "k2" }) }
        equal(num(c.queue.first?["amount"]), 0.2, "копейки")
        equal(fin(c)["tds"] as? String, "0.30\u{00A0}₸", "сумма без ошибки округления")

        // счёта нет — записать нельзя
        f.removeValue(forKey: "add")
        cents["fin"] = f
        var none = SmBox(data: cents)
        SmOps.keypad(&none, uid: "", "open", now: now)
        check(none.ui == nil && none.queue.isEmpty, "нет счёта — нет клавиатуры")
    }

    static func owners() {
        // приложение ещё не открывали
        var box = SmBox()
        SmOps.panel(&box, "open", now: now)
        SmOps.addTask(&box, uid: "u", title: "А", tomorrow: false, now: now)
        SmOps.keypad(&box, uid: "", "open", now: now)
        SmOps.complete(&box, id: "a", date: day, now: now)
        SmOps.habit(&box, id: "h", date: day, n: 1, now: now)
        check(box.queue.isEmpty && box.ui == nil, "без данных ничего не записывается")

        // вышли из аккаунта: пустые данные без метки
        let out = parse("{\"v\":2,\"at\":1,\"lang\":\"ru\",\"tasks\":[],\"hab\":{\"list\":[],\"days\":{}}}")
        check(!SmOps.hasData(out), "после выхода данных нет")
        box = SmBox(data: out)
        SmOps.addTask(&box, uid: "u", title: "А", tomorrow: false, now: now)
        SmOps.panel(&box, "open", now: now)
        check(box.queue.isEmpty && box.ui == nil, "после выхода ничего не записывается")

        // сменился человек: клавиатура прежнего не видна и не работает
        box = SmBox(data: data())
        for op in ["open:food", "key:5"] { SmOps.keypad(&box, uid: "k", op, now: now, newId: { "k" }) }
        var other = data()
        other["own"] = "other"
        box.data = other
        check(SmOps.visible(box, now: now) == nil, "чужое состояние не показывается")
        SmOps.keypad(&box, uid: "k", "save", now: now)
        check(box.queue.isEmpty, "чужая клавиатура не записывает")

        // кнопка частой задачи прежнего человека ещё на экране
        other["qt"] = ["Другое"]
        box = SmBox(data: other)
        SmOps.addTask(&box, uid: "u0", title: "Моё", tomorrow: false, now: now)
        check(box.queue.isEmpty, "чужая частая задача не добавляется")

        // действия прежнего человека не видны новому и не отменяются им
        box = SmBox(data: data())
        SmOps.addTask(&box, uid: "u1", title: "Моё", tomorrow: false, now: now)
        var fresh = other
        SmOps.replay(box.queue, on: &fresh)
        equal((fresh["tasks"] as? [Any])?.count, 4, "чужая задача не появляется")
        var empty = out
        SmOps.replay(box.queue, on: &empty)
        check(!SmOps.hasData(empty), "после выхода задача прежнего человека не появляется")
        box.data = other
        check(!SmOps.undo(&box, uid: "u1", now: now) && box.queue.count == 1, "чужое действие остаётся в очереди")

        // прежняя версия приложения: без own и частых задач отметки работают как раньше
        box = SmBox(data: parse("{\"tasks\":[{\"id\":\"a\",\"t\":\"А\",\"d\":\"2026-11-30\"}]}"))
        SmOps.complete(&box, id: "a", date: day, now: now)
        check(box.queue.count == 1 && box.queue[0]["own"] == nil, "отметка без метки владельца")
    }

    static func layout() {
        typealias In = SmLayout.Input
        // большой виджет iPhone 14 Pro Max: 382 − поля 32 − шапка 36
        let big = 382.0 - 32 - SmLayout.header(.large, 1)
        let ten = SmLayout.make(In(size: .large, height: big, overdue: 10))
        equal([ten.overdue, ten.more], [10, 0], "10 просроченных помещаются все")
        let mixed = SmLayout.make(In(size: .large, height: big, overdue: 3, today: 5, habits: 5))
        equal([mixed.overdue, mixed.today, mixed.more], [3, 5, 0], "3 + 5 помещаются")
        check(mixed.rings, "и привычки тоже")
        let many = SmLayout.make(In(size: .large, height: big, overdue: 25, today: 5))
        check(many.today >= 2 && many.overdue >= 4, "30 задач: сегодняшние видны")
        equal(many.more + many.today + many.overdue, 30, "30 задач: все учтены")
        let one = SmLayout.make(In(size: .large, height: big, today: 1, chips: 4))
        check(one.row > 40, "одна задача — крупно")
        equal([one.today, one.chipRows, one.chipCols], [1, 4, 1], "одна задача и частые задачи")
        let middle = SmLayout.make(In(size: .medium, height: 138, today: 1, chips: 4))
        equal([middle.chipRows, middle.chipCols], [2, 2], "средний с одной задачей: частые задачи вместо пустоты")
        check(SmLayout.make(In(size: .small, height: 116, today: 1)).calm, "маленький с одной задачей: спокойная подпись")
        // большой виджет маленького iPhone: 324 − поля 32 − шапка 36
        let low = In(size: .large, height: 256, today: 1, later: 3, habits: 3)
        let next = SmLayout.make(low)
        check(next.habitRows == 2 && next.later == 2, "следующие дни: видно две задачи, а не одна")
        check(next.row >= 38 && 256 - next.used(low) < 1, "следующие дни: внизу не пусто")
        let pair = SmLayout.make(In(size: .small, height: 116, today: 2))
        check(pair.row >= 56, "маленький с двумя задачами: названия в две строки")
        let trimmed = SmLayout.make(In(size: .large, height: big, overdue: 2, today: 2, hidden: 5))
        equal([trimmed.overdue, trimmed.today, trimmed.more], [2, 2, 5], "урезанный список: «Ещё 5»")
        // места нет совсем (система прикидывает вид на нулевом размере) — без деления на ноль
        for size in [SmSize.small, .medium, .large] {
            let x = SmLayout.make(In(size: size, height: 0, today: 1, later: 3, habits: 2, chips: 3))
            check(x.today == 1 && x.later == 0, "\(size): нулевая высота")
        }

        for size in [SmSize.small, .medium, .large] {
            for device in [(170.0, 382.0), (148.0, 324.0)] {
                for scale in [1.0, 1.12, 1.3] {
                    let full = (size == .large ? device.1 : device.0) - 32 - SmLayout.header(size, scale)
                    for (over, today) in [(0, 0), (1, 0), (0, 1), (1, 1), (3, 5), (10, 0), (10, 3), (0, 20), (18, 12), (80, 80)] {
                        for (habits, later, chips) in [(0, 0, 0), (5, 0, 0), (2, 4, 4), (12, 9, 8), (0, 0, 8), (0, 1, 1)] {
                            for bar in [false, true] where !(bar && size == .small) {
                                for hidden in [0, 7] {
                                    let q = In(size: size, height: full, overdue: over, today: today, later: later, hidden: hidden,
                                               habits: habits, chips: chips, bar: bar, scale: scale)
                                    let x = SmLayout.make(q)
                                    let name = "\(size) \(device) ×\(scale) \(over)+\(today) привычки \(habits) дальше \(later) частые \(chips) отмена \(bar) скрыто \(hidden)"
                                    check(x.used(q) <= full + 0.01, "\(name): занято \(x.used(q)) из \(full)")
                                    equal(x.overdue + x.today + x.more, over + today + hidden, "\(name): все задачи учтены")
                                    check(over + today == 0 || x.overdue + x.today > 0, "\(name): видна хотя бы одна задача")
                                    check(today == 0 || x.today >= 1, "\(name): задачи на сегодня видны")
                                    if size == .large, today > 1, scale == 1 { check(x.today >= 2, "\(name): две строки на сегодня") }
                                    // «Ещё N» — только если больше не помещается
                                    if hidden == 0, x.more > 0 {
                                        let m = SmLayout.Metrics(size, scale)
                                        check(full - x.used(q) < m.rowMin, "\(name): пусто \(full - x.used(q)), хотя есть «Ещё \(x.more)»")
                                    }
                                }
                            }
                        }
                    }
                }
            }
        }
        equal(SmPanelGrid.make(height: 150, count: 8, low: 36, gap: 6), SmPanelGrid(cols: 2, rows: 3), "панель среднего виджета")
        equal(SmPanelGrid.make(height: 222, count: 4, low: 36, gap: 6), SmPanelGrid(cols: 1, rows: 4), "панель большого виджета")
        equal(SmPanelGrid.make(height: 10, count: 3, low: 36, gap: 6).rows, 1, "места почти нет")
    }

    static func habits() {
        for size in [SmSize.small, .medium, .large] {
            for height in [92.0, 114, 268, 326] where (height > 200) == (size == .large) {
                for count in 1...24 {
                    for scale in [1.0, 1.3] {
                        let g = SmHabitGrid.make(size: size, height: height, count: count, scale: scale)
                        let used = Double(g.rows) * g.row + (g.more > 0 ? SmHabitGrid.moreHeight(scale) : 0)
                        check(abs(used - height) < 0.01, "привычки \(size) \(height) \(count): занято \(used)")
                        check(g.rows * g.cols + g.more >= count && g.row > 20, "привычки \(size) \(height) \(count): все учтены")
                    }
                }
            }
        }
        equal(SmHabitGrid.make(size: .large, height: 326, count: 14).more, 0, "14 привычек на большом виджете")
    }
}
