package app.twomind.mindmap;

import static org.junit.Assert.*;

import org.junit.Test;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;

/** Виджеты и окно быстрой записи: сумма, порядок задач, сколько строк помещается */
public class WidgetCoreTest {

    private static final char NBSP = (char) 0xA0, THIN = (char) 0x202F;

    private static String amount(String s, int dec) {
        BigDecimal v = WidgetCore.parseAmount(s, dec);
        return v == null ? null : v.toPlainString();
    }

    @Test
    public void amountWithSpacesCommaAndDot() {
        assertEquals("4500", amount("4500", 0));
        assertEquals("4500", amount(" 4 500 ", 0));
        assertEquals("1234567", amount("1" + NBSP + "234" + THIN + "567", 0));
        assertEquals("1200.50", amount("1 200,5", 2));
        assertEquals("1200.50", amount("1200.50", 2));
        assertEquals("0.50", amount(",5", 2));
        assertEquals("12.00", amount("12,", 2));
        assertEquals("1.20", amount("1,200", 2));
    }

    @Test
    public void amountGroups() {
        assertEquals("12500", amount("12,500", 0));
        assertEquals("12500", amount("12.500", 0));
        assertEquals("1234567", amount("1.234.567", 0));
        assertEquals("1200.50", amount("1,200.50", 2));
        assertEquals("1200.50", amount("1.200,50", 2));
        assertNull(amount("1.23.4", 2));
        assertNull(amount("1,2,3", 0));
        assertNull(amount("1,20.50", 2));
        assertNull(amount("1.200,50.3", 2));
    }

    @Test
    public void amountRoundsToCurrency() {
        assertEquals("13", amount("12,5", 0));
        assertEquals("12", amount("12,49", 0));
        assertEquals("1.01", amount("1,005", 2));
        // «0,500» ₸ — полтенге, а не 500
        assertEquals("1", amount("0,500", 0));
        assertNull(amount("0,4", 0));
        assertNull(amount("0,004", 2));
    }

    @Test
    public void amountRejectsBad() {
        for (String s : new String[] { null, "", " ", ",", ".", "0", "000", "-5", "+5", "1e5", "12a", "NaN", "1000000000001" }) assertNull(s, amount(s, 2));
        assertNull(amount("999999999999999999999999999999", 0));
        assertEquals("1000000000000", amount("1 000 000 000 000", 0));
    }

    private static String money(String v, String zs) {
        return WidgetCore.fmtMoney(new BigDecimal(v), zs, ',').replace(NBSP, ' ');
    }

    @Test
    public void moneyBySample() {
        assertEquals("4 500 ₸", money("4500", "0 ₸"));
        assertEquals("999 ₸", money("999", "0 ₸"));
        assertEquals("1 234 567 ₸", money("1234567", "0 ₸"));
        assertEquals("$ 1 200,50", money("1200.5", "$ 0"));
        assertEquals("0,05 €", money("0.05", "0 €"));
        assertEquals("100 $", money("100.00", "0 $"));
        assertEquals("0 ₸", money("0", "0 ₸"));
        assertEquals("5", money("5", null));
        assertEquals("12.50 $", WidgetCore.fmtMoney(new BigDecimal("12.5"), "0 $", '.'));
    }

    @Test
    public void cleanText() {
        assertEquals("", WidgetCore.clean(null, 10));
        assertEquals("", WidgetCore.clean(" \n" + NBSP + "\t", 10));
        assertEquals("Купить хлеб завтра", WidgetCore.clean("  Купить \n хлеб   завтра ", 50));
        assertEquals("abc", WidgetCore.clean("abcdef", 3));
        assertEquals("ab", WidgetCore.clean("ab😀", 3));
    }

    @Test
    public void shortDates() {
        assertEquals("27 ноя", WidgetCore.shortDate("2026-11-27", "ru"));
        assertEquals("Nov 7", WidgetCore.shortDate("2026-11-07", "en"));
        assertEquals("27 қар.", WidgetCore.shortDate("2026-11-27", "kk"));
        assertEquals("1 мам.", WidgetCore.shortDate("2026-05-01", "kk"));
        assertEquals("27 nov", WidgetCore.shortDate("2026-11-27", "es"));
        assertEquals("1 may", WidgetCore.shortDate("2026-05-01", "es"));
        assertEquals("15 dic", WidgetCore.shortDate("2026-12-15", "es"));
        assertEquals("2026-13-01", WidgetCore.shortDate("2026-13-01", "ru"));
    }

    @Test
    public void agendaHidesCompletedDayOnly() {
        assertTrue("сегодня и раньше", WidgetCore.agendaDone("2026-12-01", "2026-11-30", "2026-12-01"));
        assertTrue("будущая задача — её день", WidgetCore.agendaDone("2026-12-03", "2026-12-03", "2026-12-01"));
        assertFalse("следующий повтор серии остаётся", WidgetCore.agendaDone("2026-12-04", "2026-12-03", "2026-12-01"));
        assertFalse("выполнили просроченную — завтрашний повтор остаётся", WidgetCore.agendaDone("2026-12-02", "2026-11-30", "2026-12-01"));
        assertFalse("дня задачи нет в данных", WidgetCore.agendaDone("2026-12-02", null, "2026-12-01"));
    }

    @Test
    public void agendaAddsNewAndMovedTasks() {
        String today = "2026-12-01", last = "2026-12-14";
        WidgetCore.Task t = task("a", "2026-11-28", "09:00", 1);
        assertFalse("просроченной в повестке нет", WidgetCore.agendaAdds(t, today, last));
        WidgetCore.move(Arrays.asList(t), Arrays.asList("a"), today);
        assertTrue("перенесена на сегодня", WidgetCore.agendaAdds(t, today, last));
        assertFalse("перенесли вчера", WidgetCore.agendaAdds(t, "2026-12-02", last));
        WidgetCore.Task same = task("b", today, "", 0);
        assertFalse("эту прислало приложение", WidgetCore.agendaAdds(same, today, last));
        WidgetCore.Task w = task("w-1", "2026-12-14", "", 0);
        assertTrue("добавлена в виджете", WidgetCore.agendaAdds(w, today, last));
        assertFalse("дальше последнего дня", WidgetCore.agendaAdds(w, today, "2026-12-13"));
    }

    @Test
    public void agendaOrderIsTheSameAsInTheApp() {
        List<String> days = Arrays.asList("2026-12-01", "2026-12-01", "2026-12-01", "2026-12-03");
        List<String> times = Arrays.asList("", "09:00", "18:30", "08:00");
        assertEquals("без времени — перед делами со временем", 1, WidgetCore.agendaIndex(days, times, "2026-12-01", ""));
        assertEquals(1, WidgetCore.agendaIndex(days, times, "2026-12-01", "08:15"));
        assertEquals("то же время — после", 2, WidgetCore.agendaIndex(days, times, "2026-12-01", "09:00"));
        assertEquals(3, WidgetCore.agendaIndex(days, times, "2026-12-01", "20:00"));
        assertEquals("день между другими", 3, WidgetCore.agendaIndex(days, times, "2026-12-02", "07:00"));
        assertEquals(4, WidgetCore.agendaIndex(days, times, "2026-12-04", ""));
        assertEquals(0, WidgetCore.agendaIndex(new ArrayList<>(), new ArrayList<>(), "2026-12-01", ""));
    }

    private static WidgetCore.Task task(String id, String date, String time, int priority) {
        WidgetCore.Task t = new WidgetCore.Task();
        t.id = id;
        t.date = t.origDate = date;
        t.time = time;
        t.priority = priority;
        return t;
    }

    private static String ids(List<WidgetCore.Task> list) {
        StringBuilder sb = new StringBuilder();
        for (WidgetCore.Task t : list) sb.append(t.id);
        return sb.toString();
    }

    @Test
    public void sortAndMove() {
        List<WidgetCore.Task> list = new ArrayList<>(Arrays.asList(
            task("a", "2026-11-30", "", 0), task("b", "2026-11-30", "", 1), task("c", "2026-11-30", "18:00", 0),
            task("d", "2026-11-27", "", 0), task("e", "2026-11-25", "", 0), task("f", "2026-12-01", "", 0)));
        WidgetCore.sort(list);
        assertEquals("edcbaf", ids(list));
        assertEquals(Arrays.asList("e", "d"), WidgetCore.overdueIds(list, "2026-11-30"));

        // переносятся только названные и только более ранние; исходный день остаётся для «Выполнить»
        WidgetCore.move(list, Arrays.asList("d", "f"), "2026-11-30");
        assertEquals("2026-11-30", list.get(1).date);
        assertEquals("2026-11-27", list.get(1).origDate);
        assertEquals("2026-12-01", list.get(5).date);
        assertEquals(Collections.singletonList("e"), WidgetCore.overdueIds(list, "2026-11-30"));
        // испорченная дата ничего не меняет
        WidgetCore.move(list, Collections.singletonList("e"), "x");
        assertEquals("2026-11-25", list.get(0).date);
    }

    /** Сколько высоты заняло показанное */
    private static int used(float scale, WidgetCore.Plan p, int nToday) {
        int heads = !p.sections ? 0 : (p.moveButton ? WidgetCore.SECTION_BTN : WidgetCore.SECTION) + (nToday > 0 ? WidgetCore.SECTION : 0);
        int row = p.big ? WidgetCore.ROW_BIG : WidgetCore.ROW;
        return WidgetCore.PADDING + WidgetCore.headerHeight(scale, p.date) + (p.habitsBar ? WidgetCore.HABITS_BAR : 0) + heads
            + p.shown() * row + (p.calm || (p.shown() == 0 && p.habits + p.next > 0) ? WidgetCore.NOTE : 0)
            + p.habits * WidgetCore.HABIT + (p.next > 0 ? WidgetCore.SECTION + p.next * row : 0) + (p.more > 0 ? WidgetCore.MORE : 0);
    }

    /** Жалоба владельца: 10 просроченных на большом виджете — видны все, без «ещё 3» и пустоты под ними */
    @Test
    public void largeWidgetShowsAllThatFits() {
        WidgetCore.Plan p = WidgetCore.plan(340, 520, 1f, 10, 0, 0, 0, false, 0);
        assertEquals(10, p.overdue);
        assertEquals(0, p.more);
        assertTrue(p.sections && p.moveButton);
    }

    @Test
    public void todayKeepsItsPlace() {
        WidgetCore.Plan large = WidgetCore.plan(340, 400, 1f, 30, 5, 0, 0, false, 0);
        assertEquals(2, large.today);
        assertEquals(35, large.overdue + large.today + large.more);
        WidgetCore.Plan medium = WidgetCore.plan(340, 240, 1f, 30, 5, 0, 0, false, 0);
        assertEquals(1, medium.today);
        assertTrue(medium.overdue >= 1);
        assertFalse(medium.moveButton);
        // место на одну строку — она для сегодняшней задачи
        WidgetCore.Plan tiny = WidgetCore.plan(250, 115, 1f, 30, 5, 0, 4, true, 0);
        assertEquals(1, tiny.today);
        assertEquals(0, tiny.overdue);
        // мало просроченных — остальное место занимают сегодняшние
        WidgetCore.Plan few = WidgetCore.plan(340, 400, 1f, 1, 30, 0, 0, false, 0);
        assertEquals(1, few.overdue);
        assertTrue(few.today >= 4);
    }

    /** Виджеты обычных размеров: 10 просроченных и 3 на сегодня — видно не одну-две задачи */
    @Test
    public void usualSizesShowEnough() {
        // средний: полоска привычек уступает место третьей задаче
        WidgetCore.Plan medium = WidgetCore.plan(360, 224, 1f, 10, 3, 0, 4, true, 0);
        assertEquals(3, medium.shown());
        assertEquals(1, medium.today);
        assertFalse(medium.habitsBar);
        assertEquals(3, WidgetCore.plan(360, 224, 1f, 10, 0, 0, 4, true, 0).overdue);
        WidgetCore.Plan large = WidgetCore.plan(360, 344, 1f, 10, 3, 0, 4, true, 0);
        assertEquals(4, large.shown());
        assertEquals(2, large.today);
        assertTrue(large.habitsBar && large.moveButton);
        // без полоски помещаются все — «Ещё 1» из-за неё не нужно
        assertEquals(0, WidgetCore.plan(360, 584, 1f, 12, 0, 0, 4, true, 0).more);
        assertEquals(0, WidgetCore.plan(360, 584, 1f, 0, 14, 0, 4, true, 0).more);
        // мало задач — полоска остаётся
        assertTrue(WidgetCore.plan(360, 224, 1f, 0, 2, 0, 4, true, 0).habitsBar);
    }

    /** «Ещё N» — только когда что-то скрыто; урезанный приложением список тоже считается */
    @Test
    public void moreOnlyWhenHidden() {
        assertEquals(0, WidgetCore.plan(340, 400, 1f, 0, 3, 0, 0, false, 0).more);
        WidgetCore.Plan cut = WidgetCore.plan(340, 400, 1f, 0, 3, 7, 0, false, 0);
        assertEquals(3, cut.today);
        assertEquals(7, cut.more);
    }

    @Test
    public void emptySpaceIsFilled() {
        WidgetCore.Plan p = WidgetCore.plan(340, 420, 1f, 0, 2, 0, 5, true, 0);
        assertTrue(p.big);
        assertTrue(p.habits >= 3);
        assertEquals(2, WidgetCore.plan(340, 400, 1f, 0, 0, 0, 2, true, 0).habits);
        // ещё есть место — задачи на следующие дни, потом подпись
        WidgetCore.Plan next = WidgetCore.plan(360, 584, 1f, 0, 2, 0, 0, false, 3);
        assertEquals(3, next.next);
        assertTrue(next.calm);
        assertEquals(1, WidgetCore.plan(360, 224, 1f, 0, 0, 0, 0, false, 5).next);
        // подробных данных о привычках нет — только полоска
        assertEquals(0, WidgetCore.plan(340, 400, 1f, 0, 2, 0, 5, false, 0).habits);
    }

    /** На любом размере, шрифте и числе задач показанное помещается, а свободной строки при «Ещё N» не остаётся */
    @Test
    public void alwaysFits() {
        for (float scale : new float[] { 0.85f, 1f, 1.3f, 2f })
            for (int w : new int[] { 180, 340 })
                for (int h = 110; h <= 800; h += 7)
                    for (int over : new int[] { 0, 1, 2, 7, 40 })
                        for (int today : new int[] { 0, 1, 2, 7, 40 })
                            for (int extra : new int[] { 0, 5 })
                                for (int habits : new int[] { 0, 1, 6 })
                                    for (int next : new int[] { 0, 1, 9 }) check(w, h, scale, over, today, extra, habits, next);
    }

    private static void check(int w, int h, float scale, int over, int today, int extra, int habits, int next) {
        WidgetCore.Plan p = WidgetCore.plan(w, h, scale, over, today, extra, habits, true, next);
        String at = w + "x" + h + " *" + scale + " " + over + "+" + today + "+" + extra + " h" + habits + " n" + next;
        int n = over + today, shown = p.shown(), used = used(scale, p, today);
        assertTrue(at, p.overdue <= over && p.today <= today && p.habits <= habits && p.next <= next);
        if (n > 0) assertTrue(at, shown >= 1);
        if (today > 0) assertTrue(at, p.today >= 1);
        // одна строка показывается всегда, даже если виджет совсем мал
        if (shown != 1 || p.more > 0 || p.habits > 0) assertTrue(at + " used " + used, used <= h);
        if (p.more > 0) assertEquals(at, n - shown + extra, p.more);
        if (p.more > 0 && shown < n) assertTrue(at, h - used < WidgetCore.ROW);
        // строка задачи не растягивается до плашки, большой пустоты под задачами нет
        if (n > 0 && p.more == 0 && shown == n && !p.calm) assertTrue(at, h - used <= 64 || n > 3);
        if (p.more == 0 && shown < n) assertEquals(at, 1, shown);
    }
}
