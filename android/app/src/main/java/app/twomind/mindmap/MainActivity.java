package app.twomind.mindmap;

import android.content.Intent;
import android.content.res.Configuration;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.os.SystemClock;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.activity.EdgeToEdge;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    /** Активность восстановлена системой — исходный intent уже обработан раньше */
    private boolean restored = false;
    /** Когда экран закрывала система — переживает пересоздание активности */
    private static final ScreenGuardCore guard = new ScreenGuardCore();
    /** Приложение на экране (между onStart и onStop) */
    private boolean visible = false;
    /** Экран закрыли, пока приложение было свёрнуто: открыть заново, когда человек вернётся */
    private boolean goneHidden = false;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(SmCalendarPlugin.class);
        registerPlugin(WidgetBridgePlugin.class);
        registerPlugin(SmAlarmPlugin.class);
        registerPlugin(FocusLivePlugin.class);
        registerPlugin(AppIconPlugin.class);
        registerPlugin(SmSpeechPlugin.class);
        registerPlugin(FocusGuardPlugin.class);
        registerPlugin(StoreUpdatePlugin.class);
        registerPlugin(StoreReviewPlugin.class);
        registerPlugin(LaunchPlugin.class);
        CrashLog.install(this);
        restored = savedInstanceState != null;
        if (restored) forgetLink();
        // от края до края и на Android 14 и старше — как в Android 15+ (рекомендация Google Play):
        // приложение само рисует фон под панелями, отступы берёт из safe-area. После super: окно AppCompat уже создано
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // процесс WebView закрыт (нехватка памяти, сбой графики): без этого система закрывает всё приложение
        if (bridge != null) {
            bridge.addWebViewListener(new WebViewListener() {
                @Override
                public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    screenGone(view, detail);
                    return true;
                }
            });
        }
    }

    /** Записать причину для отчёта и открыть экран заново: сразу, при возвращении в приложение или по кнопке */
    private void screenGone(WebView view, RenderProcessGoneDetail detail) {
        String why = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? " crashed=" + detail.didCrash() + ", priority=" + detail.rendererPriorityAtExit()
            : "";
        int act = guard.gone(visible, SystemClock.elapsedRealtime());
        CrashLog.screenGone(this, visible, why, guard.recent());
        if (act == ScreenGuardCore.REOPEN) {
            reopen();
            return;
        }
        // мёртвый WebView больше не нужен — сразу вернуть его память системе
        if (view.getParent() instanceof ViewGroup) ((ViewGroup) view.getParent()).removeView(view);
        view.destroy();
        if (act == ScreenGuardCore.WAIT) goneHidden = true;
        else askReopen();
    }

    private void reopen() {
        forgetLink();
        recreate();
    }

    /** Ссылка, которой открыли приложение, уже сработала: после восстановления экрана второй раз её не открывать */
    private void forgetLink() {
        Intent i = getIntent();
        if (i != null && i.getData() != null) setIntent(new Intent(i).setData(null));
    }

    @Override
    public void onStart() {
        super.onStart();
        visible = true;
        if (goneHidden) {
            goneHidden = false;
            reopen();
        }
    }

    @Override
    public void onStop() {
        visible = false;
        super.onStop();
    }

    /** Телефон закрывает экран раз за разом: вместо того чтобы исчезнуть — объяснить и дать кнопку */
    private void askReopen() {
        boolean dark = (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK) == Configuration.UI_MODE_NIGHT_YES;
        int ink = dark ? Color.WHITE : 0xFF1C1C1E;
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setGravity(Gravity.CENTER);
        box.setPadding(dp(32), dp(32), dp(32), dp(32));
        box.setBackgroundColor(dark ? Color.BLACK : 0xFFF2F2F7);

        TextView title = new TextView(this);
        title.setText(Lang.t(this, "Приложение несколько раз закрылось", "The app closed several times", "Қолданба бірнеше рет жабылды", "La aplicación se cerró varias veces"));
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setTextColor(ink);
        title.setGravity(Gravity.CENTER);
        box.addView(title);

        TextView text = new TextView(this);
        text.setText(Lang.t(this,
            "Ваши записи на месте. Чаще всего так бывает, когда телефону не хватает памяти: закройте лишние приложения и откройте SuperMind снова.",
            "Your data is safe. This usually happens when the phone runs low on memory: close some other apps and open SuperMind again.",
            "Жазбаларыңыз сақтаулы. Көбіне телефонның жады жетпегенде осылай болады: артық қолданбаларды жауып, SuperMind-ты қайта ашыңыз.",
            "Tus datos están a salvo. Suele ocurrir cuando al teléfono le falta memoria: cierra otras aplicaciones y vuelve a abrir SuperMind."));
        text.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        text.setTextColor(ink);
        text.setAlpha(0.7f);
        text.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams tp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        tp.topMargin = dp(10);
        box.addView(text, tp);

        Button again = new Button(this);
        again.setText(Lang.t(this, "Открыть снова", "Open again", "Қайта ашу", "Abrir de nuevo"));
        again.setAllCaps(false);
        again.setTextSize(TypedValue.COMPLEX_UNIT_SP, 18);
        again.setTextColor(Color.WHITE);
        GradientDrawable bg = new GradientDrawable();
        bg.setColor(0xFF007AFF);
        bg.setCornerRadius(dp(16));
        again.setBackground(bg);
        LinearLayout.LayoutParams bp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(56));
        bp.topMargin = dp(28);
        box.addView(again, bp);
        again.setOnClickListener(v -> {
            guard.reset();
            reopen();
        });
        setContentView(box);
    }

    private int dp(float v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    /** Вызывается и для intent запуска (из BridgeActivity.load), и для новых (виджет, «Поделиться») */
    @Override
    protected void onNewIntent(Intent intent) {
        if (intent != null) {
            boolean stale = (restored && intent == getIntent())
                || (intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0;
            if (!stale) TodayWidget.queueFromIntent(this, intent);
        }
        super.onNewIntent(intent);
    }
}
