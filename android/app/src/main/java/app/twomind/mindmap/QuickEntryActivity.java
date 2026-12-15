package app.twomind.mindmap;

import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.text.Editable;
import android.text.InputFilter;
import android.text.InputType;
import android.text.TextWatcher;
import android.text.method.DigitsKeyListener;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.TextView;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.math.BigDecimal;
import java.util.Calendar;
import java.util.Locale;
import java.util.UUID;

/**
 * Окно быстрой записи поверх главного экрана: новая задача (виджет «Сегодня») или трата («Финансы»).
 * Без WebView: запись встаёт в очередь виджетов и сразу видна в них, приложение заберёт её само.
 * uid создаётся при открытии окна и переживает поворот — двойное нажатие не создаёт две записи.
 */
public class QuickEntryActivity extends AppCompatActivity {

    static final String TASK = "task";
    static final String EXPENSE = "expense";
    /** Настройка приложения «Прятать в недавних» (WidgetBridge.setSecure) */
    static final String KEY_SECURE = "secure";
    private static final String EXTRA_MODE = "sm_mode";
    private static final String[] DATE_KEYS = { "today", "tomorrow", "none" };

    private boolean expense, saved, imeShown;
    private String uid, own;
    /** выбранный день задачи (DATE_KEYS) или id категории траты; пусто — не выбрано */
    private String choice = "";
    /** счёт, который показан в окне: пока оно открыто, данные могли обновиться */
    private String acc = "";
    private int dec;
    private String zero = "0";
    /** названия категорий (без значка) — для полоски «Отменить» в виджете «Финансы», как на iPhone */
    private final java.util.Map<String, String> catNames = new java.util.HashMap<>();
    private EditText input, note;
    private TextView error;
    private Button save;

    // ---------- Когда окно доступно ----------

    /** Приложение прислало задачи и метку владельца; после выхода из аккаунта метки нет */
    static boolean canAddTask(JSONObject data) {
        return data != null && data.optJSONArray("tasks") != null && !TodayWidget.owner(data).isEmpty();
    }

    /** Приложение прислало счёт и категории для траты */
    static boolean canAddExpense(JSONObject data) {
        JSONObject add = addData(data);
        if (add == null || add.optString("acc").isEmpty() || TodayWidget.owner(data).isEmpty()) return false;
        JSONArray cats = add.optJSONArray("cats");
        return cats != null && cats.length() > 0;
    }

    private static JSONObject addData(JSONObject data) {
        JSONObject fin = data != null ? data.optJSONObject("fin") : null;
        return fin != null ? fin.optJSONObject("add") : null;
    }

    static PendingIntent intent(Context ctx, String mode) {
        Intent i = new Intent(ctx, QuickEntryActivity.class)
            .setAction("app.twomind.mindmap.quick." + mode)
            .putExtra(EXTRA_MODE, mode)
            // каждый раз новое окно в своей задаче: приложение остаётся где было
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TASK);
        return PendingIntent.getActivity(ctx, 0, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    // ---------- Окно ----------

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (getSharedPreferences(TodayWidget.PREFS, MODE_PRIVATE).getBoolean(KEY_SECURE, false)) {
            getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        }
        expense = EXPENSE.equals(getIntent().getStringExtra(EXTRA_MODE));
        JSONObject data = SmWidgets.data(this);
        // виджет нарисован раньше, а данных уже нет (вышли из аккаунта, убрали счета)
        if (expense ? !canAddExpense(data) : !canAddTask(data)) {
            openApp();
            return;
        }
        uid = state != null ? state.getString("uid") : null;
        if (uid == null) uid = UUID.randomUUID().toString();
        own = state != null ? state.getString("own", "") : TodayWidget.owner(data);
        choice = state != null ? state.getString("choice", "") : expense ? "" : DATE_KEYS[0];
        saved = state != null && state.getBoolean("saved");
        imeShown = state != null;

        setContentView(R.layout.quick_entry);
        save = findViewById(R.id.q_save);
        layoutWindow();
        input = findViewById(expense ? R.id.q_amount : R.id.q_title_input);
        note = findViewById(R.id.q_note);
        error = findViewById(R.id.q_error);
        input.setVisibility(View.VISIBLE);
        TextView title = findViewById(R.id.q_heading);
        String heading = expense ? Lang.t(this, "Новая трата", "New expense", "Жаңа шығын", "Nuevo gasto") : Lang.t(this, "Новая задача", "New task", "Жаңа тапсырма", "Nueva tarea");
        title.setText(heading);
        setTitle(heading);
        ViewCompat.setAccessibilityHeading(title, true);
        Button open = findViewById(R.id.q_open);
        open.setText(Lang.t(this, "Открыть приложение", "Open the app", "Қолданбаны ашу", "Abrir la app"));
        open.setOnClickListener(v -> openApp());
        View close = findViewById(R.id.q_close);
        close.setContentDescription(Lang.t(this, "Закрыть", "Close", "Жабу", "Cerrar"));
        close.setOnClickListener(v -> close());
        save.setOnClickListener(v -> save());
        if (expense) buildExpense(addData(data), data.optJSONObject("fin"));
        else buildTask(data);

        input.addTextChangedListener(new TextWatcher() {
            @Override
            public void beforeTextChanged(CharSequence s, int a, int b, int c) {}

            @Override
            public void onTextChanged(CharSequence s, int a, int b, int c) {}

            @Override
            public void afterTextChanged(Editable s) {
                fail(null);
                updateSave();
            }
        });
        updateSave();
        if (state == null) input.requestFocus();
    }

    @Override
    protected void onRestoreInstanceState(Bundle state) {
        super.onRestoreInstanceState(state);
        if (input != null) updateSave();
    }

    @Override
    protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putString("uid", uid);
        out.putString("own", own);
        out.putString("choice", choice);
        out.putBoolean("saved", saved);
    }

    /** Клавиатура — сразу, как только окно получило фокус (просьбы в манифесте хватает не всем клавиатурам) */
    @Override
    public void onWindowFocusChanged(boolean focus) {
        super.onWindowFocusChanged(focus);
        if (!focus || imeShown || input == null) return;
        imeShown = true;
        input.post(() -> WindowCompat.getInsetsController(getWindow(), input).show(WindowInsetsCompat.Type.ime()));
    }

    /** Низкий экран: телефон лежит на боку */
    private boolean low() {
        return getResources().getConfiguration().screenHeightDp < 480;
    }

    /** Карточка внизу, над клавиатурой и панелями системы; нажатие мимо закрывает, только если ничего не введено */
    private void layoutWindow() {
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        FrameLayout root = findViewById(R.id.q_root);
        View card = findViewById(R.id.q_card);
        FrameLayout.LayoutParams lp = (FrameLayout.LayoutParams) card.getLayoutParams();
        if (getResources().getConfiguration().screenWidthDp > 520) {
            lp.width = dp(500);
            card.setLayoutParams(lp);
        }
        card.setClipToOutline(true);
        if (low()) {
            // над клавиатурой помещаются только шапка и поле — «Сохранить» должно быть видно сразу
            ((ViewGroup) save.getParent()).removeView(save);
            LinearLayout.LayoutParams sp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(40));
            sp.setMarginEnd(dp(8));
            save.setMinHeight(0);
            save.setMinimumHeight(0);
            save.setPadding(dp(16), 0, dp(16), 0);
            LinearLayout head = findViewById(R.id.q_head);
            head.addView(save, 1, sp);
        }
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            Insets ime = insets.getInsets(WindowInsetsCompat.Type.ime());
            v.setPadding(bars.left, bars.top, bars.right, Math.max(bars.bottom, ime.bottom));
            return WindowInsetsCompat.CONSUMED;
        });
        root.setOnClickListener(v -> {
            if (input == null || (input.getText().toString().trim().isEmpty() && note.getText().toString().trim().isEmpty())) close();
        });
    }

    private void buildTask(JSONObject data) {
        input.setHint(Lang.t(this, "Что нужно сделать?", "What needs to be done?", "Не істеу керек?", "¿Qué hay que hacer?"));
        input.setFilters(new InputFilter[] { new InputFilter.LengthFilter(WidgetCore.MAX_TITLE) });
        submitOnDone(input);
        String[] names = {
            Lang.t(this, "Сегодня", "Today", "Бүгін", "Hoy"),
            Lang.t(this, "Завтра", "Tomorrow", "Ертең", "Mañana"),
            Lang.t(this, "Без даты", "No date", "Күнсіз", "Sin fecha"),
        };
        RadioGroup group = findViewById(R.id.q_choices);
        group.setContentDescription(Lang.t(this, "Когда", "When", "Қашан", "Cuándo"));
        for (int i = 0; i < names.length; i++) addChoice(group, i, names[i], DATE_KEYS[i]);

        // частые названия подставляются в поле одним нажатием
        JSONArray qt = data.optJSONArray("qt");
        LinearLayout quick = findViewById(R.id.q_quick);
        for (int i = 0; qt != null && i < Math.min(8, qt.length()); i++) {
            String text = WidgetCore.clean(qt.optString(i), 60);
            if (text.isEmpty()) continue;
            Button b = (Button) getLayoutInflater().inflate(R.layout.quick_entry_quick, quick, false);
            b.setText(text);
            b.setOnClickListener(v -> {
                input.setText(text);
                input.setSelection(text.length());
            });
            quick.addView(b);
        }
        if (quick.getChildCount() > 0) findViewById(R.id.q_quick_scroll).setVisibility(View.VISIBLE);
    }

    private void buildExpense(JSONObject add, JSONObject fin) {
        dec = add.optInt("dec", 0) > 0 ? 2 : 0;
        zero = fin.optString("zs", "0");
        input.setHint(zero);
        // запятая, точка и пробелы — на любой клавиатуре и при вставке
        input.setKeyListener(DigitsKeyListener.getInstance("0123456789,. "));
        input.setRawInputType(InputType.TYPE_CLASS_NUMBER | (dec > 0 ? InputType.TYPE_NUMBER_FLAG_DECIMAL : 0));
        input.setFilters(new InputFilter[] { new InputFilter.LengthFilter(24) });
        note.setVisibility(View.VISIBLE);
        note.setHint(Lang.t(this, "Комментарий", "Note", "Түсініктеме", "Nota"));
        note.setFilters(new InputFilter[] { new InputFilter.LengthFilter(WidgetCore.MAX_NOTE) });
        submitOnDone(note);
        TextView label = findViewById(R.id.q_label);
        label.setVisibility(View.VISIBLE);
        label.setText(Lang.t(this, "Сумма", "Amount", "Сома", "Monto"));
        label.setLabelFor(R.id.q_amount);

        acc = add.optString("acc");
        String name = add.optString("an");
        if (!name.isEmpty()) {
            TextView account = findViewById(R.id.q_account);
            account.setVisibility(View.VISIBLE);
            account.setText(Lang.t(this, "Счёт: ", "Account: ", "Шот: ", "Cuenta: ") + name);
        }
        RadioGroup group = findViewById(R.id.q_choices);
        group.setContentDescription(Lang.t(this, "Категория", "Category", "Санат", "Categoría"));
        JSONArray cats = add.optJSONArray("cats");
        for (int i = 0; cats != null && i < cats.length(); i++) {
            JSONObject c = cats.optJSONObject(i);
            if (c == null || c.optString("id").isEmpty()) continue;
            addChoice(group, i, (c.optString("e") + " " + c.optString("n")).trim(), c.optString("id"));
            catNames.put(c.optString("id"), c.optString("n"));
        }
    }

    private void submitOnDone(EditText field) {
        field.setOnEditorActionListener((v, action, event) -> {
            if (action != EditorInfo.IME_ACTION_DONE) return false;
            save();
            return true;
        });
    }

    private void addChoice(RadioGroup group, int i, String text, String key) {
        RadioButton b = (RadioButton) getLayoutInflater().inflate(R.layout.quick_entry_choice, group, false);
        // свои номера: выбор восстанавливает choice, а не состояние кнопок
        b.setId(View.generateViewId());
        b.setSaveEnabled(false);
        b.setText(text);
        b.setTag(key);
        group.addView(b);
        if (key.equals(choice)) group.check(b.getId());
        b.setOnClickListener(v -> {
            choice = key;
            fail(null);
        });
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }

    /** На кнопке — сумма, как её поняло окно: «12,500» не станет неожиданностью */
    private void updateSave() {
        if (!expense) {
            save.setText(Lang.t(this, "Сохранить", "Save", "Сақтау", "Guardar"));
            return;
        }
        BigDecimal v = WidgetCore.parseAmount(input.getText().toString(), dec);
        save.setText(Lang.t(this, "Записать", "Save", "Жазу", "Guardar") + (v == null ? "" : " · " + money(v)));
    }

    private String money(BigDecimal v) {
        return SmWidgets.money(this, v.doubleValue(), zero);
    }

    private void fail(String text) {
        error.setVisibility(text == null ? View.GONE : View.VISIBLE);
        error.setText(text == null ? "" : text);
    }

    // ---------- Запись ----------

    private void save() {
        if (saved || isFinishing()) return;
        JSONObject data = SmWidgets.data(this);
        if (!canAddTask(data) || !own.equals(TodayWidget.owner(data))) {
            fail(Lang.t(this, "Аккаунт сменился. Откройте приложение", "The account has changed. Open the app", "Аккаунт ауысты. Қолданбаны ашыңыз", "La cuenta cambió. Abre la app"));
            return;
        }
        Calendar now = Calendar.getInstance();
        String today = SmWidgets.ymd(now), message, barText;
        JSONObject action;
        try {
            if (expense) {
                BigDecimal amount = WidgetCore.parseAmount(input.getText().toString(), dec);
                if (amount == null) {
                    fail(Lang.t(this, "Введите сумму больше нуля", "Enter an amount above zero", "Нөлден үлкен сома енгізіңіз", "Ingresa un monto mayor que cero"));
                    input.requestFocus();
                    return;
                }
                View chosen = chosen();
                if (chosen == null) {
                    fail(Lang.t(this, "Выберите категорию", "Choose a category", "Санатты таңдаңыз", "Elige una categoría"));
                    // категории под клавиатурой — показать их
                    if (low()) WindowCompat.getInsetsController(getWindow(), input).hide(WindowInsetsCompat.Type.ime());
                    return;
                }
                action = TodayWidget.newAction("add_tx", uid)
                    .put("amount", amount.doubleValue())
                    .put("categoryId", choice)
                    .put("accountId", acc)
                    .put("date", today)
                    .put("time", String.format(Locale.US, "%02d:%02d", now.get(Calendar.HOUR_OF_DAY), now.get(Calendar.MINUTE)));
                String text = WidgetCore.clean(note.getText().toString(), WidgetCore.MAX_NOTE);
                if (!text.isEmpty()) action.put("note", text);
                message = Lang.t(this, "Записано ", "Saved ", "Жазылды: ", "Guardado ") + money(amount) + " · " + ((RadioButton) chosen).getText();
                String cat = catNames.get(choice);
                barText = money(amount) + (cat == null || cat.isEmpty() ? "" : " · " + cat);
            } else {
                String title = WidgetCore.clean(input.getText().toString(), WidgetCore.MAX_TITLE);
                if (title.isEmpty()) {
                    fail(Lang.t(this, "Напишите, что нужно сделать", "Enter what needs to be done", "Не істеу керегін жазыңыз", "Escribe qué hay que hacer"));
                    input.requestFocus();
                    return;
                }
                action = TodayWidget.newAction("add_task", uid).put("src", "widget").put("title", title);
                barText = title;
                if (DATE_KEYS[0].equals(choice)) {
                    action.put("date", today);
                    message = Lang.t(this, "Задача добавлена на сегодня", "Task added for today", "Тапсырма бүгінге қосылды", "Tarea agregada para hoy");
                } else if (DATE_KEYS[1].equals(choice)) {
                    action.put("date", SmWidgets.addDays(today, 1));
                    message = Lang.t(this, "Задача добавлена на завтра", "Task added for tomorrow", "Тапсырма ертеңге қосылды", "Tarea agregada para mañana");
                } else message = Lang.t(this, "Задача добавлена", "Task added", "Тапсырма қосылды", "Tarea agregada");
            }
            action.put("own", own);
        } catch (JSONException e) {
            return;
        }
        if (!TodayWidget.queue(this, action)) {
            fail(Lang.t(this, "Не удалось сохранить. Проверьте свободное место", "Couldn't save. Check your free storage", "Сақтау мүмкін болмады. Бос орынды тексеріңіз", "No se pudo guardar. Revisa el espacio libre"));
            return;
        }
        saved = true;
        save.setEnabled(false);
        // «Отменить» — в виджете, пока приложение не забрало запись (как на iPhone)
        TodayWidget.showBar(this, expense ? TodayWidget.KIND_FINANCE : TodayWidget.KIND_TODAY, action, barText, !expense && DATE_KEYS[1].equals(choice));
        TodayWidget.refreshAll(this);
        if (expense) FinanceWidget.refreshAll(this);
        else CalendarWidget.refreshAll(this);
        // если приложение запущено, оно заберёт запись сразу
        WidgetBridgePlugin.notifyPending();
        Toast.makeText(getApplicationContext(), message, Toast.LENGTH_SHORT).show();
        close();
    }

    private View chosen() {
        return choice.isEmpty() ? null : findViewById(R.id.q_choices).findViewWithTag(choice);
    }

    private void close() {
        finishAndRemoveTask();
    }

    private void openApp() {
        startActivity(SmWidgets.mainIntent(this, expense ? "add_expense" : "quick_add"));
        close();
    }
}
