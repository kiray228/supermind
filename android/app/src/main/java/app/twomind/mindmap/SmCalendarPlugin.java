package app.twomind.mindmap;

import android.Manifest;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Intent;
import android.database.ContentObserver;
import android.database.Cursor;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.provider.CalendarContract;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONException;

import java.util.TimeZone;

/**
 * Календарь телефона: запись задач SuperMind как событий и чтение событий для вида «Календарь».
 */
@CapacitorPlugin(
    name = "SmCalendar",
    permissions = {
        @Permission(alias = "calendar", strings = { Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR })
    }
)
public class SmCalendarPlugin extends Plugin {

    /** Календарь изменился (синхронизация Google, правка в другом приложении) — 'changed', как на iPhone */
    private ContentObserver observer;

    private void watch() {
        if (observer != null || !granted()) return;
        observer = new ContentObserver(new Handler(Looper.getMainLooper())) {
            @Override
            public void onChange(boolean self) {
                notifyListeners("changed", new JSObject());
            }
        };
        try {
            getContext().getContentResolver().registerContentObserver(CalendarContract.Events.CONTENT_URI, true, observer);
        } catch (RuntimeException e) {
            observer = null;
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (observer != null) getContext().getContentResolver().unregisterContentObserver(observer);
        observer = null;
    }

    private boolean granted() {
        return getPermissionState("calendar") == PermissionState.GRANTED;
    }

    @PluginMethod
    public void checkAccess(PluginCall call) {
        JSObject r = new JSObject();
        r.put("granted", granted());
        watch();
        call.resolve(r);
    }

    @PluginMethod
    public void requestAccess(PluginCall call) {
        if (granted()) {
            checkAccess(call);
            return;
        }
        requestPermissionForAlias("calendar", call, "accessCallback");
    }

    @PermissionCallback
    private void accessCallback(PluginCall call) {
        checkAccess(call);
    }

    @PluginMethod
    public void listCalendars(PluginCall call) {
        if (!granted()) {
            call.reject("no-permission");
            return;
        }
        String[] proj = {
            CalendarContract.Calendars._ID,
            CalendarContract.Calendars.CALENDAR_DISPLAY_NAME,
            CalendarContract.Calendars.ACCOUNT_NAME,
            CalendarContract.Calendars.CALENDAR_COLOR,
            CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL,
            CalendarContract.Calendars.VISIBLE,
            CalendarContract.Calendars.IS_PRIMARY,
        };
        JSArray out = new JSArray();
        try (Cursor c = getContext().getContentResolver().query(CalendarContract.Calendars.CONTENT_URI, proj, null, null, null)) {
            while (c != null && c.moveToNext()) {
                JSObject o = new JSObject();
                o.put("id", String.valueOf(c.getLong(0)));
                o.put("name", c.getString(1));
                o.put("account", c.getString(2));
                o.put("color", String.format("#%06X", 0xFFFFFF & c.getInt(3)));
                o.put("writable", c.getInt(4) >= CalendarContract.Calendars.CAL_ACCESS_CONTRIBUTOR);
                o.put("visible", c.getInt(5) == 1);
                o.put("primary", !c.isNull(6) && c.getInt(6) == 1);
                out.put(o);
            }
        } catch (Exception e) {
            call.reject(e.getMessage());
            return;
        }
        JSObject r = new JSObject();
        r.put("calendars", out);
        call.resolve(r);
    }

    /** Пометка в описании событий, созданных до 1.46 (тогда без CUSTOM_APP_PACKAGE) */
    private static final String LEGACY_MARK = "— SuperMind";

    /**
     * Событие создано этим приложением: помечено нашим пакетом (или старое — с подписью в описании).
     * Номера событий и календарей — только этого телефона: после переноса на новый телефон (резервная копия)
     * или синхронизации настроек они могли бы указывать на чужие события — их не трогаем.
     */
    private boolean ownedEvent(ContentResolver cr, long id) {
        String[] proj = { CalendarContract.Events.CUSTOM_APP_PACKAGE, CalendarContract.Events.DESCRIPTION, CalendarContract.Events.DELETED };
        Uri uri = ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, id);
        try (Cursor c = cr.query(uri, proj, null, null, null)) {
            if (c == null || !c.moveToFirst()) return false;
            if (!c.isNull(2) && c.getInt(2) == 1) return false;
            String pkg = c.isNull(0) ? null : c.getString(0);
            if (pkg != null) return pkg.equals(getContext().getPackageName());
            String desc = c.isNull(1) ? "" : c.getString(1);
            return desc.trim().endsWith(LEGACY_MARK);
        } catch (Exception e) {
            return false;
        }
    }

    /** Календарь есть на этом телефоне, виден и доступен для записи */
    private boolean writableCalendar(ContentResolver cr, long id) {
        String[] proj = { CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL, CalendarContract.Calendars.VISIBLE };
        try (Cursor c = cr.query(ContentUris.withAppendedId(CalendarContract.Calendars.CONTENT_URI, id), proj, null, null, null)) {
            return c != null && c.moveToFirst() && c.getInt(0) >= CalendarContract.Calendars.CAL_ACCESS_CONTRIBUTOR && c.getInt(1) == 1;
        } catch (Exception e) {
            return false;
        }
    }

    /** Первый доступный для записи календарь (основной — в приоритете) */
    private long defaultCalendarId(ContentResolver cr) {
        String[] proj = { CalendarContract.Calendars._ID, CalendarContract.Calendars.IS_PRIMARY, CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL };
        long first = -1;
        try (Cursor c = cr.query(CalendarContract.Calendars.CONTENT_URI, proj, CalendarContract.Calendars.VISIBLE + "=1", null, null)) {
            while (c != null && c.moveToNext()) {
                if (c.getInt(2) < CalendarContract.Calendars.CAL_ACCESS_CONTRIBUTOR) continue;
                if (!c.isNull(1) && c.getInt(1) == 1) return c.getLong(0);
                if (first < 0) first = c.getLong(0);
            }
        }
        return first >= 0 ? first : createLocalCalendar(cr);
    }

    /** На телефоне без аккаунтов календаря — свой локальный календарь «SuperMind» */
    private long createLocalCalendar(ContentResolver cr) {
        Uri uri = CalendarContract.Calendars.CONTENT_URI.buildUpon()
            .appendQueryParameter(CalendarContract.CALLER_IS_SYNCADAPTER, "true")
            .appendQueryParameter(CalendarContract.Calendars.ACCOUNT_NAME, "SuperMind")
            .appendQueryParameter(CalendarContract.Calendars.ACCOUNT_TYPE, CalendarContract.ACCOUNT_TYPE_LOCAL)
            .build();
        ContentValues v = new ContentValues();
        v.put(CalendarContract.Calendars.ACCOUNT_NAME, "SuperMind");
        v.put(CalendarContract.Calendars.ACCOUNT_TYPE, CalendarContract.ACCOUNT_TYPE_LOCAL);
        v.put(CalendarContract.Calendars.NAME, "SuperMind");
        v.put(CalendarContract.Calendars.CALENDAR_DISPLAY_NAME, "SuperMind");
        v.put(CalendarContract.Calendars.CALENDAR_COLOR, 0xFF10B981);
        v.put(CalendarContract.Calendars.CALENDAR_ACCESS_LEVEL, CalendarContract.Calendars.CAL_ACCESS_OWNER);
        v.put(CalendarContract.Calendars.OWNER_ACCOUNT, "SuperMind");
        v.put(CalendarContract.Calendars.VISIBLE, 1);
        v.put(CalendarContract.Calendars.SYNC_EVENTS, 1);
        v.put(CalendarContract.Calendars.CALENDAR_TIME_ZONE, TimeZone.getDefault().getID());
        try {
            Uri created = cr.insert(uri, v);
            return created != null ? Long.parseLong(created.getLastPathSegment()) : -1;
        } catch (Exception e) {
            return -1;
        }
    }

    /**
     * Создать или обновить событие.
     * start/end — миллисекунды; для событий на весь день — полночь UTC нужной даты.
     * rrule — правило повтора (RRULE без префикса) или пусто.
     */
    @PluginMethod
    public void upsertEvent(PluginCall call) {
        if (!granted()) {
            call.reject("no-permission");
            return;
        }
        ContentResolver cr = getContext().getContentResolver();
        String id = call.getString("id");
        String calId = call.getString("calendarId");
        long cal = -1;
        try {
            if (calId != null && !calId.isEmpty()) cal = Long.parseLong(calId);
        } catch (NumberFormatException ignored) {
            cal = -1;
        }
        // выбранного календаря на этом телефоне нет (выбран на другом) — основной
        if (cal < 0 || !writableCalendar(cr, cal)) cal = defaultCalendarId(cr);
        if (cal < 0) {
            call.reject("no-calendar");
            return;
        }
        boolean allDay = Boolean.TRUE.equals(call.getBoolean("allDay", false));
        long start = call.getLong("start", 0L);
        long end = call.getLong("end", start + 30 * 60000L);
        String rrule = call.getString("rrule");
        boolean recurring = rrule != null && !rrule.isEmpty();

        ContentValues v = new ContentValues();
        v.put(CalendarContract.Events.CALENDAR_ID, cal);
        v.put(CalendarContract.Events.TITLE, call.getString("title", ""));
        v.put(CalendarContract.Events.DESCRIPTION, call.getString("description", ""));
        v.put(CalendarContract.Events.DTSTART, start);
        v.put(CalendarContract.Events.ALL_DAY, allDay ? 1 : 0);
        v.put(CalendarContract.Events.EVENT_TIMEZONE, allDay ? "UTC" : TimeZone.getDefault().getID());
        v.put(CalendarContract.Events.HAS_ALARM, 0);
        // пометка «наше событие»: только такие обновляем и удаляем
        v.put(CalendarContract.Events.CUSTOM_APP_PACKAGE, getContext().getPackageName());
        String taskId = call.getString("taskId");
        if (taskId != null && !taskId.isEmpty()) v.put(CalendarContract.Events.CUSTOM_APP_URI, "supermind://task/" + taskId);
        if (recurring) {
            // у повторяющихся событий Android требует DURATION вместо DTEND
            long mins = Math.max(1, (end - start) / 60000L);
            v.put(CalendarContract.Events.RRULE, rrule);
            v.put(CalendarContract.Events.DURATION, allDay ? "P" + Math.max(1, mins / 1440) + "D" : "PT" + mins + "M");
            v.putNull(CalendarContract.Events.DTEND);
            // пропущенные повторы (через запятую, UTC: 20261020T040000Z)
            String exdate = call.getString("exdate");
            if (exdate != null && !exdate.isEmpty()) v.put(CalendarContract.Events.EXDATE, exdate);
            else v.putNull(CalendarContract.Events.EXDATE);
        } else {
            v.put(CalendarContract.Events.DTEND, end);
            v.putNull(CalendarContract.Events.RRULE);
            v.putNull(CalendarContract.Events.DURATION);
            v.putNull(CalendarContract.Events.EXDATE);
        }

        try {
            long eid = -1;
            try {
                if (id != null && !id.isEmpty()) eid = Long.parseLong(id);
            } catch (NumberFormatException ignored) {
                eid = -1;
            }
            // чужое событие (номер с другого телефона) не трогаем — создаём своё
            if (eid >= 0 && ownedEvent(cr, eid)) {
                Uri uri = ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, eid);
                int n = cr.update(uri, v, null, null);
                if (n > 0) {
                    JSObject r = new JSObject();
                    r.put("id", id);
                    r.put("calendarId", String.valueOf(cal));
                    call.resolve(r);
                    return;
                }
            }
            Uri created = cr.insert(CalendarContract.Events.CONTENT_URI, v);
            if (created == null) {
                call.reject("insert-failed");
                return;
            }
            JSObject r = new JSObject();
            r.put("id", created.getLastPathSegment());
            r.put("calendarId", String.valueOf(cal));
            call.resolve(r);
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    @PluginMethod
    public void deleteEvents(PluginCall call) {
        if (!granted()) {
            call.reject("no-permission");
            return;
        }
        JSArray ids = call.getArray("ids");
        ContentResolver cr = getContext().getContentResolver();
        int n = 0;
        try {
            for (int i = 0; ids != null && i < ids.length(); i++) {
                long eid = Long.parseLong(ids.getString(i));
                // удаляем только свои события
                if (!ownedEvent(cr, eid)) continue;
                Uri uri = ContentUris.withAppendedId(CalendarContract.Events.CONTENT_URI, eid);
                n += cr.delete(uri, null, null);
            }
        } catch (JSONException | NumberFormatException e) {
            call.reject(e.getMessage());
            return;
        }
        JSObject r = new JSObject();
        r.put("deleted", n);
        call.resolve(r);
    }

    private static final String[] OWN = {
        CalendarContract.Events._ID,
        CalendarContract.Events.TITLE,
        CalendarContract.Events.DTSTART,
        CalendarContract.Events.DTEND,
        CalendarContract.Events.DURATION,
        CalendarContract.Events.ALL_DAY,
        CalendarContract.Events.RRULE,
        CalendarContract.Events.CUSTOM_APP_PACKAGE,
        CalendarContract.Events.CUSTOM_APP_URI,
        CalendarContract.Events.DESCRIPTION,
        CalendarContract.Events._SYNC_ID,
        CalendarContract.Events.CALENDAR_ID,
    };
    private static final String LINK = "supermind://task/";

    /** «PT30M», «P1D», «P3600S» → миллисекунды */
    private static long durationMs(String d) {
        if (d == null) return 0;
        long total = 0;
        long n = 0;
        for (char ch : d.toCharArray()) {
            if (Character.isDigit(ch)) {
                n = n * 10 + (ch - '0');
                continue;
            }
            if (ch == 'W') total += n * 604800000L;
            else if (ch == 'D') total += n * 86400000L;
            else if (ch == 'H') total += n * 3600000L;
            else if (ch == 'M') total += n * 60000L;
            else if (ch == 'S') total += n * 1000L;
            n = 0;
        }
        return total;
    }

    private JSObject ownRow(Cursor c) {
        JSObject o = new JSObject();
        long start = c.getLong(2);
        o.put("id", String.valueOf(c.getLong(0)));
        o.put("title", c.isNull(1) ? "" : c.getString(1));
        o.put("begin", start);
        o.put("end", c.isNull(3) ? start + durationMs(c.getString(4)) : c.getLong(3));
        o.put("allDay", c.getInt(5) == 1);
        o.put("repeats", !c.isNull(6) && !c.getString(6).isEmpty());
        String link = c.isNull(8) ? "" : c.getString(8);
        if (link.startsWith(LINK)) o.put("taskId", link.substring(LINK.length()));
        if (!c.isNull(10)) o.put("uid", c.getString(10));
        o.put("calendarId", String.valueOf(c.getLong(11)));
        return o;
    }

    /** Наши события с датой в [from, to] (повторяющееся — один раз), в том числе созданные другим устройством */
    @PluginMethod
    public void ownEvents(PluginCall call) {
        if (!granted()) {
            call.reject("no-permission");
            return;
        }
        String where = CalendarContract.Events.DELETED + "=0 AND " + CalendarContract.Events.ORIGINAL_ID + " IS NULL AND "
            + CalendarContract.Events.ORIGINAL_SYNC_ID + " IS NULL AND "
            + CalendarContract.Events.CALENDAR_ACCESS_LEVEL + ">=" + CalendarContract.Calendars.CAL_ACCESS_CONTRIBUTOR
            + " AND ((" + CalendarContract.Events.DTSTART + ">=? AND " + CalendarContract.Events.DTSTART + "<=?) OR " + CalendarContract.Events.RRULE + " IS NOT NULL)"
            + " AND (" + CalendarContract.Events.CUSTOM_APP_PACKAGE + "=? OR " + CalendarContract.Events.DESCRIPTION + " LIKE ?)";
        String[] args = { String.valueOf(call.getLong("from", 0L)), String.valueOf(call.getLong("to", 0L)), getContext().getPackageName(), "%" + LEGACY_MARK + "%" };
        JSArray out = new JSArray();
        try (Cursor c = getContext().getContentResolver().query(CalendarContract.Events.CONTENT_URI, OWN, where, args, null)) {
            if (c == null) {
                call.reject("no-answer");
                return;
            }
            while (c.moveToNext()) {
                boolean ours = getContext().getPackageName().equals(c.getString(7));
                String desc = c.isNull(9) ? "" : c.getString(9);
                if (ours || desc.trim().endsWith(LEGACY_MARK)) out.put(ownRow(c));
            }
        } catch (Exception e) {
            call.reject(e.getMessage());
            return;
        }
        JSObject r = new JSObject();
        r.put("events", out);
        call.resolve(r);
    }

    /** Записанные нами события как они есть сейчас — узнать, что поменяли в календаре. Удалённых в ответе нет */
    @PluginMethod
    public void readEvents(PluginCall call) {
        if (!granted()) {
            call.reject("no-permission");
            return;
        }
        JSArray ids = call.getArray("ids", new JSArray());
        ContentResolver cr = getContext().getContentResolver();
        JSArray out = new JSArray();
        try {
            for (int from = 0; from < ids.length(); from += 200) {
                StringBuilder in = new StringBuilder();
                for (int i = from; i < Math.min(ids.length(), from + 200); i++) in.append(in.length() == 0 ? "" : ",").append(Long.parseLong(ids.getString(i)));
                try (Cursor c = cr.query(CalendarContract.Events.CONTENT_URI, OWN, CalendarContract.Events._ID + " IN (" + in + ") AND " + CalendarContract.Events.DELETED + "=0", null, null)) {
                    if (c == null) {
                        call.reject("no-answer");
                        return;
                    }
                    while (c.moveToNext()) out.put(ownRow(c));
                }
            }
        } catch (Exception e) {
            call.reject(e.getMessage());
            return;
        }
        JSObject r = new JSObject();
        r.put("events", out);
        call.resolve(r);
    }

    /** События (с развёрнутыми повторами) в интервале [from, to] */
    @PluginMethod
    public void listEvents(PluginCall call) {
        if (!granted()) {
            call.reject("no-permission");
            return;
        }
        long from = call.getLong("from", 0L);
        long to = call.getLong("to", 0L);
        String[] proj = {
            CalendarContract.Instances.EVENT_ID,
            CalendarContract.Instances.TITLE,
            CalendarContract.Instances.BEGIN,
            CalendarContract.Instances.END,
            CalendarContract.Instances.ALL_DAY,
            CalendarContract.Instances.DISPLAY_COLOR,
            CalendarContract.Instances.CALENDAR_DISPLAY_NAME,
            CalendarContract.Instances.EVENT_LOCATION,
            CalendarContract.Instances.CALENDAR_ID,
            CalendarContract.Instances.DESCRIPTION,
        };
        JSArray out = new JSArray();
        try (Cursor c = CalendarContract.Instances.query(getContext().getContentResolver(), proj, from, to)) {
            while (c != null && c.moveToNext()) {
                JSObject o = new JSObject();
                o.put("eventId", String.valueOf(c.getLong(0)));
                o.put("title", c.getString(1));
                o.put("begin", c.getLong(2));
                o.put("end", c.getLong(3));
                o.put("allDay", c.getInt(4) == 1);
                o.put("color", String.format("#%06X", 0xFFFFFF & c.getInt(5)));
                o.put("calendar", c.getString(6));
                o.put("location", c.getString(7));
                o.put("calendarId", String.valueOf(c.getLong(8)));
                // создано SuperMind, в том числе на другом устройстве (iPad с тем же Google Календарём)
                String desc = c.isNull(9) ? "" : c.getString(9);
                if (desc.trim().endsWith(LEGACY_MARK)) o.put("mark", true);
                out.put(o);
            }
        } catch (Exception e) {
            call.reject(e.getMessage());
            return;
        }
        JSObject r = new JSObject();
        r.put("events", out);
        call.resolve(r);
    }

    /** Открыть системный редактор события с заполненными полями (разрешение не нужно) */
    @PluginMethod
    public void insertWithPrompt(PluginCall call) {
        boolean allDay = Boolean.TRUE.equals(call.getBoolean("allDay", false));
        Intent i = new Intent(Intent.ACTION_INSERT)
            .setData(CalendarContract.Events.CONTENT_URI)
            .putExtra(CalendarContract.Events.TITLE, call.getString("title", ""))
            .putExtra(CalendarContract.Events.DESCRIPTION, call.getString("description", ""))
            .putExtra(CalendarContract.EXTRA_EVENT_BEGIN_TIME, call.getLong("start", System.currentTimeMillis()))
            .putExtra(CalendarContract.EXTRA_EVENT_END_TIME, call.getLong("end", System.currentTimeMillis() + 1800000L))
            .putExtra(CalendarContract.EXTRA_EVENT_ALL_DAY, allDay);
        String rrule = call.getString("rrule");
        if (rrule != null && !rrule.isEmpty()) i.putExtra(CalendarContract.Events.RRULE, rrule);
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }
}
