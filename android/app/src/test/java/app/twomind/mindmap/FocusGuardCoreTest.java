package app.twomind.mindmap;

import static org.junit.Assert.*;

import org.junit.Before;
import org.junit.Test;

/** Строгий фокус: что считается уходом. Фаза — 25 минут с el = 1 000 000, льготное время — 20 с */
public class FocusGuardCoreTest {
    private static final int REAL = FocusGuardCore.REAL, SCREEN = FocusGuardCore.SCREEN, CALL = FocusGuardCore.CALL;
    private static final long EL = 1_000_000, WALL = 1_800_000_000_000L, GRACE = 20_000, LEN = 25 * 60_000;

    private FocusGuardCore c;

    @Before
    public void setUp() {
        c = new FocusGuardCore();
        c.begin(WALL + LEN, GRACE, WALL, EL);
    }

    /** Ушёл через at мс после начала фазы */
    private void leave(int state, long at) {
        assertTrue(c.leave(state, WALL + at, EL + at));
    }

    /** Проверки раз в полсекунды до момента to; true — за это время случилось нарушение */
    private boolean run(int state, long from, long to) {
        boolean hit = false;
        for (long t = from; t <= to; t += 500) hit |= c.sample(state, EL + t);
        return hit;
    }

    private void check(FocusGuardCore.Away a, long from, long to, boolean excused) {
        assertNotNull(a);
        assertEquals(from, a.from - WALL);
        assertEquals(to, a.to - WALL);
        assertEquals(excused, a.excused);
    }

    @Test
    public void shortLeave() {
        leave(REAL, 10_000);
        assertFalse(run(REAL, 10_000, 22_000));
        check(c.finish(EL + 25_000), 10_000, 25_000, false);
        assertFalse(c.away);
        assertNull(c.finish(EL + 26_000));
    }

    @Test
    public void longLeaveBreaksOnce() {
        leave(REAL, 10_000);
        assertFalse(run(REAL, 10_000, 30_000));
        assertTrue(c.sample(REAL, EL + 30_030));
        assertFalse(c.sample(REAL, EL + 31_000));
        // экран погас уже после нарушения — оно остаётся
        c.sample(SCREEN, EL + 40_000);
        check(c.finish(EL + 100_000), 10_000, 100_000, false);
    }

    @Test
    public void screenOff() {
        leave(SCREEN, 10_000);
        run(SCREEN, 10_000, 600_000);
        check(c.finish(EL + 600_000), 10_000, 600_000, true);
    }

    @Test
    public void screenTurnsOffAfterStop() {
        leave(REAL, 10_000);
        c.sample(SCREEN, EL + 11_400);
        run(SCREEN, 12_000, 300_000);
        // при разблокировке активити открылась не сразу
        c.sample(REAL, EL + 300_500);
        check(c.finish(EL + 301_500), 10_000, 301_500, true);
    }

    @Test
    public void unlockedIntoAnotherApp() {
        leave(SCREEN, 10_000);
        run(SCREEN, 10_000, 300_000);
        assertTrue(run(REAL, 300_500, 330_000));
        check(c.finish(EL + 340_000), 300_500, 340_000, false);
    }

    @Test
    public void briefVisitAfterUnlock() {
        leave(SCREEN, 10_000);
        run(SCREEN, 10_000, 300_000);
        assertFalse(run(REAL, 300_500, 312_000));
        check(c.finish(EL + 312_500), 300_500, 312_500, false);
    }

    @Test
    public void leaveThenLock() {
        leave(REAL, 10_000);
        run(REAL, 10_000, 18_000);
        c.sample(SCREEN, EL + 18_000);
        run(SCREEN, 20_000, 900_000);
        // погашенный экран в уход не входит
        check(c.finish(EL + 900_000), 10_000, 18_000, false);
    }

    @Test
    public void graceRestartsAfterLongPauseOnly() {
        leave(REAL, 0);
        run(REAL, 0, 15_000);
        c.sample(SCREEN, EL + 15_000);
        c.sample(REAL, EL + 17_000);
        // экран только мигнул — время складывается
        assertTrue(run(REAL, 17_500, 23_000));

        setUp();
        leave(REAL, 0);
        run(REAL, 0, 15_000);
        c.sample(SCREEN, EL + 15_000);
        run(SCREEN, 15_500, 60_000);
        c.sample(REAL, EL + 60_000);
        assertFalse(run(REAL, 60_500, 79_000));
        check(c.finish(EL + 79_000), 60_000, 79_000, false);
    }

    @Test
    public void call() {
        leave(CALL, 10_000);
        run(CALL, 10_000, 200_000);
        check(c.finish(EL + 200_500), 10_000, 200_500, true);
        // сам открыл «Телефон» и позвонил
        leave(REAL, 300_000);
        run(REAL, 300_000, 312_000);
        run(CALL, 312_500, 500_000);
        check(c.finish(EL + 500_500), 300_000, 312_500, false);
    }

    @Test
    public void phaseEndsDuringGrace() {
        leave(REAL, LEN - 10_000);
        assertFalse(run(REAL, LEN - 10_000, LEN + 60_000));
        check(c.finish(EL + LEN + 600_000), LEN - 10_000, LEN, false);
    }

    @Test
    public void unlockAfterPhaseEnd() {
        leave(SCREEN, 10_000);
        run(SCREEN, 10_000, LEN + 1000);
        assertFalse(run(REAL, LEN + 5000, LEN + 60_000));
        check(c.finish(EL + LEN + 60_000), 10_000, LEN + 60_000, true);
        assertFalse(c.leave(REAL, WALL + LEN, EL + LEN));
    }

    @Test
    public void processKilled() {
        // закрыли приложение: проверок не было, вернулся через 10 минут
        leave(REAL, 10_000);
        check(c.finish(EL + 610_000), 10_000, 610_000, false);
        // закрыли, а будильник застал погашенный экран: когда он погас — неизвестно, не виним
        leave(REAL, 700_000);
        assertFalse(c.sample(SCREEN, EL + 721_000));
        check(c.finish(EL + 900_000), 700_000, 700_000 + FocusGuardCore.GAP_MS, false);
    }

    @Test
    public void reboot() {
        leave(REAL, 10_000);
        // elapsedRealtime начался заново: прошло 60 с по обычным часам, после включения — 5 с
        c.rebase(WALL + 60_000, 5000);
        assertEquals(5000 - 60_000 + LEN, c.endEl);
        check(c.finish(5000), 10_000, 60_000, false);
    }

    @Test
    public void noPhase() {
        c.clear();
        assertFalse(c.leave(REAL, WALL, EL));
        assertFalse(c.sample(REAL, EL));
        assertNull(c.finish(EL));
        assertFalse(c.expired(EL + LEN));
    }
}
