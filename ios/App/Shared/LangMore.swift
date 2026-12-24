import Foundation

/// Шестнадцать языков, у которых нативные подписи переводятся по английской строке (таблица — LangMoreTable.swift, её собирает
/// scripts/native-lang.mjs из android/app/src/main/assets/lang). Поиск: строка целиком → та же строка с «#» вместо чисел →
/// шаблоны «Moved: {x}» → английская как есть. Правила — те же, что в LangMore.java. Файл общий: приложение, виджеты, «Поделиться».
struct LangMore {
    /// код → локаль дат (цифры европейские, календарь григорианский — как в приложении)
    static let locales: [String: String] = [
        "zh": "zh_Hans_CN", "ja": "ja_JP", "ko": "ko_KR", "de": "de_DE", "fr": "fr_FR", "pt": "pt_BR", "it": "it_IT", "tr": "tr_TR",
        "ar": "ar@calendar=gregorian;numbers=latn", "hi": "hi_IN@numbers=latn", "id": "id_ID", "vi": "vi_VN",
        "th": "th_TH@calendar=gregorian;numbers=latn", "pl": "pl_PL", "uk": "uk_UA", "nl": "nl_NL",
    ]

    static func has(_ code: String?) -> Bool { code.map { locales[$0] != nil } ?? false }

    /// Язык системы («pt-PT», «zh-Hant-TW») → код или nil
    static func of(tag: String) -> String? {
        let l = String(tag.split(whereSeparator: { $0 == "-" || $0 == "_" }).first ?? "").lowercased()
        return has(l) ? l : nil
    }

    /// Язык интерфейса по языкам системы — то же правило, что langFromSystem в src/i18n
    static func system(_ tags: [String] = Locale.preferredLanguages) -> String {
        let ruLike: Set<String> = ["ru", "be", "uz", "ky", "tg", "hy", "az", "ka", "tk", "mn"]
        var sawEn = false
        for tag in tags {
            let c = String(tag.split(whereSeparator: { $0 == "-" || $0 == "_" }).first ?? "").lowercased()
            if c == "kk" { return "kk" }
            if ruLike.contains(c) { return "ru" }
            if c == "es" && !sawEn { return "es" }
            // украинский — на любом месте: раньше вместо него был русский
            if has(c), !sawEn || c == "uk" { return c }
            if c == "en" { sawEn = true }
        }
        return tags.isEmpty ? "ru" : "en"
    }

    /// Десятичный знак и знак разрядов — как в приложении: «57,966», «57.966», «57 966»
    static func point(_ code: String) -> String { ["zh", "ja", "ko", "hi", "th", "ar"].contains(code) ? "." : "," }
    static func group(_ code: String) -> String { point(code) == "." ? "," : ["fr", "pl", "uk"].contains(code) ? "\u{00A0}" : "." }

    /// Дата по правилам языка: шаблон — набор полей («dMMM», «EEEE»)
    static func date(_ code: String, _ date: Date, _ template: String, _ zone: TimeZone = .current) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: locales[code] ?? "en_US")
        f.timeZone = zone
        f.setLocalizedDateFormatFromTemplate(template)
        return f.string(from: date)
    }

    private struct Template {
        let re: NSRegularExpression
        let names: [String]
        let out: String
        let weight: Int
    }

    private let exact: [String: String]
    private let templates: [Template]
    private static let slot = try! NSRegularExpression(pattern: "\\{[a-z]\\}")
    private static let number = try! NSRegularExpression(pattern: "[0-9]+")

    init(_ table: [String: String]) {
        exact = table
        templates = table.compactMap { en, out -> Template? in
            let s = en as NSString
            let slots = Self.slot.matches(in: en, range: NSRange(location: 0, length: s.length))
            if slots.isEmpty { return nil }
            var pattern = "^", names: [String] = [], at = 0
            for m in slots {
                pattern += NSRegularExpression.escapedPattern(for: s.substring(with: NSRange(location: at, length: m.range.location - at))) + "(.*)"
                names.append(s.substring(with: m.range))
                at = m.range.location + m.range.length
            }
            pattern += NSRegularExpression.escapedPattern(for: s.substring(from: at)) + "$"
            guard let re = try? NSRegularExpression(pattern: pattern, options: [.dotMatchesLineSeparators]) else { return nil }
            // «Added: {x}» раньше «{x} left»: в x — слова человека, и начало строки надёжнее
            return Template(re: re, names: names, out: out, weight: s.length + (en.hasPrefix("{") ? 0 : 1000))
        }.sorted { $0.weight > $1.weight }
    }

    func tr(_ en: String) -> String {
        if let s = exact[en] { return s }
        let s = en as NSString
        let full = NSRange(location: 0, length: s.length)
        let nums = Self.number.matches(in: en, range: full).map { s.substring(with: $0.range) }
        if !nums.isEmpty, let t = exact[Self.number.stringByReplacingMatches(in: en, range: full, withTemplate: "#")] {
            var k = 0
            return t.map { c -> String in
                guard c == "#", k < nums.count else { return String(c) }
                k += 1
                return nums[k - 1]
            }.joined()
        }
        for t in templates {
            guard let m = t.re.firstMatch(in: en, range: full) else { continue }
            var values: [String: String] = [:]
            for (i, name) in t.names.enumerated() { values[name] = s.substring(with: m.range(at: i + 1)) }
            // подставлять по местам в переводе, а не заменой: в словах человека могут быть свои «{t}»
            let o = t.out as NSString
            var res = "", at = 0
            for x in Self.slot.matches(in: t.out, range: NSRange(location: 0, length: o.length)) {
                res += o.substring(with: NSRange(location: at, length: x.range.location - at)) + (values[o.substring(with: x.range)] ?? "")
                at = x.range.location + x.range.length
            }
            return res + o.substring(from: at)
        }
        return en
    }

    private static let lock = NSLock()
    private static var loaded: [String: LangMore] = [:]

    /// Перевод английской подписи; нет такого языка или строки — английская
    static func tr(_ code: String, _ en: String) -> String {
        lock.lock()
        defer { lock.unlock() }
        if let t = loaded[code] { return t.tr(en) }
        guard let raw = langMoreTable[code],
              let d = (try? JSONSerialization.jsonObject(with: Data(raw.utf8))) as? [String: String] else { return en }
        let t = LangMore(d)
        loaded[code] = t
        return t.tr(en)
    }
}
