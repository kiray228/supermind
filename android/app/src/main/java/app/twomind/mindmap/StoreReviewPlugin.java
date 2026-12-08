package app.twomind.mindmap;

import android.app.Activity;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.play.core.review.ReviewInfo;
import com.google.android.play.core.review.ReviewManager;
import com.google.android.play.core.review.ReviewManagerFactory;

/**
 * Оценка в Google Play (In-App Review API; JS — src/native/rateApp.ts): системное окно оценки поверх приложения.
 * Покажет ли его Play, решает он сам (свой лимит, только для установленных из Play); узнать, оценил ли человек,
 * нельзя — по правилам Play ответ всегда одинаковый. launched — окно запрошено (не обязательно показано).
 */
@CapacitorPlugin(name = "StoreReview")
public class StoreReviewPlugin extends Plugin {
    private ReviewManager manager;

    @Override
    public void load() {
        manager = ReviewManagerFactory.create(getContext());
    }

    private static JSObject result(boolean launched) {
        JSObject r = new JSObject();
        r.put("launched", launched);
        return r;
    }

    private Activity activity() {
        Activity a = getActivity();
        return a == null || a.isFinishing() || a.isDestroyed() ? null : a;
    }

    @PluginMethod
    public void requestReview(PluginCall call) {
        if (activity() == null) {
            call.resolve(result(false));
            return;
        }
        try {
            manager.requestReviewFlow().addOnCompleteListener((t) -> {
                ReviewInfo info = t.isSuccessful() ? t.getResult() : null;
                // пока ждали ответа Play, экран могли закрыть
                Activity a = activity();
                if (info == null || a == null) {
                    call.resolve(result(false));
                    return;
                }
                try {
                    manager.launchReviewFlow(a, info).addOnCompleteListener((f) -> call.resolve(result(true)));
                } catch (RuntimeException e) {
                    call.resolve(result(false));
                }
            });
        } catch (RuntimeException e) {
            // нет Google Play на устройстве
            call.resolve(result(false));
        }
    }
}
