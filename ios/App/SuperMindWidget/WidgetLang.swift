import Foundation

// Язык подписей новых виджетов («Финансы», «Фокус»): русский, английский, казахский или испанский — как в приложении
// (поле lang в данных виджетов); до первого запуска приложения — по языкам системы, как src/i18n.

enum WidgetLang {
    case ru, en, kk, es

    /// Язык системы: первый казахский или русский/соседний — он; испанский — если стоит раньше английского; иначе английский
    static let system: WidgetLang = {
        let ruLike: Set<String> = ["ru", "uk", "be", "uz", "ky", "tg", "hy", "az", "ka", "tk", "mn"]
        var sawEn = false
        for l in Locale.preferredLanguages {
            let code = String(l.prefix(2)).lowercased()
            if code == "kk" { return .kk }
            if ruLike.contains(code) { return .ru }
            if code == "es" && !sawEn { return .es }
            if code == "en" { sawEn = true }
        }
        return Locale.preferredLanguages.isEmpty ? .ru : .en
    }()

    static func of(_ code: String?) -> WidgetLang {
        switch code {
        case "ru": return .ru
        case "en": return .en
        case "kk": return .kk
        case "es": return .es
        default: return system
        }
    }
}

/// Подпись на языке приложения: русский, английский, казахский, испанский (нет испанского варианта — английский)
func L(_ l: WidgetLang, _ ru: String, _ en: String, _ kk: String, _ es: String? = nil) -> String {
    switch l {
    case .ru: return ru
    case .en: return en
    case .kk: return kk
    case .es: return es ?? en
    }
}

/// Язык из общих данных виджетов (тот же JSON, что у остальных виджетов)
func widgetLang() -> WidgetLang {
    guard let raw = Store.defaults?.string(forKey: dataKey),
          let obj = (try? JSONSerialization.jsonObject(with: Data(raw.utf8))) as? [String: Any] else { return .system }
    return WidgetLang.of(obj["lang"] as? String)
}
