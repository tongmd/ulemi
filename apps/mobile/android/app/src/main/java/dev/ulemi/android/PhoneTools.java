package dev.ulemi.android;

import static android.Manifest.permission.*;
import static android.content.pm.PackageManager.PERMISSION_GRANTED;

import android.content.*;
import android.net.Uri;
import android.provider.CalendarContract;
import android.provider.ContactsContract;
import android.provider.Settings;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Consumer;
import org.json.*;

/** Native operations are reachable only over the current shell's private port. */
final class PhoneTools {
    private static final int CONNECT = 721;
    private final MainActivity activity;
    private final SharedPreferences asked;
    private final PhoneRecords records;
    private final ThreadPoolExecutor worker = new ThreadPoolExecutor(
        1, 1, 20, TimeUnit.SECONDS, new ArrayBlockingQueue<>(16));
    private Reply permissionReply;
    private volatile int generation;

    PhoneTools(MainActivity activity) {
        this.activity = activity;
        asked = activity.getSharedPreferences("device-access", Context.MODE_PRIVATE);
        records = new PhoneRecords(activity.getApplicationContext());
        worker.allowCoreThreadTimeOut(true);
    }

    void detach() {
        generation++;
        permissionReply = null;
        worker.getQueue().clear();
    }

    void close() {
        detach();
        worker.shutdownNow();
    }

    private final class Reply {
        final int id, document = generation;
        final Consumer<String> sender;
        Reply(int id, Consumer<String> sender) { this.id = id; this.sender = sender; }

        void send(boolean ok, Object data) {
            activity.runOnUiThread(() -> {
                if (generation != document || activity.isDestroyed()) return;
                try {
                    sender.accept(new JSONObject().put("phone", id).put("ok", ok)
                        .put(ok ? "data" : "error", data).toString());
                } catch (JSONException impossible) { throw new AssertionError(impossible); }
            });
        }

        void ok(Object data) { send(true, data); }
        void fail(int reason) { send(false, activity.getString(reason)); }
    }

    private String access(String authority, String... permissions) {
        if (activity.getPackageManager().resolveContentProvider(authority, 0) == null) return "unavailable";
        int count = 0;
        boolean requested = false;
        for (String permission : permissions) {
            if (activity.checkSelfPermission(permission) == PERMISSION_GRANTED) count++;
            requested |= asked.getBoolean(permission, false);
        }
        if (count == permissions.length) return "granted";
        if (count > 0) return "limited";
        return requested ? "denied" : "unknown";
    }

    private boolean supports(String action, String uri) {
        return new Intent(action, Uri.parse(uri)).resolveActivity(activity.getPackageManager()) != null;
    }

    private void status(Reply reply) {
        try {
            String cal = access(CalendarContract.AUTHORITY, READ_CALENDAR, WRITE_CALENDAR);
            reply.ok(new JSONObject().put("calendar", cal)
                .put("biometricAvailable", activity.biometricAvailable())
                .put("biometricEnabled", activity.biometricEnabled())
                .put("nativeLink", true)
                .put("contacts", access(ContactsContract.AUTHORITY, READ_CONTACTS))
                .put("sms", supports(Intent.ACTION_SENDTO, "smsto:"))
                .put("maps", supports(Intent.ACTION_VIEW, "geo:0,0?q=map"))
                .put("reminders", !"unavailable".equals(cal)));
        } catch (JSONException | RuntimeException ex) { reply.fail(R.string.phone_failed); }
    }

    // Querying status or using another action never causes a permission prompt.
    private void connect(JSONArray scopes, Reply reply) throws JSONException {
        if (permissionReply != null) { reply.fail(R.string.phone_busy); return; }
        if (scopes.length() == 0 || scopes.length() > 2) throw new IllegalArgumentException();
        Set<String> missing = new LinkedHashSet<>();
        for (int i = 0; i < scopes.length(); i++) {
            switch (scopes.getString(i)) {
                case "calendar" -> { missing.add(READ_CALENDAR); missing.add(WRITE_CALENDAR); }
                case "contacts" -> missing.add(READ_CONTACTS);
                default -> throw new IllegalArgumentException();
            }
        }
        missing.removeIf(p -> activity.checkSelfPermission(p) == PERMISSION_GRANTED);
        if (missing.isEmpty()) { status(reply); return; }
        permissionReply = reply;
        try {
            activity.requestPermissions(missing.toArray(new String[0]), CONNECT);
            SharedPreferences.Editor edit = asked.edit();
            for (String permission : missing) edit.putBoolean(permission, true);
            edit.apply();
        } catch (RuntimeException ex) {
            permissionReply = null;
            reply.fail(R.string.phone_permission);
        }
    }

    void permissionsResult(int request) {
        if (request != CONNECT || permissionReply == null) return;
        Reply reply = permissionReply;
        permissionReply = null;
        status(reply);
    }

    void request(int id, JSONObject message, Consumer<String> sender, boolean userInitiated) {
        Reply reply = new Reply(id, sender);
        try {
            String action = message.getString("action");
            JSONObject args = message.has("args") ? message.getJSONObject("args") : new JSONObject();
            if (action.equals("status")) { status(reply); return; }
            if (activity.isFinishing() || !activity.hasWindowFocus()) {
                reply.fail(R.string.phone_foreground);
                return;
            }
            switch (action) {
                case "connect" -> {
                    if (userInitiated) connect(args.getJSONArray("scopes"), reply);
                    else reply.fail(R.string.phone_foreground);
                }
                case "biometric" -> {
                    if (!userInitiated || !(args.opt("enabled") instanceof Boolean enabled)) {
                        reply.fail(R.string.phone_foreground);
                        return;
                    }
                    activity.biometric(enabled, ok -> {
                        if (ok) status(reply); else reply.fail(R.string.unlock_failed);
                    });
                }
                case "linkAccount" -> {
                    if (!userInitiated) { reply.fail(R.string.phone_foreground); return; }
                    activity.linkAccount(args.getString("path"), code -> {
                        if (code == null || code.isEmpty()) { reply.fail(R.string.link_cancelled); return; }
                        try { reply.ok(new JSONObject().put("code", code)); }
                        catch (JSONException impossible) { throw new AssertionError(impossible); }
                    });
                }
                case "signOut" -> { reply.ok(new JSONObject()); activity.signOut(); }
                case "calendar.list", "calendar.add", "contacts.find", "reminder" ->
                    worker.execute(() -> {
                        if (generation != reply.document) return;
                        try {
                            reply.ok(records.run(action, args));
                        } catch (PhoneRecords.Failure e) {
                            reply.fail(e.reason);
                        } catch (SecurityException e) {
                            reply.fail(R.string.phone_permission);
                        } catch (JSONException | IllegalArgumentException | java.time.DateTimeException e) {
                            reply.fail(R.string.phone_invalid);
                        } catch (RuntimeException e) {
                            reply.fail(R.string.phone_failed);
                        }
                    });
                default -> {
                    activity.startActivity(external(action, args));
                    reply.ok(new JSONObject().put("status", "opened"));
                }
            }
        } catch (RejectedExecutionException ex) {
            reply.fail(R.string.phone_busy);
        } catch (ActivityNotFoundException | SecurityException ex) {
            reply.fail(R.string.phone_unavailable);
        } catch (JSONException | IllegalArgumentException ex) {
            reply.fail(R.string.phone_invalid);
        } catch (RuntimeException ex) {
            reply.fail(R.string.phone_failed);
        }
    }

    private Intent external(String action, JSONObject args) throws JSONException {
        return switch (action) {
            case "sms" -> {
                String phone = args.optString("phone").trim();
                if (!phone.isEmpty() && !phone.matches("\\+?[0-9][0-9 ()-]{0,39}"))
                    throw new IllegalArgumentException();
                yield new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + Uri.encode(phone, "+")))
                    .putExtra("sms_body", PhoneRecords.field(args, "body", 4096));
            }
            case "maps" -> new Intent(Intent.ACTION_VIEW,
                Uri.parse("geo:0,0?q=" + Uri.encode(PhoneRecords.field(args, "query", 512))));
            case "share" -> Intent.createChooser(new Intent(Intent.ACTION_SEND)
                .setType("text/plain").putExtra(Intent.EXTRA_TEXT, PhoneRecords.field(args, "text", 24000)), null);
            case "settings" -> new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.parse("package:" + activity.getPackageName()));
            case "openBrowser" -> {
                String path = args.getString("path");
                if (!path.matches("/auth/link/[a-f0-9]{64}")) throw new IllegalArgumentException();
                yield new Intent(Intent.ACTION_VIEW, Uri.parse(Transport.HOME + path.substring(1)))
                    .addCategory(Intent.CATEGORY_BROWSABLE);
            }
            default -> throw new IllegalArgumentException();
        };
    }
}
