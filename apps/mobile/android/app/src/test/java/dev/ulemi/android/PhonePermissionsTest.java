package dev.ulemi.android;

import static android.Manifest.permission.*;
import static android.content.pm.PackageManager.PERMISSION_DENIED;
import static android.content.pm.PackageManager.PERMISSION_GRANTED;
import static org.junit.Assert.*;

import java.util.*;
import org.junit.Test;

public final class PhonePermissionsTest {
    private final Set<String> granted = new HashSet<>(), asked = new HashSet<>();
    private final PhonePermissions prompt = new PhonePermissions(granted::contains, asked::contains);
    private final Set<String> calendar = new LinkedHashSet<>(Arrays.asList(READ_CALENDAR, WRITE_CALENDAR));

    @Test public void interruptedDialogLeavesPermissionsRetryable() {
        String[] request = prompt.begin(calendar);
        assertEquals("unknown", prompt.status(READ_CALENDAR, WRITE_CALENDAR));
        assertTrue(prompt.busy());
        assertThrows(IllegalStateException.class, () -> prompt.begin(Set.of(READ_CONTACTS)));
        assertTrue(prompt.finish(new String[0], new int[0]).isEmpty());
        assertFalse(prompt.busy());
        assertArrayEquals(request, prompt.begin(calendar));
        prompt.cancel();
        assertArrayEquals(request, prompt.begin(calendar));
    }

    @Test public void partialResultsMatchNamesAndSkipDeniedOrGrantedPermissions() {
        granted.add(READ_CONTACTS);
        Set<String> all = new LinkedHashSet<>(calendar);
        all.add(READ_CONTACTS);
        assertArrayEquals(new String[]{READ_CALENDAR, WRITE_CALENDAR}, prompt.begin(all));
        asked.addAll(prompt.finish(new String[]{WRITE_CALENDAR, READ_CONTACTS, READ_CALENDAR},
            new int[]{PERMISSION_DENIED, PERMISSION_GRANTED}));
        assertEquals(Set.of(WRITE_CALENDAR), asked);
        assertEquals("unknown", prompt.status(READ_CALENDAR, WRITE_CALENDAR));
        assertEquals("denied", prompt.status(WRITE_CALENDAR));
        assertArrayEquals(new String[]{READ_CALENDAR}, prompt.begin(all));
        granted.add(READ_CALENDAR);
        asked.addAll(prompt.finish(new String[]{READ_CALENDAR}, new int[]{PERMISSION_GRANTED}));
        assertEquals(calendar, asked);
        assertEquals("limited", prompt.status(READ_CALENDAR, WRITE_CALENDAR));
        assertEquals(0, prompt.begin(all).length);
        assertFalse(prompt.busy());
        granted.add(WRITE_CALENDAR);
        assertEquals("granted", prompt.status(READ_CALENDAR, WRITE_CALENDAR));
    }

    @Test public void unrelatedInvalidAndLateResultsDoNotCount() {
        prompt.begin(Set.of(READ_CONTACTS));
        assertTrue(prompt.finish(new String[]{READ_CALENDAR, READ_CONTACTS},
            new int[]{PERMISSION_DENIED, 2}).isEmpty());
        assertTrue(prompt.finish(new String[]{READ_CONTACTS}, new int[]{PERMISSION_DENIED}).isEmpty());
        assertEquals("unknown", prompt.status(READ_CONTACTS));
    }
}
