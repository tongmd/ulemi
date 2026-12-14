package dev.ulemi.android;

import android.app.Activity;
import android.app.PendingIntent;
import android.content.*;
import android.content.pm.ShortcutInfo;
import android.content.pm.ShortcutManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Build;
import android.util.Base64;
import java.util.Collections;
import java.util.UUID;
import java.util.function.Consumer;

/** Each launcher entry addresses an app in the signed-in workspace. */
final class HomeIcons {
    private static final String OPEN = "dev.ulemi.android.OPEN_APP";
    private final Activity owner;
    private final Consumer<String> status;
    private final String callback = "dev.ulemi.android.PINNED." + UUID.randomUUID();
    private final BroadcastReceiver pinned = new BroadcastReceiver() {
        @Override public void onReceive(Context context, Intent intent) { status.accept("pinned"); }
    };

    HomeIcons(Activity activity, Consumer<String> result) {
        owner = activity;
        status = result;
        IntentFilter filter = new IntentFilter(callback);
        if (Build.VERSION.SDK_INT >= 33) owner.registerReceiver(pinned, filter, Context.RECEIVER_NOT_EXPORTED);
        else owner.registerReceiver(pinned, filter);
    }

    void close() { owner.unregisterReceiver(pinned); }

    private static boolean valid(String id) {
        return id != null && id.matches("[A-Za-z0-9_-][A-Za-z0-9_.-]{0,95}");
    }

    static String target(Intent intent) {
        if (!OPEN.equals(intent.getAction())) return null;
        String id = intent.getStringExtra("app");
        return valid(id) ? id : null;
    }

    private Icon icon(String data) {
        if (data == null || data.isEmpty()) return Icon.createWithResource(owner, R.mipmap.ic_launcher);
        if (data.length() > 65536) throw new IllegalArgumentException();
        byte[] bytes = Base64.decode(data, Base64.DEFAULT);
        BitmapFactory.Options bounds = new BitmapFactory.Options();
        bounds.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, bounds);
        if (!"image/png".equals(bounds.outMimeType) || bounds.outWidth < 1 || bounds.outWidth > 512
            || bounds.outHeight != bounds.outWidth) throw new IllegalArgumentException();
        Bitmap image = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
        if (image == null) throw new IllegalArgumentException();
        return Icon.createWithBitmap(image);
    }

    void request(Uri uri) {
        try {
            ShortcutManager manager = owner.getSystemService(ShortcutManager.class);
            if (manager == null || !manager.isRequestPinShortcutSupported()) {
                status.accept("unsupported");
                return;
            }
            String id = uri.getQueryParameter("id");
            String title = uri.getQueryParameter("title");
            if (!valid(id) || title == null || title.length() > 320) throw new IllegalArgumentException();
            title = title.replaceAll("[\\p{Cc}\\p{Cf}]", "").trim();
            if (title.isEmpty()) throw new IllegalArgumentException();
            Intent open = new Intent(owner, MainActivity.class).setAction(OPEN).putExtra("app", id);
            ShortcutInfo info = new ShortcutInfo.Builder(owner, "app." + id)
                .setShortLabel(title).setIcon(icon(uri.getQueryParameter("icon"))).setIntent(open).build();
            for (ShortcutInfo entry : manager.getPinnedShortcuts()) {
                if (entry.getId().equals(info.getId())) {
                    status.accept(manager.updateShortcuts(Collections.singletonList(info)) ? "pinned" : "error");
                    return;
                }
            }
            PendingIntent notify = PendingIntent.getBroadcast(owner, 0,
                new Intent(callback).setPackage(owner.getPackageName()), PendingIntent.FLAG_IMMUTABLE);
            status.accept(manager.requestPinShortcut(info, notify.getIntentSender()) ? "requested" : "unsupported");
        } catch (IllegalArgumentException | IllegalStateException | SecurityException e) {
            status.accept("error");
        }
    }
}
