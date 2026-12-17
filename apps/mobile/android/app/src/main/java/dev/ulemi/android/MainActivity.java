package dev.ulemi.android;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.Configuration;
import android.content.res.Resources;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import static dev.ulemi.android.Transport.*;
import android.view.View;
import android.view.WindowManager;
import java.util.function.Consumer;
import android.webkit.*;
import android.widget.*;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONObject;

public final class MainActivity extends Activity {
    private WebView web;
    private ValueCallback<Uri[]> picker;
    private HomeIcons icons;
    private volatile Transport transport;
    private Credentials credentials;
    private PhoneTools phone;
    private SharedPreferences asked;
    final PhonePermissions phonePermissions = new PhonePermissions(
        p -> checkSelfPermission(p) == android.content.pm.PackageManager.PERMISSION_GRANTED,
        p -> asked.getBoolean(p, false));
    private int navigation;
    private SignIn form;
    private boolean locked, autoUnlock, connecting, resumed;
    private Consumer<String> pendingLink;
    private String linkCode;
    private final Runnable cancelLink = () -> finishLink(null);
    private String secret;
    private boolean ready;
    private Locale language;
    private final Runnable timeout = () -> failure(R.string.network_error);

    private static Locale regionalLanguage() {
        Locale primary = Resources.getSystem().getConfiguration().getLocales().get(0);
        if (primary.getLanguage().matches("zh|yue") || primary.getCountry().matches("CN|HK|MO|TW")
                || TimeZone.getDefault().getID().matches("Asia/(Shanghai|Chongqing|Urumqi|Harbin|Hong_Kong|Macau|Taipei)"))
            return Locale.CHINESE;
        return Locale.ENGLISH;
    }

    @Override protected void attachBaseContext(Context base) {
        super.attachBaseContext(base);
        language = regionalLanguage();
        Configuration override = new Configuration();
        override.setLocale(language);
        applyOverrideConfiguration(override);
    }

    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        if (!language.equals(regionalLanguage())) { recreate(); return; }
        form.resumed();
        if (pendingLink != null && linkCode == null) finishLink(null);
        if (ready && !locked) phone.resumeVoice();
        if (locked && autoUnlock) { autoUnlock = false; unlock(); }
    }

    @Override protected void onStop() {
        resumed = false;
        credentials.cancel();
        if (!locked && credentials.protectedSession()) {
            if (!ready) {
                connecting = false;
                web.removeCallbacks(timeout);
                web.stopLoading();
                disconnect();
            } else {
                transport.suspend();
                web.onPause();
            }
            secret = null;
            web.setVisibility(View.GONE);
            locked = autoUnlock = true;
            form.lock();
        }
        super.onStop();
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        asked = getSharedPreferences("device-access", MODE_PRIVATE);
        setContentView(R.layout.main);
        form = new SignIn(this);
        web = findViewById(R.id.web);
        icons = new HomeIcons(this, status -> {
            if (ready && !locked) web.evaluateJavascript("window.pinResult?.('" + status + "')", null);
        });
        configure(findViewById(R.id.root));
        credentials = new Credentials(this);
        WebSettings settings = web.getSettings();
        settings.setUserAgentString(settings.getUserAgentString() + " UlemiAndroid/3 UlemiPhone/1 UlemiLocale/" + language.getLanguage());
        web.setWebViewClient(new Workspace());
        locked = autoUnlock = credentials.protectedSession();
        secureWindow();
        if (locked) form.lock();
        else {
            secret = credentials.read();
            if (secret != null) openWorkspace(secret);
            else if (form.returned(getIntent())) form.providers();
            else form.login(0);
        }
        if (Intent.ACTION_VIEW.equals(getIntent().getAction())) setIntent(new Intent());
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (Intent.ACTION_VIEW.equals(intent.getAction())) {
            String code = NativeAuth.returned(intent.getData(), "connect");
            if (code != null && pendingLink != null) {
                if (locked && !code.isEmpty()) linkCode = code;
                else finishLink(code);
            } else if (!locked && secret == null) form.returned(intent);
        } else if (Intent.ACTION_SEND.equals(intent.getAction()) || HomeIcons.target(intent) != null) {
            setIntent(intent);
            if (ready && !locked) deliverIntent();
        }
    }

    boolean biometricEnabled() { return credentials.protectedSession(); }
    boolean biometricAvailable() { return credentials.available(); }

    private void secureWindow() {
        if (biometricEnabled()) getWindow().addFlags(WindowManager.LayoutParams.FLAG_SECURE);
        else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_SECURE);
    }

    void biometric(boolean enabled, Consumer<Boolean> done) {
        if (locked || !ready || secret == null) { done.accept(false); return; }
        if (biometricEnabled() == enabled) { done.accept(true); return; }
        credentials.authenticate(enabled ? secret : null, !enabled, result -> {
            secureWindow();
            done.accept(result != null);
        });
    }

    void unlock() {
        if (!locked || !resumed) return;
        form.loading();
        credentials.authenticate(null, false, result -> {
            if (!locked) return;
            if (result == null || !resumed) { form.failed(R.string.unlock_failed); return; }
            locked = false;
            web.onResume();
            if (!ready) { disconnect(); openWorkspace(result); return; }
            secret = result;
            transport.resume(result);
            web.setVisibility(View.VISIBLE);
            form.opened();
            phone.resumeVoice();
            if (linkCode != null) finishLink(linkCode);
            deliverIntent();
        });
    }

    void linkAccount(String path, Consumer<String> reply) {
        if (locked || pendingLink != null || !path.matches("/auth/link/[0-9a-f]{64}")) {
            reply.accept(null);
            return;
        }
        pendingLink = reply;
        if (!openBrowser(Uri.parse(HOME + path.substring(1) + "?mobile=1"))) finishLink(null);
        else web.postDelayed(cancelLink, 110_000);
    }

    private void finishLink(String code) {
        web.removeCallbacks(cancelLink);
        Consumer<String> reply = pendingLink;
        pendingLink = null;
        linkCode = null;
        if (reply != null) reply.accept(code);
    }

    private void deliverIntent() {
        String target = HomeIcons.target(getIntent());
        if (target != null) {
            setIntent(new Intent());
            String id = JSONObject.quote(target);
            web.evaluateJavascript("window.openPinnedApp ? window.openPinnedApp(" + id
                + ") : location.hash='app/'+" + id, null);
            return;
        }
        if (!Intent.ACTION_SEND.equals(getIntent().getAction())) return;
        CharSequence text = getIntent().getCharSequenceExtra(Intent.EXTRA_TEXT);
        setIntent(new Intent());
        if (text != null && text.length() <= 24000)
            web.evaluateJavascript("receiveText(" + JSONObject.quote(text.toString()) + ")", null);
    }

    boolean openBrowser(Uri uri) {
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE));
            return true;
        } catch (ActivityNotFoundException | SecurityException e) {
            return false;
        }
    }

    void retry() { if (secret != null) openWorkspace(secret); }

    void openWorkspace(String pass) {
        connecting = true;
        form.loading();
        secret = pass;
        transport = new Transport(pass);
        phone = new PhoneTools(this);
        web.postDelayed(timeout, 30000);
        web.loadUrl(HOME);
    }

    private void disconnect() {
        finishLink(null);
        if (phone != null) phone.close();
        phone = null;
        if (transport != null) transport.close();
        transport = null;
    }

    private void failure(int reason) {
        ready = connecting = false;
        web.removeCallbacks(timeout);
        web.stopLoading();
        disconnect();
        web.setVisibility(View.GONE);
        if (reason == R.string.wrong_password || reason == 0) {
            credentials.forget();
            secret = null;
            locked = autoUnlock = false;
            secureWindow();
            form.login(reason);
        } else form.retry(reason);
    }

    void signOut() {
        String previous = secret;
        if (locked) web.onResume();
        failure(0);
        WebStorage.getInstance().deleteAllData();
        CookieManager.getInstance().removeAllCookies(null);
        web.loadUrl("about:blank");
        web.clearHistory();
        web.clearCache(true);
        if (previous == null) {
            Toast.makeText(this, R.string.logout_unconfirmed, Toast.LENGTH_LONG).show();
            return;
        }
        new Thread(() -> {
            try { Transport.logout(previous); }
            catch (java.io.IOException e) {
                runOnUiThread(() -> {
                    if (!isDestroyed() && secret == null) Toast.makeText(MainActivity.this,
                        R.string.logout_unconfirmed, Toast.LENGTH_LONG).show();
                });
            }
        }).start();
    }

    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (request != PhonePermissions.CONNECT || !phonePermissions.busy()) return;
        var answered = phonePermissions.finish(permissions, results);
        if (!answered.isEmpty()) {
            SharedPreferences.Editor edit = asked.edit();
            for (String permission : answered) edit.putBoolean(permission, true);
            edit.apply();
        }
        if (phone != null) phone.permissionsResult();
    }

    private final class Workspace extends WebViewClient {
        @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
            navigation++;
            // A reload creates a fresh document that needs its own private port.
            if (!locked && secret != null && shell(Uri.parse(url))) connecting = true;
            finishLink(null);
            ready = false;
            if (transport != null) transport.detach();
            if (phone != null) phone.detach();
        }

        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Transport session = transport;
            if (session == null || !trusted(request.getUrl()) || !"GET".equals(request.getMethod())
                    || (request.isForMainFrame() && !shell(request.getUrl())))
                return Transport.error(403);
            return session.get(request.getUrl());
        }

        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (request.isForMainFrame() ? shell(uri) : workspace(uri)) return false;
            if (!request.isForMainFrame() || !request.hasGesture() || !ready || locked) return true;
            if ("ulemi".equals(uri.getScheme()) && "pin".equals(uri.getEncodedAuthority())) {
                icons.request(uri);
            } else if ("ulemi://logout".equals(uri.toString())) {
                signOut();
            } else if ("https".equals(uri.getScheme()) && uri.getUserInfo() == null && !openBrowser(uri))
                Toast.makeText(MainActivity.this, R.string.no_browser, Toast.LENGTH_SHORT).show();
            return true;
        }

        @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame() && transport != null && !locked) failure(R.string.network_error);
        }

        @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (request.isForMainFrame() && transport != null && !locked)
                failure(response.getStatusCode() == 401 ? R.string.wrong_password : R.string.network_error);
        }

        @Override public void onPageFinished(WebView view, String url) {
            if (!shell(Uri.parse(url)) || secret == null || ready || !connecting) return;
            int current = navigation;
            web.evaluateJavascript("!!(document.getElementById('goal') && typeof askDesk==='function')", loaded -> {
                if (isDestroyed() || !connecting || ready || navigation != current
                        || web.getUrl() == null || !shell(Uri.parse(web.getUrl()))) return;
                if (!"true".equals(loaded)) { failure(R.string.network_error); return; }
                web.removeCallbacks(timeout);
                transport.attach(web, phone);
                ready = true;
                credentials.remember(secret);
                connecting = false;
                form.opened();
                web.setVisibility(View.VISIBLE);
                web.requestFocus();
                deliverIntent();
            });
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configure(View root) {
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }
        if (Build.VERSION.SDK_INT >= 30) {
            getWindow().setDecorFitsSystemWindows(false);
            root.setFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((view, insets) -> {
                var safe = insets.getInsets(WindowInsets.Type.systemBars() |
                    WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(safe.left, safe.top, safe.right, safe.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        WebView.setWebContentsDebuggingEnabled(
            (getApplicationInfo().flags & android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0);
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> result,
                                                        FileChooserParams params) {
                if (!ready || locked || picker != null) return false;
                picker = result;
                try {
                    startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE).setType("*/*"), 1);
                    return true;
                } catch (ActivityNotFoundException ex) {
                    picker = null;
                    return false;
                }
            }
        });
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (phone != null) phone.voiceResult(request, result, data);
        if (request != 1 || picker == null) return;
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        picker.onReceiveValue(uri != null && "content".equals(uri.getScheme()) ? new Uri[]{uri} : null);
        picker = null;
    }

    @Override public void onBackPressed() { handleBack(); }

    private void handleBack() {
        if (!ready || locked) { if (!form.back()) finish(); return; }
        web.evaluateJavascript("workspaceBack()", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    @Override protected void onDestroy() {
        web.removeCallbacks(timeout);
        credentials.cancel();
        if (picker != null) picker.onReceiveValue(null);
        disconnect();
        icons.close();
        web.destroy();
        super.onDestroy();
    }
}
