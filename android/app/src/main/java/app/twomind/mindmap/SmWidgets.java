package app.twomind.mindmap;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;

import org.json.JSONException;
import org.json.JSONObject;

import java.text.DateFormatSymbols;
import java.text.SimpleDateFormat;
import java.util.Arrays;
import java.util.Calendar;
import java.util.Locale;

/** Общее для всех виджетов SuperMind: данные, даты, интенты, обновление */
final class SmWidgets {
    private SmWidgets() {}

    static final Locale RU = Locale.forLanguageTag("ru");
    static final String ACTION_TICK = "app.twomind.mindmap.widget.TICK";

    /** Данные, которые прислало приложение (WidgetBridge.update) */
    static JSONObject data(Context ctx) {
        String raw = ctx.getSharedPreferences(TodayWidget.PREFS, Context.MODE_PRIVATE).getString("data", null);
        if (raw == null) return null;
        try {
            return new JSONObject(raw);
        } catch (JSONException e) {
            return null;
        }
    }

    static String ymd(Calendar c) {
        return String.format(Locale.US, "%04d-%02d-%02d", c.get(Calendar.YEAR), c.get(Calendar.MONTH) + 1, c.get(Calendar.DAY_OF_MONTH));
    }

    static Calendar parseYmd(String ymd) {
        Calendar c = Calendar.getInstance();
        try {
            c.clear();
            c.set(Integer.parseInt(ymd.substring(0, 4)), Integer.parseInt(ymd.substring(5, 7)) - 1, Integer.parseInt(ymd.substring(8, 10)));
        } catch (Exception ignored) {
        }
        return c;
    }

    static String addDays(String ymd, int n) {
        Calendar c = parseYmd(ymd);
        c.add(Calendar.DAY_OF_MONTH, n);
        return ymd(c);
    }

    static String cap(String s) {
        return s.isEmpty() ? s : s.substring(0, 1).toUpperCase(RU) + s.substring(1);
    }

    /** Дата на языке приложения: свой шаблон для русского (и казахского) и английского (по-английски месяц впереди: «Mon, Nov 3») */
    static String fmt(Context ctx, String ruPattern, String enPattern, Calendar c) {
        String lang = Lang.code(ctx);
        if ("kk".equals(lang)) {
            // названия — свои: в данных ICU на части устройств казахского нет; L (отдельный месяц) — как M
            // точка в сокращении месяца остаётся, как в приложении: «27 қар.»
            return new SimpleDateFormat(ruPattern.replace('L', 'M'), kkSymbols()).format(c.getTime());
        }
        if ("es".equals(lang)) {
            // порядок «день месяц», как по-русски; полный месяц — «15 de diciembre», сокращённый — «15 dic» (без точки)
            return new SimpleDateFormat(ruPattern.replace("d MMMM", "d 'de' MMMM"), Lang.locale(ctx)).format(c.getTime()).replace(".", "");
        }
        if (LangMore.has(lang)) {
            // порядок и точки — по правилам языка: «12月24日», «24. Dez.», «24 déc.»; время — как в приложении, 24 часа
            Locale loc = Lang.locale(ctx);
            String p = enPattern.indexOf('H') >= 0 ? enPattern : android.text.format.DateFormat.getBestDateTimePattern(loc, enPattern.replaceAll("[^A-Za-z]", ""));
            return latinDigits(new SimpleDateFormat(p, loc).format(c.getTime()));
        }
        return new SimpleDateFormat("en".equals(lang) ? enPattern : ruPattern, Lang.locale(ctx)).format(c.getTime()).replace(".", "");
    }

    /** Арабские и индийские цифры → европейские: такие же, как в приложении */
    static String latinDigits(String s) {
        StringBuilder sb = new StringBuilder(s.length());
        for (int i = 0; i < s.length(); i++) {
            char ch = s.charAt(i);
            sb.append(ch > 127 && Character.isDigit(ch) ? (char) ('0' + Character.digit(ch, 10)) : ch);
        }
        return sb.toString();
    }

    private static volatile DateFormatSymbols kkSymbols;

    /** Казахские названия месяцев и дней недели */
    static DateFormatSymbols kkSymbols() {
        DateFormatSymbols s = kkSymbols;
        if (s != null) return s;
        s = new DateFormatSymbols(Lang.KZ);
        s.setMonths(new String[] {"қаңтар", "ақпан", "наурыз", "сәуір", "мамыр", "маусым", "шілде", "тамыз", "қыркүйек", "қазан", "қараша", "желтоқсан", ""});
        String[] months = Arrays.copyOf(WidgetCore.MONTHS_KK, 13);
        months[12] = "";
        s.setShortMonths(months);
        // индекс 1 — воскресенье (Calendar.SUNDAY)
        s.setWeekdays(new String[] {"", "жексенбі", "дүйсенбі", "сейсенбі", "сәрсенбі", "бейсенбі", "жұма", "сенбі"});
        s.setShortWeekdays(new String[] {"", "жс", "дс", "сс", "ср", "бс", "жм", "сн"});
        kkSymbols = s;
        return s;
    }

    static int minutesOf(String hhmm) {
        try {
            String[] p = hhmm.split(":");
            return Integer.parseInt(p[0]) * 60 + Integer.parseInt(p[1]);
        } catch (Exception e) {
            return 0;
        }
    }

    /** Сумма по образцу из данных («0 ₸»); дробная часть — как в приложении: по-английски через точку, по-испански — как принято в системе */
    static String money(Context ctx, double v, String zs) {
        return WidgetCore.fmtMoney(java.math.BigDecimal.valueOf(v), zs, decimalPoint(ctx), Lang.more(ctx) ? LangMore.group(Lang.code(ctx)) : WidgetCore.NBSP);
    }

    /** Десятичный разделитель: «.» по-английски, «,» по-русски и по-казахски; по-испански — системный (в Латинской Америке «.», в Испании «,») */
    static char decimalPoint(Context ctx) {
        if (Lang.en(ctx)) return '.';
        if (Lang.more(ctx)) return LangMore.point(Lang.code(ctx));
        if (Lang.es(ctx)) {
            if ("es".equals(Locale.getDefault().getLanguage())) return java.text.DecimalFormatSymbols.getInstance(Locale.getDefault()).getDecimalSeparator();
            return '.';
        }
        return ',';
    }

    static int parseColor(String c, int fallback) {
        if (c == null || c.isEmpty()) return fallback;
        try {
            if (c.length() == 4 && c.charAt(0) == '#') {
                c = "#" + c.charAt(1) + c.charAt(1) + c.charAt(2) + c.charAt(2) + c.charAt(3) + c.charAt(3);
            }
            return android.graphics.Color.parseColor(c);
        } catch (Exception e) {
            return fallback;
        }
    }

    /** Размер виджета в dp: ширина (портрет — минимальная) и высота (портрет — максимальная) */
    static int[] sizeDp(AppWidgetManager m, int wid, int defW, int defH) {
        Bundle o = m.getAppWidgetOptions(wid);
        int w = o != null ? o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0) : 0;
        int h = o != null ? o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0) : 0;
        return new int[] { w > 0 ? w : defW, h > 0 ? h : defH };
    }

    /**
     * Цвет текста из ресурса. На Android 12+ цвет берётся при показе виджета — он сам
     * переключается со светлой темой на тёмную; раньше — фиксируется при отрисовке.
     */
    static void textColor(Context ctx, android.widget.RemoteViews rv, int viewId, int colorRes) {
        if (android.os.Build.VERSION.SDK_INT >= 31) rv.setColorStateList(viewId, "setTextColor", colorRes);
        else rv.setTextColor(viewId, ctx.getColor(colorRes));
    }

    /** Запуск приложения с действием */
    static Intent mainIntent(Context ctx, String action) {
        Intent i = new Intent(ctx, MainActivity.class);
        // своё действие (не VIEW): Capacitor не принимает его за ссылку
        i.setAction("app.twomind.mindmap.widget." + action);
        i.putExtra(TodayWidget.EXTRA_ACTION, action);
        return i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    }

    /** Открыть приложение с действием (как кнопки виджета «Сегодня») */
    static PendingIntent activityIntent(Context ctx, int req, String action, String id, String view) {
        Intent i = mainIntent(ctx, action);
        if (id != null) i.putExtra("sm_id", id);
        if (view != null) i.putExtra("sm_view", view);
        return PendingIntent.getActivity(ctx, req, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Перерисовать все виджеты приложения */
    static void refreshAll(Context ctx) {
        TodayWidget.refreshAll(ctx);
        CalendarWidget.refreshAll(ctx);
        HabitsWidget.refreshAll(ctx);
        MapWidget.refreshAll(ctx);
        FinanceWidget.refreshAll(ctx);
        FocusWidget.refreshAll(ctx);
        scheduleMidnight(ctx);
    }

    /** После полуночи — перерисовать («сегодня» сменилось), даже если приложение не открывали */
    static void scheduleMidnight(Context ctx) {
        try {
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            if (am == null) return;
            Calendar c = Calendar.getInstance();
            c.add(Calendar.DAY_OF_MONTH, 1);
            c.set(Calendar.HOUR_OF_DAY, 0);
            c.set(Calendar.MINUTE, 0);
            c.set(Calendar.SECOND, 30);
            c.set(Calendar.MILLISECOND, 0);
            Intent i = new Intent(ctx, TodayWidget.class).setAction(ACTION_TICK);
            PendingIntent pi = PendingIntent.getBroadcast(ctx, 7, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
            am.set(AlarmManager.RTC, c.getTimeInMillis(), pi);
        } catch (Exception ignored) {
        }
    }
}
