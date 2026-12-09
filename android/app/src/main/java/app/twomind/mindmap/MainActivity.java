package app.twomind.mindmap;

import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebView;

import androidx.activity.EdgeToEdge;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {
    /** Активность восстановлена системой — исходный intent уже обработан раньше */
    private boolean restored = false;
    /** когда в последний раз падал процесс WebView (elapsedRealtime) — переживает пересоздание экрана */
    private static long lastRendererGone = 0;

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
        CrashLog.install(this);
        restored = savedInstanceState != null;
        // от края до края и на Android 14 и старше — как в Android 15+ (рекомендация Google Play):
        // приложение само рисует фон под панелями, отступы берёт из safe-area. После super: окно AppCompat уже создано
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        // процесс WebView упал (нехватка памяти, сбой графики): без этого система закрывает всё приложение.
        // Записываем причину для отчёта и пересоздаём экран — приложение открывается заново, а не вылетает
        if (bridge != null) {
            bridge.addWebViewListener(new WebViewListener() {
                @Override
                public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                    String why = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                        ? "crashed=" + detail.didCrash() + ", priority=" + detail.rendererPriorityAtExit()
                        : "";
                    CrashLog.write(MainActivity.this, "webview", "WebView renderer gone " + why);
                    // упал снова сразу после пересоздания — не крутимся по кругу, закрываемся
                    long now = android.os.SystemClock.elapsedRealtime();
                    if (now - lastRendererGone < 15000) {
                        finish();
                        return true;
                    }
                    lastRendererGone = now;
                    recreate();
                    return true;
                }
            });
        }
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
