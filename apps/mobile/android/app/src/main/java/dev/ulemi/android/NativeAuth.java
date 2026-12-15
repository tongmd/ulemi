package dev.ulemi.android;

import static dev.ulemi.android.Transport.HOME;

import android.content.Context;
import android.content.SharedPreferences;
import android.net.Uri;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ssl.HttpsURLConnection;
import org.json.*;

/** Native sign-in is independent of WebView cookies and its JavaScript bridge. */
final class NativeAuth {
    static final class Rejected extends IOException {
        final int reason;
        Rejected(int reason) { this.reason = reason; }
    }

    private static final Pattern CALLBACK = Pattern.compile(
        "ulemi://(signin|connect)\\?(?:code=([0-9a-f]{64})|error=1)");
    private final SharedPreferences pending;

    NativeAuth(Context context) {
        pending = context.getSharedPreferences("native-login", Context.MODE_PRIVATE);
    }

    static String returned(Uri uri, String purpose) {
        if (uri == null) return null;
        Matcher m = CALLBACK.matcher(uri.toString());
        if (!m.matches() || !purpose.equals(m.group(1))) return null;
        return m.group(2) == null ? "" : m.group(2);
    }

    private static String hex(byte[] bytes) {
        StringBuilder out = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) out.append(Integer.toHexString(0x100 | (b & 255)), 1, 3);
        return out.toString();
    }

    Uri begin(String provider) throws Exception {
        if (!provider.matches("google|github")) throw new IllegalArgumentException();
        byte[] random = new byte[32];
        new SecureRandom().nextBytes(random);
        String verifier = hex(random);
        String challenge = hex(MessageDigest.getInstance("SHA-256").digest(
            verifier.getBytes(StandardCharsets.US_ASCII)));
        // One active proof, surviving process eviction during the browser visit.
        if (!pending.edit().clear().putString("proof", verifier)
                .putLong("expires", System.currentTimeMillis() + 600_000L).commit())
            throw new IOException();
        return Uri.parse(HOME + "auth/" + provider + "?challenge=" + challenge);
    }

    void cancel() { pending.edit().clear().apply(); }

    String consume() {
        long left = pending.getLong("expires", 0) - System.currentTimeMillis();
        String proof = pending.getString("proof", null);
        cancel();
        return left > 0 && left <= 600_000L ? proof : null;
    }

    static JSONObject options() throws IOException {
        HttpsURLConnection c = Transport.connection(Uri.parse(HOME + "auth/options"), "GET");
        try {
            if (c.getResponseCode() != 200) throw new IOException();
            return json(c);
        } finally { c.disconnect(); }
    }

    static String post(String endpoint, Map<String, ?> fields, String challenge) throws IOException {
        HttpsURLConnection c = Transport.connection(Uri.parse(HOME + "auth/" + endpoint), "POST");
        try {
            c.setRequestProperty("Origin", HOME.substring(0, HOME.length()-1));
            c.setRequestProperty("Content-Type", "application/json");
            if (challenge != null) c.setRequestProperty("Cookie", challenge);
            byte[] bytes = new JSONObject(fields).toString().getBytes(StandardCharsets.UTF_8);
            c.setDoOutput(true);
            c.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream out = c.getOutputStream()) { out.write(bytes); }
            int status = c.getResponseCode();
            if (status == 409 && endpoint.equals("email/verify")) throw new Rejected(R.string.registered);
            if (status == 429) throw new Rejected(R.string.too_often);
            if (status >= 400 && status < 500) throw new Rejected(switch (endpoint) {
                case "email/login" -> R.string.invalid_login;
                case "owner" -> R.string.wrong_password;
                case "email/start" -> R.string.invalid_email;
                case "email/verify" -> R.string.bad_otp;
                default -> R.string.oauth_error;
            });
            if ("email/start".equals(endpoint)) {
                if (status != 204) throw new IOException();
                String cookie = c.getHeaderField("Set-Cookie");
                if (cookie != null) {
                    String pair = cookie.split(";", 2)[0];
                    if (pair.matches("(?:__Host-)?ulemi-email=[0-9a-f]{64}")) return pair;
                }
                throw new IOException();
            }
            if (status != 200) throw new IOException();
            return token(c);
        } finally { c.disconnect(); }
    }

    static String token(HttpsURLConnection c) throws IOException {
        String token = json(c).optString("token");
        if (!token.matches("ua_[0-9a-fA-F]{64}")) throw new IOException();
        return token;
    }

    private static JSONObject json(HttpsURLConnection c) throws IOException {
        byte[] bytes = new byte[8192];
        int length = 0;
        try (InputStream in = c.getInputStream()) {
            int n;
            while (length < bytes.length && (n = in.read(bytes, length, bytes.length-length)) > 0)
                length += n;
        }
        if (length == bytes.length) throw new IOException();
        try { return new JSONObject(new String(bytes, 0, length, StandardCharsets.UTF_8)); }
        catch (JSONException invalid) { throw new IOException(); }
    }
}
