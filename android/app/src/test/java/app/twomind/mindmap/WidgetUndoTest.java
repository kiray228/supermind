package app.twomind.mindmap;

import static org.junit.Assert.*;

import org.junit.Test;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/** «Отменить» в виджетах Android: очередь, полоска, что отдаётся приложению в фоне, и след действий в задачах и тратах */
public class WidgetUndoTest {

    private static final String OWN = "me";
    private static final long NOW = 1_764_700_000_000L;

    private static WidgetCore.Act act(String type, String uid) {
        WidgetCore.Act a = new WidgetCore.Act();
        a.type = type;
        a.uid = uid;
        a.own = OWN;
        return a;
    }

    private static WidgetCore.Act addTask(String uid, String title, String date) {
        WidgetCore.Act a = act("add_task", uid);
        a.src = "widget";
        a.title = title;
        a.date = date;
        return a;
    }

    private static WidgetCore.Act move(String uid, String to, String... ids) {
        WidgetCore.Act a = act("move_overdue", uid);
        a.to = to;
        a.ids = new ArrayList<>(Arrays.asList(ids));
        return a;
    }

    private static WidgetCore.Act complete(String uid, String id) {
        WidgetCore.Act a = act("complete", uid);
        a.id = id;
        return a;
    }

    private static WidgetCore.Act tx(String uid, double amount, String date) {
        WidgetCore.Act a = act("add_tx", uid);
        a.amount = amount;
        a.date = date;
        return a;
    }

    private static WidgetCore.Task task(String id, String date) {
        WidgetCore.Task t = new WidgetCore.Task();
        t.id = id;
        t.title = id;
        t.date = t.origDate = date;
        return t;
    }

    private static List<String> uids(List<WidgetCore.Act> q) {
        List<String> out = new ArrayList<>();
        for (WidgetCore.Act a : q) out.add(a.uid);
        return out;
    }

    private static String days(List<WidgetCore.Task> tasks) {
        StringBuilder sb = new StringBuilder();
        for (WidgetCore.Task t : tasks) sb.append(sb.length() > 0 ? " " : "").append(t.id).append('@').append(t.date);
        return sb.toString();
    }

    @Test
    public void undoableKindsAsOnIphone() {
        assertTrue(WidgetCore.undoable(addTask("u1", "Купить хлеб", "2026-12-02")));
        assertTrue(WidgetCore.undoable(move("u2", "2026-12-02", "a")));
        assertTrue(WidgetCore.undoable(tx("u3", 500, "2026-12-02")));
        // Siri-задача, отметка, привычка и действие без uid — без полоски
        WidgetCore.Act siri = addTask("u4", "x", "2026-12-02");
        siri.src = "";
        assertFalse(WidgetCore.undoable(siri));
        assertFalse(WidgetCore.undoable(complete("u5", "a")));
        assertFalse(WidgetCore.undoable(act("habit", "u6")));
        assertFalse(WidgetCore.undoable(tx("", 500, "2026-12-02")));
    }

    @Test
    public void barVisibleOnlyWhileQueuedSameOwnerAndInTime() {
        WidgetCore.Act m = move("m1", "2026-12-02", "a", "b");
        List<WidgetCore.Act> q = new ArrayList<>(Collections.singletonList(m));
        WidgetCore.Bar b = WidgetCore.bar(m, "2", false, NOW);
        assertEquals(NOW + WidgetCore.UNDO_MS, b.until);
        assertEquals("move_overdue", b.what);
        assertEquals(OWN, b.own);
        assertTrue(WidgetCore.visible(b, q, OWN, NOW));
        assertTrue(WidgetCore.visible(b, q, OWN, NOW + WidgetCore.UNDO_MS - 1));
        // окно истекло
        assertFalse(WidgetCore.visible(b, q, OWN, NOW + WidgetCore.UNDO_MS));
        // данные другого человека или вышли из аккаунта
        assertFalse(WidgetCore.visible(b, q, "other", NOW));
        assertFalse(WidgetCore.visible(b, q, "", NOW));
        // приложение забрало действие — отменять в виджете больше нечего
        assertFalse(WidgetCore.visible(b, new ArrayList<>(), OWN, NOW));
        assertFalse(WidgetCore.visible(null, q, OWN, NOW));
    }

    @Test
    public void clockMovedBackDoesNotKeepBarOrHold() {
        WidgetCore.Act m = move("m1", "2026-12-02", "a");
        List<WidgetCore.Act> q = new ArrayList<>(Collections.singletonList(m));
        List<WidgetCore.Bar> bars = Collections.singletonList(WidgetCore.bar(m, "1", false, NOW));
        // часы перевели на час назад: до until «осталось» больше окна — полоски нет, действие не держится
        long back = NOW - 3_600_000;
        assertFalse(WidgetCore.open(bars.get(0), back));
        assertFalse(WidgetCore.visible(bars.get(0), q, OWN, back));
        assertTrue(WidgetCore.held(bars, q, OWN, back).isEmpty());
        assertEquals(0, WidgetCore.wait(bars, q, OWN, back));
        assertArrayEquals(new boolean[] { true }, WidgetCore.take(q, WidgetCore.held(bars, q, OWN, back), false));
        // на секунду назад — ещё в окне
        assertTrue(WidgetCore.visible(bars.get(0), q, OWN, NOW));
        assertFalse(WidgetCore.visible(bars.get(0), q, OWN, NOW - 1));
    }

    @Test
    public void takingAnActionDropsItsBarEvenAfterTheWindow() {
        WidgetCore.Act m = move("m1", "2026-12-02", "a"), t = tx("t1", 500, "2026-12-02");
        List<WidgetCore.Act> q = Arrays.asList(m, t);
        List<WidgetCore.Bar> bars = Arrays.asList(WidgetCore.bar(m, "1", false, NOW), WidgetCore.bar(t, "500 ₸", false, NOW + 60_000));
        // окно переноса истекло, будильник ещё не перерисовал виджет: приложение в фоне забирает перенос — его полоска уходит
        long late = NOW + WidgetCore.UNDO_MS + WidgetCore.HOLD_GRACE_MS + 30_000;
        WidgetCore.Take k = WidgetCore.take(q, bars, OWN, late, false);
        assertArrayEquals(new boolean[] { true, false }, k.give);
        assertEquals(Collections.singleton("m1"), k.bars);
        assertEquals(NOW + 60_000 + WidgetCore.UNDO_MS + WidgetCore.HOLD_GRACE_MS - late, k.wait);
        // приложение открыли во время окна — уходят обе
        WidgetCore.Take all = WidgetCore.take(q, bars, OWN, NOW + 1000, true);
        assertEquals(new HashSet<>(Arrays.asList("m1", "t1")), all.bars);
        assertEquals(0, all.wait);
        // в фоне во время окна — ничего не забрано, полоски остаются
        WidgetCore.Take none = WidgetCore.take(q, bars, OWN, NOW + 1000, false);
        assertArrayEquals(new boolean[] { false, false }, none.give);
        assertTrue(none.bars.isEmpty());
        // после этого «Отменить» не находит действия — не успех
        assertNull(WidgetCore.undo(new ArrayList<WidgetCore.Act>(), "m1", OWN));
    }

    @Test
    public void heldBrieflyAfterBarCloses() {
        WidgetCore.Act m = move("m1", "2026-12-02", "a");
        List<WidgetCore.Act> q = new ArrayList<>(Collections.singletonList(m));
        List<WidgetCore.Bar> bars = Collections.singletonList(WidgetCore.bar(m, "1", false, NOW));
        long end = NOW + WidgetCore.UNDO_MS;
        // полоска уже скрыта, но «Отменить», нажатое в последний миг, не опоздает к приложению
        assertFalse(WidgetCore.visible(bars.get(0), q, OWN, end));
        assertEquals(Collections.singleton("m1"), WidgetCore.held(bars, q, OWN, end));
        assertEquals(WidgetCore.HOLD_GRACE_MS, WidgetCore.wait(bars, q, OWN, end));
        assertTrue(WidgetCore.held(bars, q, OWN, end + WidgetCore.HOLD_GRACE_MS).isEmpty());
    }

    @Test
    public void undoRemovesOnlyThatAction() {
        List<WidgetCore.Act> q = new ArrayList<>(Arrays.asList(complete("c1", "x"), tx("t1", 500, "2026-12-02"), act("habit", "h1")));
        List<WidgetCore.Act> rest = WidgetCore.undo(q, "t1", OWN);
        assertEquals(Arrays.asList("c1", "h1"), uids(rest));
        // уже забрано приложением — отменить нельзя, очередь не меняется
        assertNull(WidgetCore.undo(rest, "t1", OWN));
        assertNull(WidgetCore.undo(q, "", OWN));
    }

    @Test
    public void undoOfAnotherOwnersActionRefused() {
        List<WidgetCore.Act> q = new ArrayList<>(Collections.singletonList(tx("t1", 500, "2026-12-02")));
        assertNull(WidgetCore.undo(q, "t1", "other"));
        assertNull(WidgetCore.undo(q, "t1", ""));
        // у старых действий метки нет — их может отменить тот, кто видит виджет
        q.get(0).own = "";
        assertEquals(0, WidgetCore.undo(q, "t1", OWN).size());
    }

    @Test
    public void undoAddedTaskTakesItsCompleteAndMoveAlong() {
        WidgetCore.Act add = addTask("n1", "Позвонить", "2026-12-02");
        WidgetCore.Act mv = move("m1", "2026-12-03", "w-n1", "a");
        WidgetCore.Act mvOnly = move("m2", "2026-12-03", "w-n1");
        List<WidgetCore.Act> q = new ArrayList<>(Arrays.asList(add, complete("c1", "w-n1"), complete("c2", "a"), mv, mvOnly));
        List<WidgetCore.Act> rest = WidgetCore.undo(q, "n1", OWN);
        assertEquals(Arrays.asList("c2", "m1"), uids(rest));
        assertEquals(Collections.singletonList("a"), rest.get(1).ids);
        assertTrue(rest.get(1).edited);
        assertFalse(rest.get(0).edited);
    }

    @Test
    public void backgroundAppGetsOnlyActionsBeforeTheHeldOne() {
        WidgetCore.Act c = complete("c1", "x"), m = move("m1", "2026-12-02", "a"), h = act("habit", "h1");
        List<WidgetCore.Act> q = Arrays.asList(c, m, h);
        List<WidgetCore.Bar> bars = Collections.singletonList(WidgetCore.bar(m, "1", false, NOW));
        Set<String> held = WidgetCore.held(bars, q, OWN, NOW);
        assertEquals(Collections.singleton("m1"), held);
        // в фоне — то, что раньше, и независимая привычка; порядок записей задач не меняется
        assertArrayEquals(new boolean[] { true, false, true }, WidgetCore.take(q, held, false));
        // приложение открыли — всё сразу
        assertArrayEquals(new boolean[] { true, true, true }, WidgetCore.take(q, held, true));
        assertEquals(WidgetCore.UNDO_MS + WidgetCore.HOLD_GRACE_MS - 1000, WidgetCore.wait(bars, q.subList(1, 3), OWN, NOW + 1000));
        // окно истекло: держать нечего, всё отдаётся
        long end = NOW + WidgetCore.UNDO_MS + WidgetCore.HOLD_GRACE_MS;
        Set<String> later = WidgetCore.held(bars, q, OWN, end);
        assertTrue(later.isEmpty());
        assertArrayEquals(new boolean[] { true, true, true }, WidgetCore.take(q, later, false));
        assertEquals(0, WidgetCore.wait(bars, q, OWN, end));
        // данные уже другого человека — его полоску не показывают и действия не держат
        assertTrue(WidgetCore.held(bars, q, "other", NOW).isEmpty());
        assertEquals(0, WidgetCore.wait(bars, q, "other", NOW));
    }

    @Test
    public void nothingHeldWithoutBars() {
        List<WidgetCore.Act> q = Arrays.asList(complete("c1", "x"), tx("t1", 1, "2026-12-02"));
        Set<String> held = WidgetCore.held(new ArrayList<>(), q, OWN, NOW);
        assertArrayEquals(new boolean[] { true, true }, WidgetCore.take(q, held, false));
        assertEquals(0, WidgetCore.take(new ArrayList<>(), held, false).length);
    }

    @Test
    public void independentActionsPassHeldRecordsDependentOnesWait() {
        WidgetCore.Act t = tx("t1", 500, "2026-12-02"), add = addTask("n1", "Позвонить", "2026-12-02");
        WidgetCore.Act pause = act("focus", "f1"), share = act("share", "s1"), done = complete("c1", "w-n1"), mv = move("m1", "2026-12-02", "a");
        WidgetCore.Act open = act("open_task", "o1"), habit = act("habit", "h1"), t2 = tx("t2", 1, "2026-12-02");
        List<WidgetCore.Act> q = Arrays.asList(add, t, pause, done, share, mv, open, habit, t2);
        List<WidgetCore.Bar> bars = Arrays.asList(WidgetCore.bar(add, "Позвонить", false, NOW), WidgetCore.bar(t, "500 ₸", false, NOW));
        Set<String> held = WidgetCore.held(bars, q, OWN, NOW);
        // пауза фокуса с уведомления, «Поделиться» и привычка не ждут отменяемых записей; отметка, перенос,
        // открытие задачи и следующая трата ждут — по порядку
        assertArrayEquals(new boolean[] { false, false, true, false, true, false, false, true, false }, WidgetCore.take(q, held, false));
        // держит только трата: задача из виджета уже не отменяется — она отдаётся, записи после траты ждут
        Set<String> onlyTx = WidgetCore.held(Collections.singletonList(bars.get(1)), q, OWN, NOW);
        assertArrayEquals(new boolean[] { true, false, true, false, true, false, false, true, false }, WidgetCore.take(q, onlyTx, false));
    }

    @Test
    public void twoBarsWaitForTheSooner() {
        WidgetCore.Act m = move("m1", "2026-12-02", "a"), t = tx("t1", 1, "2026-12-02");
        List<WidgetCore.Act> q = Arrays.asList(m, t);
        List<WidgetCore.Bar> bars = Arrays.asList(WidgetCore.bar(m, "1", false, NOW), WidgetCore.bar(t, "1 ₸", false, NOW + 30_000));
        assertArrayEquals(new boolean[] { false, false }, WidgetCore.take(q, WidgetCore.held(bars, q, OWN, NOW + 40_000), false));
        assertEquals(WidgetCore.UNDO_MS + WidgetCore.HOLD_GRACE_MS - 40_000, WidgetCore.wait(bars, q, OWN, NOW + 40_000));
        // первая закрылась — держит вторая
        long t2 = NOW + WidgetCore.UNDO_MS + WidgetCore.HOLD_GRACE_MS;
        assertArrayEquals(new boolean[] { true, false }, WidgetCore.take(q, WidgetCore.held(bars, q, OWN, t2), false));
        assertEquals(30_000, WidgetCore.wait(bars, q.subList(1, 2), OWN, t2));
    }

    @Test
    public void undoMoveRestoresDatesAndKeepsEarlierMove() {
        List<WidgetCore.Task> base = Arrays.asList(task("a", "2026-11-29"), task("b", "2026-12-01"), task("ser", "2026-11-27"), task("t", "2026-12-02"));
        WidgetCore.Act m = move("m1", "2026-12-02", "a", "b", "ser");
        List<WidgetCore.Act> q = new ArrayList<>(Collections.singletonList(m));
        Set<String> hidden = new HashSet<>();
        assertEquals("a@2026-12-02 b@2026-12-02 ser@2026-12-02 t@2026-12-02", days(WidgetCore.tasks(base, q, hidden)));
        // отменили — прежние дни, никаких копий
        List<WidgetCore.Task> back = WidgetCore.tasks(base, WidgetCore.undo(q, "m1", OWN), hidden);
        assertEquals("a@2026-11-29 b@2026-12-01 ser@2026-11-27 t@2026-12-02", days(back));
        for (WidgetCore.Task x : back) assertEquals(x.origDate, x.date);

        // вчерашний перенос в очереди остаётся учтён после отмены сегодняшнего
        WidgetCore.Act earlier = move("m0", "2026-12-01", "a");
        List<WidgetCore.Act> q2 = new ArrayList<>(Arrays.asList(earlier, move("m1", "2026-12-02", "a", "b")));
        assertEquals("a@2026-12-01 b@2026-12-01 ser@2026-11-27 t@2026-12-02", days(WidgetCore.tasks(base, WidgetCore.undo(q2, "m1", OWN), hidden)));
    }

    @Test
    public void undoAddTaskRemovesItFromWidget() {
        List<WidgetCore.Task> base = Collections.singletonList(task("t", "2026-12-02"));
        List<WidgetCore.Act> q = new ArrayList<>(Arrays.asList(addTask("n1", "Позвонить", "2026-12-02"), addTask("n2", "Без даты", "")));
        List<WidgetCore.Task> shown = WidgetCore.tasks(base, q, new HashSet<>());
        assertEquals("t@2026-12-02 w-n1@2026-12-02", days(shown));
        assertEquals("Позвонить", shown.get(1).title);
        assertEquals("t@2026-12-02", days(WidgetCore.tasks(base, WidgetCore.undo(q, "n1", OWN), new HashSet<>())));
        // выполненная в виджете не показывается
        assertEquals("w-n1@2026-12-02", days(WidgetCore.tasks(base, q, new HashSet<>(Collections.singletonList("t")))));
        // задача уже пришла в данных приложения — второй раз не добавляется
        List<WidgetCore.Task> withApp = Arrays.asList(task("t", "2026-12-02"), task("w-n1", "2026-12-02"));
        assertEquals("t@2026-12-02 w-n1@2026-12-02", days(WidgetCore.tasks(withApp, q, new HashSet<>())));
    }

    @Test
    public void undoExpenseRemovesItFromSums() {
        List<WidgetCore.Act> q = new ArrayList<>(Arrays.asList(tx("t1", 4321, "2026-12-02"), tx("t2", 100.5, "2026-12-01"), tx("t3", 7, "2026-11-30")));
        BigDecimal[] s = WidgetCore.spent(q, "2026-12-02");
        assertEquals(0, new BigDecimal("4321").compareTo(s[0]));
        assertEquals(0, new BigDecimal("4421.5").compareTo(s[1]));
        BigDecimal[] after = WidgetCore.spent(WidgetCore.undo(q, "t1", OWN), "2026-12-02");
        assertEquals(0, BigDecimal.ZERO.compareTo(after[0]));
        assertEquals(0, new BigDecimal("100.5").compareTo(after[1]));
        // месяц со дня зарплаты: с 30 ноября по 29 декабря
        assertEquals(0, new BigDecimal("4428.5").compareTo(WidgetCore.spent(q, "2026-12-02", "2026-11-30", "2026-12-29")[1]));
        assertEquals("2027-01-01", WidgetCore.dayAfter("2026-12-31"));
        assertEquals("2028-02-29", WidgetCore.dayAfter("2028-02-28"));
        // мусорные суммы не считаются
        assertEquals(0, BigDecimal.ZERO.compareTo(WidgetCore.spent(Arrays.asList(tx("x", -5, "2026-12-02"), tx("y", Double.NaN, "2026-12-02"), tx("z", 2e12, "2026-12-02")), "2026-12-02")[1]));
    }

    /** С полоской «Отменить» под задачами остаётся меньше места — раскладка всё равно получается */
    @Test
    public void planWithUndoBar() {
        for (int h = 110; h <= 600; h += 5) {
            WidgetCore.Plan with = WidgetCore.plan(340, h - WidgetCore.UNDO_BAR, 1f, 3, 3, 0, 2, true, 2);
            WidgetCore.Plan without = WidgetCore.plan(340, h, 1f, 3, 3, 0, 2, true, 2);
            assertTrue("h" + h, with.shown() >= 1);
            assertTrue("h" + h, with.shown() <= without.shown());
        }
    }
}
