import Foundation

// Язык подписей новых виджетов («Финансы», «Фокус»): русский, английский, казахский, испанский или один из LangMore — как
// в приложении (поле lang в данных виджетов); до первого запуска приложения — по языкам системы, как src/i18n.

enum WidgetLang: Equatable {
    case ru, en, kk, es
    /// немецкий, японский, арабский… — перевод по английской строке (LangMore)
    case more(String)

    /// Язык системы — то же правило, что в приложении (LangMore.system)
    static let system: WidgetLang = of(LangMore.system())

    static func of(_ code: String?) -> WidgetLang {
        switch code {
        case "ru": return .ru
        case "en": return .en
        case "kk": return .kk
        case "es": return .es
        case let c? where LangMore.has(c): return .more(c)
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
    case .more(let c): return LangMore.tr(c, en)
    }
}

/// Язык из общих данных виджетов (тот же JSON, что у остальных виджетов)
func widgetLang() -> WidgetLang {
    guard let raw = Store.defaults?.string(forKey: dataKey),
          let obj = (try? JSONSerialization.jsonObject(with: Data(raw.utf8))) as? [String: Any] else { return .system }
    return WidgetLang.of(obj["lang"] as? String)
}
