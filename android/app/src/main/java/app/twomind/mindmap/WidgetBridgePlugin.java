package app.twomind.mindmap;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONException;

import java.lang.ref.WeakReference;

/**
 * Мост между приложением и виджетами SuperMind («Сегодня», «Календарь», «Привычки», «Карта»):
 * update — данные для виджетов; consumePending — действия из виджетов, ярлыков и «Поделиться».
 */
@CapacitorPlugin(name = "WidgetBridge")
public class WidgetBridgePlugin extends Plugin {

    private static WeakReference<WidgetBridgePlugin> instance = new WeakReference<>(null);

    /** Цвет окна под системными панелями; null — ещё не задан */
    private volatile Integer windowColor;

    @Override
    public void load() {
        instance = new WeakReference<>(this);
    }

    /** Поворот, смена темы телефона: SystemBars возвращает окну системный фон — после него ставим свой */
    @Override
    protected void handleOnConfigurationChanged(android.content.res.Configuration newConfig) {
        super.handleOnConfigurationChanged(newConfig);
        android.app.Activity a = getActivity();
        if (a == null || windowColor == null) return;
        android.view.View decor = a.getWindow().getDecorView();
        // плагины узнают о повороте по очереди — ждём, пока закончат все
        decor.post(() -> decor.setBackgroundColor(windowColor));
    }

    @PluginMethod
    public void update(PluginCall call) {
        String json = call.getString("json");
        if (json == null) {
            call.reject("json required");
            return;
        }
        TodayWidget.saveData(getContext(), json);
        SmWidgets.refreshAll(getContext());
        call.resolve();
    }

    /**
     * Действия из очереди. all — приложение открыли (resume, запуск): забрать всё. Иначе забирается всё, только если
     * приложение на экране; в фоне действие с открытой в виджете полоской «Отменить» и записи задач и трат после него
     * остаются (фокус, привычки и переходы проходят) —
     * wait (мс) говорит, когда спросить снова (тогда же придёт и событие pending)
     */
    @PluginMethod
    public void consumePending(PluginCall call) {
        boolean all = Boolean.TRUE.equals(call.getBoolean("all", false)) || onScreen();
        TodayWidget.Drain d = TodayWidget.drainPending(getContext(), all);
        if (d.barGone) {
            // полоска «Отменить» уходит сразу: действие уже у приложения
            TodayWidget.refreshAll(getContext());
            FinanceWidget.refreshAll(getContext());
            TodayWidget.scheduleUndoEnd(getContext());
        }
        JSObject r = new JSObject();
        try {
            r.put("actions", new JSArray(d.actions.toString()));
        } catch (JSONException e) {
            r.put("actions", new JSArray());
        }
        r.put("wait", d.wait);
        call.resolve(r);
    }

    /** Окно приложения видно (хотя бы частично — например, рядом с главным экраном) */
    private boolean onScreen() {
        android.app.Activity a = getActivity();
        return a instanceof androidx.lifecycle.LifecycleOwner && !a.isFinishing()
            && ((androidx.lifecycle.LifecycleOwner) a).getLifecycle().getCurrentState().isAtLeast(androidx.lifecycle.Lifecycle.State.STARTED);
    }

    /** Есть ли отпечаток или распознавание лица, которые можно использовать для входа */
    @PluginMethod
    public void biometricAvailable(PluginCall call) {
        int r = androidx.biometric.BiometricManager.from(getContext())
            .canAuthenticate(androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK);
        JSObject o = new JSObject();
        o.put("available", r == androidx.biometric.BiometricManager.BIOMETRIC_SUCCESS);
        call.resolve(o);
    }

    /** Системное окно отпечатка: ok = true — подтверждено; отмена или «Ввести код» — ok = false */
    @PluginMethod
    public void biometricVerify(PluginCall call) {
        if (!(getActivity() instanceof androidx.fragment.app.FragmentActivity)) {
            call.reject("no activity");
            return;
        }
        androidx.fragment.app.FragmentActivity act = (androidx.fragment.app.FragmentActivity) getActivity();
        String title = call.getString("title", "SuperMind");
        String subtitle = call.getString("subtitle", "");
        String negative = call.getString("negative", Lang.t(getContext(), "Отмена", "Cancel", "Бас тарту", "Cancelar"));
        act.runOnUiThread(() -> {
            // окно уже не на экране (приложение уходит в фон) — системное окно не откроется и не ответит
            if (!act.getLifecycle().getCurrentState().isAtLeast(androidx.lifecycle.Lifecycle.State.RESUMED) || act.isFinishing()) {
                JSObject o = new JSObject();
                o.put("ok", false);
                o.put("error", "not resumed");
                call.resolve(o);
                return;
            }
            androidx.biometric.BiometricPrompt prompt = new androidx.biometric.BiometricPrompt(
                act,
                androidx.core.content.ContextCompat.getMainExecutor(act),
                new androidx.biometric.BiometricPrompt.AuthenticationCallback() {
                    @Override
                    public void onAuthenticationSucceeded(androidx.biometric.BiometricPrompt.AuthenticationResult result) {
                        JSObject o = new JSObject();
                        o.put("ok", true);
                        call.resolve(o);
                    }

                    @Override
                    public void onAuthenticationError(int code, CharSequence message) {
                        JSObject o = new JSObject();
                        o.put("ok", false);
                        o.put("error", String.valueOf(message));
                        call.resolve(o);
                    }
                }
            );
            androidx.biometric.BiometricPrompt.PromptInfo.Builder info = new androidx.biometric.BiometricPrompt.PromptInfo.Builder()
                .setTitle(title)
                .setNegativeButtonText(negative)
                .setAllowedAuthenticators(androidx.biometric.BiometricManager.Authenticators.BIOMETRIC_WEAK);
            if (!subtitle.isEmpty()) info.setSubtitle(subtitle);
            prompt.authenticate(info.build());
        });
    }

    /**
     * Цвет окна под приложением — под темой SuperMind, а не системы. Его видно в полосах под системными
     * панелями, когда WebView старше 140 и Capacitor отодвигает содержимое отступами вместо env(safe-area-inset-*)
     */
    @PluginMethod
    public void setWindowColor(PluginCall call) {
        String c = call.getString("color", "");
        if (getActivity() == null || c == null || !c.matches("#[0-9a-fA-F]{6}")) {
            call.resolve();
            return;
        }
        int color = android.graphics.Color.parseColor(c);
        windowColor = color;
        getActivity().runOnUiThread(() -> {
            getActivity().getWindow().getDecorView().setBackgroundColor(color);
            call.resolve();
        });
    }

    /** Прятать содержимое в списке недавних приложений (FLAG_SECURE — заодно запрещает скриншоты) */
    @PluginMethod
    public void setSecure(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        // окно записи из виджета открывается без приложения — настройка нужна и ему
        getContext().getSharedPreferences(TodayWidget.PREFS, android.content.Context.MODE_PRIVATE).edit().putBoolean(QuickEntryActivity.KEY_SECURE, on).apply();
        if (getActivity() == null) {
            call.resolve();
            return;
        }
        getActivity().runOnUiThread(() -> {
            if (on) getActivity().getWindow().addFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
            else getActivity().getWindow().clearFlags(android.view.WindowManager.LayoutParams.FLAG_SECURE);
            call.resolve();
        });
    }

    /**
     * Откуда установлено приложение: com.android.vending — Google Play (обновляет сам магазин),
     * пусто или другое — APK с сайта (обновление предлагает само приложение)
     */
    @PluginMethod
    public void installSource(PluginCall call) {
        String src = null;
        try {
            android.content.pm.PackageManager pm = getContext().getPackageManager();
            String pkg = getContext().getPackageName();
            if (android.os.Build.VERSION.SDK_INT >= 30) src = pm.getInstallSourceInfo(pkg).getInstallingPackageName();
            else src = pm.getInstallerPackageName(pkg);
        } catch (Exception ignored) {
            // неизвестно — как APK с сайта
        }
        JSObject r = new JSObject();
        r.put("installer", src == null ? "" : src);
        call.resolve(r);
    }

    /**
     * Режим звонка телефона: normal, vibrate или silent. Звук выполнения задачи играет только в обычном режиме —
     * в беззвучном и на вибрации молчит (Web Audio идёт по громкости медиа и сам о режиме не знает)
     */
    @PluginMethod
    public void ringerMode(PluginCall call) {
        String mode = "normal";
        try {
            android.media.AudioManager am = (android.media.AudioManager) getContext().getSystemService(android.content.Context.AUDIO_SERVICE);
            int m = am == null ? android.media.AudioManager.RINGER_MODE_NORMAL : am.getRingerMode();
            if (m == android.media.AudioManager.RINGER_MODE_SILENT) mode = "silent";
            else if (m == android.media.AudioManager.RINGER_MODE_VIBRATE) mode = "vibrate";
        } catch (Exception ignored) {
            // неизвестно — как обычный режим
        }
        JSObject r = new JSObject();
        r.put("mode", mode);
        call.resolve(r);
    }

    /** Открыть ссылку в браузере телефона (скачать новую версию APK) — только https */
    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !url.startsWith("https://")) {
            call.reject("bad url");
            return;
        }
        try {
            android.content.Intent i = new android.content.Intent(android.content.Intent.ACTION_VIEW, android.net.Uri.parse(url))
                .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(i);
            call.resolve();
        } catch (Exception e) {
            call.reject(e.getMessage());
        }
    }

    /**
     * Вход через Google и Apple: страница провайдера во вкладке браузера поверх приложения (Custom Tab).
     * Ответ вернётся ссылкой supermind://sso?… (appUrlOpen). Нет браузера с вкладками — обычный браузер.
     */
    @PluginMethod
    public void openTab(PluginCall call) {
        String url = call.getString("url");
        if (url == null || !url.startsWith("https://")) {
            call.reject("bad url");
            return;
        }
        android.net.Uri uri = android.net.Uri.parse(url);
        try {
            androidx.browser.customtabs.CustomTabsIntent tab = new androidx.browser.customtabs.CustomTabsIntent.Builder()
                .setShowTitle(true)
                .setShareState(androidx.browser.customtabs.CustomTabsIntent.SHARE_STATE_OFF)
                .build();
            tab.launchUrl(getActivity(), uri);
            call.resolve();
        } catch (Exception e) {
            try {
                getContext().startActivity(new android.content.Intent(android.content.Intent.ACTION_VIEW, uri)
                    .addFlags(android.content.Intent.FLAG_ACTIVITY_NEW_TASK));
                call.resolve();
            } catch (Exception e2) {
                call.reject(e2.getMessage());
            }
        }
    }

    /** Новые действия в очереди — приложение заберёт их сразу, если запущено */
    static void notifyPending() {
        WidgetBridgePlugin p = instance.get();
        if (p != null) p.notifyListeners("pending", new JSObject());
    }

    @Override
    protected void handleOnNewIntent(android.content.Intent intent) {
        super.handleOnNewIntent(intent);
        notifyPending();
    }
}
