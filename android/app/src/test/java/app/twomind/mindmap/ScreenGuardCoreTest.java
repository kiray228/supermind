package app.twomind.mindmap;

import static org.junit.Assert.*;

import org.junit.Test;

/** Экран закрыла система: когда открывать заново, когда ждать возвращения, когда показать кнопку */
public class ScreenGuardCoreTest {
    private static final int WAIT = ScreenGuardCore.WAIT, REOPEN = ScreenGuardCore.REOPEN, ASK = ScreenGuardCore.ASK;

    @Test
    public void hiddenAlwaysWaits() {
        ScreenGuardCore c = new ScreenGuardCore();
        for (int i = 0; i < 10; i++) assertEquals(WAIT, c.gone(false, 1000 + i));
        // закрытия в фоне не расходуют попытки
        assertEquals(REOPEN, c.gone(true, 2000));
        assertEquals(REOPEN, c.gone(true, 3000));
    }

    @Test
    public void thirdInAMinuteAsks() {
        ScreenGuardCore c = new ScreenGuardCore();
        assertEquals(REOPEN, c.gone(true, 10_000));
        assertEquals(REOPEN, c.gone(true, 20_000));
        assertEquals(ASK, c.gone(true, 30_000));
        assertEquals(ASK, c.gone(true, 31_000));
        c.reset();
        assertEquals(REOPEN, c.gone(true, 32_000));
    }

    @Test
    public void rareOnesNeverAsk() {
        ScreenGuardCore c = new ScreenGuardCore();
        for (long t = 0; t < 20; t++) assertEquals(REOPEN, c.gone(true, t * 40_000 + 5));
    }

    @Test
    public void afterAQuietMinuteCountsAgain() {
        ScreenGuardCore c = new ScreenGuardCore();
        c.gone(true, 0);
        c.gone(true, 1);
        assertEquals(ASK, c.gone(true, 2));
        assertEquals(REOPEN, c.gone(true, 60_001));
        assertEquals(1, c.recent());
    }
}
