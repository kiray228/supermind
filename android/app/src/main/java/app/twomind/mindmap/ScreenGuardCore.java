package app.twomind.mindmap;

/**
 * Система закрыла экран приложения (процесс WebView): что делать. Чистые правила, без Android — тест ScreenGuardCoreTest.
 * Приложение свёрнуто — ничего не строим: новый экран в фоне занял бы память, из-за которой старый и закрыли,
 * и его закрыли бы снова. Откроем заново, когда человек вернётся.
 * Приложение на экране — открываем сразу; закрывают раз за разом — перестаём крутиться и показываем кнопку,
 * а не исчезаем: раньше при втором разе за 15 секунд приложение закрывалось совсем.
 */
final class ScreenGuardCore {
    static final int WAIT = 0;
    static final int REOPEN = 1;
    static final int ASK = 2;

    /** Столько раз за минуту открываем заново без вопросов */
    static final int TRIES = 2;
    static final long WINDOW = 60_000;

    private final long[] at = new long[TRIES];
    private int used = 0;

    /** now — часы, которые не переводят (elapsedRealtime), мс */
    int gone(boolean visible, long now) {
        if (!visible) return WAIT;
        int recent = 0;
        for (int i = 0; i < used; i++) {
            if (now - at[i] < WINDOW) at[recent++] = at[i];
        }
        used = recent;
        if (used >= TRIES) return ASK;
        at[used++] = now;
        return REOPEN;
    }

    /** Сколько раз за последнюю минуту экран уже открывали заново (для отчёта) */
    int recent() {
        return used;
    }

    /** Человек нажал «Открыть снова» — считаем с начала */
    void reset() {
        used = 0;
    }
}
