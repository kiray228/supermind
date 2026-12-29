package app.twomind.mindmap;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collection;
import java.util.Collections;
import java.util.GregorianCalendar;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Виджеты и окно быстрой записи: разбор и вид суммы, порядок задач и сколько строк помещается —
 * чистая логика без Android (проверяется WidgetCoreTest).
 */
final class WidgetCore {
    private WidgetCore() {}

    static final int MAX_TITLE = 300, MAX_NOTE = 200;
    private static final BigDecimal MAX_AMOUNT = BigDecimal.valueOf(1_000_000_000_000L);
    static final char NBSP = (char) 0xA0;

    // ---------- Текст и сумма ----------

    /** Название или комментарий: одна строка без лишних пробелов; пусто — нечего сохранять */
    static String clean(String s, int max) {
        if (s == null) return "";
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            boolean space = Character.isWhitespace(c) || Character.isSpaceChar(c);
            if (!space) sb.append(c);
            else if (sb.length() > 0 && sb.charAt(sb.length() - 1) != ' ') sb.append(' ');
        }
        String out = sb.toString().trim();
        if (out.length() <= max) return out;
        // не разрезать эмодзи пополам
        int end = Character.isHighSurrogate(out.charAt(max - 1)) ? max - 1 : max;
        return out.substring(0, end).trim();
    }

    /**
     * Сумма из поля: пробелы — разряды, запятая и точка — дробная часть («1 200,50», «1200.5»).
     * Если есть и запятая, и точка, дробная часть — после последней. Несколько одинаковых знаков или знак
     * перед тремя цифрами у валюты без копеек — разряды («12,500» ₸ — 12 500). dec — знаков после запятой.
     * null — пусто, не число, не больше нуля после округления или больше 1e12.
     */
    static BigDecimal parseAmount(String s, int dec) {
        if (s == null) return null;
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < s.length(); i++) {
            char c = s.charAt(i);
            if (Character.isWhitespace(c) || Character.isSpaceChar(c)) continue;
            if ((c < '0' || c > '9') && c != ',' && c != '.') return null;
            sb.append(c);
        }
        String v = sb.toString();
        int comma = v.lastIndexOf(','), dot = v.lastIndexOf('.');
        int sep = Math.max(comma, dot);
        String whole = v, frac = "";
        if (sep >= 0) {
            boolean both = comma >= 0 && dot >= 0;
            boolean repeated = v.indexOf(v.charAt(sep)) != sep;
            if (both && repeated) return null;
            if (repeated || (!both && dec == 0 && sep > 0 && v.charAt(0) != '0' && v.length() - sep == 4)) {
                whole = ungroup(v, v.charAt(sep));
            } else {
                whole = both ? ungroup(v.substring(0, sep), v.charAt(Math.min(comma, dot))) : v.substring(0, sep);
                frac = v.substring(sep + 1);
            }
        }
        if (whole == null || (whole.isEmpty() && frac.isEmpty()) || whole.length() > 20 || frac.length() > 20) return null;
        BigDecimal n = new BigDecimal((whole.isEmpty() ? "0" : whole) + (frac.isEmpty() ? "" : "." + frac))
            .setScale(Math.max(0, dec), RoundingMode.HALF_UP);
        return n.signum() > 0 && n.compareTo(MAX_AMOUNT) <= 0 ? n : null;
    }

    /** «12.500.000» → «12500000»; группы не по три цифры — null */
    private static String ungroup(String s, char sep) {
        StringBuilder sb = new StringBuilder();
        int from = 0;
        while (true) {
            int at = s.indexOf(sep, from);
            String part = at < 0 ? s.substring(from) : s.substring(from, at);
            if (from == 0 ? part.isEmpty() || part.length() > 3 : part.length() != 3) return null;
            sb.append(part);
            if (at < 0) return sb.toString();
            from = at + 1;
        }
    }

    /** Сумма по образцу приложения («0 ₸» → «4 500 ₸»): копейки — только если они есть, как в fmtNum */
    static String fmtMoney(BigDecimal amount, String zs, char point) {
        return fmtMoney(amount, zs, point, NBSP);
    }

    /** group — знак между разрядами: пробел, на языках LangMore — по правилам языка («¥57,966», «57.966 €») */
    static String fmtMoney(BigDecimal amount, String zs, char point, char group) {
        String a = amount.abs().setScale(2, RoundingMode.HALF_UP).toPlainString();
        int dot = a.length() - 3;
        StringBuilder sb = new StringBuilder(a.substring(0, dot));
        for (int i = sb.length() - 3; i > 0; i -= 3) sb.insert(i, group);
        String frac = a.substring(dot + 1);
        if (!"00".equals(frac)) sb.append(point).append(frac);
        int zero = zs == null ? -1 : zs.indexOf('0');
        return zero < 0 ? sb.toString() : zs.substring(0, zero) + sb + zs.substring(zero + 1);
    }

    private static final String[] MONTHS_RU = { "янв", "фев", "мар", "апр", "мая", "июн", "июл", "авг", "сен", "окт", "ноя", "дек" };
    private static final String[] MONTHS_EN = { "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec" };
    private static final String[] MONTHS_ES = { "ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic" };
    /** Сокращения — как в приложении: с точкой */
    static final String[] MONTHS_KK = { "қаң.", "ақп.", "нау.", "сәу.", "мам.", "мау.", "шіл.", "там.", "қыр.", "қаз.", "қар.", "жел." };

    /** Короткая дата строки: «27 ноя», «Nov 27», «27 қар.», «27 nov» */
    static String shortDate(String ymd, String lang) {
        if (!isDate(ymd)) return ymd == null ? "" : ymd;
        int m = Integer.parseInt(ymd.substring(5, 7)) - 1;
        String day = String.valueOf(Integer.parseInt(ymd.substring(8, 10)));
        if ("en".equals(lang)) return MONTHS_EN[m] + " " + day;
        if ("es".equals(lang)) return day + " " + MONTHS_ES[m];
        return day + " " + ("kk".equals(lang) ? MONTHS_KK : MONTHS_RU)[m];
    }

    static boolean isDate(String s) {
        return s != null && s.matches("[0-9]{4}-(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])");
    }

    /** Следующий день: «2026-12-31» → «2027-01-01» */
    static String dayAfter(String ymd) {
        if (!isDate(ymd)) return ymd;
        GregorianCalendar c = new GregorianCalendar(Integer.parseInt(ymd.substring(0, 4)), Integer.parseInt(ymd.substring(5, 7)) - 1, Integer.parseInt(ymd.substring(8, 10)), 12, 0);
        c.add(Calendar.DAY_OF_MONTH, 1);
        return String.format(Locale.US, "%04d-%02d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH));
    }

    // ---------- Задачи ----------

    static final class Task {
        String id = "", title = "", time = "";
        /** день с учётом переноса из виджета и день, который знает приложение */
        String date = "", origDate = "";
        int duration, priority;
    }

    /** Перенести на день to задачи из ids, у которых день раньше; остальные не трогаются */
    static void move(List<Task> tasks, Collection<String> ids, String to) {
        if (!isDate(to)) return;
        for (Task t : tasks) if (ids.contains(t.id) && t.date.compareTo(to) < 0) t.date = to;
    }

    /** По дню, потом по времени (без времени — в конце), потом по приоритету */
    static void sort(List<Task> tasks) {
        Collections.sort(tasks, (a, b) -> {
            int c = a.date.compareTo(b.date);
            if (c != 0) return c;
            if (a.time.isEmpty() != b.time.isEmpty()) return a.time.isEmpty() ? 1 : -1;
            c = a.time.compareTo(b.time);
            return c != 0 ? c : rank(a.priority) - rank(b.priority);
        });
    }

    private static int rank(int priority) {
        return priority == 0 ? 4 : priority;
    }

    static List<String> overdueIds(List<Task> tasks, String today) {
        List<String> ids = new ArrayList<>();
        for (Task t : tasks) if (!t.date.isEmpty() && t.date.compareTo(today) < 0) ids.add(t.id);
        return ids;
    }

    // ---------- Очередь действий и «Отменить» ----------

    /** Полоска «✓ … Отменить» видна столько же, сколько на iPhone (SmOps.ttl) */
    static final long UNDO_MS = 120_000;

    /** Действие очереди виджетов — то, что нужно для показа, отмены и выдачи приложению */
    static final class Act {
        String type = "", uid = "", own = "", src = "", id = "", title = "", date = "", to = "";
        double amount;
        List<String> ids = new ArrayList<>();
        /** исходная запись очереди (JSONObject) — ядро её не читает */
        Object raw;
        /** ids поменялись — запись очереди нужно переписать */
        boolean edited;
    }

    /** Полоска «Сделано … Отменить» (как SmUi с mode .done на iPhone) */
    static final class Bar {
        /** 'add_task', 'add_tx' или 'move_overdue' */
        String what = "";
        String uid = "", own = "";
        /** название задачи, «сумма · категория» или количество перенесённых */
        String text = "";
        boolean tomorrow;
        /** до какого времени видна, мс с 1970 */
        long until;
    }

    /** Отменить в виджете можно то же, что на iPhone: задачу из виджета, трату и «На сегодня» */
    static boolean undoable(Act a) {
        if (a == null || a.uid.isEmpty()) return false;
        return ("add_task".equals(a.type) && "widget".equals(a.src)) || "add_tx".equals(a.type) || "move_overdue".equals(a.type);
    }

    /** Полоска для только что записанного действия */
    static Bar bar(Act a, String text, boolean tomorrow, long now) {
        Bar b = new Bar();
        b.what = a.type;
        b.uid = a.uid;
        b.own = a.own;
        b.text = text == null ? "" : text;
        b.tomorrow = tomorrow;
        b.until = now + UNDO_MS;
        return b;
    }

    static int indexOf(List<Act> queue, String uid) {
        if (uid == null || uid.isEmpty()) return -1;
        for (int i = 0; i < queue.size(); i++) if (uid.equals(queue.get(i).uid)) return i;
        return -1;
    }

    /**
     * Полоска ещё в своём окне: не истекла и не «из будущего» (часы перевели назад — дольше UNDO_MS она не живёт)
     */
    static boolean open(Bar b, long now) {
        return b != null && b.until > now && b.until - now <= UNDO_MS;
    }

    /**
     * Показывать ли полоску: в своём окне, данные того же человека и действие ещё в очереди.
     * Приложение его забрало (а значит, уже применило) — отменять в виджете больше нечего
     */
    static boolean visible(Bar b, List<Act> queue, String own, long now) {
        return open(b, now) && mine(b, queue, own);
    }

    /**
     * После закрытия полоски действие ещё HOLD_GRACE_MS остаётся в очереди: нажатие «Отменить» в последний миг
     * (будильник ещё не перерисовал виджет) не опоздает к приложению
     */
    static final long HOLD_GRACE_MS = 2_000;

    /** Держать ли действие полоски в очереди для приложения в фоне */
    static boolean holds(Bar b, List<Act> queue, String own, long now) {
        return b != null && now < b.until + HOLD_GRACE_MS && b.until - now <= UNDO_MS && mine(b, queue, own);
    }

    private static boolean mine(Bar b, List<Act> queue, String own) {
        return own != null && !own.isEmpty() && own.equals(b.own) && indexOf(queue, b.uid) >= 0;
    }

    /**
     * Отменить действие uid: новая очередь без него; null — его уже нет в очереди (приложение забрало) или оно
     * другого человека. С задачей из виджета уходят её отметка и перенос
     */
    static List<Act> undo(List<Act> queue, String uid, String own) {
        int i = indexOf(queue, uid);
        if (i < 0) return null;
        Act a = queue.get(i);
        if (!a.own.isEmpty() && !a.own.equals(own == null ? "" : own)) return null;
        List<Act> out = new ArrayList<>();
        String id = "w-" + uid;
        boolean task = "add_task".equals(a.type);
        for (int k = 0; k < queue.size(); k++) {
            Act o = queue.get(k);
            if (k == i) continue;
            if (task && "complete".equals(o.type) && id.equals(o.id)) continue;
            if (task && "move_overdue".equals(o.type) && o.ids.contains(id)) {
                o.ids = new ArrayList<>(o.ids);
                o.ids.remove(id);
                o.edited = true;
                if (o.ids.isEmpty()) continue;
            }
            out.add(o);
        }
        return out;
    }

    /** uid действий, которые держит полоска «Отменить» */
    static Set<String> held(List<Bar> bars, List<Act> queue, String own, long now) {
        Set<String> out = new HashSet<>();
        for (Bar b : bars) if (holds(b, queue, own, now)) out.add(b.uid);
        return out;
    }

    /**
     * Действия, которые не зависят от задач и трат: фокус с уведомления, привычки, «Поделиться», переходы. Им не нужно
     * ждать отменяемую запись — иначе, например, пауза помодоро ждала бы до двух минут
     */
    static final Set<String> INDEPENDENT = new HashSet<>(java.util.Arrays.asList("focus", "habit", "share", "quick_add", "open_view",
        "open_map", "open_goal", "open_note", "search", "new_note", "voice", "add_expense", "new_map"));

    /**
     * Какие действия очереди отдать приложению (true — отдать). Приложение на экране (all) — все; в фоне — всё до первого,
     * которое ещё можно отменить в виджете, а после него — только независимые (INDEPENDENT). Записи задач и трат
     * после отменяемого ждут вместе с ним: их порядок не меняется, а отменённое приложение не увидит
     */
    static boolean[] take(List<Act> queue, Set<String> held, boolean all) {
        boolean[] out = new boolean[queue.size()];
        boolean blocked = false;
        for (int i = 0; i < queue.size(); i++) {
            Act a = queue.get(i);
            if (!all && held.contains(a.uid)) blocked = true;
            out[i] = all || !blocked || (INDEPENDENT.contains(a.type) && !held.contains(a.uid));
        }
        return out;
    }

    /** Что забрать из очереди: give — по действиям; bars — uid полосок, которые уходят; wait — см. wait() */
    static final class Take {
        boolean[] give;
        final Set<String> bars = new HashSet<>();
        long wait;
    }

    /**
     * Забрать очередь: take() плюс полоски забранных действий — они уходят, даже если окно уже истекло, а будильник,
     * который их перерисует, опаздывает (иначе «Отменить» на ней выглядело бы успешным, а действие осталось бы применено)
     */
    static Take take(List<Act> queue, List<Bar> bars, String own, long now, boolean all) {
        Take t = new Take();
        t.give = take(queue, held(bars, queue, own, now), all);
        Set<String> taken = new HashSet<>();
        List<Act> left = new ArrayList<>();
        for (int i = 0; i < queue.size(); i++) {
            if (t.give[i]) taken.add(queue.get(i).uid);
            else left.add(queue.get(i));
        }
        for (Bar b : bars) if (!b.uid.isEmpty() && taken.contains(b.uid)) t.bars.add(b.uid);
        t.wait = wait(bars, left, own, now);
        return t;
    }

    /** Через сколько мс отпустит ближайшая из держащих полосок (тогда приложение заберёт остальное); 0 — не держит ни одна */
    static long wait(List<Bar> bars, List<Act> queue, String own, long now) {
        long out = 0;
        for (Bar b : bars) {
            if (!holds(b, queue, own, now)) continue;
            long left = b.until + HOLD_GRACE_MS - now;
            if (out == 0 || left < out) out = left;
        }
        return out;
    }

    /**
     * Задачи виджета: данные приложения (base, в том числе выполненные) без выполненных в виджете (hidden) плюс
     * добавленное и перенесённое действиями shown — по порядку. Отменённого действия в shown нет — его след
     * пропадает сам, а остальные действия очереди остаются учтены
     */
    static List<Task> tasks(List<Task> base, List<Act> shown, Set<String> hidden) {
        List<Task> out = new ArrayList<>();
        Set<String> known = new HashSet<>();
        for (Task t : base) {
            known.add(t.id);
            if (hidden.contains(t.id)) continue;
            // перенос меняет день копии: данные приложения остаются прежними
            Task c = new Task();
            c.id = t.id;
            c.title = t.title;
            c.time = t.time;
            c.date = t.date;
            c.origDate = t.origDate;
            c.duration = t.duration;
            c.priority = t.priority;
            out.add(c);
        }
        for (Act a : shown) {
            if ("add_task".equals(a.type) && isDate(a.date)) {
                Task t = new Task();
                t.id = "w-" + a.uid;
                t.title = a.title;
                t.date = t.origDate = a.date;
                if (known.add(t.id) && !hidden.contains(t.id)) out.add(t);
            } else if ("move_overdue".equals(a.type)) {
                move(out, a.ids, a.to);
            }
        }
        return out;
    }

    /** Траты из виджета, которых ещё нет в данных приложения: [сегодня, этот месяц] */
    static BigDecimal[] spent(List<Act> shown, String today) {
        return today.length() < 10 ? new BigDecimal[] { BigDecimal.ZERO, BigDecimal.ZERO } : spent(shown, today, today.substring(0, 8) + "01", today.substring(0, 8) + "31");
    }

    /** То же, когда месяц начинается со дня зарплаты: from и to — его первый и последний день */
    static BigDecimal[] spent(List<Act> shown, String today, String from, String to) {
        BigDecimal day = BigDecimal.ZERO, month = BigDecimal.ZERO;
        for (Act a : shown) {
            if (!"add_tx".equals(a.type)) continue;
            double v = a.amount;
            if (!(v > 0) || v > 1e12 || a.date.compareTo(from) < 0 || a.date.compareTo(to) > 0) continue;
            month = month.add(BigDecimal.valueOf(v));
            if (today.equals(a.date)) day = day.add(BigDecimal.valueOf(v));
        }
        return new BigDecimal[] { day, month };
    }

    // ---------- Виджет «Календарь» ----------

    /** Повтор выполненной в виджете задачи скрыть: по сегодня и её день (taskDay); следующие повторы серии остаются */
    static boolean agendaDone(String day, String taskDay, String today) {
        return day.compareTo(today) <= 0 || day.equals(taskDay);
    }

    /** Добавлена или перенесена в виджете: в повестке приложения на этот день её ещё может не быть */
    static boolean agendaAdds(Task t, String today, String last) {
        return (t.id.startsWith("w-") || !t.date.equals(t.origDate)) && t.date.compareTo(today) >= 0 && t.date.compareTo(last) <= 0;
    }

    /** Место в повестке — как в приложении: по дню, без времени — перед делами со временем, потом по времени */
    static int agendaIndex(List<String> days, List<String> times, String day, String time) {
        int i = 0;
        while (i < days.size() && (days.get(i).compareTo(day) < 0 || (days.get(i).equals(day) && times.get(i).compareTo(time) <= 0))) i++;
        return i;
    }

    // ---------- Сколько строк помещается ----------

    /**
     * Высоты в dp — как в разметке (widget_today и её части). ROW и ROW_BIG — наименьшие высоты строк:
     * остаток места строки делят поровну.
     */
    static final int ROW = 36, ROW_BIG = 52, NOTE = 52, SECTION = 26, SECTION_BTN = 40, MORE = 20, HABIT = 58, HABITS_BAR = 36, PADDING = 26;
    /** Полоска «Отменить» внизу виджета (widget_undo: 40dp и отступ сверху) */
    static final int UNDO_BAR = 46;
    /** Столько места пустует — под задачами спокойная подпись */
    private static final int CALM = 60;
    /** Свободного места много — над подписью значок */
    private static final int ROOMY = 110;
    /** С такого размера виджет большой: кнопка «На сегодня» и две строки на сегодня */
    private static final int LARGE_H = 250, LARGE_W = 220;

    static final class Plan {
        /** строки просроченных и на сегодня, под ними — строки привычек и задач на следующие дни */
        int overdue, today, habits, next;
        /** скрытые задачи: 0 — строки «Ещё N» нет */
        int more;
        /** заголовки блоков, кнопка «На сегодня», крупные строки, полоска привычек, подпись под задачами (со значком — roomy), дата под заголовком */
        boolean sections, moveButton, big, habitsBar, calm, roomy, date;

        int shown() {
            return overdue + today;
        }
    }

    /** Высота шапки: 44dp, но крупный системный шрифт её растягивает */
    static int headerHeight(float fontScale, boolean date) {
        return Math.max(44, (int) Math.ceil((date ? 40 : 25) * fontScale));
    }

    /**
     * Что показать в виджете «Сегодня» шириной w и высотой h (dp). nOver, nToday — сколько задач пришло,
     * extra — сколько ещё есть в приложении, но в данные не поместилось; habits — привычек на сегодня
     * (0 — нет), habitRows — есть ли по ним подробности для строк; nNext — задач на следующие дни.
     */
    static Plan plan(int w, int h, float fontScale, int nOver, int nToday, int extra, int habits, boolean habitRows, int nNext) {
        boolean large = h >= LARGE_H && w >= LARGE_W;
        // на маленьком виджете с крупным шрифтом важнее задача, чем дата
        boolean date = h >= 150 || fontScale <= 1.15f;
        int room = h - PADDING - headerHeight(fontScale, date);
        int n = nOver + nToday;
        Plan p = fill(room, large, nOver, nToday, extra, 0, nNext);
        if (habits > 0 && room - HABITS_BAR >= (n > 0 ? ROW : 20)) {
            Plan bar = fill(room - HABITS_BAR, large, nOver, nToday, extra, habitRows ? habits : 0, nNext);
            // задачи важнее полоски привычек: она не прячет последние и оставляет хотя бы три
            if (bar.shown() == p.shown() ? bar.shown() >= Math.min(n, 3) || bar.sections == p.sections : p.more > 0 && bar.shown() >= 3) {
                p = bar;
                p.habitsBar = true;
            }
        }
        p.date = date;
        return p;
    }

    private static Plan fill(int room, boolean large, int nOver, int nToday, int extra, int habits, int nNext) {
        Plan p = new Plan();
        int n = nOver + nToday;
        p.moveButton = large && nOver > 0;
        int heads = nOver == 0 ? 0 : (p.moveButton ? SECTION_BTN : SECTION) + (nToday > 0 ? SECTION : 0);
        if (n == 0) {
            // «Всё сделано» над привычками и следующими днями
            p.big = true;
            room -= NOTE;
        } else if (extra == 0 && heads + n * ROW <= room) {
            p.sections = heads > 0;
            p.overdue = nOver;
            p.today = nToday;
            // места много: строки крупнее, а под ними — привычки
            int wanted = large ? Math.min(habits, 3) * HABIT : 0;
            p.big = heads + n * ROW_BIG + wanted <= room;
            room -= heads + n * (p.big ? ROW_BIG : ROW);
        } else {
            boolean moreFits = room >= ROW + MORE;
            int area = room - (moreFits ? MORE : 0);
            int rows = (area - heads) / ROW;
            // на небольшом виджете два заголовка — только если под ними хотя бы три строки: просроченные видно и по дате
            p.sections = heads > 0 && rows >= Math.min(n, !large && nToday > 0 ? 3 : 2);
            // без заголовков помещаются все задачи — это лучше, чем заголовки и «Ещё N»
            if (extra == 0 && n * ROW <= room && !(large && p.sections)) {
                p.sections = p.moveButton = false;
                p.overdue = nOver;
                p.today = nToday;
                return p;
            }
            if (!p.sections) {
                p.moveButton = false;
                rows = Math.max(1, area / ROW);
            }
            rows = Math.min(rows, n);
            int keep = Math.min(nToday, rows == 1 ? 1 : Math.min(large ? 2 : 1, rows - 1));
            p.overdue = Math.min(nOver, rows - keep);
            p.today = Math.min(nToday, rows - p.overdue);
            p.more = moreFits ? n - p.overdue - p.today + extra : 0;
            return p;
        }
        if (large) p.habits = Math.min(habits, Math.max(0, room / HABIT));
        room -= p.habits * HABIT;
        // и ещё осталось место — задачи на следующие дни
        p.next = Math.min(nNext, Math.max(0, (room - SECTION) / (p.big ? ROW_BIG : ROW)));
        if (p.next > 0) room -= SECTION + p.next * (p.big ? ROW_BIG : ROW);
        p.calm = n > 0 && p.big && room >= CALM;
        p.roomy = room + (n == 0 ? NOTE : 0) >= ROOMY;
        return p;
    }
}
