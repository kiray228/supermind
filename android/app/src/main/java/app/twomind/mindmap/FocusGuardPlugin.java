package app.twomind.mindmap;

import android.app.Activity;
import android.view.WindowManager;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONObject;

/** Строгий фокус: мост между src/native/focusGuard.ts и охраной рабочей фазы (FocusGuard) */
@CapacitorPlugin(name = "FocusGuard")
public class FocusGuardPlugin extends Plugin {

    @Override
    public void load() {
        FocusGuard.get(getContext()).attach(this);
    }

    @PluginMethod
    public void start(PluginCall call) {
        // числа из JS приходят как Integer, Long или Double
        long endAt = (long) call.getData().optDouble("endAt", 0);
        if (endAt <= 0) {
            call.reject("endAt required");
            return;
        }
        long grace = (long) call.getData().optDouble("graceMs", 20000);
        boolean pin = Boolean.TRUE.equals(call.getBoolean("pin", false));
        getBridge().executeOnMainThread(() ->
            FocusGuard.get(getContext()).start(
                endAt,
                pin,
                grace,
                call.getString("warnTitle", ""),
                call.getString("warnBody", ""),
                call.getString("channel", ""),
                (pinned) -> {
                    JSObject r = new JSObject();
                    r.put("pinned", pinned);
                    call.resolve(r);
                }
            )
        );
    }

    @PluginMethod
    public void stop(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            FocusGuard.get(getContext()).stop();
            call.resolve();
        });
    }

    @PluginMethod
    public void pinned(PluginCall call) {
        JSObject r = new JSObject();
        r.put("pinned", FocusGuard.get(getContext()).pinned());
        call.resolve(r);
    }

    /** Экран не гаснет, пока идёт таймер фокуса (on=false — снова гаснет как обычно) */
    @PluginMethod
    public void keepAwake(PluginCall call) {
        boolean on = Boolean.TRUE.equals(call.getBoolean("on", false));
        getBridge().executeOnMainThread(() -> {
            Activity a = getActivity();
            if (a != null) {
                if (on) a.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                else a.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            }
            call.resolve();
        });
    }

    /** В главном потоке — уже после onStart, который закрывает отсутствие */
    @PluginMethod
    public void takeLastAway(PluginCall call) {
        getBridge().executeOnMainThread(() -> {
            JSObject r = new JSObject();
            JSONObject a = FocusGuard.get(getContext()).takeLast();
            if (a != null) r.put("away", a);
            call.resolve(r);
        });
    }

    /** false — приложение ещё не слушает (только запускается) */
    boolean sendAway(JSONObject away) {
        if (!hasListeners("away")) return false;
        JSObject o = new JSObject();
        o.put("from", away.optLong("from"));
        o.put("to", away.optLong("to"));
        o.put("excused", away.optBoolean("excused", true));
        notifyListeners("away", o);
        return true;
    }
}
