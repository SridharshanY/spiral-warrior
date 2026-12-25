package com.oversea.spinarena;

import android.app.Activity;
import android.app.AlertDialog;
import android.text.InputType;
import android.view.WindowManager;
import android.widget.EditText;
import android.widget.LinearLayout;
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
        if (!name.isEmpty()) pendingName = "";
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
                .setView(input).setOnCancelListener(d -> pendingName = "-")
            .setNegativeButton("Cancel", (d,w) -> pendingName = "-")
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
        pendingName = "";
        a.runOnUiThread(() -> {
            if (a.isFinishing() || a.isDestroyed()) { pendingName = "-"; return; }
            String[] options = {"Sign in with password", "Add password to existing save",
                "Use this installation's guest save", "Create recovery code", "Restore save"};
            new AlertDialog.Builder(a).setTitle("Accounts & recovery")
                .setItems(options, (d,w) -> {
                    if (w < 2) passwordPrompt(a,name,w == 1);
                    else if (w == 2) pendingName = "+player1";
                    else prompt(a,w == 3 ? name : "",w == 4);
                }).setOnCancelListener(d -> pendingName = "-")
                .setNegativeButton("Cancel", (d,w) -> pendingName = "-").show();
        });
    }

    private static void passwordPrompt(Activity a, String value, boolean setup) {
        LinearLayout form = new LinearLayout(a);
        form.setOrientation(LinearLayout.VERTICAL);
        int pad = (int)(20*a.getResources().getDisplayMetrics().density);
        form.setPadding(pad,0,pad,0);
        EditText user = new EditText(a);
        user.setSingleLine();
        user.setHint("Account name");
        user.setText(value);
        form.addView(user);
        EditText secret = passwordField(a,"Password (15-128 characters)");
        EditText confirm = passwordField(a,"Repeat password");
        form.addView(secret);
        if (setup) form.addView(confirm);
        AlertDialog dialog = new AlertDialog.Builder(a)
            .setTitle(setup ? "Add password" : "Sign in")
            .setMessage(setup ? "First play under this name on this phone. Adding a password lets you link other devices. Keep a recovery code."
                : "Use the name and password from your original phone. This installation will stay signed in.")
            .setView(form).setOnCancelListener(d -> pendingName = "-")
            .setNegativeButton("Cancel",(d,w) -> pendingName = "-")
            .setPositiveButton(setup ? "Add password" : "Sign in",null).create();
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.show();
        dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
            String name = user.getText().toString().trim();
            String pw = secret.getText().toString();
            if (name.isEmpty() || name.length()>48) { user.setError("Enter your account name"); return; }
            if (pw.length()<15 || pw.length()>128) { secret.setError("Use 15-128 characters"); return; }
            if (setup && !pw.equals(confirm.getText().toString())) { confirm.setError("Passwords differ"); return; }
            dialog.dismiss();
            submit(a,name,false,pw,setup);
        });
    }

    private static EditText passwordField(Activity a, String hint) {
        EditText field = new EditText(a);
        field.setSingleLine();
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
        field.setSaveEnabled(false);
        field.setHint(hint);
        return field;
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
            .setMessage(restore ? "This disconnects previous phones and clears the password. Enter the full code including the dash."
                : "Use the name you signed in with. Creating a code replaces your previous one.")
            .setView(input).setOnCancelListener(d -> pendingName = "-")
            .setNegativeButton("Cancel", (d,w) -> pendingName = "-")
            .setPositiveButton(restore ? "Move save" : "Create", (d,w) -> {
                String text = input.getText().toString().trim();
                submit(a,text,restore,null,false);
            }).create();
        dialog.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        dialog.show();
    }

    private static void submit(Activity a,String text,boolean restore,String password,boolean setup) {
        AlertDialog wait = new AlertDialog.Builder(a).setMessage("Contacting game server…")
            .setCancelable(false).show();
        new Thread(() -> {
            String result = request(text, restore, password, setup);
            a.runOnUiThread(() -> {
                if (a.isFinishing() || a.isDestroyed()) return;
                wait.dismiss();
                if (pendingName.isEmpty()) pendingName = "-";
                AlertDialog message = new AlertDialog.Builder(a).setTitle("Accounts & recovery")
                    .setMessage(result).setPositiveButton("Done", null).create();
                message.getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
                message.show();
            });
        }, "SaveTransfer").start();
    }

    private static String request(String input, boolean restore, String password, boolean setup) {
        HttpsURLConnection c = null;
        try {
            if (restore && !input.matches("[0-9]{1,10}-[0-9a-fA-F]{32}")) return "Check the full recovery code.";
            if (!restore && (input.isEmpty() || input.length() > 48)) return "Enter your account name.";
            c = (HttpsURLConnection) new URL(BASE + (password != null ? (setup ? "password" : "signin") : restore ? "restore" : "backup")).openConnection();
            c.setConnectTimeout(15000);
            c.setReadTimeout(60000);
            c.setInstanceFollowRedirects(false);
            c.setRequestMethod("POST");
            c.setRequestProperty("X-Spiral-Key", ShortEffects.deviceKey(false));
            if (password != null) {
                byte[] body = new JSONObject().put("account",input).put("password",password).toString().getBytes("UTF-8");
                c.setRequestProperty("Content-Type","application/json");
                c.setDoOutput(true);
                c.setFixedLengthStreamingMode(body.length);
                try (java.io.OutputStream out = c.getOutputStream()) { out.write(body); }
                if (c.getResponseCode()==429) return "Server busy. Try again shortly.";
            } else if (restore) c.setRequestProperty("X-Spiral-Recovery", input.toLowerCase(Locale.ROOT));
            else c.setRequestProperty("X-Spiral-Account", URLEncoder.encode(input,"UTF-8").replace("+","%20"));
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(c.getInputStream(),"UTF-8"))) {
                JSONObject data = new JSONObject(reader.readLine());
                if (password != null) {
                    if (!"ok".equals(data.optString("code"))) return setup ?
                        "Check the name. Play on this phone first. An existing password cannot be overwritten." :
                        "Check the name and password or use a recovery code. Five devices maximum.";
                    pendingName = "+" + data.getString("account");
                    return (setup ? "Password added." : "Device linked.") + " Tap Enter to play.";
                }
                if (!"ok".equals(data.optString("code"))) return restore ?
                    "Check the code and use a different installation. Each code works once." :
                    "Sign in on this phone first, then check the account name.";
                if (restore) pendingName = "+" + data.getString("account");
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
