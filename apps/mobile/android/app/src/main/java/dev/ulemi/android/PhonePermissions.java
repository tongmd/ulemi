package dev.ulemi.android;

import static android.content.pm.PackageManager.PERMISSION_DENIED;
import static android.content.pm.PackageManager.PERMISSION_GRANTED;

import java.util.*;
import java.util.function.Predicate;

// The system dialog belongs to the activity even if the requesting WebView reloads.
final class PhonePermissions {
    static final int CONNECT = 721;
    private final Predicate<String> granted, asked;
    private final Set<String> pending = new LinkedHashSet<>();

    PhonePermissions(Predicate<String> granted, Predicate<String> asked) {
        this.granted = granted;
        this.asked = asked;
    }

    String status(String... permissions) {
        int count = 0;
        boolean unknown = false;
        for (String permission : permissions) {
            if (granted.test(permission)) count++;
            else if (!asked.test(permission)) unknown = true;
        }
        if (count == permissions.length) return "granted";
        if (count > 0) return "limited";
        return unknown ? "unknown" : "denied";
    }

    boolean busy() { return !pending.isEmpty(); }
    void cancel() { pending.clear(); }

    String[] begin(Set<String> requested) {
        if (busy()) throw new IllegalStateException();
        for (String p : requested) {
            if (!granted.test(p) && !asked.test(p)) pending.add(p);
        }
        return pending.toArray(new String[0]);
    }

    Set<String> finish(String[] permissions, int[] results) {
        // An interrupted dialog can return empty arrays. Only paired results count.
        Set<String> answered = new HashSet<>();
        for (int i = 0; i < Math.min(permissions.length, results.length); i++) {
            if (pending.contains(permissions[i]) &&
                (results[i] == PERMISSION_GRANTED || results[i] == PERMISSION_DENIED)) {
                answered.add(permissions[i]);
            }
        }
        cancel();
        return answered;
    }
}
