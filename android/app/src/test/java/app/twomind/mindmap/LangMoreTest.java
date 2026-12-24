package app.twomind.mindmap;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertNull;
import static org.junit.Assert.assertTrue;

import java.math.BigDecimal;
import java.util.HashMap;
import java.util.Map;

import org.junit.Test;

/** Перевод подписей по английской строке: целиком, с числами и с вставками */
public class LangMoreTest {
    private static LangMore table(String... kv) {
        Map<String, String> m = new HashMap<>();
        for (int i = 0; i < kv.length; i += 2) m.put(kv[i], kv[i + 1]);
        return new LangMore(m);
    }

    @Test
    public void exactAndNumbers() {
        LangMore t = table("Today · ", "Heute · ", "Snooze # minutes", "# Min. später", "Habits: # of # done.", "Gewohnheiten: # von # erledigt.");
        assertEquals("Heute · ", t.tr("Today · "));
        assertEquals("10 Min. später", t.tr("Snooze 10 minutes"));
        assertEquals("Gewohnheiten: 3 von 8 erledigt.", t.tr("Habits: 3 of 8 done."));
        assertEquals("Not there 5", t.tr("Not there 5"));
    }

    @Test
    public void inserts() {
        LangMore t = table("Moved: {x}", "Verschoben: {x}", "{x} left", "{x} übrig", "{x} at {t}", "{t}に{x}", "{x} over budget", "{x} über Budget");
        assertEquals("Verschoben: 2 eggs left", t.tr("Moved: 2 eggs left"));
        assertEquals("Verschoben: walk {t} #1", t.tr("Moved: walk {t} #1"));
        assertEquals("338 € übrig", t.tr("338 € left"));
        assertEquals("09:30に会議", t.tr("会議 at 09:30"));
    }

    @Test
    public void codesAndSigns() {
        assertTrue(LangMore.has("de"));
        assertFalse(LangMore.has("es"));
        assertFalse(LangMore.has(null));
        assertEquals("zh", LangMore.ofTag("zh-Hant-TW"));
        assertEquals("id", LangMore.ofTag("in"));
        assertNull(LangMore.ofTag("est"));
        assertEquals("¥57,966", WidgetCore.fmtMoney(new BigDecimal("57966"), "¥0", LangMore.point("ja"), LangMore.group("ja")));
        assertEquals("1.234,50 €", WidgetCore.fmtMoney(new BigDecimal("1234.5"), "0 €", LangMore.point("de"), LangMore.group("de")));
        assertEquals('\u00a0', LangMore.group("pl"));
    }
}
