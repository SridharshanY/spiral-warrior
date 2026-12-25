package com.oversea.spinarena;

import android.app.Activity;
import android.app.AlertDialog;
import android.text.InputType;
import android.view.WindowManager;
import android.widget.EditText;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.URL;
import java.net.URLEncoder;
import java.util.Locale;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

public final class SaveTransfer {
    private static volatile String pendingName = "";

    // Cocos reads the result on its own thread. No account change on cancel.
    public static String takeName() {
        String name = pendingName;
        pendingName = "";
        return name;
    }

    public static void editName(String current) throws Exception {
        Activity a = ShortEffects.activity();
        pendingName = "";
        a.runOnUiThread(() -> {
            if (a.isFinishing() || a.isDestroyed()) {
                pendingName = "-";
                return;
            }
            EditText input = new EditText(a);
            input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
            input.setSingleLine(true);
            input.setHint("Username");
            input.setText(current);
            input.selectAll();
            AlertDialog dialog = new AlertDialog.Builder(a)
                .setTitle("Enter username")
                .setMessage("Use your existing name to continue. A new name starts a new save.")
                .setView(input).setNegativeButton("Cancel", null)
                .setPositiveButton("Use name", null).create();
            dialog.setOnDismissListener(d -> {
                if (pendingName.isEmpty()) pendingName = "-";
            });
            dialog.getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE);
            dialog.show();
            android.widget.Button accept = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
            accept.setOnClickListener(v -> {
                String name = input.getText().toString().trim();
                if (name.isEmpty() || name.length() > 48 || name.equalsIgnoreCase("Shogun")) {
                    input.setError("Choose an available name, 1 to 48 characters long.");
                    return;
                }
                pendingName = "+" + name;
                dialog.dismiss();
            });
            input.setOnEditorActionListener((v, action, event) -> {
                if (event != null && event.getAction() != android.view.KeyEvent.ACTION_DOWN) return true;
                accept.performClick();
                return true;
            });
            input.requestFocus();
            input.postDelayed(() -> {
                if (dialog.isShowing()) ((android.view.inputmethod.InputMethodManager)
                    a.getSystemService(Activity.INPUT_METHOD_SERVICE)).showSoftInput(input,0);
            }, 150);
        });
    }

    private static final String BASE = "https://spiral-warrior.onrender.com/account/";

    public static void show(String name) throws Exception {
        Activity a = ShortEffects.activity();
        a.runOnUiThread(() -> {
            if (a.isFinishing() || a.isDestroyed()) return;
            new AlertDialog.Builder(a).setTitle("Protect your save")
                .setMessage("On your current phone, create a code and keep it somewhere private. Anyone with the code can move your save.\n\nOn a new phone, restore once, then create a new code.")
                .setPositiveButton("Create code", (d,w) -> prompt(a, name, false))
                .setNegativeButton("Restore", (d,w) -> prompt(a, "", true))
                .setNeutralButton("Cancel", null).show();
        });
    }

    private static void prompt(Activity a, String value, boolean restore) {
        EditText input = new EditText(a);
        input.setSingleLine();
        input.setInputType(InputType.TYPE_CLASS_TEXT | (restore ?
            InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD : InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS));
        input.setText(value);
        input.setHint(restore ? "Recovery code" : "Account name");
        AlertDialog dialog = new AlertDialog.Builder(a)
            .setTitle(restore ? "Move save to this phone" : "Create a recovery code")
            .setMessage(restore ? "This signs out the old phone. Enter the full code including the dash."
                : "Use the name you signed in with. Creating a code replaces your previous one.")
            .setView(input).setNegativeButton("Cancel", null)
            .setPositiveButton(restore ? "Move save" : "Create", (d,w) -> {
                String text = input.getText().toString().trim();
                AlertDialog wait = new AlertDialog.Builder(a).setMessage("Contacting game server…")
                    .setCancelable(false).show();
                new Thread(() -> {
                    String result = request(text, restore);
                    a.runOnUiThread(() -> {
                        if (a.isFinishing() || a.isDestroyed()) return;
                        wait.dismiss();
                        AlertDialog message = new AlertDialog.Builder(a).setTitle("Save recovery")
                            .setMessage(result).setPositiveButton("Done", null).create();
                        message.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                        message.show();
                    });
                }, "SaveTransfer").start();
            }).create();
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.show();
    }

    private static String request(String input, boolean restore) {
        HttpsURLConnection c = null;
        try {
            if (restore && !input.matches("[0-9]{1,10}-[0-9a-fA-F]{32}")) return "Check the full recovery code.";
            if (!restore && (input.isEmpty() || input.length() > 48)) return "Enter your account name.";
            c = (HttpsURLConnection) new URL(BASE + (restore ? "restore" : "backup")).openConnection();
            c.setConnectTimeout(15000);
            c.setReadTimeout(60000);
            c.setInstanceFollowRedirects(false);
            c.setRequestMethod("POST");
            c.setRequestProperty("X-Spiral-Key", ShortEffects.deviceKey(false));
            if (restore) c.setRequestProperty("X-Spiral-Recovery", input.toLowerCase(Locale.ROOT));
            else c.setRequestProperty("X-Spiral-Account", URLEncoder.encode(input,"UTF-8").replace("+","%20"));
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(c.getInputStream(),"UTF-8"))) {
                JSONObject data = new JSONObject(reader.readLine());
                if (!"ok".equals(data.optString("code"))) return restore ?
                    "Check the code and use a different installation. Each code works once." :
                    "Sign in on this phone first, then check the account name.";
                if (restore) return "Save moved. Enter this account name on the login screen:\n\n" +
                    data.getString("account") + "\n\nCreate a new code after signing in.";
                return "Write this single-use code down and store it privately.\n\n" + data.getString("recovery");
            }
        } catch (Exception error) {
            return "No confirmation from the server. Check your connection and try signing in before retrying.";
        } finally {
            if (c != null) c.disconnect();
        }
    }
}
