package app.twomind.mindmap;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONObject;

import java.math.BigDecimal;
import java.util.Calendar;

/**
 * Виджет «SuperMind — Финансы»: траты сегодня и за месяц, бюджет месяца, кнопка «+ Трата»
 * (окно QuickEntryActivity поверх главного экрана; если приложение не прислало счёт и категории — само приложение).
 * Суммы считает и форматирует приложение (src/native/widgetCore.ts → поле fin); день и месяц в данных —
 * после полуночи виджет показывает «0», пока приложение не пришлёт новые. Траты из этого окна прибавляются сразу.
 */
public class FinanceWidget extends AppWidgetProvider {

    @Override
    public void onUpdate(Context ctx, AppWidgetManager m, int[] ids) {
        for (int id : ids) render(ctx, m, id);
    }

    @Override
    public void onAppWidgetOptionsChanged(Context ctx, AppWidgetManager m, int id, Bundle opts) {
        render(ctx, m, id);
    }

    static void refreshAll(Context ctx) {
        AppWidgetManager m = AppWidgetManager.getInstance(ctx);
        int[] ids = m.getAppWidgetIds(new ComponentName(ctx, FinanceWidget.class));
        for (int id : ids) render(ctx, m, id);
    }

    static void render(Context ctx, AppWidgetManager m, int wid) {
        RemoteViews rv = new RemoteViews(ctx.getPackageName(), R.layout.widget_finance);
        JSONObject data = SmWidgets.data(ctx);
        JSONObject fin = data != null ? data.optJSONObject("fin") : null;
        String today = SmWidgets.ymd(Calendar.getInstance());
        boolean sameDay = fin != null && today.equals(fin.optString("d"));
        // месяц со дня зарплаты: ms и me — его первый и последний день; после него суммы с нуля, пока приложение не пришлёт новые
        String from = fin != null ? fin.optString("ms", "") : "", to = fin != null ? fin.optString("me", "") : "";
        boolean payday = from.length() == 10 && to.length() == 10;
        boolean sameMonth = fin != null && (payday ? today.compareTo(to) <= 0 : today.substring(0, 7).equals(fin.optString("m")));
        String zero = fin != null ? fin.optString("zs", "0") : "—";

        // траты из виджета, которых ещё нет в данных приложения (отменённой в очереди уже нет)
        BigDecimal addDay = BigDecimal.ZERO, addMonth = BigDecimal.ZERO;
        if (fin != null) {
            BigDecimal[] add = payday
                ? WidgetCore.spent(TodayWidget.shownActs(ctx, data), today, sameMonth ? from : WidgetCore.dayAfter(to), sameMonth ? to : today)
                : WidgetCore.spent(TodayWidget.shownActs(ctx, data), today);
            addDay = add[0];
            addMonth = add[1];
        }
        boolean added = addMonth.signum() > 0;
        double monthSum = (sameMonth ? num(fin, "mo") : 0) + addMonth.doubleValue();

        rv.setTextViewText(R.id.w_fin_title, Lang.str(ctx, R.string.w_fin_title));
        rv.setTextViewText(R.id.w_fin_today_label, Lang.t(ctx, "Сегодня", "Today", "Бүгін", "Hoy"));
        rv.setTextViewText(R.id.w_fin_today, addDay.signum() > 0 ? SmWidgets.money(ctx, (sameDay ? num(fin, "td") : 0) + addDay.doubleValue(), zero)
            : sameDay ? fin.optString("tds", zero) : zero);
        String month = added ? SmWidgets.money(ctx, monthSum, zero) : sameMonth ? fin.optString("mos", zero) : zero;
        rv.setTextViewText(R.id.w_fin_month, Lang.t(ctx, "Этот месяц: ", "This month: ", "Осы ай: ", "Este mes: ") + month);
        rv.setTextViewText(R.id.w_fin_add_text, Lang.str(ctx, R.string.w_add_expense));
        rv.setContentDescription(R.id.w_fin_add, Lang.str(ctx, R.string.w_add_expense));

        // бюджет месяца
        String lims = fin != null ? fin.optString("lims", "") : "";
        boolean budget = !lims.isEmpty();
        rv.setViewVisibility(R.id.w_fin_budget, budget ? View.VISIBLE : View.GONE);
        if (budget) {
            double p = sameMonth ? fin.optDouble("p", 0) : 0;
            boolean over = sameMonth && fin.optInt("over", 0) == 1;
            String left = sameMonth ? fin.optString("lfs", lims) : lims;
            double lim = num(fin, "lim");
            if (added && lim > 0) {
                p = monthSum / lim;
                over = monthSum > lim;
                left = SmWidgets.money(ctx, Math.abs(lim - monthSum), zero);
            }
            rv.setProgressBar(R.id.w_fin_bar, 1000, (int) Math.round(Math.min(1, Math.max(0, p)) * 1000), false);
            rv.setTextViewText(R.id.w_fin_left, over
                ? Lang.t(ctx, "Перерасход " + left, left + " over budget", "Бюджеттен " + left + " асып кетті", "Excedido en " + left)
                : Lang.t(ctx, "Осталось " + left, left + " left", left + " қалды", "Quedan " + left));
            rv.setTextViewText(R.id.w_fin_limit, Lang.t(ctx, "из ", "of ", "/ ", "de ") + lims);
            SmWidgets.textColor(ctx, rv, R.id.w_fin_left, over ? R.color.widget_danger : R.color.widget_text2);
        }
        rv.setViewVisibility(R.id.w_fin_hint, fin == null ? View.VISIBLE : View.GONE);
        if (fin == null) rv.setTextViewText(R.id.w_fin_hint, Lang.t(ctx, "Откройте SuperMind, чтобы увидеть траты", "Open SuperMind to see your spending", "Шығындарды көру үшін SuperMind-ты ашыңыз", "Abre SuperMind para ver tus gastos"));

        rv.setOnClickPendingIntent(R.id.w_fin_add, QuickEntryActivity.canAddExpense(data)
            ? QuickEntryActivity.intent(ctx, QuickEntryActivity.EXPENSE) : SmWidgets.activityIntent(ctx, 4100, "add_expense", null, null));
        rv.setOnClickPendingIntent(R.id.w_fin_body, SmWidgets.activityIntent(ctx, 4101, "open_view", null, "finance"));
        // только что записанная трата: «✓ Записано 4 500 ₸ · Кафе  Отменить»
        WidgetCore.Bar bar = fin != null ? TodayWidget.visibleBar(ctx, TodayWidget.KIND_FINANCE, data) : null;
        TodayWidget.fillUndo(ctx, rv, TodayWidget.KIND_FINANCE, bar, bar == null ? "" : Lang.t(ctx, "Записано ", "Saved ", "Жазылды ", "Guardado ") + bar.text);
        m.updateAppWidget(wid, rv);
    }

    private static double num(JSONObject o, String key) {
        double v = o.optDouble(key, 0);
        return Double.isNaN(v) || Double.isInfinite(v) ? 0 : v;
    }
}
