package app.twomind.mindmap;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Шестнадцать языков, у которых нативные подписи переводятся по английской строке (таблицы — assets/lang/<код>.json, их же
 * берёт iPhone: scripts/native-lang.mjs). Поиск: строка целиком → та же строка с «#» вместо чисел → шаблоны «Moved: {x}» →
 * английская как есть. Список языков и правила — как MORE в src/i18n/more.ts. Класс без Android: проверяется обычными тестами.
 */
final class LangMore {
    /** код → тег для дат и чисел (цифры — европейские, как в приложении) */
    static final Map<String, String> TAGS;
    static {
        Map<String, String> m = new LinkedHashMap<>();
        m.put("zh", "zh-CN");
        m.put("ja", "ja-JP");
        m.put("ko", "ko-KR");
        m.put("de", "de-DE");
        m.put("fr", "fr-FR");
        m.put("pt", "pt-BR");
        m.put("it", "it-IT");
        m.put("tr", "tr-TR");
        m.put("ar", "ar");
        m.put("hi", "hi-IN");
        m.put("id", "id-ID");
        m.put("vi", "vi-VN");
        m.put("th", "th-TH");
        m.put("pl", "pl-PL");
        m.put("uk", "uk-UA");
        m.put("nl", "nl-NL");
        TAGS = Collections.unmodifiableMap(m);
    }

    static boolean has(String code) {
        return code != null && TAGS.containsKey(code);
    }

    /** Язык системы («pt-PT», «zh-Hant-TW», «in») → код или null */
    static String ofTag(String tag) {
        String l = tag.split("[-_]", 2)[0].toLowerCase(java.util.Locale.ROOT);
        if ("in".equals(l)) l = "id";
        return has(l) ? l : null;
    }

    /** Десятичный знак: точка — где разряды отделяют запятой */
    static char point(String code) {
        return "zh ja ko hi th ar".contains(code) ? '.' : ',';
    }

    /** Знак между разрядами: «57,966», «57.966», «57 966» — как в приложении */
    static char group(String code) {
        return point(code) == '.' ? ',' : "fr pl uk".contains(code) ? '\u00a0' : '.';
    }

    private static final Pattern NUM = Pattern.compile("\\d+");
    private static final Pattern SLOT = Pattern.compile("\\{[a-z]\\}");

    private static final class Template {
        final Pattern re;
        final List<String> names = new ArrayList<>();
        final String out;
        final int weight;

        Template(String en, String out) {
            this.out = out;
            StringBuilder sb = new StringBuilder();
            Matcher m = SLOT.matcher(en);
            int at = 0;
            while (m.find()) {
                if (m.start() > at) sb.append(Pattern.quote(en.substring(at, m.start())));
                sb.append("(.*)");
                names.add(m.group());
                at = m.end();
            }
            if (at < en.length()) sb.append(Pattern.quote(en.substring(at)));
            re = Pattern.compile(sb.toString(), Pattern.DOTALL);
            // «Added: {x}» раньше «{x} left»: в x — слова человека, и начало строки надёжнее
            weight = en.length() + (en.startsWith("{") ? 0 : 1000);
        }

        String apply(String s) {
            Matcher m = re.matcher(s);
            if (!m.matches()) return null;
            Map<String, String> v = new HashMap<>();
            for (int i = 0; i < names.size(); i++) v.put(names.get(i), m.group(i + 1));
            Matcher o = SLOT.matcher(out);
            StringBuilder sb = new StringBuilder();
            int at = 0;
            while (o.find()) {
                sb.append(out, at, o.start());
                String x = v.get(o.group());
                sb.append(x == null ? "" : x);
                at = o.end();
            }
            return sb.append(out.substring(at)).toString();
        }
    }

    private final Map<String, String> exact;
    private final List<Template> templates = new ArrayList<>();

    LangMore(Map<String, String> table) {
        exact = table;
        for (Map.Entry<String, String> e : table.entrySet()) {
            if (SLOT.matcher(e.getKey()).find()) templates.add(new Template(e.getKey(), e.getValue()));
        }
        Collections.sort(templates, (a, b) -> b.weight - a.weight);
    }

    String tr(String en) {
        String s = exact.get(en);
        if (s != null) return s;
        Matcher m = NUM.matcher(en);
        if (m.find()) {
            List<String> nums = new ArrayList<>();
            do nums.add(m.group()); while (m.find());
            String t = exact.get(NUM.matcher(en).replaceAll("#"));
            if (t != null) {
                StringBuilder sb = new StringBuilder();
                int k = 0;
                for (int i = 0; i < t.length(); i++) {
                    char c = t.charAt(i);
                    if (c == '#' && k < nums.size()) sb.append(nums.get(k++));
                    else sb.append(c);
                }
                return sb.toString();
            }
        }
        for (Template t : templates) {
            String r = t.apply(en);
            if (r != null) return r;
        }
        return en;
    }
}
