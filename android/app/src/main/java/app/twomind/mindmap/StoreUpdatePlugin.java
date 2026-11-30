package app.twomind.mindmap;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.play.core.appupdate.AppUpdateInfo;
import com.google.android.play.core.appupdate.AppUpdateManager;
import com.google.android.play.core.appupdate.AppUpdateManagerFactory;
import com.google.android.play.core.appupdate.AppUpdateOptions;
import com.google.android.play.core.install.model.ActivityResult;
import com.google.android.play.core.install.model.AppUpdateType;
import com.google.android.play.core.install.model.UpdateAvailability;

/**
 * Новая версия в Google Play (In-App Updates; JS — src/native/storeUpdate.ts): есть ли она и системное окно
 * немедленного обновления, а если оно недоступно — страница приложения в Play.
 */
@CapacitorPlugin(name = "StoreUpdate")
public class StoreUpdatePlugin extends Plugin {
    private static final String PREFS = "sm_store_update";
    /** Номер сборки, до которой начали обновлять: прерванное обновление продолжаем, только если начали его мы */
    private static final String KEY = "started";

    private AppUpdateManager manager;

    @Override
    public void load() {
        manager = AppUpdateManagerFactory.create(getContext());
    }

    private static boolean available(AppUpdateInfo i) {
        return i.updateAvailability() == UpdateAvailability.UPDATE_AVAILABLE
            || i.updateAvailability() == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS;
    }

    /** Не из Play, нет сети или магазина — просто «нет обновления» */
    @PluginMethod
    public void check(PluginCall call) {
        JSObject r = new JSObject();
        manager.getAppUpdateInfo().addOnCompleteListener((t) -> {
            r.put("available", t.isSuccessful() && t.getResult() != null && available(t.getResult()));
            call.resolve(r);
        });
    }

    @PluginMethod
    public void openUpdate(PluginCall call) {
        manager.getAppUpdateInfo().addOnCompleteListener((t) -> {
            AppUpdateInfo info = t.isSuccessful() ? t.getResult() : null;
            if (info == null || !available(info) || !info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE) || !flow(info)) openStore();
            call.resolve();
        });
    }

    /** Окно немедленного обновления; false — открыть не удалось */
    private boolean flow(AppUpdateInfo info) {
        Activity a = getActivity();
        if (a == null || a.isFinishing()) return false;
        try {
            started(info.availableVersionCode());
            manager
                .startUpdateFlow(info, a, AppUpdateOptions.newBuilder(AppUpdateType.IMMEDIATE).build())
                .addOnCompleteListener((t) -> {
                    boolean ok = t.isSuccessful() && t.getResult() != null;
                    if (ok && t.getResult() == Activity.RESULT_OK) return;
                    // человек отказался — не настаиваем; не вышло — пусть обновит на странице магазина
                    started(0);
                    if (!ok || t.getResult() == ActivityResult.RESULT_IN_APP_UPDATE_FAILED) openStore();
                });
            return true;
        } catch (RuntimeException e) {
            started(0);
            return false;
        }
    }

    private void openStore() {
        String id = getContext().getPackageName();
        try {
            getContext().startActivity(view("market://details?id=" + id).setPackage("com.android.vending"));
        } catch (RuntimeException e) {
            try {
                getContext().startActivity(view("https://play.google.com/store/apps/details?id=" + id));
            } catch (RuntimeException ignored) {
                // нет ни магазина, ни браузера
            }
        }
    }

    private static Intent view(String url) {
        return new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
    }

    private SharedPreferences prefs() {
        return getContext().getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    private void started(int versionCode) {
        if (versionCode == 0) prefs().edit().remove(KEY).apply();
        else prefs().edit().putInt(KEY, versionCode).apply();
    }

    private long currentVersion() {
        try {
            PackageInfo p = getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), 0);
            return Build.VERSION.SDK_INT >= 28 ? p.getLongVersionCode() : p.versionCode;
        } catch (Exception e) {
            return 0;
        }
    }

    /** Человек свернул приложение посреди обновления — по правилам Play показываем его окно снова */
    @Override
    protected void handleOnResume() {
        super.handleOnResume();
        int vc = prefs().getInt(KEY, 0);
        if (vc == 0) return;
        if (currentVersion() >= vc) {
            // уже обновились
            started(0);
            return;
        }
        manager.getAppUpdateInfo().addOnSuccessListener((info) -> {
            // пока ждали ответа, мог прийти отказ
            if (prefs().getInt(KEY, 0) == 0) return;
            if (info.updateAvailability() == UpdateAvailability.DEVELOPER_TRIGGERED_UPDATE_IN_PROGRESS
                && info.isUpdateTypeAllowed(AppUpdateType.IMMEDIATE)) flow(info);
            else started(0);
        });
    }
}
