package app.twomind.mindmap;

import android.content.Context;
import android.os.Build;
import android.util.Log;

import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;

/**
 * Последнее падение приложения — в файл last-crash.txt (папка данных приложения). При следующем запуске
 * src/native/crashLog.ts отправляет его в отчёт об ошибках и удаляет. Без этого падение на телефоне пользователя
 * (например, Xiaomi) видно только в Play Console, и то не всегда.
 */
final class CrashLog {
    static final String FILE = "last-crash.txt";
    private static boolean installed = false;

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
    }

    /** kind — native (Java) или webview (упал процесс WebView) */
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
