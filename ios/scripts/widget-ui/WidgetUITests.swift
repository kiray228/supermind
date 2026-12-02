import XCTest

/// Виджеты SuperMind на экране «Домой» симулятора — как у человека: виджет добавляется через галерею,
/// кнопки нажимаются касанием, потом открывается приложение и проверяется, что всё записалось ровно один раз.
/// Данные заранее создаёт само приложение (ios/scripts/widget-ui/seed.ts), запуск — ios/scripts/widget-ui/run.sh.
/// Окружение (TEST_RUNNER_… в xcodebuild): WUI_OUT — папка результатов на Mac, WUI_GROUP — папка App Group,
/// WUI_DATA — папка данных приложения (там Documents/widget-report.json).
final class WidgetUITests: XCTestCase {
    let sb = XCUIApplication(bundleIdentifier: "com.apple.springboard")
    let app = XCUIApplication(bundleIdentifier: "app.twomind.mindmap")
    let env = ProcessInfo.processInfo.environment
    lazy var out = URL(fileURLWithPath: env["WUI_OUT"] ?? NSTemporaryDirectory())
    let t0 = Date()
    var n = 0
    var checks: [[String: Any]] = []
    var facts: [String: Any] = [:]

    // задачи и привычки из seed.ts
    let milk = "Купить молоко"
    let todayTitles = ["Купить молоко", "Разобрать почту", "Позвонить маме", "Тренировка"]
    /// задача, которую отмечаем в виджете (первая видимая из сегодняшних)
    var doneTitle = "Купить молоко"
    let overdue = ["Оплатить интернет", "Отправить отчёт", "Записаться к врачу", "Вернуть книгу"]
    let weekly = "Полить цветы"
    let habit = "Зарядка"

    // MARK: - Файлы

    func log(_ s: String) {
        let line = String(format: "[%6.1f] ", Date().timeIntervalSince(t0)) + s
        print("WUI " + line)
        append("events.log", line + "\n")
    }

    func append(_ name: String, _ s: String) {
        let url = out.appendingPathComponent(name)
        if let h = try? FileHandle(forWritingTo: url) {
            h.seekToEndOfFile()
            h.write(Data(s.utf8))
            try? h.close()
        } else {
            write(name, Data(s.utf8))
        }
    }

    func write(_ name: String, _ data: Data) {
        let url = out.appendingPathComponent(name)
        try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? data.write(to: url)
    }

    @discardableResult
    func shot(_ name: String) -> String {
        n += 1
        let file = String(format: "%02d-%@.png", n, name)
        let s = XCUIScreen.main.screenshot()
        write("shots/" + file, s.pngRepresentation)
        let a = XCTAttachment(screenshot: s)
        a.name = file
        a.lifetime = .keepAlways
        add(a)
        log("снимок " + file)
        return file
    }

    func tree(_ name: String, _ root: XCUIElement? = nil) {
        let r = root ?? sb
        write("tree/" + String(format: "%02d-%@.txt", n, name), Data(r.debugDescription.utf8))
        let flat = nodes(r).map { "\($0.elementType) | \($0.frame) | \($0.identifier) | \($0.label) | \($0.value)" }.joined(separator: "\n")
        write("tree/" + String(format: "%02d-%@.nodes.txt", n, name), Data(flat.utf8))
    }

    func check(_ id: String, _ ok: Bool, _ detail: String, _ shots: [String] = []) {
        checks.append(["id": id, "ok": ok, "detail": detail, "shots": shots])
        log((ok ? "PASS " : "FAIL ") + id + " — " + detail)
        save()
    }

    func save() {
        let obj: [String: Any] = ["checks": checks, "facts": facts]
        if let d = try? JSONSerialization.data(withJSONObject: obj, options: [.prettyPrinted, .sortedKeys]) { write("results.json", d) }
    }

    // MARK: - Поиск и касания

    /// Элемент из снимка дерева: снимок берётся один раз за поиск, поэтому элемент не может «исчезнуть»
    /// между поиском и чтением рамки (у живых XCUIElement это роняло тест)
    final class Node: NSObject {
        @objc let label: String
        @objc let identifier: String
        @objc let value: String
        @objc let elementType: UInt
        let frame: CGRect
        init(_ s: XCUIElementSnapshot, frame f: CGRect? = nil) {
            label = s.label
            identifier = s.identifier
            value = (s.value as? String) ?? ""
            elementType = s.elementType.rawValue
            frame = f ?? s.frame
        }
    }

    func nodes(_ root: XCUIElement) -> [Node] {
        guard let snap = try? root.snapshot() else { return [] }
        var out: [Node] = []
        func walk(_ s: XCUIElementSnapshot) {
            out.append(Node(s))
            s.children.forEach(walk)
        }
        walk(snap)
        return out
    }

    /// Поиск через запрос XCTest (снимок всего дерева урезан и не видит, например, строки галереи),
    /// а рамка и подпись — из снимка каждого найденного: исчезнувший элемент пропускается, а не роняет тест
    func q(_ root: XCUIElement, _ format: String, _ args: Any...) -> [Node] {
        qp(root, NSPredicate(format: format, argumentArray: args))
    }

    func qp(_ root: XCUIElement, _ p: NSPredicate) -> [Node] {
        root.descendants(matching: .any).matching(p).allElementsBoundByIndex.compactMap { node($0) }
    }

    /// Снимок элемента — есть ли он сейчас; рамка — от самого элемента: у содержимого виджета рамка в снимке
    /// считается от виджета, а нужна экранная. Если элемент исчез именно между двумя вызовами — ошибка ожидаемая
    func node(_ e: XCUIElement) -> Node? {
        guard let s = try? e.snapshot() else { return nil }
        var f = CGRect.zero
        let opts = XCTExpectedFailure.Options()
        opts.isStrict = false
        XCTExpectFailure("элемент мог исчезнуть", options: opts) { f = e.frame }
        return f.isEmpty ? nil : Node(s, frame: f)
    }

    lazy var screen: CGRect = sb.frame

    func visible(_ n: Node) -> Bool {
        let f = n.frame
        let s = screen
        return !f.isEmpty && f.midX > s.minX && f.midX < s.maxX && f.midY > s.minY && f.midY < s.maxY
    }

    func firstVisible(_ list: [Node], last: Bool = false) -> Node? {
        let all = list.filter { visible($0) }
        if last { return all.max { $0.frame.minY < $1.frame.minY } }
        return all.first
    }

    /// Кнопка по подписи; у кнопок виджетов подпись бывает повторена: «Новая трата, Новая трата»
    func button(_ label: String) -> Node? {
        let b = XCUIElement.ElementType.button.rawValue
        return firstVisible(q(sb, "elementType == %d AND (label == %@ OR label BEGINSWITH %@)", b, label, label + ","))
            ?? firstVisible(q(sb, "label == %@", label))
    }

    func has(_ format: String, _ args: Any...) -> Bool {
        qp(sb, NSPredicate(format: format, argumentArray: args)).contains { visible($0) }
    }

    func labels(_ format: String, _ args: Any...) -> [String] {
        qp(sb, NSPredicate(format: format, argumentArray: args)).filter { visible($0) }.map(\.label)
    }

    /// Касание середины элемента экрана «Домой» (координаты снимка — точки экрана)
    func tap(_ n: Node) {
        log("касание «\(n.label)» \(n.frame)")
        sb.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: n.frame.midX, dy: n.frame.midY)).tap()
    }

    func pause(_ s: Double) { Thread.sleep(forTimeInterval: s) }

    func waitFor(_ timeout: Double, _ cond: () -> Bool) -> Bool {
        let end = Date().addingTimeInterval(timeout)
        repeat {
            if cond() { return true }
            pause(0.8)
        } while Date() < end
        return cond()
    }

    // MARK: - App Group и отчёт приложения

    func group() -> [String: Any]? {
        guard let g = env["WUI_GROUP"], !g.isEmpty else { return nil }
        return NSDictionary(contentsOfFile: g + "/Library/Preferences/group.app.twomind.mindmap.plist") as? [String: Any]
    }

    /// Очередь нажатий: queue.json пишет run.sh (defaults внутри симулятора, раз в полсекунды); иначе — файл plist
    func queue() -> [[String: Any]] {
        let fresh = (try? String(contentsOf: out.appendingPathComponent("queue.json"), encoding: .utf8))
        guard let raw = fresh ?? group()?["widget-pending"] as? String,
              let list = (try? JSONSerialization.jsonObject(with: Data(raw.utf8))) as? [[String: Any]] else { return [] }
        return list
    }

    func queueTypes() -> [String] { queue().map { $0["type"] as? String ?? "?" } }

    func report() -> [String: Any]? {
        guard let d = env["WUI_DATA"], !d.isEmpty,
              let data = FileManager.default.contents(atPath: d + "/Documents/widget-report.json") else { return nil }
        return (try? JSONSerialization.jsonObject(with: data)) as? [String: Any]
    }

    // MARK: - Экран «Домой» и галерея виджетов

    func home() {
        XCUIDevice.shared.press(.home)
        pause(1.2)
        XCUIDevice.shared.press(.home)
        pause(1.5)
    }

    /// Кнопка режима правки: iOS 18+ «Edit» (меню «Add Widget» / «Customize»), iOS 17 — «+» с подписью «Add Widget»
    func editButton() -> Node? {
        firstVisible(q(sb, "elementType == %d AND (label == 'Edit' OR label == 'Add Widget' OR identifier == 'edit-button')", XCUIElement.ElementType.button.rawValue))
    }

    func enterEditMode() -> Bool {
        if editButton() != nil { return true }
        for y in [0.66, 0.74, 0.58, 0.8, 0.5] {
            log("долгое нажатие на экран «Домой» y=\(y)")
            sb.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: y)).press(forDuration: 2.2)
            pause(1.5)
            // попали на значок — в меню есть «Edit Home Screen»
            if let e = firstVisible(q(sb, "label == 'Edit Home Screen' OR label == 'Edit Home Screen…'")) {
                tap(e)
                pause(1.5)
            }
            if editButton() != nil { return true }
            tree("edit-mode-try")
            XCUIDevice.shared.press(.home)
            pause(1)
        }
        return false
    }

    func openGallery() -> Bool {
        guard enterEditMode(), let b = editButton() else {
            tree("no-edit-mode")
            shot("no-edit-mode")
            return false
        }
        let label = b.label
        tap(b)
        pause(1.5)
        if label != "Add Widget" {
            guard let add = firstVisible(q(sb, "label == 'Add Widget'")) else {
                tree("no-add-widget-item")
                shot("no-add-widget-item")
                return false
            }
            tap(add)
            pause(2)
        }
        let ok = waitFor(10) { self.firstVisible(self.q(self.sb, "elementType == %d", XCUIElement.ElementType.searchField.rawValue)) != nil }
        if !ok {
            tree("no-gallery")
            shot("no-gallery")
        }
        return ok
    }

    func swipeGallery() {
        let a = sb.coordinate(withNormalizedOffset: CGVector(dx: 0.88, dy: 0.42))
        let b = sb.coordinate(withNormalizedOffset: CGVector(dx: 0.12, dy: 0.42))
        a.press(forDuration: 0.05, thenDragTo: b)
        pause(1.2)
    }

    /// Название вида виджета на странице галереи (по-английски: язык симулятора)
    func galleryTitle() -> String {
        for name in ["Today", "Habits", "Finance", "Focus"] where has("elementType == %d AND label == %@", XCUIElement.ElementType.staticText.rawValue, name) {
            return name
        }
        return "?"
    }

    /// family: 0 — маленький, 1 — средний, 2 — большой
    func addWidget(_ kind: String, family: Int) -> Bool {
        home()
        guard openGallery() else { return false }
        // видимое поле поиска галереи (есть ещё скрытое поле «App Library»)
        guard let field = firstVisible(q(sb, "elementType == %d", XCUIElement.ElementType.searchField.rawValue)) else {
            shot("gallery-no-search")
            return false
        }
        tap(field)
        pause(1.2)
        // текст — в поле с фокусом (XCUIApplication.typeText)
        sb.typeText("SuperMind")
        pause(2.5)
        tree("gallery-search")
        // подсказка клавиатуры «Speed up your typing…» закрывает список
        if let cont = button("Continue") {
            tap(cont)
            pause(1.5)
        }
        // строка результата поиска (Cell), а не уже добавленный виджет «SuperMind» за листом галереи
        let hits = q(sb, "label == 'SuperMind'").filter { visible($0) }
        log("«SuperMind» в дереве: " + hits.map { "\($0.elementType) \($0.frame)" }.joined(separator: "; "))
        let icon = XCUIElement.ElementType.icon.rawValue
        let search = XCUIElement.ElementType.searchField.rawValue
        guard let row = hits.first(where: { $0.elementType == XCUIElement.ElementType.cell.rawValue })
            ?? hits.first(where: { $0.elementType != icon && $0.elementType != search && $0.frame.width > 300 && $0.frame.height < 120 && $0.frame.minY > 150 }) else {
            shot("gallery-no-app")
            return false
        }
        tap(row)
        pause(2.5)
        tree("gallery-app")
        // предпросмотр на странице — кнопка «SuperMind, Finance» со значением «Widget, Medium»
        let size = ["Small", "Medium", "Large"][family]
        var pages: [String] = []
        var found = false
        for _ in 0..<16 {
            let cur = firstVisible(q(sb, "elementType == %d AND label BEGINSWITH 'SuperMind, '", XCUIElement.ElementType.button.rawValue))
            let page = cur.map { "\($0.label) [\($0.value)]" } ?? galleryTitle()
            pages.append(page)
            if let cur, cur.label == "SuperMind, " + kind, cur.value.contains(size) {
                found = true
                break
            }
            swipeGallery()
        }
        log("страницы галереи: " + pages.joined(separator: " | "))
        tree("gallery-\(kind)-\(family)")
        shot("gallery-\(kind)-\(family)")
        guard found else { return false }
        // «Add Widget» внизу (в подписи перед словами — значок)
        guard let add = firstVisible(q(sb, "elementType == %d AND label ENDSWITH 'Add Widget'", XCUIElement.ElementType.button.rawValue), last: true),
              add.frame.minY > screen.height / 2 else {
            return false
        }
        tap(add)
        pause(3)
        if let done = button("Done") {
            tap(done)
            pause(2)
        }
        return true
    }

    // MARK: - Сам тест

    func testWidgetsOnHomeScreen() throws {
        try? FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
        log("старт; приложение: \(app.state.rawValue); App Group: \(env["WUI_GROUP"] ?? "-")")
        let seeded = report()
        if let seeded {
            facts["seed"] = "задач: \((seeded["tasks"] as? [Any])?.count ?? 0), день: \(seeded["today"] as? String ?? "")"
        } else {
            facts["seed"] = "нет отчёта"
        }
        let wj = group()?["widget-json"] as? String ?? ""
        facts["widgetJsonBytes"] = wj.utf8.count
        log("данные виджетов: \(wj.utf8.count) байт; очередь: \(queueTypes())")

        home()
        shot("home-start")
        tree("home-start")

        // MARK: виджеты на экран «Домой»: «Финансы» средний, затем «Сегодня» большой (новый встаёт наверх)
        let finAdded = addWidget("Finance", family: 1)
        check("add-finance-medium", finAdded, finAdded ? "виджет «Финансы» (средний) добавлен через галерею" : "не удалось добавить через галерею")
        let todayAdded = addWidget("Today", family: 2)
        check("add-today-large", todayAdded, todayAdded ? "виджет «Сегодня» (большой) добавлен через галерею" : "не удалось добавить через галерею")
        home()
        pause(4)
        tree("home-widgets")

        // a. большой «Сегодня» с задачами
        let completeButtons = labels("elementType == %d AND label BEGINSWITH 'Выполнить: '", XCUIElement.ElementType.button.rawValue)
        let a = shot("a-today-large-filled")
        facts["a.rows"] = completeButtons
        facts["a.more"] = labels("label BEGINSWITH 'Ещё '")
        check("a-today-filled", completeButtons.count >= 6,
              "строк задач с кнопкой «Выполнить»: \(completeButtons.count); «Ещё»: \(facts["a.more"] ?? "")", [a])
        guard !completeButtons.isEmpty else {
            tree("no-widget-rows")
            finish()
            return
        }

        // b. отметить задачу → уходит; «Отменить»
        let completeQuery = { (t: String) in self.q(self.sb, "elementType == %d AND label == %@", XCUIElement.ElementType.button.rawValue, "Выполнить: " + t) }
        if let t = todayTitles.first(where: { firstVisible(completeQuery($0)) != nil }), let c = firstVisible(completeQuery(t)) {
            doneTitle = t
            tap(c)
            let gone = waitFor(15) { self.firstVisible(completeQuery(t)) == nil }
            let s1 = shot("b-completed")
            tree("b-after-complete")
            _ = waitFor(25) { self.queueTypes().contains("complete") }
            let undo = button("Отменить")
            let q1 = queueTypes()
            facts["b.queue"] = q1
            if let undo {
                tap(undo)
                let back = waitFor(15) { self.firstVisible(completeQuery(t)) != nil }
                let s2 = shot("b-undone")
                check("b-complete-undo", gone && back, "«\(t)» ушла: \(gone), вернулась после «Отменить»: \(back); очередь: \(q1)", [s1, s2])
                if let again = firstVisible(completeQuery(t)) {
                    tap(again)
                    _ = waitFor(15) { self.firstVisible(completeQuery(t)) == nil }
                }
            } else {
                check("b-complete-leaves", gone && q1.contains("complete"), "«\(t)» ушла из виджета: \(gone); очередь: \(q1)", [s1])
                check("b-complete-undo-bar", false, "после отметки «\(t)» полоски «Отменить» нет (SmOps.complete не включает режим .done) — вернуть задачу из виджета нельзя", [s1])
            }
        } else {
            check("b-complete-leaves", false, "не найдена кнопка «Выполнить» ни у одной сегодняшней задачи")
        }

        // c. «На сегодня» → просроченные перенесены; «Отменить» → вернулись; снова «На сегодня»
        if let move = button("На сегодня") {
            let before = labels("label BEGINSWITH 'Просрочено'")
            tap(move)
            let moved = waitFor(15) { !self.has("label BEGINSWITH 'Просрочено'") }
            let bar = labels("label BEGINSWITH 'Перенесено'")
            let s1 = shot("c-moved")
            tree("c-after-move")
            _ = waitFor(8) { self.queueTypes().contains("move_overdue") }
            let q1 = queueTypes()
            var undone = false
            var s2 = ""
            if let undo = button("Отменить") {
                tap(undo)
                undone = waitFor(15) { self.has("label BEGINSWITH 'Просрочено'") }
                s2 = shot("c-move-undone")
            }
            _ = waitFor(8) { !self.queueTypes().contains("move_overdue") }
            let q2 = queueTypes()
            check("c-move-and-undo", moved && undone && !q2.contains("move_overdue"),
                  "было: \(before); перенесено: \(moved), полоска: \(bar); очередь: \(q1); после «Отменить» вернулись: \(undone), очередь: \(q2)", [s1, s2])
            if let again = button("На сегодня") {
                tap(again)
                let ok = waitFor(15) { !self.has("label BEGINSWITH 'Просрочено'") }
                let s3 = shot("c-moved-final")
                _ = waitFor(8) { self.queueTypes().contains("move_overdue") }
                check("c-move-final", ok && queueTypes().filter { $0 == "move_overdue" }.count == 1, "снова «На сегодня»: \(ok); очередь: \(queueTypes())", [s3])
            } else {
                check("c-move-final", false, "кнопки «На сегодня» нет после отмены")
            }
        } else {
            tree("c-no-move-button")
            check("c-move-and-undo", false, "кнопка «На сегодня» не найдена (просроченные: \(labels("label BEGINSWITH 'Просрочено'")))")
        }

        // d. «Финансы»: «+ Трата» → клавиатура → категория, 4500 → «Записать»
        if let plus = button("Новая трата") {
            tap(plus)
            let open = waitFor(15) { self.button("Записать") != nil || self.has("label == 'Введите сумму' OR label == 'Выберите категорию'") }
            let s1 = shot("d-keypad")
            tree("d-keypad")
            // категория траты из seed.ts (самая частая — первая)
            var catName = ""
            if let r = report(), let tx = (r["tx"] as? [[String: Any]])?.first, let cats = r["cats"] as? [[String: Any]] {
                catName = cats.first { $0["id"] as? String == tx["categoryId"] as? String }?["name"] as? String ?? ""
            }
            if !catName.isEmpty, let cat = button(catName) { tap(cat) } else { log("категория «\(catName)» не найдена") }
            pause(1.5)
            for k in ["4", "5", "0", "0"] {
                if let key = firstVisible(q(sb, "elementType == %d AND label == %@", XCUIElement.ElementType.button.rawValue, k)) {
                    tap(key)
                    pause(1.5)
                } else {
                    log("клавиша \(k) не найдена")
                }
            }
            let s2 = shot("d-amount")
            tree("d-amount")
            var saved = false
            var s3 = ""
            if let save = button("Записать") {
                tap(save)
                saved = waitFor(15) { self.has("label BEGINSWITH 'Записано'") }
                s3 = shot("d-saved")
            }
            _ = waitFor(8) { self.queueTypes().contains("add_tx") }
            let qtx = queue().first { $0["type"] as? String == "add_tx" }
            facts["d.tx"] = qtx.map { "\($0["amount"] ?? "")" } ?? "нет"
            check("d-finance-keypad", open && saved && (qtx?["amount"] as? NSNumber)?.doubleValue == 4500,
                  "клавиатура: \(open), категория «\(catName)», «Записано»: \(saved), в очереди сумма: \(facts["d.tx"] ?? "")", [s1, s2, s3])
        } else {
            tree("d-no-plus")
            check("d-finance-keypad", false, "кнопка «Новая трата» в виджете «Финансы» не найдена")
        }

        // e. привычка
        if let h = button(habit) {
            tap(h)
            let ok = waitFor(15) { self.queue().contains { $0["type"] as? String == "habit" } }
            let s = shot("e-habit")
            check("e-habit", ok, "в очереди: \(queueTypes())", [s])
        } else {
            tree("e-no-habit")
            check("e-habit", false, "кнопка привычки «\(habit)» не найдена")
        }

        // g. приложение не запущено — очередь применится при холодном запуске
        let queueBefore = queueTypes()
        facts["queueBeforeOpen"] = queueBefore
        app.terminate()
        pause(1)
        let state = app.state
        check("g-cold-start", state == .notRunning, "состояние приложения перед открытием: \(state.rawValue) (1 — не запущено); очередь: \(queueBefore)")
        let pre = shot("f-before-open")

        // f. открыть приложение касанием виджета (шапка «N задач» → supermind://open_view?view=today)
        if let head = firstVisible(q(sb, "label MATCHES %@", "^[0-9]+ задач.*")) {
            tap(head)
        } else {
            log("шапка виджета не найдена — запуск приложения")
            app.activate()
        }
        var fg = app.wait(for: .runningForeground, timeout: 20)
        facts["f.openedByWidgetTap"] = fg
        if !fg {
            log("касание виджета не открыло приложение — запуск значком")
            app.activate()
            fg = app.wait(for: .runningForeground, timeout: 30)
        }
        log("приложение на экране: \(fg)")
        var stage = ""
        var shots: [String] = [pre]
        _ = waitFor(70) {
            if self.sb.alerts.count > 0, let allow = self.firstVisible(self.q(self.sb, "label == 'Allow' OR label == 'Разрешить'")) { self.tap(allow) }
            let s = self.report()?["stage"] as? String ?? ""
            if s != stage, s != "seeded" {
                stage = s
                shots.append(self.shot("f-app-\(s)"))
            }
            return s == "after-20s" || s == "error"
        }
        let appUp = app.state == .runningForeground
        if appUp { tree("f-app", app) }
        // в интерфейсе приложения: перенесённые задачи — по одному разу
        var uiCounts: [String: Int] = [:]
        // в веб-интерфейсе название задачи — кнопка с этим текстом (рядом кнопка «Выполнено: …»)
        let titles = overdue + [weekly] + todayTitles
        let appNodes = appUp ? q(app, "label IN %@", titles) : []
        for t in titles {
            uiCounts[t] = appNodes.filter { $0.label == t }.count
        }
        facts["f.uiCounts"] = uiCounts
        evaluate(report(), uiCounts, shots)

        // виджет после открытия приложения
        home()
        pause(6)
        let after = shot("f-widget-after-open")
        tree("f-widget-after-open")
        let rows = labels("elementType == %d AND label BEGINSWITH 'Выполнить: '", XCUIElement.ElementType.button.rawValue)
        facts["f.widgetRows"] = rows
        let qEnd = queueTypes()
        check("f-widget-after-open", qEnd.isEmpty && !has("label BEGINSWITH 'Просрочено'") && !rows.contains { $0 == "Выполнить: " + doneTitle },
              "очередь: \(qEnd); просроченных нет: \(!has("label BEGINSWITH 'Просрочено'")); строки: \(rows)", [after])
        finish()
    }

    /// Проверки по данным приложения после холодного запуска
    func evaluate(_ r: [String: Any]?, _ ui: [String: Int], _ shots: [String]) {
        guard let r else {
            check("f-report", false, "нет отчёта приложения (Documents/widget-report.json)", shots)
            return
        }
        let today = r["today"] as? String ?? ""
        let tasks = (r["tasks"] as? [[String: Any]] ?? []).filter { $0["deleted"] as? Bool != true }
        let log = r["log"] as? [[String: Any]] ?? []
        let tx = r["tx"] as? [[String: Any]] ?? []
        let habits = r["habits"] as? [[String: Any]] ?? []
        facts["f.stage"] = r["stage"] ?? ""
        facts["f.tasks"] = tasks.map { "\($0["title"] ?? "") \($0["date"] ?? "") done=\($0["done"] ?? "") id=\($0["id"] ?? "")" }

        let m = tasks.filter { $0["title"] as? String == doneTitle }
        let mLog = log.filter { $0["title"] as? String == doneTitle }
        check("f-complete-once", m.count == 1 && m.first?["done"] as? Bool == true && mLog.count == 1,
              "«\(doneTitle)»: задач \(m.count), выполнена: \(m.first?["done"] ?? "-"), записей в журнале выполнения: \(mLog.count); в интерфейсе: \(ui[doneTitle] ?? -1)", shots)

        var bad: [String] = []
        for t in overdue {
            let x = tasks.filter { $0["title"] as? String == t }
            if x.count != 1 || x.first?["date"] as? String != today || x.first?["done"] as? Bool == true {
                bad.append("\(t): \(x.map { "\($0["date"] ?? "-")" })")
            }
            if ui[t] != 1 { bad.append("\(t): в интерфейсе \(ui[t] ?? -1) раз") }
        }
        let w = tasks.filter { $0["title"] as? String == weekly && $0["done"] as? Bool != true }
        let wToday = w.filter { $0["date"] as? String == today }
        let wLate = w.filter { ($0["date"] as? String ?? "") < today }
        if wToday.count != 1 || !wLate.isEmpty { bad.append("\(weekly): \(w.map { "\($0["date"] ?? "-") \($0["id"] ?? "")" })") }
        check("f-moved-once", bad.isEmpty, bad.isEmpty ? "4 обычные просроченные — по одной на сегодня; «\(weekly)»: на сегодня одна (\(w.count) всего, серия дальше)" : bad.joined(separator: "; "), shots)

        let wtx = tx.filter { ($0["id"] as? String ?? "").hasPrefix("w-") }
        check("f-expense-once", wtx.count == 1 && (wtx.first?["amount"] as? NSNumber)?.doubleValue == 4500 && tx.count == 2,
              "трат из виджета: \(wtx.count) (\(wtx.map { "\($0["amount"] ?? "")" })), всего трат: \(tx.count)", shots)

        let h = habits.first { $0["name"] as? String == habit }
        let others = habits.filter { ($0["id"] as? String ?? "").hasPrefix("wui-") && $0["name"] as? String != habit }
        check("f-habit-once", (h?["today"] as? NSNumber)?.intValue == 1 && others.allSatisfy { ($0["today"] as? NSNumber)?.intValue == 0 },
              "«\(habit)» сегодня: \(h?["today"] ?? "-"); остальные: \(others.map { "\($0["name"] ?? "")=\($0["today"] ?? "")" })", shots)
    }

    func finish() {
        save()
        let failed = checks.filter { $0["ok"] as? Bool != true }.map { $0["id"] as? String ?? "" }
        log("итог: \(checks.count - failed.count) из \(checks.count) прошли; не прошли: \(failed)")
        if !failed.isEmpty { XCTFail("Не прошли: " + failed.joined(separator: ", ")) }
    }
}
