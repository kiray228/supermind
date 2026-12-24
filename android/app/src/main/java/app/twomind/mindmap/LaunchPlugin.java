package app.twomind.mindmap;

import android.content.Context;
import android.webkit.JavascriptInterface;

import com.getcapacitor.Plugin;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Чем закончился прошлый экран (CrashLog.ended) — странице, сразу и без ожидания: от этого зависит первый кадр
 * (лёгкий режим, src/store/session.ts), а обычный вызов плагина отвечает уже после него.
 * load() выполняется до загрузки страницы, поэтому window.smLaunch есть с первой строки её кода.
 */
@CapacitorPlugin(name = "SmLaunch")
public class LaunchPlugin extends Plugin {
    @Override
    public void load() {
        getBridge().getWebView().addJavascriptInterface(new Ended(getContext().getApplicationContext()), "smLaunch");
    }

    public static final class Ended {
        private final Context app;

        Ended(Context app) {
            this.app = app;
        }

        @JavascriptInterface
        public String ended() {
            return CrashLog.ended(app);
        }
    }
}
