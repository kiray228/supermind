package app.twomind.mindmap;

/**
 * Строгий фокус: что считать уходом — чистая логика без Android (проверяется FocusGuardCoreTest).
 * Отсутствие состоит из отрезков: REAL — человек пользуется телефоном, SCREEN — экран погас или заблокирован,
 * CALL — звонок. Нарушение — REAL дольше льготного времени до конца фазы. Всё время — по elapsedRealtime
 * (его не сдвинуть переводом часов), в обычные часы переводится только в ответе.
 */
final class FocusGuardCore {
    static final int REAL = 1;
    static final int SCREEN = 2;
    static final int CALL = 3;

    /** Экран гаснет уже после onStop, при разблокировке активити открывается не сразу — столько REAL рядом с экраном не уход */
    static final long NOISE_MS = 2000;
    /** Проверки идут раз в секунду; провал длиннее — процесс спал, и когда погас экран, неизвестно */
    static final long GAP_MS = 5000;
    /** Экран был погашен (или шёл звонок) хотя бы столько — льготное время начинается заново */
    static final long RESET_MS = 5000;

    static final class Away {
        final long from, to;
        final boolean excused;

        Away(long from, long to, boolean excused) {
            this.from = from;
            this.to = to;
            this.excused = excused;
        }
    }

    // рабочая фаза
    boolean active;
    long endAt, endEl, graceMs, startWall, startEl;
    // отсутствие
    boolean away;
    long leftWall, leftEl;
    /** текущий отрезок и до какого момента время уже посчитано */
    int seg;
    long segEl;
    /** сколько длится уход (REAL), когда начался и когда прервался */
    long realMs, realEl, pauseEl;
    boolean excusedSeen;
    /** момент нарушения; 0 — не было */
    long violatedEl;

    void begin(long endAt, long graceMs, long wall, long el) {
        clear();
        active = true;
        this.endAt = endAt;
        this.graceMs = Math.max(0, graceMs);
        startWall = wall;
        startEl = el;
        endEl = el + (endAt - wall);
    }

    void clear() {
        active = false;
        endAt = endEl = graceMs = startWall = startEl = 0;
        clearAway();
    }

    private void clearAway() {
        away = excusedSeen = false;
        seg = 0;
        leftWall = leftEl = segEl = realMs = realEl = pauseEl = violatedEl = 0;
    }

    boolean expired(long el) {
        return active && el >= endEl;
    }

    boolean violated() {
        return violatedEl != 0;
    }

    /** Телефон перезагрузили: elapsedRealtime начался заново — сдвигаем сохранённые моменты по обычным часам */
    void rebase(long wall, long el) {
        long d = (el - wall) - (startEl - startWall);
        startEl += d;
        endEl += d;
        if (!away) return;
        leftEl += d;
        segEl += d;
        if (realEl != 0) realEl += d;
        if (pauseEl != 0) pauseEl += d;
        if (violatedEl != 0) violatedEl += d;
    }

    /** Приложение ушло с экрана. После конца фазы уход не считается */
    boolean leave(int state, long wall, long el) {
        if (!active || away || expired(el)) return false;
        clearAway();
        away = true;
        leftWall = wall;
        leftEl = segEl = el;
        seg = state;
        if (state == REAL) realEl = el;
        else {
            excusedSeen = true;
            pauseEl = el;
        }
        return true;
    }

    /** Что происходит сейчас. true — только что случилось нарушение */
    boolean sample(int state, long el) {
        if (!away) return false;
        boolean was = violated();
        if (seg == REAL) {
            long to = Math.min(el, endEl);
            if (state != REAL && el - segEl > GAP_MS) to = Math.min(to, segEl + GAP_MS);
            if (to > segEl) {
                realMs += to - segEl;
                if (!was && realMs > graceMs) violatedEl = to - (realMs - graceMs);
            }
        }
        if (state != seg) {
            if (state == REAL) {
                // после конца фазы новый уход не начинается
                if (!violated() && !expired(el) && (realEl == 0 || el - pauseEl >= RESET_MS)) {
                    realMs = 0;
                    realEl = el;
                }
            } else {
                excusedSeen = true;
                if (seg == REAL) pauseEl = el;
            }
            seg = state;
        }
        segEl = Math.max(segEl, el);
        return !was && violated();
    }

    /**
     * Человек вернулся. Нарушение: from — начало ухода, to — возвращение. Без нарушения to — конец самого ухода
     * (погашенный экран и время после конца фазы не входят), поэтому to - from не больше льготного времени.
     */
    Away finish(long el) {
        if (!away) return null;
        sample(seg, el);
        long back = leftWall + Math.max(0, el - leftEl);
        Away a;
        if (violated()) {
            long from = leftWall + (violatedEl - graceMs - leftEl);
            a = new Away(from, Math.max(back, from + graceMs + 1), false);
        } else if (realEl == 0 || (excusedSeen && realMs <= NOISE_MS)) {
            a = new Away(leftWall, back, true);
        } else {
            long from = leftWall + (realEl - leftEl);
            a = new Away(from, from + realMs, false);
        }
        clearAway();
        return a;
    }
}
