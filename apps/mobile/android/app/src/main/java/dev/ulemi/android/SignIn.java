package dev.ulemi.android;

import android.content.Intent;
import android.util.Patterns;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.widget.*;
import java.io.IOException;
import java.util.HashMap;
import java.util.Map;
import org.json.JSONObject;

/** One native form, with the verification cookie scoped to the live attempt. */
final class SignIn {
    private enum Step { LOGIN, SIGNUP, RESET, VERIFY, WORKSPACE, RETRY, LOCK }
    private final MainActivity owner;
    private final NativeAuth auth;
    private final EditText email, otp, password;
    private final TextView title, welcome, message;
    private final Button submit;
    private final View pane, progress;
    private Step step = Step.LOGIN;
    private boolean reset, busy, browser, allowEmail = true, google, github;
    private int attempt;
    private String cookie;

    SignIn(MainActivity activity) {
        owner = activity;
        auth = new NativeAuth(owner);
        email = owner.findViewById(R.id.email);
        otp = owner.findViewById(R.id.otp);
        password = owner.findViewById(R.id.password);
        submit = owner.findViewById(R.id.submit);
        title = owner.findViewById(R.id.title);
        welcome = owner.findViewById(R.id.welcome);
        message = owner.findViewById(R.id.message);
        pane = owner.findViewById(R.id.login);
        progress = owner.findViewById(R.id.progress);
        for (EditText input : new EditText[]{email, otp, password}) {
            input.setSaveEnabled(false);
            input.setOnEditorActionListener((v, action, event) -> {
                if (action != EditorInfo.IME_ACTION_GO) return false;
                if (!busy) submit();
                return true;
            });
        }
        click(R.id.submit, this::submit);
        click(R.id.signup, () -> show(Step.SIGNUP, 0));
        click(R.id.forgot, () -> show(Step.RESET, 0));
        click(R.id.workspace, () -> show(Step.WORKSPACE, 0));
        click(R.id.resend, this::startEmail);
        click(R.id.back, this::back);
        click(R.id.alternate, owner::signOut);
        click(R.id.google, () -> browse("google"));
        click(R.id.github, () -> browse("github"));
        show(Step.LOGIN, 0);
    }

    void providers() {
        new Thread(() -> {
            try {
                JSONObject options = NativeAuth.options();
                owner.runOnUiThread(() -> {
                    if (owner.isDestroyed()) return;
                    allowEmail = options.optBoolean("email");
                    google = options.optBoolean("google");
                    github = options.optBoolean("github");
                    buttons();
                });
            } catch (IOException ignored) { }
        }).start();
    }

    private void click(int id, Runnable action) {
        owner.findViewById(id).setOnClickListener(v -> { if (!busy) action.run(); });
    }

    private void visible(int id, boolean on) {
        View item = owner.findViewById(id);
        item.setVisibility(on ? View.VISIBLE : View.GONE);
        item.setEnabled(!busy);
    }

    private void buttons() {
        boolean login = step == Step.LOGIN;
        visible(R.id.signup, login && allowEmail);
        visible(R.id.forgot, login && allowEmail);
        visible(R.id.google, login && google);
        visible(R.id.github, login && github);
        visible(R.id.workspace, login);
        visible(R.id.back, !login && step != Step.LOCK && step != Step.RETRY);
        visible(R.id.alternate, step == Step.LOCK || step == Step.RETRY);
        visible(R.id.resend, step == Step.VERIFY);
    }

    private void setBusy(boolean value) {
        busy = value;
        progress.setVisibility(value ? View.VISIBLE : View.GONE);
        submit.setEnabled(!value);
        password.setEnabled(!value);
        otp.setEnabled(!value);
        email.setEnabled(!value && step != Step.VERIFY);
        buttons();
    }

    private void show(Step next, int error) {
        step = next;
        if (next != Step.VERIFY) cookie = null;
        pane.setVisibility(View.VISIBLE);
        pane.scrollTo(0, 0);
        otp.getText().clear();
        password.getText().clear();
        boolean verify = next == Step.VERIFY;
        boolean mail = next == Step.SIGNUP || next == Step.RESET;
        visible(R.id.email, next == Step.LOGIN || mail || verify);
        visible(R.id.otp, verify);
        visible(R.id.password, next == Step.LOGIN || verify || next == Step.WORKSPACE);
        email.setImeOptions(mail ? EditorInfo.IME_ACTION_GO : EditorInfo.IME_ACTION_NEXT);
        password.setHint(next == Step.WORKSPACE ? R.string.workspace_hint :
            verify ? R.string.new_password : R.string.password_hint);
        password.setAutofillHints(verify ? "newPassword" : "password");
        title.setText(switch (next) {
            case SIGNUP -> R.string.signup;
            case RESET -> R.string.forgot;
            case VERIFY -> R.string.verify;
            case WORKSPACE -> R.string.workspace;
            case LOCK -> R.string.locked;
            default -> R.string.login_title;
        });
        welcome.setText(switch (next) {
            case SIGNUP, RESET -> R.string.send_hint;
            case VERIFY -> R.string.verify_hint;
            case WORKSPACE -> R.string.workspace_hint;
            case LOCK -> R.string.lock_hint;
            default -> R.string.login_welcome;
        });
        submit.setText(switch (next) {
            case SIGNUP, RESET -> R.string.send_code;
            case VERIFY -> reset ? R.string.save_password : R.string.finish_signup;
            case RETRY -> R.string.retry;
            case LOCK -> R.string.unlock;
            default -> R.string.submit;
        });
        failed(error);
    }

    void failed(int reason) {
        setBusy(false);
        message.setVisibility(reason == 0 ? View.GONE : View.VISIBLE);
        if (reason != 0) {
            message.setText(reason);
            message.post(() -> message.requestRectangleOnScreen(
                new android.graphics.Rect(0,0,message.getWidth(),message.getHeight()), true));
        }
    }

    void login(int reason) {
        attempt++;
        browser = false;
        auth.cancel();
        email.getText().clear();
        show(Step.LOGIN, reason);
        providers();
    }

    void lock() { show(Step.LOCK, 0); }
    void retry(int reason) { show(Step.RETRY, reason); }
    void loading() { message.setVisibility(View.GONE); setBusy(true); }
    void opened() {
        pane.setVisibility(View.GONE);
        progress.setVisibility(View.GONE);
        cookie = null;
        otp.getText().clear();
        email.getText().clear();
        password.getText().clear();
        auth.cancel();
    }

    boolean back() {
        if (step == Step.LOCK || step == Step.RETRY || step == Step.LOGIN || busy) return false;
        show(step == Step.VERIFY ? (reset ? Step.RESET : Step.SIGNUP) : Step.LOGIN, 0);
        return true;
    }

    private void browse(String provider) {
        try {
            if (owner.openBrowser(auth.begin(provider))) { browser = true; return; }
        } catch (Exception ignored) { }
        auth.cancel();
        failed(R.string.no_browser);
    }

    boolean returned(Intent intent) {
        if (!Intent.ACTION_VIEW.equals(intent.getAction()) || busy || step != Step.LOGIN) return false;
        String code = NativeAuth.returned(intent.getData(), "signin");
        if (code == null) return false;
        browser = false;
        String verifier = auth.consume();
        if (verifier == null || code.isEmpty()) failed(R.string.oauth_error);
        else post("mobile/exchange", "verifier", verifier, "code", code);
        return true;
    }

    void resumed() {
        if (browser) { browser = false; auth.cancel(); failed(R.string.oauth_error); }
    }

    private boolean validEmail() {
        if (Patterns.EMAIL_ADDRESS.matcher(address()).matches()) return true;
        failed(R.string.invalid_email);
        email.requestFocus();
        return false;
    }

    private String address() { return email.getText().toString().trim(); }

    private void startEmail() {
        if (!validEmail()) return;
        if (step != Step.VERIFY) reset = step == Step.RESET;
        post("email/start", "email", address(), "purpose", reset ? "reset" : "register");
    }

    private void submit() {
        owner.getSystemService(InputMethodManager.class).hideSoftInputFromWindow(pane.getWindowToken(), 0);
        String pass = password.getText().toString();
        switch (step) {
            case LOCK -> owner.unlock();
            case RETRY -> owner.retry();
            case SIGNUP, RESET -> startEmail();
            case WORKSPACE -> {
                String key = pass.trim();
                password.getText().clear();
                if (key.isEmpty()) failed(R.string.empty_password);
                else if (key.regionMatches(true, 0, "UM-", 0, 3)) post("device/exchange", "code", key.toUpperCase(java.util.Locale.ROOT));
                else post("owner", "password", key);
            }
            case LOGIN, VERIFY -> {
                if (!validEmail()) return;
                int n = pass.codePointCount(0, pass.length());
                if (n < 8 || n > 128 || pass.codePoints().allMatch(c -> Character.isWhitespace(c) || Character.isSpaceChar(c))) {
                    failed(R.string.password_rule); return;
                }
                if (step == Step.LOGIN) post("email/login", "email", address(), "password", pass);
                else {
                    String code = otp.getText().toString().trim();
                    if (!code.matches("[0-9]{6}")) { failed(R.string.bad_otp); return; }
                    post("email/verify", "code", code, "password", pass);
                }
            }
        }
    }

    private void post(String endpoint, String... fields) {
        Map<String, Object> body = new HashMap<>();
        for (int i = 0; i < fields.length; i += 2) body.put(fields[i], fields[i+1]);
        boolean start = endpoint.equals("email/start");
        if (endpoint.equals("email/login") || endpoint.equals("email/verify") || endpoint.equals("owner")) body.put("native", true);
        String challenge = step == Step.VERIFY && !start ? cookie : null;
        int current = ++attempt;
        loading();
        new Thread(() -> {
            try {
                String result = endpoint.equals("device/exchange") ? Transport.exchange(fields[1])
                    : NativeAuth.post(endpoint, body, challenge);
                owner.runOnUiThread(() -> {
                    if (current != attempt || owner.isDestroyed()) return;
                    if (start) { cookie = result; show(Step.VERIFY, 0); otp.requestFocus(); }
                    else owner.openWorkspace(result);
                });
            } catch (IOException failure) {
                int reason = failure instanceof NativeAuth.Rejected denied ? denied.reason :
                    failure instanceof Transport.InvalidCode ? R.string.invalid_code : R.string.network_error;
                owner.runOnUiThread(() -> {
                    if (current != attempt || owner.isDestroyed()) return;
                    if (reason == R.string.registered) show(Step.LOGIN, reset ? R.string.unknown_account : reason);
                    else failed(reason);
                });
            }
        }).start();
    }
}
