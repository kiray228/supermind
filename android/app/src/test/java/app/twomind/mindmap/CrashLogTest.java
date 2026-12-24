package app.twomind.mindmap;

import static org.junit.Assert.assertEquals;

import android.app.ApplicationExitInfo;

import org.junit.Test;

/** Что считать вылетом: только закрытое не человеком и на открытом экране */
public class CrashLogTest {
    @Test
    public void onScreen() {
        assertEquals("memory", CrashLog.endName(ApplicationExitInfo.REASON_LOW_MEMORY, true));
        assertEquals("crash", CrashLog.endName(ApplicationExitInfo.REASON_CRASH, true));
        assertEquals("crash", CrashLog.endName(ApplicationExitInfo.REASON_CRASH_NATIVE, true));
        assertEquals("crash", CrashLog.endName(ApplicationExitInfo.REASON_ANR, true));
    }

    @Test
    public void byHandOrInBackground() {
        assertEquals("", CrashLog.endName(ApplicationExitInfo.REASON_USER_REQUESTED, true));
        assertEquals("", CrashLog.endName(ApplicationExitInfo.REASON_SIGNALED, true));
        assertEquals("", CrashLog.endName(ApplicationExitInfo.REASON_OTHER, true));
        assertEquals("", CrashLog.endName(ApplicationExitInfo.REASON_LOW_MEMORY, false));
    }
}
