package dev.ulemi.android;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import static dev.ulemi.android.Transport.*;
import android.view.View;
import android.view.inputmethod.EditorInfo;
import android.view.inputmethod.InputMethodManager;
import android.webkit.*;
import android.widget.*;
import org.json.JSONObject;

public final class MainActivity extends WebScreen {
    private volatile Transport transport;
    private Credentials credentials;
    private View login, progress;
    private Button submit;
    private EditText password;
    private TextView message;
    private String secret;
    private boolean ready;
    private final Runnable timeout = () -> failure(R.string.network_error);

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        setContentView(R.layout.main);
        login = findViewById(R.id.login);
        progress = findViewById(R.id.progress);
        submit = findViewById(R.id.submit);
        password = findViewById(R.id.password);
        password.setSaveEnabled(false);
        message = findViewById(R.id.message);
        configure(findViewById(R.id.web), findViewById(R.id.root), () -> ready);
        credentials = new Credentials(this);
        WebSettings settings = web.getSettings();
        settings.setUserAgentString(settings.getUserAgentString() + " UlemiAndroid/2");
        web.setWebViewClient(new Workspace());
        findViewById(R.id.local).setOnClickListener(view -> openLocal());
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
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            setIntent(intent);
            if (ready) deliverShare();
        }
    }

    private void deliverShare() {
        if (!Intent.ACTION_SEND.equals(getIntent().getAction())) return;
        CharSequence text = getIntent().getCharSequenceExtra(Intent.EXTRA_TEXT);
        setIntent(new Intent());
        if (text != null && text.length() <= 24000)
            web.evaluateJavascript("receiveText(" + JSONObject.quote(text.toString()) + ")", null);
    }

    private void openLocal() {
        startActivity(new Intent(this, LocalActivity.class));
    }

    private void connect() {
        String pass = secret != null ? secret : password.getText().toString();
        if (pass.isEmpty()) { failure(R.string.empty_password); return; }
        getSystemService(InputMethodManager.class).hideSoftInputFromWindow(password.getWindowToken(), 0);
        submit.setEnabled(false);
        password.setEnabled(false);
        progress.setVisibility(View.VISIBLE);
        message.setVisibility(View.GONE);
        secret = pass;
        password.getText().clear();
        transport = new Transport(pass);
        web.postDelayed(timeout, 30000);
        web.loadUrl(HOME);
    }

    private void disconnect() {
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
        submit.setEnabled(true);
        submit.setText(secret == null ? R.string.submit : R.string.retry);
        message.setVisibility(reason == 0 ? View.GONE : View.VISIBLE);
        if (reason != 0) message.setText(reason);
    }

    private final class Workspace extends WebViewClient {
        @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Transport session = transport;
            if (session == null || !trusted(request.getUrl()) || !"GET".equals(request.getMethod()))
                return Transport.error(403);
            return session.get(request.getUrl());
        }

        @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
            Uri uri = request.getUrl();
            if (trusted(uri)) return false;
            if (!request.isForMainFrame() || !request.hasGesture() || !ready) return true;
            if ("ulemi://local".equals(uri.toString())) {
                openLocal();
            } else if ("ulemi://logout".equals(uri.toString())) {
                failure(0);
                web.loadUrl("about:blank");
                web.clearHistory();
                web.clearCache(true);
            } else if ("https".equals(uri.getScheme()) && uri.getUserInfo() == null) {
                try { startActivity(new Intent(Intent.ACTION_VIEW, uri).addCategory(Intent.CATEGORY_BROWSABLE)); }
                catch (ActivityNotFoundException ex) {
                    Toast.makeText(MainActivity.this, R.string.no_browser, Toast.LENGTH_SHORT).show();
                }
            }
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
            if (!trusted(Uri.parse(url)) || secret == null || ready || submit.isEnabled()) return;
            web.evaluateJavascript("!!(document.getElementById('goal') && typeof askDesk==='function')", loaded -> {
                if (isDestroyed() || submit.isEnabled() || ready) return;
                if (!"true".equals(loaded)) { failure(R.string.network_error); return; }
                web.removeCallbacks(timeout);
                transport.attach(web);
                ready = true;
                credentials.remember(secret);
                progress.setVisibility(View.GONE);
                login.setVisibility(View.GONE);
                web.setVisibility(View.VISIBLE);
                web.requestFocus();
                deliverShare();
            });
        }
    }

    @Override protected void handleBack() {
        if (!ready) { finish(); return; }
        web.evaluateJavascript("workspaceBack()", handled -> {
            if (!"true".equals(handled)) moveTaskToBack(true);
        });
    }

    @Override protected void onDestroy() {
        web.removeCallbacks(timeout);
        disconnect();
        super.onDestroy();
    }
}
