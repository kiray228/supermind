package app.twomind.mindmap;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.text.SpannableString;
import android.text.Spanned;
import android.text.style.RelativeSizeSpan;
import android.util.SizeF;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.Calendar;
import java.util.Collections;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Виджет «SuperMind — Сегодня»: просроченные и задачи на сегодня — сколько помещается по высоте (WidgetCore.plan),
 * привычки, кнопка «+» (окно QuickEntryActivity поверх главного экрана).
 * Данные присылает приложение (WidgetBridge.update); дата «сегодня» считается здесь, поэтому
 * виджет остаётся верным после полуночи, даже если приложение не открывали.
 * Нажатие на кружок ставит выполнение в очередь — приложение применит его при запуске.
 */
public class TodayWidget extends AppWidgetProvider {

    static final String PREFS = "sm_widget";
    private static final String KEY_DATA = "data";
    private static final String KEY_PENDING = "pending";
    private static final String KEY_RECENT = "recentDone";
    private static final String KEY_RECENT_HABITS = "recentHabits";
    /** Новые записи и переносы (add_task, add_tx, move_overdue), которые приложение забрало, но ещё не прислало в данных */
    private static final String KEY_RECENT_ACTIONS = "recentActions";
    static final String ACTION_COMPLETE = "app.twomind.mindmap.widget.COMPLETE";
    static final String ACTION_MOVE_OVERDUE = "app.twomind.mindmap.widget.MOVE_OVERDUE";
    /** «Отменить» на полоске и конец её показа */
    static final String ACTION_UNDO = "app.twomind.mindmap.widget.UNDO";
    static final String ACTION_UNDO_END = "app.twomind.mindmap.widget.UNDO_END";
    /** Полоски «Отменить»: в «Сегодня» — задача из окна записи и «На сегодня», в «Финансах» — трата */
    static final String KIND_TODAY = "today", KIND_FINANCE = "finance";
    private static final String KEY_BAR = "undoBar.";
    static final String EXTRA_ACTION = "sm_action";
    /** Действия, меняющие данные: в них — метка владельца (own), чтобы записи одного человека не достались другому */
    private static final Set<String> OWNED = new HashSet<>(Arrays.asList("add_task", "add_tx", "move_overdue", "complete", "habit"));
    /** Из них показываются в виджетах до того, как их учтёт приложение; у всех есть uid */
    private static final Set<String> SHOWN = new HashSet<>(Arrays.asList("add_task", "add_tx", "move_overdue"));
    /** В этом процессе очередь уже забирали */
    private static boolean drained;

    // ---------- Хранилище ----------

    private static SharedPreferences prefs(Context ctx) {
        return ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    static synchronized void saveData(Context ctx, String json) {
        // свежие данные приложения уже учитывают применённые действия
        prefs(ctx).edit().putString(KEY_DATA, json).remove(KEY_RECENT).remove(KEY_RECENT_HABITS).remove(KEY_RECENT_ACTIONS).commit();
        Lang.onData(ctx, json);
    }

    private static JSONArray list(SharedPreferences p, String key) {
        try {
            return new JSONArray(p.getString(key, "[]"));
        } catch (JSONException e) {
            return new JSONArray();
        }
    }

    /**
     * Действие — в очередь; сразу на диск. Очередь не обрезается: ни одна запись не теряется.
     * Действие с тем же uid второй раз не добавляется. false — записать не удалось.
     */
    static synchronized boolean queue(Context ctx, JSONObject action) {
        SharedPreferences p = prefs(ctx);
        JSONArray list = list(p, KEY_PENDING);
        JSONArray taken = list(p, KEY_RECENT_ACTIONS);
        String uid = action.optString("uid");
        if (!uid.isEmpty()) {
            if (hasUid(taken, uid)) return true;
            // уже в очереди, но прошлая запись на диск могла не удаться (в памяти она остаётся) — записать ещё раз
            if (hasUid(list, uid)) return p.edit().putString(KEY_PENDING, list.toString()).commit();
        }
        try {
            if (OWNED.contains(action.optString("type")) && !action.has("own")) {
                String own = owner(SmWidgets.data(ctx));
                if (!own.isEmpty()) action.put("own", own);
            }
            if ("complete".equals(action.optString("type"))) {
                String id = action.optString("id");
                list = withoutMove(list, id);
                // отметили только что добавленную задачу — отменять её добавление уже незачем (как на iPhone)
                WidgetCore.Bar bar = bar(p, KIND_TODAY);
                if (bar != null && "add_task".equals(bar.what) && id.equals("w-" + bar.uid)) p.edit().remove(KEY_BAR + KIND_TODAY).commit();
                // этот перенос приложение уже забрало: выполняется повтор нового дня, прежнего уже нет
                String to = movedTo(taken, id, action.optString("date"));
                if (to != null) action.put("date", to);
            }
        } catch (JSONException ignored) {
            // строки — не бывает
        }
        list.put(action);
        return p.edit().putString(KEY_PENDING, list.toString()).commit();
    }

    private static boolean hasUid(JSONArray list, String uid) {
        for (int i = 0; i < list.length(); i++) {
            JSONObject o = list.optJSONObject(i);
            if (o != null && uid.equals(o.optString("uid"))) return true;
        }
        return false;
    }

    /**
     * Перенесли из виджета и сразу выполнили: перенос этой задачи уже не нужен. Иначе у повторяющейся он
     * стал бы отдельной задачей, а «выполнено» досталось бы серии.
     */
    private static JSONArray withoutMove(JSONArray list, String id) throws JSONException {
        JSONArray out = new JSONArray();
        for (int i = 0; i < list.length(); i++) {
            JSONObject o = list.optJSONObject(i);
            JSONArray ids = o != null && "move_overdue".equals(o.optString("type")) ? o.optJSONArray("ids") : null;
            if (ids != null) {
                JSONArray rest = new JSONArray();
                for (int k = 0; k < ids.length(); k++) if (!id.equals(ids.optString(k))) rest.put(ids.optString(k));
                if (rest.length() == 0) continue;
                o.put("ids", rest);
            }
            out.put(list.get(i));
        }
        return out;
    }

    /** День, на который задача перенесена действиями из списка; null — переноса нет */
    private static String movedTo(JSONArray list, String id, String date) {
        String to = null;
        for (int i = 0; i < list.length(); i++) {
            JSONObject o = list.optJSONObject(i);
            JSONArray ids = o != null && "move_overdue".equals(o.optString("type")) ? o.optJSONArray("ids") : null;
            for (int k = 0; ids != null && k < ids.length(); k++) {
                String day = o.optString("to");
                if (id.equals(ids.optString(k)) && !date.isEmpty() && date.compareTo(day) < 0) to = date = day;
            }
        }
        return to;
    }

    /** Чьи данные в виджете: метка из приложения без личных данных; пусто — приложение её не присылало */
    static String owner(JSONObject data) {
        return data == null || data.isNull("own") ? "" : data.optString("own");
    }

    /** Что отдать приложению: действия по порядку и через сколько мс закроется полоска, которая держит остальные */
    static final class Drain {
        JSONArray actions = new JSONArray();
        long wait;
        /** забрано действие, у которого была полоска «Отменить», — виджеты перерисовать */
        boolean barGone;
    }

    /**
     * Забрать очередь действий. Выполненные задачи и новые записи остаются учтёнными в виджете до следующего update.
     * Update приходит, когда приложение всё сохранило. Если процесс закрыли раньше, записи с uid отдаются ещё раз
     * при следующем запуске: повтор безопасен — у записи тот же id.
     * Приложение в фоне (all = false) не забирает действие, которое ещё можно отменить в виджете, и записи задач и трат
     * после него (порядок не меняется; независимые — фокус, привычки — проходят): их оно заберёт, когда полоска закроется
     * или приложение откроют. Открытое приложение (all) забирает всё. Полоска забранного действия убирается здесь же,
     * той же записью на диск: «Отменить» после этого уже не сработает и не покажется успешным.
     * Записать не удалось — очередь не тронута и приложению ничего не отдаётся (иначе применило бы то, что ещё можно отменить).
     */
    static synchronized Drain drainPending(Context ctx, boolean all) {
        SharedPreferences p = prefs(ctx);
        JSONArray list = list(p, KEY_PENDING);
        List<WidgetCore.Act> queue = acts(list);
        String own = owner(SmWidgets.data(ctx));
        long now = System.currentTimeMillis();
        List<WidgetCore.Bar> bars = bars(p);
        WidgetCore.Take plan = WidgetCore.take(queue, bars, own, now, all);
        Set<String> recent = new HashSet<>(p.getStringSet(KEY_RECENT, Collections.<String>emptySet()));
        // отметки привычек тоже видны до следующего update — виджет не «откатывается»
        JSONArray habits = list(p, KEY_RECENT_HABITS);
        JSONArray actions = list(p, KEY_RECENT_ACTIONS);
        Drain d = new Drain();
        JSONArray out = new JSONArray(), taken = new JSONArray(), rest = new JSONArray();
        if (!drained) for (int i = 0; i < actions.length(); i++) out.put(actions.opt(i));
        for (int i = 0; i < list.length(); i++) {
            if (!plan.give[i]) {
                rest.put(list.opt(i));
                continue;
            }
            out.put(list.opt(i));
            taken.put(list.opt(i));
            JSONObject o = list.optJSONObject(i);
            if (o == null) continue;
            String type = o.optString("type");
            if ("habit".equals(type)) habits.put(o);
            else if (SHOWN.contains(type) && !o.optString("uid").isEmpty()) actions.put(o);
        }
        recent.addAll(completedIds(taken));
        SharedPreferences.Editor e = p.edit().putString(KEY_PENDING, rest.toString()).putStringSet(KEY_RECENT, recent)
            .putString(KEY_RECENT_HABITS, habits.toString()).putString(KEY_RECENT_ACTIONS, actions.toString());
        // полоска забранного действия — даже истёкшая, но ещё нарисованная (будильник может опоздать) — уходит
        boolean barGone = false;
        for (String kind : new String[] { KIND_TODAY, KIND_FINANCE }) {
            WidgetCore.Bar b = bar(p, kind);
            if (b != null && plan.bars.contains(b.uid)) {
                e.remove(KEY_BAR + kind);
                barGone = true;
            }
        }
        if (!e.commit()) {
            // ничего не забрано: очередь, полоски и «Отменить» — как были; приложение попробует снова через несколько секунд
            d.wait = Math.max(WidgetCore.wait(bars, queue, own, now), 5_000);
            return d;
        }
        drained = true;
        d.actions = out;
        d.barGone = barGone;
        d.wait = plan.wait;
        return d;
    }

    /** Новые записи и переносы этого же владельца, которых ещё нет в данных приложения, — по порядку */
    static synchronized List<JSONObject> shownActions(Context ctx, JSONObject data) {
        SharedPreferences p = prefs(ctx);
        String own = owner(data);
        List<JSONObject> out = new ArrayList<>();
        for (String key : new String[] { KEY_RECENT_ACTIONS, KEY_PENDING }) {
            JSONArray list = list(p, key);
            for (int i = 0; i < list.length(); i++) {
                JSONObject o = list.optJSONObject(i);
                if (o != null && SHOWN.contains(o.optString("type")) && !o.optString("uid").isEmpty() && (!o.has("own") || own.equals(o.optString("own")))) out.add(o);
            }
        }
        return out;
    }

    /** То же как действия ядра */
    static List<WidgetCore.Act> shownActs(Context ctx, JSONObject data) {
        List<WidgetCore.Act> out = new ArrayList<>();
        for (JSONObject o : shownActions(ctx, data)) out.add(act(o));
        return out;
    }

    /** Невыполненные задачи с датой: данные приложения плюс добавленное и перенесённое из виджета */
    static List<WidgetCore.Task> tasks(Context ctx, JSONObject data) {
        List<WidgetCore.Task> base = new ArrayList<>();
        JSONArray tasks = data != null ? data.optJSONArray("tasks") : null;
        if (tasks == null) return base;
        for (int i = 0; i < tasks.length(); i++) {
            JSONObject o = tasks.optJSONObject(i);
            if (o == null) continue;
            WidgetCore.Task t = new WidgetCore.Task();
            t.id = o.optString("id");
            t.date = t.origDate = o.optString("d");
            if (t.id.isEmpty() || t.date.isEmpty()) continue;
            t.title = o.optString("t");
            t.time = o.optString("tm", "");
            t.duration = o.optInt("du", 0);
            t.priority = o.optInt("p", 0);
            base.add(t);
        }
        return WidgetCore.tasks(base, shownActs(ctx, data), hiddenIds(ctx));
    }

    // ---------- Действия ядра и полоска «Отменить» ----------

    /** Запись очереди → действие ядра (сама запись — в raw) */
    static WidgetCore.Act act(Object item) {
        WidgetCore.Act a = new WidgetCore.Act();
        a.raw = item;
        if (!(item instanceof JSONObject)) return a;
        JSONObject o = (JSONObject) item;
        a.type = o.optString("type");
        a.uid = o.optString("uid");
        a.own = o.isNull("own") ? "" : o.optString("own");
        a.src = o.optString("src");
        a.id = o.optString("id");
        a.title = o.optString("title");
        a.date = o.optString("date");
        a.to = o.optString("to");
        double v = o.optDouble("amount", 0);
        a.amount = Double.isNaN(v) ? 0 : v;
        JSONArray ids = o.optJSONArray("ids");
        for (int i = 0; ids != null && i < ids.length(); i++) a.ids.add(ids.optString(i));
        return a;
    }

    private static List<WidgetCore.Act> acts(JSONArray list) {
        List<WidgetCore.Act> out = new ArrayList<>();
        for (int i = 0; i < list.length(); i++) out.add(act(list.opt(i)));
        return out;
    }

    private static JSONArray toJson(List<WidgetCore.Act> acts) {
        JSONArray out = new JSONArray();
        for (WidgetCore.Act a : acts) {
            if (a.edited && a.raw instanceof JSONObject) {
                try {
                    ((JSONObject) a.raw).put("ids", new JSONArray(a.ids));
                } catch (JSONException ignored) {
                    // строки — не бывает
                }
            }
            out.put(a.raw);
        }
        return out;
    }

    private static WidgetCore.Bar bar(SharedPreferences p, String kind) {
        String raw = p.getString(KEY_BAR + kind, null);
        if (raw == null) return null;
        try {
            JSONObject o = new JSONObject(raw);
            WidgetCore.Bar b = new WidgetCore.Bar();
            b.what = o.optString("what");
            b.uid = o.optString("uid");
            b.own = o.optString("own");
            b.text = o.optString("text");
            b.tomorrow = o.optBoolean("tomorrow");
            b.until = o.optLong("until");
            return b;
        } catch (JSONException e) {
            return null;
        }
    }

    private static List<WidgetCore.Bar> bars(SharedPreferences p) {
        List<WidgetCore.Bar> out = new ArrayList<>();
        for (String kind : new String[] { KIND_TODAY, KIND_FINANCE }) {
            WidgetCore.Bar b = bar(p, kind);
            if (b != null) out.add(b);
        }
        return out;
    }

    /** Действие только что записано: показать в виджете kind полоску «Отменить» (новая заменяет прежнюю) */
    static void showBar(Context ctx, String kind, JSONObject action, String text, boolean tomorrow) {
        WidgetCore.Bar b = WidgetCore.bar(act(action), text, tomorrow, System.currentTimeMillis());
        try {
            JSONObject o = new JSONObject().put("what", b.what).put("uid", b.uid).put("own", b.own).put("text", b.text)
                .put("tomorrow", b.tomorrow).put("until", b.until);
            synchronized (TodayWidget.class) {
                prefs(ctx).edit().putString(KEY_BAR + kind, o.toString()).commit();
            }
        } catch (JSONException ignored) {
            // строки — не бывает
        }
        scheduleUndoEnd(ctx);
    }

    /** Полоска, которую сейчас видно в виджете kind; null — нет */
    static synchronized WidgetCore.Bar visibleBar(Context ctx, String kind, JSONObject data) {
        SharedPreferences p = prefs(ctx);
        WidgetCore.Bar b = bar(p, kind);
        return WidgetCore.visible(b, acts(list(p, KEY_PENDING)), owner(data), System.currentTimeMillis()) ? b : null;
    }

    /** «Отменить»: убрать действие из очереди, если приложение его ещё не забрало. false — уже забрало */
    static synchronized boolean undo(Context ctx, String kind, String uid) {
        SharedPreferences p = prefs(ctx);
        SharedPreferences.Editor e = p.edit();
        WidgetCore.Bar b = bar(p, kind);
        // кнопка прежнего действия не убирает полоску нового
        if (b != null && b.uid.equals(uid)) e.remove(KEY_BAR + kind);
        List<WidgetCore.Act> rest = WidgetCore.undo(acts(list(p, KEY_PENDING)), uid, owner(SmWidgets.data(ctx)));
        if (rest != null) e.putString(KEY_PENDING, toJson(rest).toString());
        return e.commit() && rest != null;
    }

    /** Будильник на закрытие ближайшей полоски: перерисовать виджеты и отдать приложению отложенное */
    static void scheduleUndoEnd(Context ctx) {
        try {
            android.app.AlarmManager am = (android.app.AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            Intent i = new Intent(ctx, TodayWidget.class).setAction(ACTION_UNDO_END);
            PendingIntent pi = PendingIntent.getBroadcast(ctx, 8, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            long now = System.currentTimeMillis(), at = 0;
            List<WidgetCore.Bar> bars;
            synchronized (TodayWidget.class) {
                bars = bars(prefs(ctx));
            }
            for (WidgetCore.Bar b : bars) if (WidgetCore.open(b, now) && (at == 0 || b.until < at)) at = b.until;
            if (at == 0) {
                am.cancel(pi);
                return;
            }
            at += 500;
            // точно — если разрешено (это разрешение нужно будильникам задач); иначе система может задержать на минуту-другую
            if (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms()) am.setExact(android.app.AlarmManager.RTC_WAKEUP, at, pi);
            else am.set(android.app.AlarmManager.RTC_WAKEUP, at, pi);
        } catch (RuntimeException ignored) {
            // без будильника полоска закроется при следующей перерисовке, а приложение заберёт действия при открытии
        }
    }

    /** Убрать закрывшиеся полоски */
    private static synchronized void dropExpiredBars(Context ctx) {
        SharedPreferences p = prefs(ctx);
        SharedPreferences.Editor e = p.edit();
        long now = System.currentTimeMillis();
        for (String kind : new String[] { KIND_TODAY, KIND_FINANCE }) {
            WidgetCore.Bar b = bar(p, kind);
            if (b != null && !WidgetCore.open(b, now)) e.remove(KEY_BAR + kind);
        }
        e.commit();
    }

    /** Кнопка «Отменить» полоски */
    static PendingIntent undoIntent(Context ctx, String kind, String uid) {
        Intent i = new Intent(ctx, TodayWidget.class).setAction(ACTION_UNDO)
            .setData(Uri.parse("supermind-widget://undo/" + kind + "/" + Uri.encode(uid)))
            .putExtra("sm_kind", kind).putExtra("sm_uid", uid);
        return PendingIntent.getBroadcast(ctx, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Полоска «✓ … Отменить» внизу виджета; bar == null — спрятать */
    static void fillUndo(Context ctx, RemoteViews rv, String kind, WidgetCore.Bar bar, String title) {
        rv.setViewVisibility(R.id.w_undo, bar == null ? View.GONE : View.VISIBLE);
        if (bar == null) return;
        String undo = Lang.t(ctx, "Отменить", "Undo", "Болдырмау", "Deshacer");
        rv.setTextViewText(R.id.w_undo_text, title);
        rv.setTextViewText(R.id.w_undo_btn, undo);
        rv.setContentDescription(R.id.w_undo_btn, undo + ": " + title);
        rv.setOnClickPendingIntent(R.id.w_undo_btn, undoIntent(ctx, kind, bar.uid));
    }

    /** Подпись полоски «Сегодня» — как на iPhone (TodayHome.doneTitle); narrow — узкий виджет, подпись короче */
    static String undoTitle(Context ctx, WidgetCore.Bar b, boolean narrow) {
        String x = b.text;
        if (narrow && !b.tomorrow) {
            // места мало: галочка слева уже говорит, что готово
            return "move_overdue".equals(b.what) ? Lang.t(ctx, "Перенесено: " + x, "Moved: " + x, "Ауыстырылды: " + x, "Movida: " + x) : x;
        }
        if ("move_overdue".equals(b.what)) return Lang.t(ctx, "Перенесено на сегодня: " + x, "Moved to today: " + x, "Бүгінге ауыстырылды: " + x, "Movida a hoy: " + x);
        return b.tomorrow ? Lang.t(ctx, "На завтра: " + x, "Tomorrow: " + x, "Ертеңге: " + x, "Para mañana: " + x) : Lang.t(ctx, "Добавлено: " + x, "Added: " + x, "Қосылды: " + x, "Agregada: " + x);
    }

    /** Общие поля нового действия */
    static JSONObject newAction(String type, String uid) throws JSONException {
        return new JSONObject().put("type", type).put("uid", uid).put("at", System.currentTimeMillis());
    }

    /** Перенести все просроченные задачи на сегодня */
    private static void moveOverdue(Context ctx) {
        String today = ymd(Calendar.getInstance());
        List<String> ids = WidgetCore.overdueIds(tasks(ctx, SmWidgets.data(ctx)), today);
        // второе нажатие подряд: переносить уже нечего
        if (ids.isEmpty()) return;
        try {
            JSONObject a = newAction("move_overdue", UUID.randomUUID().toString()).put("ids", new JSONArray(ids)).put("to", today);
            if (queue(ctx, a)) showBar(ctx, KIND_TODAY, a, String.valueOf(ids.size()), false);
        } catch (JSONException ignored) {
        }
        refreshAll(ctx);
        CalendarWidget.refreshAll(ctx);
        WidgetBridgePlugin.notifyPending();
    }

    /** Отметки привычек, ещё не учтённые в данных приложения: «дата|id» → новое значение счётчика */
    static synchronized Map<String, Integer> habitOverrides(Context ctx) {
        SharedPreferences p = prefs(ctx);
        Map<String, Integer> out = new HashMap<>();
        for (String key : new String[] { KEY_RECENT_HABITS, KEY_PENDING }) {
            try {
                JSONArray list = new JSONArray(p.getString(key, "[]"));
                for (int i = 0; i < list.length(); i++) {
                    JSONObject o = list.optJSONObject(i);
                    if (o != null && "habit".equals(o.optString("type"))) out.put(o.optString("date") + "|" + o.optString("id"), o.optInt("n"));
                }
            } catch (JSONException ignored) {
            }
        }
        return out;
    }

    private static Set<String> completedIds(JSONArray list) {
        Set<String> ids = new HashSet<>();
        for (int i = 0; i < list.length(); i++) {
            JSONObject o = list.optJSONObject(i);
            if (o != null && "complete".equals(o.optString("type"))) ids.add(o.optString("id"));
        }
        return ids;
    }

    static synchronized Set<String> hiddenIds(Context ctx) {
        SharedPreferences p = prefs(ctx);
        Set<String> ids = new HashSet<>(p.getStringSet(KEY_RECENT, Collections.<String>emptySet()));
        try {
            ids.addAll(completedIds(new JSONArray(p.getString(KEY_PENDING, "[]"))));
        } catch (JSONException ignored) {
        }
        return ids;
    }

    /** Действия из intent активности: кнопки виджета (sm_action) и «Поделиться» (ACTION_SEND) */
    /** не больше стольких картинок за раз и такого размера каждая */
    private static final int MAX_SHARED_IMAGES = 10;
    private static final long MAX_SHARED_BYTES = 15L * 1024 * 1024;

    /**
     * Присланные картинки — копией в files/shared (ссылка content:// живёт недолго):
     * приложение прочитает их, вставит в заметку и удалит. Пути — относительно files.
     */
    /** Ссылки на присланные картинки из intent (быстро, в главном потоке) */
    static List<Uri> sharedUris(Intent intent) {
        List<Uri> uris = new ArrayList<>();
        try {
            if (Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
                ArrayList<Uri> list = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (list != null) uris.addAll(list);
            } else {
                Uri u = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (u != null) uris.add(u);
            }
            if (uris.isEmpty() && intent.getClipData() != null) {
                android.content.ClipData clip = intent.getClipData();
                for (int i = 0; i < clip.getItemCount(); i++) if (clip.getItemAt(i).getUri() != null) uris.add(clip.getItemAt(i).getUri());
            }
        } catch (RuntimeException ignored) {
            return new ArrayList<>();
        }
        return uris;
    }

    /**
     * Скопировать картинки (долго: фото из облака скачиваются) — только в фоновом потоке.
     * Принимаются только content:// чужих приложений, тип — со слов источника и только image/*.
     */
    static JSONArray copySharedImages(Context ctx, List<Uri> uris) {
        JSONArray out = new JSONArray();
        if (uris.isEmpty()) return out;
        java.io.File dir = new java.io.File(ctx.getFilesDir(), "shared");
        if (!dir.exists() && !dir.mkdirs()) return out;
        android.content.ContentResolver cr = ctx.getContentResolver();
        long stamp = System.currentTimeMillis();
        int n = 0;
        String ownAuthority = ctx.getPackageName() + ".fileprovider";
        for (Uri u : uris) {
            if (n >= MAX_SHARED_IMAGES) break;
            // file:// и наши собственные файлы — нельзя (иначе в заметку можно было бы «прислать» личные файлы приложения)
            if (u == null || !"content".equals(u.getScheme()) || ownAuthority.equals(u.getAuthority())) continue;
            String type;
            try {
                type = cr.getType(u);
            } catch (RuntimeException e) {
                continue;
            }
            if (type == null || !type.startsWith("image/")) continue;
            String ext = type.contains("png") ? "png" : type.contains("webp") ? "webp" : type.contains("gif") ? "gif" : type.contains("heic") || type.contains("heif") ? "heic" : "jpg";
            java.io.File f = new java.io.File(dir, stamp + "_" + n + "." + ext);
            long total = 0;
            boolean ok = true;
            try (java.io.InputStream in = cr.openInputStream(u)) {
                if (in == null) continue;
                try (java.io.OutputStream os = new java.io.FileOutputStream(f)) {
                    byte[] buf = new byte[64 * 1024];
                    int r;
                    while ((r = in.read(buf)) > 0) {
                        total += r;
                        if (total > MAX_SHARED_BYTES) {
                            ok = false;
                            break;
                        }
                        os.write(buf, 0, r);
                    }
                }
            } catch (Exception e) {
                ok = false;
            }
            if (!ok || total == 0) {
                //noinspection ResultOfMethodCallIgnored
                f.delete();
                continue;
            }
            try {
                JSONObject img = new JSONObject();
                img.put("path", "shared/" + f.getName());
                img.put("type", type);
                out.put(img);
                n++;
            } catch (JSONException ignored) {
            }
        }
        return out;
    }

    static void queueFromIntent(Context ctx, Intent intent) {
        try {
            if (Intent.ACTION_SEND.equals(intent.getAction()) || Intent.ACTION_SEND_MULTIPLE.equals(intent.getAction())) {
                CharSequence text = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
                String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
                final List<Uri> uris = sharedUris(intent);
                final boolean hasText = text != null && text.toString().trim().length() > 0;
                final String textStr = hasText ? text.toString() : "";
                final Context app = ctx.getApplicationContext();
                intent.removeExtra(Intent.EXTRA_TEXT);
                intent.removeExtra(Intent.EXTRA_STREAM);
                intent.setAction(Intent.ACTION_MAIN);
                if (!hasText && uris.isEmpty()) return;
                // картинки копируются в фоне (фото из облака скачиваются — в главном потоке приложение зависало),
                // потом действие встаёт в очередь и приложение получает сигнал
                new Thread(() -> {
                    try {
                        JSONArray images = copySharedImages(app, uris);
                        if (!hasText && images.length() == 0) return;
                        JSONObject o = new JSONObject();
                        o.put("type", "share");
                        o.put("text", textStr);
                        if (subject != null) o.put("title", subject);
                        if (images.length() > 0) o.put("images", images);
                        queue(app, o);
                        WidgetBridgePlugin.notifyPending();
                    } catch (JSONException | RuntimeException ignored) {
                    }
                }, "sm-share").start();
                return;
            }
            String a = intent.getStringExtra(EXTRA_ACTION);
            if (a == null) return;
            // «выполнить», «отметить привычку» и новые записи приходят только от наших виджетов и окна записи (без экспорта);
            // в запуске активности их мог бы подложить кто угодно
            if (OWNED.contains(a)) return;
            JSONObject o = new JSONObject();
            o.put("type", a);
            String id = intent.getStringExtra("sm_id");
            if (id != null) o.put("id", id);
            String view = intent.getStringExtra("sm_view");
            if (view != null) o.put("view", view);
            String date = intent.getStringExtra("sm_date");
            if (date != null) o.put("date", date);
            // виджет «Фокус»: «Начать» → {type:'focus', action:'start'}
            String focus = intent.getStringExtra("sm_focus");
            if (focus != null) o.put("action", focus);
            queue(ctx, o);
            intent.removeExtra(EXTRA_ACTION);
        } catch (JSONException | RuntimeException ignored) {
            // испорченные данные в intent — пропустить, не падать
        }
    }

    // ---------- Жизненный цикл виджета ----------

    @Override
    public void onUpdate(Context ctx, AppWidgetManager m, int[] ids) {
        for (int id : ids) render(ctx, m, id);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context ctx, AppWidgetManager m, int id, Bundle opts) {
        render(ctx, m, id);
    }

    @Override
    public void onReceive(Context ctx, Intent intent) {
        if (ACTION_COMPLETE.equals(intent.getAction())) {
            String id = intent.getStringExtra("sm_id");
            if (id != null) {
                try {
                    JSONObject o = newAction("complete", UUID.randomUUID().toString());
                    o.put("id", id);
                    String date = intent.getStringExtra("sm_date");
                    if (date != null) o.put("date", date);
                    queue(ctx, o);
                } catch (JSONException ignored) {
                }
                refreshAll(ctx);
                CalendarWidget.refreshAll(ctx);
                WidgetBridgePlugin.notifyPending();
            }
            return;
        }
        if (ACTION_MOVE_OVERDUE.equals(intent.getAction())) {
            moveOverdue(ctx);
            return;
        }
        if (ACTION_UNDO.equals(intent.getAction())) {
            String kind = intent.getStringExtra("sm_kind"), uid = intent.getStringExtra("sm_uid");
            if (kind == null || uid == null) return;
            undo(ctx, kind, uid);
            refreshAll(ctx);
            FinanceWidget.refreshAll(ctx);
            CalendarWidget.refreshAll(ctx);
            scheduleUndoEnd(ctx);
            return;
        }
        if (ACTION_UNDO_END.equals(intent.getAction())) {
            dropExpiredBars(ctx);
            refreshAll(ctx);
            FinanceWidget.refreshAll(ctx);
            scheduleUndoEnd(ctx);
            // приложение в фоне забирает то, что ждало конца полоски
            WidgetBridgePlugin.notifyPending();
            return;
        }
        if (SmWidgets.ACTION_TICK.equals(intent.getAction())) {
            SmWidgets.refreshAll(ctx);
            return;
        }
        super.onReceive(ctx, intent);
    }

    static void refreshAll(Context ctx) {
        AppWidgetManager m = AppWidgetManager.getInstance(ctx);
        int[] ids = m.getAppWidgetIds(new ComponentName(ctx, TodayWidget.class));
        for (int id : ids) render(ctx, m, id);
    }

    // ---------- Отрисовка ----------

    private static String ymd(Calendar c) {
        return SmWidgets.ymd(c);
    }

    /** Всё, что показывает виджет, — одно на все его размеры */
    private static final class Model {
        JSONObject data;
        Calendar now;
        String today;
        List<WidgetCore.Task> overdue = new ArrayList<>(), tasks = new ArrayList<>(), next = new ArrayList<>();
        /** сколько просроченных и сегодняшних приложение не прислало: список урезан */
        int moreOverdue, moreToday;
        int habitsDone, habitsTotal;
        List<HabitsWidget.Row> habits;
        /** полоска «Отменить»; null — нет */
        WidgetCore.Bar bar;
    }

    private static Model model(Context ctx) {
        Model mo = new Model();
        mo.data = SmWidgets.data(ctx);
        mo.now = Calendar.getInstance();
        mo.today = ymd(mo.now);
        List<WidgetCore.Task> all = tasks(ctx, mo.data);
        WidgetCore.sort(all);
        for (WidgetCore.Task t : all) {
            int c = t.date.compareTo(mo.today);
            if (c < 0) mo.overdue.add(t);
            else if (c == 0) mo.tasks.add(t);
            else mo.next.add(t);
        }
        JSONArray total = mo.data != null ? mo.data.optJSONArray("tn") : null;
        JSONArray sent = mo.data != null ? mo.data.optJSONArray("tasks") : null;
        if (total != null && sent != null) {
            Calendar at = Calendar.getInstance();
            at.setTimeInMillis(mo.data.optLong("at"));
            if (mo.today.equals(ymd(at))) {
                int over = 0, today = 0;
                for (int i = 0; i < sent.length(); i++) {
                    JSONObject o = sent.optJSONObject(i);
                    String d = o != null ? o.optString("d") : "";
                    if (d.isEmpty()) continue;
                    if (d.compareTo(mo.today) < 0) over++;
                    else if (d.equals(mo.today)) today++;
                }
                mo.moreOverdue = Math.max(0, total.optInt(0) - over);
                mo.moreToday = Math.max(0, total.optInt(1) - today);
            }
        }
        mo.bar = visibleBar(ctx, KIND_TODAY, mo.data);
        mo.habits = HabitsWidget.rows(ctx, mo.data, mo.today);
        if (mo.habits != null) {
            mo.habitsTotal = mo.habits.size();
            for (HabitsWidget.Row r : mo.habits) if (r.done()) mo.habitsDone++;
        } else {
            JSONObject habits = mo.data != null ? mo.data.optJSONObject("habits") : null;
            JSONArray h = habits != null ? habits.optJSONArray(mo.today) : null;
            if (h != null && h.length() >= 2) {
                mo.habitsDone = h.optInt(0);
                mo.habitsTotal = h.optInt(1);
            }
        }
        return mo;
    }

    static void render(Context ctx, AppWidgetManager m, int wid) {
        Model mo = model(ctx);
        Bundle o = m.getAppWidgetOptions(wid);
        if (Build.VERSION.SDK_INT >= 31 && o != null) {
            // настоящие размеры (поворот, складной телефон) — лаунчер сам берёт подходящий
            ArrayList<SizeF> sizes = o.getParcelableArrayList(AppWidgetManager.OPTION_APPWIDGET_SIZES);
            Map<SizeF, RemoteViews> views = new HashMap<>();
            if (sizes != null) {
                for (SizeF s : sizes) {
                    if (s == null || s.getWidth() <= 0 || s.getHeight() <= 0 || views.containsKey(s)) continue;
                    views.put(s, views(ctx, mo, wid, (int) s.getWidth(), (int) s.getHeight()));
                    if (views.size() == 4) break;
                }
            }
            if (!views.isEmpty()) {
                m.updateAppWidget(wid, new RemoteViews(views));
                return;
            }
        }
        // портрет — узкий и высокий, альбом — широкий и низкий
        int[] port = SmWidgets.sizeDp(m, wid, 250, 180);
        int w = o != null ? o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_WIDTH, 0) : 0;
        int h = o != null ? o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_HEIGHT, 0) : 0;
        RemoteViews portrait = views(ctx, mo, wid, port[0], port[1]);
        if (w <= 0 || h <= 0 || (w == port[0] && h == port[1])) m.updateAppWidget(wid, portrait);
        else m.updateAppWidget(wid, new RemoteViews(views(ctx, mo, wid, w, h), portrait));
    }

    /** Виджет для одного размера (dp) */
    private static RemoteViews views(Context ctx, Model mo, int wid, int width, int height) {
        String pkg = ctx.getPackageName();
        RemoteViews rv = new RemoteViews(pkg, R.layout.widget_today);
        int nOver = mo.overdue.size(), nToday = mo.tasks.size();
        int total = nOver + nToday + mo.moreOverdue + mo.moreToday;
        // полоска «Отменить» внизу забирает часть высоты
        WidgetCore.Plan p = WidgetCore.plan(width, height - (mo.bar != null ? WidgetCore.UNDO_BAR : 0), ctx.getResources().getConfiguration().fontScale,
            nOver, nToday, mo.moreOverdue + mo.moreToday, mo.habitsTotal, mo.habits != null, mo.next.size());

        rv.setTextViewText(R.id.w_title, Lang.str(ctx, R.string.w_today_title));
        rv.setTextViewText(R.id.w_date, SmWidgets.cap(SmWidgets.fmt(ctx, "EEEE, d MMMM", "EEEE, MMMM d", mo.now)));
        rv.setViewVisibility(R.id.w_date, p.date ? View.VISIBLE : View.GONE);
        rv.setTextViewText(R.id.w_count, total == 0 ? "" : String.valueOf(total));
        rv.setContentDescription(R.id.w_count, total == 0 ? "" : Lang.t(ctx, "Задач: ", "Tasks: ", "Тапсырмалар: ", "Tareas: ") + total);
        rv.setViewVisibility(R.id.w_count, total == 0 ? View.GONE : View.VISIBLE);
        rv.setContentDescription(R.id.w_mic, Lang.str(ctx, R.string.sc_voice_long));
        rv.setContentDescription(R.id.w_add, Lang.str(ctx, R.string.w_add_task));

        // полоска привычек; если под задачами есть место — сами привычки, а полоска — их заголовок
        String habitsText = Lang.t(ctx, "Привычки ", "Habits ", "Әдеттер ", "Hábitos ") + mo.habitsDone + "/" + mo.habitsTotal;
        rv.setViewVisibility(R.id.w_habits, p.habitsBar && p.habits == 0 ? View.VISIBLE : View.GONE);
        rv.setTextViewText(R.id.w_habits_text, habitsText);
        rv.setProgressBar(R.id.w_habits_bar, Math.max(1, mo.habitsTotal), Math.min(mo.habitsDone, mo.habitsTotal), false);

        rv.removeAllViews(R.id.w_list);
        if (p.sections) rv.addView(R.id.w_list, overdueHeader(ctx, nOver + mo.moreOverdue, p.moveButton));
        for (int i = 0; i < p.overdue; i++) rv.addView(R.id.w_list, row(ctx, mo, mo.overdue.get(i), p));
        if (p.sections && nToday > 0) rv.addView(R.id.w_list, header(ctx, Lang.str(ctx, R.string.w_today_title) + " · " + (nToday + mo.moreToday)));
        for (int i = 0; i < p.today; i++) rv.addView(R.id.w_list, row(ctx, mo, mo.tasks.get(i), p));

        PendingIntent openTasks = activityIntent(ctx, 2, "open_view", null, "tasks");
        PendingIntent openHabits = activityIntent(ctx, 3, "open_view", null, "habits");
        boolean empty = nOver + nToday == 0;
        // данных нет или человек вышел из аккаунта (нет метки владельца)
        String none = mo.data == null || (total == 0 && owner(mo.data).isEmpty()) ? Lang.t(ctx, "Откройте SuperMind, чтобы увидеть задачи", "Open SuperMind to see your tasks", "Тапсырмаларды көру үшін SuperMind-ты ашыңыз", "Abre SuperMind para ver tus tareas")
            : total > 0 ? Lang.t(ctx, "Откройте SuperMind, чтобы увидеть все задачи", "Open SuperMind to see all your tasks", "Барлық тапсырманы көру үшін SuperMind-ты ашыңыз", "Abre SuperMind para ver todas tus tareas")
            : Lang.str(ctx, R.string.w_all_done);
        boolean center = empty && p.habits + p.next == 0;
        if (p.calm || (empty && !center)) {
            RemoteViews note = new RemoteViews(pkg, R.layout.widget_today_note);
            setNote(note, R.id.w_note, empty ? none : Lang.t(ctx, "Больше дел на сегодня нет ☀️", "Nothing else today ☀️", "Бүгінге басқа тапсырма жоқ ☀️", "Nada más para hoy ☀️"), p.roomy);
            note.setOnClickPendingIntent(R.id.w_note, openTasks);
            rv.addView(R.id.w_list, note);
        }
        if (p.habits > 0) {
            RemoteViews head = new RemoteViews(pkg, R.layout.widget_today_habits);
            head.setTextViewText(R.id.w_in_habits_text, habitsText);
            head.setProgressBar(R.id.w_in_habits_bar, Math.max(1, mo.habitsTotal), Math.min(mo.habitsDone, mo.habitsTotal), false);
            head.setOnClickPendingIntent(R.id.w_in_habits, openHabits);
            rv.addView(R.id.w_list, head);
            for (int i = 0; i < p.habits; i++) {
                RemoteViews line = new RemoteViews(pkg, R.layout.widget_today_habit_line);
                RemoteViews chip = new RemoteViews(pkg, R.layout.widget_habit_item);
                HabitsWidget.fillChip(ctx, chip, mo.habits.get(i), mo.today, wid, i);
                line.addView(R.id.w_hb_line, chip);
                rv.addView(R.id.w_list, line);
            }
        }
        if (p.next > 0) rv.addView(R.id.w_list, header(ctx, Lang.t(ctx, "Следующие дни", "Coming up", "Алдағы күндер", "Próximos días")));
        for (int i = 0; i < p.next; i++) rv.addView(R.id.w_list, row(ctx, mo, mo.next.get(i), p));

        rv.setViewVisibility(R.id.w_list, center ? View.GONE : View.VISIBLE);
        rv.setViewVisibility(R.id.w_empty, center ? View.VISIBLE : View.GONE);
        if (center) setNote(rv, R.id.w_empty, none, p.roomy);

        rv.setViewVisibility(R.id.w_more, p.more > 0 ? View.VISIBLE : View.GONE);
        if (p.more > 0) rv.setTextViewText(R.id.w_more, Lang.t(ctx, "Ещё ", "", "Тағы ", "") + p.more + Lang.t(ctx, " →", " more →", " →", " más →"));

        rv.setOnClickPendingIntent(R.id.w_add, QuickEntryActivity.canAddTask(mo.data)
            ? QuickEntryActivity.intent(ctx, QuickEntryActivity.TASK) : activityIntent(ctx, 1, "quick_add", null, null));
        rv.setOnClickPendingIntent(R.id.w_mic, activityIntent(ctx, 7, "voice", null, null));
        rv.setOnClickPendingIntent(R.id.w_header, openTasks);
        rv.setOnClickPendingIntent(R.id.w_more, openTasks);
        rv.setOnClickPendingIntent(R.id.w_empty, openTasks);
        rv.setOnClickPendingIntent(R.id.w_habits, openHabits);
        fillUndo(ctx, rv, KIND_TODAY, mo.bar, mo.bar == null ? "" : undoTitle(ctx, mo.bar, width < 260));
        return rv;
    }

    /** Подпись; если места много (roomy), значок из конца текста — крупно над ней */
    private static void setNote(RemoteViews rv, int id, String text, boolean roomy) {
        int at = text.lastIndexOf(' ') + 1;
        boolean icon = at > 0 && text.codePointAt(at) > 0x2000;
        String words = icon ? text.substring(0, at).trim() : text;
        CharSequence out = text;
        if (icon && roomy) {
            SpannableString s = new SpannableString(text.substring(at) + "\n" + words);
            s.setSpan(new RelativeSizeSpan(2f), 0, text.length() - at, Spanned.SPAN_EXCLUSIVE_EXCLUSIVE);
            out = s;
        }
        rv.setTextViewText(id, out);
        rv.setContentDescription(id, words);
    }

    private static RemoteViews header(Context ctx, String text) {
        RemoteViews head = new RemoteViews(ctx.getPackageName(), R.layout.widget_today_section);
        head.setTextViewText(R.id.w_sec_title, text);
        SmWidgets.textColor(ctx, head, R.id.w_sec_title, R.color.widget_text2);
        return head;
    }

    /** «Просрочено · 7» и, если есть место, кнопка «На сегодня» */
    private static RemoteViews overdueHeader(Context ctx, int n, boolean button) {
        RemoteViews head = new RemoteViews(ctx.getPackageName(), button ? R.layout.widget_today_section_move : R.layout.widget_today_section);
        head.setTextViewText(R.id.w_sec_title, Lang.t(ctx, "Просрочено · ", "Overdue · ", "Мерзімі өткен · ", "Vencidas · ") + n);
        SmWidgets.textColor(ctx, head, R.id.w_sec_title, R.color.widget_danger);
        if (button) {
            head.setTextViewText(R.id.w_move_text, Lang.t(ctx, "На сегодня", "Move to today", "Бүгінге", "Pasar a hoy"));
            head.setContentDescription(R.id.w_move, Lang.t(ctx, "Перенести просроченные на сегодня", "Move overdue tasks to today", "Мерзімі өткендерді бүгінге ауыстыру", "Pasar las tareas vencidas a hoy"));
            Intent i = new Intent(ctx, TodayWidget.class).setAction(ACTION_MOVE_OVERDUE);
            head.setOnClickPendingIntent(R.id.w_move, PendingIntent.getBroadcast(ctx, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE));
        }
        return head;
    }

    private static RemoteViews row(Context ctx, Model mo, WidgetCore.Task t, WidgetCore.Plan p) {
        RemoteViews row = new RemoteViews(ctx.getPackageName(), p.big ? R.layout.widget_task_row_big : R.layout.widget_task_row);
        int day = t.date.compareTo(mo.today);
        int nowMin = mo.now.get(Calendar.HOUR_OF_DAY) * 60 + mo.now.get(Calendar.MINUTE);
        boolean late = day < 0 || (day == 0 && !t.time.isEmpty() && SmWidgets.minutesOf(t.time) + t.duration < nowMin - 1);
        String label = day == 0 ? t.time : t.date.equals(SmWidgets.addDays(mo.today, 1)) ? Lang.t(ctx, "Завтра", "Tomorrow", "Ертең", "Mañana")
            : Lang.more(ctx) ? SmWidgets.fmt(ctx, "d MMM", "MMM d", SmWidgets.parseYmd(t.date))
            : WidgetCore.shortDate(t.date, Lang.code(ctx));
        row.setTextViewText(R.id.w_row_title, t.title);
        // в крупной строке длинному названию хватает места на две строки
        if (p.big && ctx.getResources().getConfiguration().fontScale <= 1.3f) row.setInt(R.id.w_row_title, "setMaxLines", 2);
        row.setTextViewText(R.id.w_row_time, label);
        row.setViewVisibility(R.id.w_row_time, label.isEmpty() ? View.GONE : View.VISIBLE);
        SmWidgets.textColor(ctx, row, R.id.w_row_time, late ? R.color.widget_danger : R.color.widget_text2);
        if (t.priority >= 1 && t.priority <= 3) {
            int[] colors = { 0, 0xFFEF4444, 0xFFF59E0B, 0xFF3B82F6 };
            row.setInt(R.id.w_row_check, "setColorFilter", colors[t.priority]);
        }
        row.setOnClickPendingIntent(R.id.w_row, activityIntent(ctx, 1000, "open_task", t.id, null));
        // день — какой знает приложение: перенос из виджета оно могло ещё не применить
        row.setOnClickPendingIntent(R.id.w_row_check, completeIntent(ctx, t.id, t.origDate));
        row.setContentDescription(R.id.w_row_check, Lang.t(ctx, "Выполнить: ", "Complete: ", "Орындау: ", "Completar: ") + t.title);
        return row;
    }

    private static PendingIntent activityIntent(Context ctx, int req, String action, String id, String view) {
        Intent i = SmWidgets.mainIntent(ctx, action);
        if (id != null) {
            i.putExtra("sm_id", id);
            // у каждой задачи своё действие — иначе строки разных виджетов и размеров делили бы один PendingIntent
            i.setAction(i.getAction() + "." + id);
        }
        if (view != null) i.putExtra("sm_view", view);
        return PendingIntent.getActivity(ctx, req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent completeIntent(Context ctx, String id, String date) {
        Intent i = new Intent(ctx, TodayWidget.class);
        i.setAction(ACTION_COMPLETE);
        i.setData(Uri.parse("supermind-widget://complete/" + Uri.encode(id)));
        i.putExtra("sm_id", id);
        i.putExtra("sm_date", date);
        return PendingIntent.getBroadcast(ctx, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }
}
