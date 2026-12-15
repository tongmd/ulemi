package dev.ulemi.android;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.res.Configuration;
import android.content.res.Resources;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import static dev.ulemi.android.Transport.*;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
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
    private int navigation;
    private View login, progress;
    private Button submit, browserLogin;
    private EditText password;
    private TextView message;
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
        if (!language.equals(regionalLanguage())) recreate();
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(R.layout.main);
        login = findViewById(R.id.login);
        progress = findViewById(R.id.progress);
        submit = findViewById(R.id.submit);
        browserLogin = findViewById(R.id.browser_login);
        browserLogin.setOnClickListener(view -> openBrowser(Uri.parse(BROWSER_LOGIN)));
        password = findViewById(R.id.password);
        password.setSaveEnabled(false);
        message = findViewById(R.id.message);
        web = findViewById(R.id.web);
        icons = new HomeIcons(this, status -> {
            if (ready) web.evaluateJavascript("window.pinResult?.('" + status + "')", null);
        });
        configure(findViewById(R.id.root));
        credentials = new Credentials(this);
        WebSettings settings = web.getSettings();
        settings.setUserAgentString(settings.getUserAgentString() + " UlemiAndroid/3 UlemiPhone/1 UlemiLocale/" + language.getLanguage());
        web.setWebViewClient(new Workspace());
        submit.setOnClickListener(view -> connect());
        password.setOnEditorActionListener((view, action, event) -> {
            if (action != EditorInfo.IME_ACTION_GO) return false;
            if (submit.isEnabled()) connect();
            return true;
        });
        secret = credentials.read();
        if (secret != null) connect();
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (Intent.ACTION_SEND.equals(intent.getAction()) || HomeIcons.target(intent) != null) {
            setIntent(intent);
            if (ready) deliverIntent();
        }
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

    private void openBrowser(Uri uri) {
        try { startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)); }
        catch (ActivityNotFoundException ex) {
            Toast.makeText(this, R.string.no_browser, Toast.LENGTH_SHORT).show();
        }
    }

    private void connect() {
        String pass = secret != null ? secret : password.getText().toString().trim();
        if (pass.isEmpty()) { failure(R.string.empty_password); return; }
        getSystemService(InputMethodManager.class).hideSoftInputFromWindow(password.getWindowToken(), 0);
        browserLogin.setEnabled(false);
        submit.setEnabled(false);
        password.setEnabled(false);
        progress.setVisibility(View.VISIBLE);
        message.setVisibility(View.GONE);
        password.getText().clear();
        if (secret == null && pass.regionMatches(true, 0, "UM-", 0, 3)) {
            new Thread(() -> {
                try {
                    String token = Transport.exchange(pass);
                    runOnUiThread(() -> { if (!isDestroyed()) openWorkspace(token); });
                } catch (java.io.IOException e) {
                    runOnUiThread(() -> {
                        if (!isDestroyed()) failure(e instanceof Transport.InvalidCode ? R.string.invalid_code : R.string.network_error);
                    });
                }
            }).start();
        } else openWorkspace(pass);
    }

    private void openWorkspace(String pass) {
        secret = pass;
        transport = new Transport(pass);
        phone = new PhoneTools(this, this::signOut);
        web.postDelayed(timeout, 30000);
        web.loadUrl(HOME);
    }

    private void disconnect() {
        if (phone != null) phone.close();
        phone = null;
        if (transport != null) transport.close();
        transport = null;
    }

    private void failure(int reason) {
        ready = false;
        web.removeCallbacks(timeout);
        web.stopLoading();
        disconnect();
        if (reason == R.string.wrong_password || reason == 0) {
            credentials.forget();
            secret = null;
            password.getText().clear();
        }
        login.setVisibility(View.VISIBLE);
        web.setVisibility(View.GONE);
        progress.setVisibility(View.GONE);
        password.setVisibility(secret == null ? View.VISIBLE : View.GONE);
        password.setEnabled(true);
        browserLogin.setEnabled(true);
        browserLogin.setVisibility(secret == null ? View.VISIBLE : View.GONE);
        submit.setEnabled(true);
        submit.setText(secret == null ? R.string.submit : R.string.retry);
        message.setVisibility(reason == 0 ? View.GONE : View.VISIBLE);
        if (reason != 0) message.setText(reason);
    }

    private void signOut() {
        if (secret == null) return;
        String previous = secret;
        failure(0);
        WebStorage.getInstance().deleteAllData();
        CookieManager.getInstance().removeAllCookies(null);
        web.loadUrl("about:blank");
        web.clearHistory();
        web.clearCache(true);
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
        if (phone != null) phone.permissionsResult(request);
    }

    private final class Workspace extends WebViewClient {
        @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap icon) {
            navigation++;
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
            if (!request.isForMainFrame() || !request.hasGesture() || !ready) return true;
            if ("ulemi".equals(uri.getScheme()) && "pin".equals(uri.getEncodedAuthority())) {
                icons.request(uri);
            } else if ("ulemi://logout".equals(uri.toString())) {
                signOut();
            } else if ("https".equals(uri.getScheme()) && uri.getUserInfo() == null) openBrowser(uri);
            return true;
        }

        @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
            if (request.isForMainFrame() && transport != null) failure(R.string.network_error);
        }

        @Override public void onReceivedHttpError(WebView view, WebResourceRequest request, WebResourceResponse response) {
            if (request.isForMainFrame() && transport != null)
                failure(response.getStatusCode() == 401 ? R.string.wrong_password : R.string.network_error);
        }

        @Override public void onPageFinished(WebView view, String url) {
            if (!shell(Uri.parse(url)) || secret == null || ready || submit.isEnabled()) return;
            int current = navigation;
            web.evaluateJavascript("!!(document.getElementById('goal') && typeof askDesk==='function')", loaded -> {
                if (isDestroyed() || submit.isEnabled() || ready || navigation != current
                        || web.getUrl() == null || !shell(Uri.parse(web.getUrl()))) return;
                if (!"true".equals(loaded)) { failure(R.string.network_error); return; }
                web.removeCallbacks(timeout);
                transport.attach(web, phone);
                ready = true;
                credentials.remember(secret);
                progress.setVisibility(View.GONE);
                login.setVisibility(View.GONE);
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
                if (!ready || picker != null) return false;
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
        if (request != 1 || picker == null) return;
        Uri uri = result == RESULT_OK && data != null ? data.getData() : null;
        picker.onReceiveValue(uri != null && "content".equals(uri.getScheme()) ? new Uri[]{uri} : null);
        picker = null;
    }

    @Override public void onBackPressed() { handleBack(); }

    private void handleBack() {
        if (!ready) { finish(); return; }
        web.evaluateJavascript("workspaceBack()", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    @Override protected void onDestroy() {
        web.removeCallbacks(timeout);
        if (picker != null) picker.onReceiveValue(null);
        disconnect();
        icons.close();
        web.destroy();
        super.onDestroy();
    }
}
