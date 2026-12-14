package dev.ulemi.android;

import android.app.AlertDialog;
import android.os.Bundle;
import android.text.TextUtils;
import android.webkit.*;
import android.widget.Toast;
import java.io.*;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Packaged tools use an isolated local origin, without workspace credentials or a native bridge. */
public final class LocalActivity extends WebScreen {
    private static final String BASE = "https://tools.ulemi.invalid/";
    private static final String POLICY = "<meta http-equiv=\"Content-Security-Policy\" content=\""
        + "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; "
        + "img-src data: blob:; base-uri 'none'; form-action 'none'\">";
    private JSONArray catalog;
    private String[] titles;
    private int active = -1;
    private AlertDialog chooser;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        WebView page = new WebView(this);
        setContentView(page);
        configure(page, findViewById(android.R.id.content), () -> active >= 0);
        page.getSettings().setBlockNetworkLoads(true);
        page.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }
        });
        try {
            catalog = new JSONArray(asset("catalog.json"));
            titles = new String[catalog.length()];
            String key = chinese() ? "zh" : "title";
            for (int i = 0; i < titles.length; i++) titles[i] = catalog.getJSONObject(i).getString(key);
            int selected = state == null ? -1 : state.getInt("selected", -1);
            if (selected >= 0 && selected < titles.length) open(selected);
            else choose();
        } catch (IOException | JSONException e) {
            unavailable();
        }
    }

    private boolean chinese() {
        return "zh".equals(getResources().getConfiguration().getLocales().get(0).getLanguage());
    }

    private String asset(String name) throws IOException {
        try (InputStream file = getAssets().open(name);
             ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[8192];
            for (int n; (n = file.read(buffer)) != -1;) bytes.write(buffer, 0, n);
            return bytes.toString(StandardCharsets.UTF_8.name());
        }
    }

    private void choose() {
        active = -1;
        chooser = new AlertDialog.Builder(this)
            .setTitle(getString(R.string.local) + "\n" + getString(R.string.local_notice))
            .setItems(titles, (dialog, i) -> open(i))
            .setNegativeButton(android.R.string.cancel, (dialog, which) -> finish())
            .setOnCancelListener(dialog -> finish())
            .show();
    }

    private void open(int i) {
        try {
            JSONObject item = catalog.getJSONObject(i);
            String id = item.getString("id");
            if (!id.matches("[a-z0-9-]+")) throw new IOException();
            String html = asset("shell.html")
                .replace("<head>", "<head>" + POLICY)
                .replace("</header>", "<small>" + TextUtils.htmlEncode(getString(R.string.local_notice)) + "</small></header>")
                .replace("@@LANG@@", chinese() ? "zh" : "en")
                .replace("@@ID@@", id)
                .replace("@@TITLE@@", TextUtils.htmlEncode(titles[i]))
                .replace("@@CSS@@", asset("library.css"))
                .replace("@@COMMON@@", asset("common.js"))
                .replace("@@DOCUMENTS@@", item.optBoolean("documents") ? asset("documents.js") : "")
                .replace("@@TOOL@@", asset(id + ".js"));
            active = i;
            web.loadDataWithBaseURL(BASE, "<!doctype html>" + html, "text/html", "UTF-8", null);
        } catch (IOException | JSONException e) {
            unavailable();
        }
    }

    private void unavailable() {
        Toast.makeText(this, R.string.local_error, Toast.LENGTH_LONG).show();
        finish();
    }

    @Override protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putInt("selected", active);
    }

    @Override protected void handleBack() {
        if (active < 0) finish();
        else choose();
    }

    @Override protected void onDestroy() {
        if (chooser != null) chooser.dismiss();
        super.onDestroy();
    }
}
