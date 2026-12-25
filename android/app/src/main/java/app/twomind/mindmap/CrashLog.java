package app.twomind.mindmap;

import android.app.ActivityManager;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.os.Build;
import android.os.Debug;
import android.util.Log;
import android.webkit.WebView;

import androidx.annotation.RequiresApi;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.List;

/**
 * Последнее падение приложения — в файл last-crash.txt (папка данных приложения). При следующем запуске
 * src/native/crashLog.ts отправляет его в отчёт об ошибках и удаляет. Без этого падение на телефоне пользователя
 * (например, Xiaomi) видно только в Play Console, и то не всегда.
 */
final class CrashLog {
    static final String FILE = "last-crash.txt";
    private static boolean installed = false;
    /** Чем закончился прошлый экран — для странички при её запуске (LaunchPlugin). Отдаётся один раз */
    private static String ended = "";
    private static boolean asked = false;

    private CrashLog() {}

    /** Записывать необработанные исключения Java; дальше падение идёт как обычно (система закроет приложение) */
    static synchronized void install(Context context) {
        if (installed) return;
        installed = true;
        final Context app = context.getApplicationContext();
        final Thread.UncaughtExceptionHandler prev = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, e) -> {
            try {
                write(app, "native", e + "\n" + Log.getStackTraceString(e));
            } catch (Throwable ignored) {
                // записать не вышло — падаем как есть
            }
            if (prev != null) prev.uncaughtException(thread, e);
        });
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            new Thread(() -> {
                try {
                    lastExit(app);
                } catch (Throwable ignored) {
                    // система не рассказала, почему закрыла приложение, — отчёта не будет
                }
            }, "sm-last-exit").start();
        }
    }

    /**
     * Система закрыла экран (процесс WebView). Видно ли было приложение — главное: свёрнутое Android закрывает
     * сам и это обычное дело, а открытое — значит, памяти не хватило или WebView упал.
     */
    static void screenGone(Context context, boolean visible, String why, int again) {
        if (visible) synchronized (CrashLog.class) {
            ended = "gone";
        }
        // про открытый экран узнать важнее: не затирать такую запись фоновой
        if (!visible && new File(context.getFilesDir(), FILE).exists()) return;
        write(context, "webview", "WebView renderer gone in " + (visible ? "foreground" : "background") + why
            + "\n\n\n\n" + "reopened " + again + " in a minute\n" + memory(context) + "\n" + webView(context));
    }

    /**
     * Чем закончился прошлый экран: gone — система закрыла открытый экран, memory — закрыла всё приложение из-за памяти,
     * crash — приложение упало или зависло, пусто — ничего плохого. Страница сама этого знать не может: её запись
     * «человек вышел» телефон пишет на диск с задержкой, и смахнутое сразу после выхода приложение выглядело бы вылетом.
     */
    static synchronized String ended(Context app) {
        String was = ended;
        ended = "";
        boolean first = !asked;
        asked = true;
        // экран пересоздан или перезагружен в том же приложении: само оно не закрывалось
        if (!was.isEmpty() || !first || Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return was;
        try {
            return lastEnd(app);
        } catch (Throwable e) {
            return "";
        }
    }

    @RequiresApi(Build.VERSION_CODES.R)
    private static String lastEnd(Context app) {
        ActivityManager am = (ActivityManager) app.getSystemService(Context.ACTIVITY_SERVICE);
        for (ApplicationExitInfo x : am.getHistoricalProcessExitReasons(app.getPackageName(), 0, 5)) {
            // у приложения бывают и другие процессы; список — от свежих к старым, важен только последний запуск
            if (!app.getPackageName().equals(x.getProcessName())) continue;
            SharedPreferences prefs = app.getSharedPreferences("sm_exits", Context.MODE_PRIVATE);
            long seen = prefs.getLong("ended", -1);
            prefs.edit().putLong("ended", x.getTimestamp()).apply();
            if (seen < 0 || x.getTimestamp() <= seen) return "";
            return endName(x.getReason(), x.getImportance() <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_VISIBLE);
        }
        return "";
    }

    /** Только то, что случилось на открытом экране и точно не по воле человека */
    static String endName(int reason, boolean onScreen) {
        if (!onScreen) return "";
        switch (reason) {
            case ApplicationExitInfo.REASON_LOW_MEMORY:
                return "memory";
            case ApplicationExitInfo.REASON_CRASH:
            case ApplicationExitInfo.REASON_CRASH_NATIVE:
            case ApplicationExitInfo.REASON_ANR:
                return "crash";
            default:
                return "";
        }
    }

    private static String memory(Context context) {
        try {
            ActivityManager am = (ActivityManager) context.getSystemService(Context.ACTIVITY_SERVICE);
            ActivityManager.MemoryInfo m = new ActivityManager.MemoryInfo();
            am.getMemoryInfo(m);
            Debug.MemoryInfo own = new Debug.MemoryInfo();
            Debug.getMemoryInfo(own);
            return "memory free " + (m.availMem >> 20) + " of " + (m.totalMem >> 20) + " MB, low=" + m.lowMemory
                + ", lowRamDevice=" + am.isLowRamDevice() + ", app " + (own.getTotalPss() >> 10) + " MB, graphics " + own.getMemoryStat("summary.graphics") + " KB";
        } catch (Exception e) {
            return "memory ?";
        }
    }

    private static String webView(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return "";
        try {
            PackageInfo p = WebView.getCurrentWebViewPackage();
            return p == null ? "" : "webview " + p.packageName + " " + p.versionName;
        } catch (Exception e) {
            return "";
        }
    }

    /** Почему система закрыла приложение в прошлый раз (Android 11+): зависание, сбой в библиотеке, нехватка памяти на экране */
    @RequiresApi(Build.VERSION_CODES.R)
    private static void lastExit(Context app) {
        ActivityManager am = (ActivityManager) app.getSystemService(Context.ACTIVITY_SERVICE);
        List<ApplicationExitInfo> list = am.getHistoricalProcessExitReasons(app.getPackageName(), 0, 5);
        if (list.isEmpty()) return;
        SharedPreferences prefs = app.getSharedPreferences("sm_exits", Context.MODE_PRIVATE);
        long seen = prefs.getLong("at", -1);
        prefs.edit().putLong("at", list.get(0).getTimestamp()).apply();
        // первый запуск этой версии: прошлые закрытия случились ещё со старой
        if (seen < 0) return;
        for (ApplicationExitInfo x : list) {
            if (x.getTimestamp() <= seen) return;
            String name = exitName(x.getReason(), x.getImportance() <= ActivityManager.RunningAppProcessInfo.IMPORTANCE_VISIBLE);
            if (name == null) continue;
            // исключение Java и закрытый экран уже записаны подробнее
            if (new File(app.getFilesDir(), FILE).exists()) return;
            write(app, "exit", "App process ended: " + name + "\n" + mainThread(x)
                + "\n\n\n\nimportance " + x.getImportance() + ", status " + x.getStatus() + ", pss " + (x.getPss() >> 10) + " MB, rss " + (x.getRss() >> 10) + " MB\n"
                + x.getDescription() + "\n" + memory(app));
            return;
        }
    }

    /** Имя причины или null — закрытие обычное (свайп, обновление, фон) */
    static String exitName(int reason, boolean onScreen) {
        switch (reason) {
            case ApplicationExitInfo.REASON_ANR:
                return "ANR";
            case ApplicationExitInfo.REASON_CRASH_NATIVE:
                return "native crash";
            case ApplicationExitInfo.REASON_INITIALIZATION_FAILURE:
                return "initialization failure";
            case ApplicationExitInfo.REASON_LOW_MEMORY:
                return onScreen ? "low memory on screen" : null;
            case ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE:
                return onScreen ? "excessive resource usage" : null;
            case ApplicationExitInfo.REASON_SIGNALED:
                return onScreen ? "killed by signal" : null;
            default:
                return null;
        }
    }

    /** Чем был занят главный поток при зависании: начало его стека */
    @RequiresApi(Build.VERSION_CODES.R)
    private static String mainThread(ApplicationExitInfo x) {
        if (x.getReason() != ApplicationExitInfo.REASON_ANR) return "";
        try (InputStream in = x.getTraceInputStream()) {
            if (in == null) return "";
            BufferedReader r = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
            StringBuilder out = new StringBuilder();
            boolean main = false;
            String line;
            for (int n = 0; n < 5000 && (line = r.readLine()) != null; n++) {
                if (line.startsWith("\"main\"")) main = true;
                else if (main && line.isEmpty()) break;
                else if (main && line.trim().startsWith("at ")) out.append(line.trim()).append('\n');
                if (out.length() > 1500) break;
            }
            return out.toString().trim();
        } catch (Exception e) {
            return "";
        }
    }

    /** kind — native (Java), webview (закрыт процесс WebView) или exit (система закрыла приложение) */
    static void write(Context context, String kind, String text) {
        String device = Build.MANUFACTURER + " " + Build.MODEL + " · Android " + Build.VERSION.RELEASE + " (API " + Build.VERSION.SDK_INT + ")";
        String body = kind + "\n" + device + "\n" + text;
        if (body.length() > 6000) body = body.substring(0, 6000);
        try (FileOutputStream out = new FileOutputStream(new File(context.getFilesDir(), FILE), false)) {
            out.write(body.getBytes(StandardCharsets.UTF_8));
        } catch (Exception ignored) {
            // нет места или доступа — отчёта не будет
        }
    }
}
