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

    private final String auth;
    private final ExecutorService writes = new ThreadPoolExecutor(4, 6, 30, TimeUnit.SECONDS,
        new ArrayBlockingQueue<>(64));
    private final Set<HttpsURLConnection> open = ConcurrentHashMap.newKeySet();
    private WebMessagePort port;
    private volatile boolean closed;

    Transport(String password) {
        byte[] bytes = ("stone:" + password).getBytes(StandardCharsets.UTF_8);
        auth = "Basic " + Base64.encodeToString(bytes, Base64.NO_WRAP);
    }

    private HttpsURLConnection request(Uri uri, String method) throws IOException {
        if (closed || !trusted(uri)) throw new IOException();
        HttpsURLConnection c = (HttpsURLConnection) new URL(uri.toString()).openConnection();
        c.setInstanceFollowRedirects(false);
        c.setConnectTimeout(12000);
        c.setReadTimeout(uri.getPath().endsWith("/events") ? 60000 : 30000);
        c.setRequestMethod(method);
        c.setUseCaches(false);
        c.setRequestProperty("Authorization",auth);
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
    void attach(WebView view) {
        WebMessagePort[] pair = view.createWebMessageChannel();
        port = pair[0];
        port.setWebMessageCallback(new WebMessagePort.WebMessageCallback() {
            @Override public void onMessage(WebMessagePort sender, WebMessage message) {
                try {
                    JSONObject q = new JSONObject(message.getData());
                    int id = q.getInt("id");
                    try {
                        writes.execute(() -> {
                            String reply = mutate(q, id);
                            view.post(() -> { if (!closed) sender.postMessage(new WebMessage(reply)); });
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

    void close() {
        closed = true;
        if (port != null) port.close();
        writes.shutdownNow();
        new Thread(() -> open.forEach(this::release)).start();
    }
}
