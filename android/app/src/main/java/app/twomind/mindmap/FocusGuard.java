package app.twomind.mindmap;

import android.app.Activity;
import android.app.ActivityManager;
import android.app.AlarmManager;
import android.app.Application;
import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.media.AudioManager;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.provider.Settings;

import com.capacitorjs.plugins.localnotifications.NotificationStorage;
import com.capacitorjs.plugins.localnotifications.TimedNotificationPublisher;

import org.json.JSONException;
import org.json.JSONObject;

import java.lang.ref.WeakReference;
import java.util.Collections;
import java.util.Set;
import java.util.WeakHashMap;

/**
 * Охрана рабочей фазы строгого фокуса: закрепление экрана (снимается само к концу фазы) и уход из приложения.
 * Живёт вместе с процессом, а не с WebView; состояние сразу пишется в SharedPreferences — переживает закрытие
 * приложения и перезагрузку. Всё выполняется в главном потоке. Что считать уходом — FocusGuardCore.
 */
final class FocusGuard implements Application.ActivityLifecycleCallbacks {
    private static final String PREFS = "sm_focus_guard";
    private static final String KEY = "state";
    private static final String CHANNEL = "sm-focus-guard";
    private static final int NID = 777003;
    /** Уведомление «Помодоро завершён» из src/tasks/focusTimer.ts */
    private static final int DONE_NID = 777001;
    /** «Вернитесь» — после короткой паузы: сразу после onStop ещё может погаснуть экран */
    private static final long WARN_AFTER_MS = 1500;
    /** Сколько ждать ответа на системный вопрос о закреплении */
    private static final long PIN_WAIT_MS = 15000;
    /**
     * Вопрос мог остаться на экране и после конца фазы (нажали «Старт» и положили телефон) — столько после неё следим,
     * чтобы поздний ответ не закрепил экран насовсем. Считаем без сна телефона: пока он спит, ответить некому
     */
    private static final long PIN_LATE_MS = 10 * 60000;
    private static final long LAST_MAX_AGE_MS = 7L * 24 * 3600 * 1000;

    interface PinResult {
        void done(boolean pinned);
    }

    private static FocusGuard instance;

    static synchronized FocusGuard get(Context ctx) {
        if (instance == null) instance = new FocusGuard(ctx.getApplicationContext());
        return instance;
    }

    private final Context app;
    private final SharedPreferences prefs;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final FocusGuardCore core = new FocusGuardCore();
    /** Видимые активити приложения: экран будильника поверх — не уход */
    private final Set<Activity> visible = Collections.newSetFromMap(new WeakHashMap<>());
    private WeakReference<Activity> main = new WeakReference<>(null);
    private WeakReference<FocusGuardPlugin> plugin = new WeakReference<>(null);

    private String warnTitle = "", warnBody = "", channelName = "";
    /** В этой фазе нужно закрепление */
    private boolean pin;
    /** Закрепление просили мы (открепляем только своё), видели ли экран закреплённым, когда просили */
    private boolean asked, seen;
    private long askedEl;
    /** С какого момента (uptimeMillis) закрепление больше не нужно; 0 — нужно */
    private long freeUp;
    /** Отсутствие, о котором JS ещё не знает */
    private JSONObject last;

    private boolean listening, warned, dreaming;
    private int token, unpinTries;

    private FocusGuard(Context app) {
        this.app = app;
        prefs = app.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
        restore();
        if (app instanceof Application) ((Application) app).registerActivityLifecycleCallbacks(this);
        if (core.active) listen(true);
    }

    /** Новый мост WebView: запуск приложения или пересоздание активити — до её onStart */
    void attach(FocusGuardPlugin p) {
        plugin = new WeakReference<>(p);
        main = new WeakReference<>(p.getActivity());
        scheduleExpire();
    }

    // ---------- Команды приложения ----------

    void start(long endAt, boolean pin, long graceMs, String title, String body, String channel, PinResult result) {
        long wall = System.currentTimeMillis(), el = SystemClock.elapsedRealtime();
        if (endAt <= wall) {
            stop();
            result.done(false);
            return;
        }
        int my = ++token;
        endWatch();
        // незабранное отсутствие другой фазы уже никому не нужно
        if (last != null && last.optLong("endAt") != endAt) last = null;
        core.begin(endAt, graceMs, wall, el);
        this.pin = pin;
        warnTitle = title;
        warnBody = body;
        channelName = channel;
        save();
        listen(true);
        scheduleExpire();
        // фазу начали, когда приложение не на экране, — это уже отсутствие
        if (visible.isEmpty()) leave();
        if (pin) startPin(my, result);
        else {
            unpin();
            result.done(false);
        }
    }

    void stop() {
        token++;
        endWatch();
        core.clear();
        pin = false;
        save();
        listen(false);
        handler.removeCallbacks(expireRun);
        unpin();
    }

    boolean pinned() {
        ActivityManager am = (ActivityManager) app.getSystemService(Context.ACTIVITY_SERVICE);
        return am != null && am.getLockTaskModeState() != ActivityManager.LOCK_TASK_MODE_NONE;
    }

    JSONObject takeLast() {
        JSONObject l = last;
        if (l == null) return null;
        last = null;
        save();
        // данные восстановлены из старой копии или часы перевели — не про эту сессию
        return Math.abs(System.currentTimeMillis() - l.optLong("endAt")) > LAST_MAX_AGE_MS ? null : l;
    }

    /** Зазвонило напоминание-будильник: на закреплённом экране его не показать и не выключить */
    static void onAlarm() {
        // без get(): будильник звонит и до разблокировки после перезагрузки, когда настройки ещё недоступны
        FocusGuard g;
        synchronized (FocusGuard.class) {
            g = instance;
        }
        if (g != null && g.asked && g.pinned()) g.releasePin();
    }

    // ---------- Закрепление экрана ----------

    /** Открепить посреди фазы; уход из приложения по-прежнему замечаем */
    private void releasePin() {
        pin = false;
        save();
        unpin();
    }

    /** Звонок уже шёл, когда закрепляли экран, — человек знал о нём */
    private boolean calling;

    /** Входящий звонок на закреплённом экране звенит, но его окно система не показывает и ответить нельзя — открепляем */
    private final Runnable callRun = new Runnable() {
        @Override
        public void run() {
            if (!pin || !asked || !core.active) return;
            if (!inCall()) calling = false;
            else if (!calling && pinned()) {
                releasePin();
                return;
            }
            handler.postDelayed(this, 1000);
        }
    };

    private void watchCalls() {
        handler.removeCallbacks(callRun);
        calling = inCall();
        callRun.run();
    }

    private void startPin(int my, PinResult result) {
        Activity a = main.get();
        if (pinned()) {
            // уже закреплён: нами (фаза продолжается) или самим человеком — тогда открепляет он сам
            if (asked) {
                seen = true;
                save();
                watchCalls();
            }
            result.done(true);
            return;
        }
        if (a == null || a.isFinishing() || !visible.contains(a)) {
            result.done(false);
            return;
        }
        asked = true;
        seen = false;
        freeUp = 0;
        askedEl = SystemClock.elapsedRealtime();
        save();
        try {
            a.startLockTask();
        } catch (RuntimeException e) {
            // закрепление запрещено на этом устройстве
            asked = false;
            save();
            result.done(false);
            return;
        }
        watchCalls();
        waitPin(my, a, false, 0, result);
    }

    /**
     * Ждём ответа на системный вопрос. Если его окно забирает фокус, отказ виден сразу: фокус вернулся, а экран не закреплён;
     * на новых Android фокус остаётся у нас — тогда ждём PIN_WAIT_MS
     */
    private void waitPin(int my, Activity a, boolean lost, long backEl, PinResult result) {
        handler.postDelayed(() -> {
            if (my != token) {
                result.done(false);
                return;
            }
            if (pinned()) {
                seen = true;
                save();
                result.done(true);
                return;
            }
            long el = SystemClock.elapsedRealtime();
            boolean focus = a.hasWindowFocus();
            long back = !focus || !lost ? 0 : backEl == 0 ? el : backEl;
            if ((back != 0 && el - back > 1500) || el - askedEl > PIN_WAIT_MS) result.done(false);
            else waitPin(my, a, lost || !focus, back, result);
        }, 250);
    }

    /** Открепить, если закрепляли мы и это больше не нужно; повторяем, пока система не подтвердит */
    private void unpin() {
        unpinTries = 0;
        handler.removeCallbacks(unpinRun);
        unpinRun.run();
    }

    private final Runnable unpinRun = new Runnable() {
        @Override
        public void run() {
            if (!asked || (pin && core.active && !core.expired(SystemClock.elapsedRealtime()))) {
                freeUp = 0;
                return;
            }
            long up = SystemClock.uptimeMillis();
            if (freeUp == 0) freeUp = up;
            if (pinned()) {
                if (!seen) {
                    seen = true;
                    save();
                }
                Activity a = main.get();
                // активити нет — открепим, как только она появится (onActivityResumed)
                if (a == null || ++unpinTries > 20) return;
                try {
                    a.stopLockTask();
                } catch (RuntimeException ignored) {
                    // закреплено не нами или уже откреплено
                }
            } else if (seen || up - freeUp > PIN_LATE_MS) {
                asked = seen = false;
                freeUp = 0;
                save();
                return;
            }
            handler.postDelayed(this, 1000);
        }
    };

    private final Runnable expireRun = this::checkExpired;

    private void scheduleExpire() {
        handler.removeCallbacks(expireRun);
        if (core.active) handler.postDelayed(expireRun, Math.max(0, core.endEl - SystemClock.elapsedRealtime()) + 50);
    }

    /** Фаза кончилась — открепить. Таймер спит вместе с телефоном, поэтому проверяем и при включении экрана */
    private void checkExpired() {
        if (!core.active) return;
        if (!core.expired(SystemClock.elapsedRealtime())) {
            scheduleExpire();
            return;
        }
        handler.removeCallbacks(expireRun);
        if (core.away) {
            // ещё не вернулся: досчитать уход до конца фазы, а сообщить о нём при возвращении
            check(state());
        } else {
            core.clear();
            pin = false;
            listen(false);
            save();
        }
        unpin();
    }

    // ---------- Уход ----------

    /** Погас экран, идёт звонок или человек пользуется телефоном */
    private int state() {
        PowerManager pm = (PowerManager) app.getSystemService(Context.POWER_SERVICE);
        // заставка на зарядке — тоже «экран погас»
        if (dreaming || (pm != null && !pm.isInteractive())) return FocusGuardCore.SCREEN;
        if (inCall()) return FocusGuardCore.CALL;
        KeyguardManager km = (KeyguardManager) app.getSystemService(Context.KEYGUARD_SERVICE);
        return km != null && km.isKeyguardLocked() ? FocusGuardCore.SCREEN : FocusGuardCore.REAL;
    }

    /** Звонит или идёт разговор (и в мессенджере) — по режиму звука, без READ_PHONE_STATE */
    private boolean inCall() {
        AudioManager am = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
        return am != null && am.getMode() > AudioManager.MODE_NORMAL;
    }

    private void leave() {
        if (!core.leave(state(), System.currentTimeMillis(), SystemClock.elapsedRealtime())) return;
        warned = false;
        save();
        if (core.seg == FocusGuardCore.REAL) setAlarm();
        check(core.seg);
    }

    private final Runnable poll = () -> check(state());

    /** Учесть время до этого момента и решить, что делать дальше */
    private void check(int state) {
        handler.removeCallbacks(poll);
        if (!core.away) return;
        long el = SystemClock.elapsedRealtime();
        int before = core.seg;
        boolean hit = core.sample(state, el);
        if (hit || state != before) save();
        if (hit) cancelDone();
        if (core.violated() || core.expired(el)) {
            // фаза кончилась вовремя — «Вернитесь, иначе планета рассыплется» уже неправда
            if (!core.violated()) hideWarn();
            cancelAlarm();
            return;
        }
        if (state == FocusGuardCore.REAL) {
            if (before != state) setAlarm();
            if (!warned && core.realMs >= WARN_AFTER_MS) showWarn();
            handler.postDelayed(poll, Math.max(50, Math.min(500, core.graceMs - core.realMs + 20)));
        } else {
            if (before == FocusGuardCore.REAL) {
                hideWarn();
                cancelAlarm();
            }
            // таймер не будит спящий телефон; включение экрана придёт отдельно
            handler.postDelayed(poll, state == FocusGuardCore.CALL ? 1000 : 10000);
        }
    }

    private void returned() {
        if (!core.away) return;
        long endAt = core.endAt;
        FocusGuardCore.Away a = core.finish(SystemClock.elapsedRealtime());
        endWatch();
        checkExpired();
        if (a != null) {
            JSONObject o = new JSONObject();
            try {
                o.put("from", a.from).put("to", a.to).put("excused", a.excused).put("endAt", endAt);
            } catch (JSONException ignored) {
                // числа и логическое — не бывает
            }
            FocusGuardPlugin p = plugin.get();
            // приложение только запускается — оно заберёт отсутствие через takeLastAway
            if (p == null || !p.sendAway(o)) last = o;
        }
        save();
    }

    /** Больше не следим за отсутствием: убрать уведомление и будильник */
    private void endWatch() {
        handler.removeCallbacks(poll);
        hideWarn();
        cancelAlarm();
    }

    /** Отменить «Помодоро завершён»: тот же PendingIntent и запись, что у плагина LocalNotifications (его cancel()) */
    private void cancelDone() {
        try {
            int flags = PendingIntent.FLAG_NO_CREATE | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0);
            PendingIntent pi = PendingIntent.getBroadcast(app, DONE_NID, new Intent(app, TimedNotificationPublisher.class), flags);
            AlarmManager am = (AlarmManager) app.getSystemService(Context.ALARM_SERVICE);
            if (pi != null) {
                if (am != null) am.cancel(pi);
                pi.cancel();
            }
            // иначе после перезагрузки плагин поставил бы его снова
            new NotificationStorage(app).deleteNotification(String.valueOf(DONE_NID));
        } catch (RuntimeException ignored) {
            // JS отменит при возвращении
        }
    }

    private void showWarn() {
        warned = true;
        NotificationManager nm = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm == null || warnTitle.isEmpty()) return;
        Notification.Builder b;
        if (Build.VERSION.SDK_INT >= 26) {
            // повторное создание только обновляет название канала (сменили язык)
            NotificationChannel ch = new NotificationChannel(CHANNEL, channelName.isEmpty() ? warnTitle : channelName, NotificationManager.IMPORTANCE_HIGH);
            ch.setShowBadge(false);
            nm.createNotificationChannel(ch);
            b = new Notification.Builder(app, CHANNEL);
        } else {
            b = new Notification.Builder(app).setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
        }
        b.setSmallIcon(R.drawable.ic_stat_supermind)
            .setContentTitle(warnTitle)
            .setContentText(warnBody)
            .setStyle(new Notification.BigTextStyle().bigText(warnBody))
            .setCategory(Notification.CATEGORY_REMINDER)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setContentIntent(FocusLivePlugin.openIntent(app));
        try {
            nm.notify(NID, b.build());
        } catch (SecurityException ignored) {
            // нет разрешения на уведомления
        }
    }

    private void hideWarn() {
        warned = false;
        NotificationManager nm = (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.cancel(NID);
    }

    // ---------- Запасной будильник: процесс закрыли или заморозили ----------

    private PendingIntent alarmIntent(int flag) {
        Intent i = new Intent(app, Receiver.class).setAction("app.twomind.mindmap.focus.GUARD");
        return PendingIntent.getBroadcast(app, 9120, i, flag | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Разбудить к концу льготного времени */
    private void setAlarm() {
        AlarmManager am = (AlarmManager) app.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        long at = SystemClock.elapsedRealtime() + Math.max(0, core.graceMs - core.realMs) + 1000;
        PendingIntent pi = alarmIntent(PendingIntent.FLAG_UPDATE_CURRENT);
        try {
            if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) am.setExactAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pi);
            else am.setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME_WAKEUP, at, pi);
        } catch (RuntimeException ignored) {
            // разрешение отозвали или слишком много будильников — остаётся проверка в самом процессе
        }
    }

    private void cancelAlarm() {
        PendingIntent pi = alarmIntent(PendingIntent.FLAG_NO_CREATE);
        if (pi == null) return;
        AlarmManager am = (AlarmManager) app.getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.cancel(pi);
        pi.cancel();
    }

    public static class Receiver extends BroadcastReceiver {
        @Override
        public void onReceive(Context ctx, Intent intent) {
            FocusGuard g = get(ctx);
            g.checkExpired();
            g.check(g.state());
        }
    }

    // ---------- Экран ----------

    private final BroadcastReceiver screen = new BroadcastReceiver() {
        @Override
        public void onReceive(Context ctx, Intent intent) {
            String a = intent.getAction();
            if (a == null) return;
            if (Intent.ACTION_DREAMING_STARTED.equals(a)) dreaming = true;
            else if (Intent.ACTION_DREAMING_STOPPED.equals(a) || Intent.ACTION_USER_PRESENT.equals(a)) dreaming = false;
            checkExpired();
            if (Intent.ACTION_SCREEN_OFF.equals(a)) check(FocusGuardCore.SCREEN);
            // разблокировал, а SuperMind не открылся — с этого момента настоящий уход
            else if (Intent.ACTION_USER_PRESENT.equals(a)) check(inCall() ? FocusGuardCore.CALL : FocusGuardCore.REAL);
            else check(state());
        }
    };

    private void listen(boolean on) {
        if (on == listening) return;
        listening = on;
        if (!on) {
            dreaming = false;
            app.unregisterReceiver(screen);
            return;
        }
        IntentFilter f = new IntentFilter(Intent.ACTION_SCREEN_OFF);
        f.addAction(Intent.ACTION_SCREEN_ON);
        f.addAction(Intent.ACTION_USER_PRESENT);
        f.addAction(Intent.ACTION_DREAMING_STARTED);
        f.addAction(Intent.ACTION_DREAMING_STOPPED);
        // всё это шлёт только система
        if (Build.VERSION.SDK_INT >= 33) app.registerReceiver(screen, f, Context.RECEIVER_NOT_EXPORTED);
        else app.registerReceiver(screen, f);
    }

    // ---------- Активити ----------

    @Override
    public void onActivityStarted(Activity a) {
        // окно записи из виджета — поверх главного экрана: человек всё равно ушёл из приложения
        if (a instanceof QuickEntryActivity) return;
        visible.add(a);
        if (!(a instanceof MainActivity)) return;
        main = new WeakReference<>(a);
        returned();
    }

    @Override
    public void onActivityResumed(Activity a) {
        if (!(a instanceof MainActivity)) return;
        main = new WeakReference<>(a);
        checkExpired();
        unpin();
    }

    @Override
    public void onActivityStopped(Activity a) {
        if (a instanceof QuickEntryActivity) return;
        visible.remove(a);
        // активити пересоздаётся (сменили язык, размер шрифта) — никто не уходил
        if (visible.isEmpty() && !a.isChangingConfigurations()) leave();
    }

    @Override
    public void onActivityDestroyed(Activity a) {
        visible.remove(a);
    }

    @Override
    public void onActivityCreated(Activity a, Bundle b) {}

    @Override
    public void onActivityPaused(Activity a) {}

    @Override
    public void onActivitySaveInstanceState(Activity a, Bundle b) {}

    // ---------- Хранение ----------

    private int boot() {
        return Settings.Global.getInt(app.getContentResolver(), Settings.Global.BOOT_COUNT, 0);
    }

    private void save() {
        if (!core.active && !asked && last == null) {
            if (prefs.contains(KEY)) prefs.edit().remove(KEY).commit();
            return;
        }
        JSONObject o = new JSONObject();
        try {
            o.put("boot", boot()).put("asked", asked).put("seen", seen).put("askedEl", askedEl);
            if (last != null) o.put("last", last);
            if (core.active) {
                o.put("endAt", core.endAt).put("endEl", core.endEl).put("grace", core.graceMs)
                    .put("startWall", core.startWall).put("startEl", core.startEl)
                    .put("pin", pin).put("title", warnTitle).put("body", warnBody).put("channel", channelName);
                if (core.away) {
                    o.put("leftWall", core.leftWall).put("leftEl", core.leftEl).put("seg", core.seg).put("segEl", core.segEl)
                        .put("realMs", core.realMs).put("realEl", core.realEl).put("pauseEl", core.pauseEl)
                        .put("excusedSeen", core.excusedSeen).put("violatedEl", core.violatedEl);
                }
            }
        } catch (JSONException ignored) {
            return;
        }
        // сразу на диск: процесс могут закрыть в следующую секунду
        prefs.edit().putString(KEY, o.toString()).commit();
    }

    private void restore() {
        String raw = prefs.getString(KEY, null);
        if (raw == null) return;
        try {
            JSONObject o = new JSONObject(raw);
            boolean rebooted = o.optInt("boot") != boot();
            // после перезагрузки закрепления уже нет
            asked = o.optBoolean("asked") && !rebooted;
            seen = o.optBoolean("seen") && !rebooted;
            askedEl = o.optLong("askedEl");
            last = o.optJSONObject("last");
            if (!o.has("endAt")) return;
            core.active = true;
            core.endAt = o.getLong("endAt");
            core.endEl = o.getLong("endEl");
            core.graceMs = o.getLong("grace");
            core.startWall = o.getLong("startWall");
            core.startEl = o.getLong("startEl");
            pin = o.optBoolean("pin") && !rebooted;
            warnTitle = o.optString("title");
            warnBody = o.optString("body");
            channelName = o.optString("channel");
            if (o.has("leftEl")) {
                core.away = true;
                core.leftWall = o.getLong("leftWall");
                core.leftEl = o.getLong("leftEl");
                core.seg = o.getInt("seg");
                core.segEl = o.getLong("segEl");
                core.realMs = o.getLong("realMs");
                core.realEl = o.getLong("realEl");
                core.pauseEl = o.getLong("pauseEl");
                core.excusedSeen = o.getBoolean("excusedSeen");
                core.violatedEl = o.getLong("violatedEl");
            }
            if (rebooted) core.rebase(System.currentTimeMillis(), SystemClock.elapsedRealtime());
        } catch (JSONException e) {
            core.clear();
        }
    }
}
