package dev.ulemi.android;

import android.net.Uri;
import android.util.Base64;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Set;
import java.util.Locale;
import java.util.concurrent.*;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

// One authenticated HTTPS origin. No password, raw Authorization header or
// arbitrary Android interface is exposed to scripts or sandboxed app frames.
final class Transport {
    static final String HOME = "https://ulemi.pages.dev/";
    static boolean trusted(Uri uri) {
        return "https".equals(uri.getScheme()) && "ulemi.pages.dev".equals(uri.getEncodedAuthority());
    }

    static boolean workspace(Uri uri) {
        if (!trusted(uri)) return false;
        String path = uri.getPath();
        return path != null && !path.contains("..") && !path.startsWith("/auth/") && !path.equals("/login");
    }

    // Only the authenticated shell is a native client. API responses, media
    // files and app HTML must never become a privileged top document.
    static boolean shell(Uri uri) {
        if (!trusted(uri)) return false;
        String path = uri.getEncodedPath();
        return "/".equals(path) || (path != null && path.matches("/mini/[A-Za-z0-9_-][A-Za-z0-9_.-]{0,95}/"));
    }

    private volatile String auth;
    private final ExecutorService writes = new ThreadPoolExecutor(4, 6, 30, TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(64));
    private final Set<HttpsURLConnection> open = ConcurrentHashMap.newKeySet();
    private WebMessagePort port;
    private volatile boolean closed;

    // User activation alone is shared with child frames and lasts for several
    // seconds. Only a trusted click on the shell's microphone arms one request.
    private static final String DICTATION_GATE = """
        (() => {
          let until = 0;
          window.addEventListener('click', e => {
            until = e.isTrusted && e.target.closest?.('[data-dictate]')
              ? performance.now() + 1200 : 0;
          }, true);
          window.addEventListener('blur', () => { until = 0; });
          Object.defineProperty(window, '__ulemiTakeDictation', { value: () => {
            const valid = until > performance.now();
            until = 0;
            return valid && document.hasFocus() && !document.hidden;
          }});
        })()
        """;

    Transport(String password) { auth = basic(password); }

    private static String basic(String password) {
        byte[] bytes = ("stone:" + password).getBytes(StandardCharsets.UTF_8);
        return "Basic " + Base64.encodeToString(bytes, Base64.NO_WRAP);
    }

    static HttpsURLConnection connection(Uri uri, String method) throws IOException {
        if (!trusted(uri)) throw new IOException();
        HttpsURLConnection c = (HttpsURLConnection) new URL(uri.toString()).openConnection();
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(12000);
        c.setReadTimeout(uri.getPath().endsWith("/events") ? 60000 : 30000);
        c.setRequestMethod(method);
        c.setUseCaches(false);
        return c;
    }

    // These endpoints are native-only. Neither login codes nor device tokens
    // ever cross the WebView message port.
    static final class InvalidCode extends IOException {}

    static String exchange(String input) throws IOException {
        String code = input.trim().toUpperCase(Locale.ROOT);
        if (!code.matches("UM-[23456789ABCDEFGHJKLMNPQRSTUVWXYZ]{10}")) throw new InvalidCode();
        HttpsURLConnection c = connection(Uri.parse(HOME + "auth/device/exchange"), "POST");
        try {
            byte[] json = ("{\"code\":" + JSONObject.quote(code) + "}").getBytes(StandardCharsets.UTF_8);
            c.setRequestProperty("Content-Type", "application/json");
            c.setDoOutput(true);
            c.setFixedLengthStreamingMode(json.length);
            try (OutputStream out = c.getOutputStream()) { out.write(json); }
            int status = c.getResponseCode();
            if (status == 400 || status == 401 || status == 403 || status == 410) throw new InvalidCode();
            if (status != 200) throw new IOException();
            return NativeAuth.token(c);
        } finally { c.disconnect(); }
    }

    static void logout(String secret) throws IOException {
        HttpsURLConnection c = connection(Uri.parse(HOME + "auth/logout"), "POST");
        try {
            c.setRequestProperty("Authorization", basic(secret));
            c.setDoOutput(true);
            c.setFixedLengthStreamingMode(0);
            c.getOutputStream().close();
            int status = c.getResponseCode();
            if (status != 204 && status != 401) throw new IOException();
        } finally { c.disconnect(); }
    }

    private HttpsURLConnection request(Uri uri, String method) throws IOException {
        String bearer = auth;
        if (closed || bearer == null || !workspace(uri)) throw new IOException();
        HttpsURLConnection c = connection(uri, method);
        c.setRequestProperty("Authorization",bearer);
        open.add(c);
        return c;
    }

    private void release(HttpsURLConnection c) {
        if (c != null) {
            open.remove(c);
            c.disconnect();
        }
    }

    WebResourceResponse get(Uri uri) {
        HttpsURLConnection conn = null;
        try {
            conn = request(uri, "GET");
            int code = conn.getResponseCode();
            if (code != 200) { release(conn); return error(code == 401 ? 401 : code >= 400 ? code : 502); }
            String mime = conn.getContentType().split(";")[0];
            HashMap<String,String> headers = new HashMap<>();
            for (String h : new String[]{"Content-Security-Policy","X-Content-Type-Options","Referrer-Policy"}) {
                String value = conn.getHeaderField(h);
                if (value != null) headers.put(h, value);
            }
            headers.put("Cache-Control","no-store");
            HttpsURLConnection active = conn;
            return new WebResourceResponse(mime, "UTF-8", 200, "OK", headers,
                new FilterInputStream(conn.getInputStream()) {
                    @Override public void close() throws IOException {
                        try { super.close(); } finally { release(active); }
                    }
                });
        } catch (IOException | RuntimeException e) {
            release(conn);
            return error(503);
        }
    }

    static WebResourceResponse error(int status) {
        return new WebResourceResponse("application/json","UTF-8",status,"Request failed",
            null,new ByteArrayInputStream("{}".getBytes(StandardCharsets.UTF_8)));
    }

    // WebResourceRequest omits POST bodies. Give the top document a dedicated
    // message port for JSON mutations and send replies only to that port.
    void detach() {
        if (port != null) {
            port.close();
            port = null;
        }
    }

    void attach(WebView view, PhoneTools phone) {
        detach();
        view.evaluateJavascript(DICTATION_GATE, null);
        WebMessagePort[] pair = view.createWebMessageChannel();
        port = pair[0];
        port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort sender, WebMessage message) {
                try {
                    if (closed || auth == null || port != sender || !shell(Uri.parse(view.getUrl()))) return;
                    JSONObject q = new JSONObject(message.getData());
                    int id = q.getInt("id");
                    if (id <= 0) return;
                    if (q.has("action")) {
                        java.util.function.Consumer<String> reply = answer -> {
                            if (!closed && port == sender) sender.postMessage(new WebMessage(answer));
                        };
                        String action = q.optString("action");
                        if (action.matches("connect|biometric|linkAccount|dictate")) {
                            // A status check, restored tab or generated app must never
                            // trigger the system permission sheet on its own.
                            String gate = action.equals("dictate")
                                ? "window.__ulemiTakeDictation?.() === true"
                                : "navigator.userActivation?.isActive === true";
                            view.evaluateJavascript(gate, active -> {
                                if (!closed && auth != null && port == sender) phone.request(id, q, reply, "true".equals(active));
                            });
                        } else phone.request(id, q, reply, false);
                        return;
                    }
                    try {
                        writes.execute(() -> {
                            String reply = mutate(q, id);
                            view.post(() -> { if (!closed && port == sender) sender.postMessage(new WebMessage(reply)); });
                        });
                    } catch (RejectedExecutionException busy) {
                        sender.postMessage(new WebMessage("[" + id + ",503,\"{}\"]"));
                    }
                } catch (Exception ignored) { }
            }
        });
        view.postWebMessage(new WebMessage("ulemi",new WebMessagePort[]{pair[1]}),Uri.parse(HOME));
    }

    private String mutate(JSONObject q, int id) {
        HttpsURLConnection c = null;
        try {
            String method = q.getString("method"), path = q.getString("url");
            if (!method.matches("POST|PUT|PATCH|DELETE") || !path.matches("/api/[A-Za-z0-9_./%~-]+")
                || path.contains("..")) throw new IOException();
            c = request(Uri.parse(HOME + path.substring(1)), method);
            if (q.has("body")) {
                byte[] bytes = q.getString("body").getBytes(StandardCharsets.UTF_8);
                if (bytes.length > 2097152) throw new IOException();
                c.setDoOutput(true);
                c.setFixedLengthStreamingMode(bytes.length);
                c.setRequestProperty("Content-Type","application/json");
                try (OutputStream body = c.getOutputStream()) { body.write(bytes); }
            }
            int code = c.getResponseCode();
            try (InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
                 ByteArrayOutputStream out = new ByteArrayOutputStream()) {
                byte[] buf = new byte[8192];
                if (in != null) for (int n; (n = in.read(buf)) != -1;) {
                    if (out.size() + n > 2097152) throw new IOException();
                    out.write(buf,0,n);
                }
                return "[" + id + "," + code + "," + JSONObject.quote(out.toString("UTF-8")) + "]";
            }
        } catch (Exception e) { return "[" + id + ",503,\"{}\"]"; }
        finally { release(c); }
    }

    void suspend() { auth = null; }
    void resume(String pass) { auth = basic(pass); }

    void close() {
        auth = null;
        closed = true;
        detach();
        writes.shutdownNow();
        new Thread(() -> open.forEach(this::release)).start();
    }
}
