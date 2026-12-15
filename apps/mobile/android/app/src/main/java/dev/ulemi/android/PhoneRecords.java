package dev.ulemi.android;

import static android.Manifest.permission.*;
import static android.content.pm.PackageManager.PERMISSION_GRANTED;

import android.content.*;
import android.database.Cursor;
import android.database.sqlite.*;
import android.net.Uri;
import android.os.RemoteException;
import android.provider.CalendarContract;
import android.provider.CalendarContract.*;
import android.provider.ContactsContract.CommonDataKinds.Phone;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.*;
import java.util.*;
import org.json.*;

/** Runs on the device worker. Only the requested, bounded fields leave the providers. */
final class PhoneRecords {
    static final class Failure extends Exception {
        final int reason;
        Failure(int reason) { this.reason = reason; }
    }

    private final Context context;
    private final ContentResolver resolver;

    PhoneRecords(Context context) {
        this.context = context;
        resolver = context.getContentResolver();
    }

    Object run(String action, JSONObject args) throws Failure, JSONException {
        if ("contacts.find".equals(action)) {
            require(READ_CONTACTS);
            return contacts(field(args, "name", 80));
        }
        require(READ_CALENDAR);
        long start = time(args, "start");
        boolean reminder = "reminder".equals(action);
        long end = reminder ? start + 600_000L : time(args, "end");
        // Allow two weeks spanning a daylight-saving transition.
        if (end <= start || end - start > 14 * 86_400_000L + 3_600_000L)
            throw new IllegalArgumentException();
        if ("calendar.list".equals(action)) return calendar(start, end);
        if (!reminder && !"calendar.add".equals(action)) throw new IllegalArgumentException();
        require(WRITE_CALENDAR);
        String title = field(args, "title", 300);
        String location = args.isNull("location") ? "" : args.getString("location").trim();
        String key = field(args, "requestId", 128);
        if (location.length() > 500 || !key.matches("[A-Za-z0-9_.:-]+")) throw new IllegalArgumentException();
        return create(key, start, end, title, location, reminder);
    }

    private void require(String permission) throws Failure {
        if (context.checkSelfPermission(permission) != PERMISSION_GRANTED)
            throw new Failure(R.string.phone_permission);
    }

    static String field(JSONObject args, String key, int limit) throws JSONException {
        if (!(args.get(key) instanceof String)) throw new IllegalArgumentException();
        String text = args.getString(key).trim();
        if (text.isEmpty() || text.length() > limit || text.indexOf(0) >= 0) throw new IllegalArgumentException();
        return text;
    }

    private static long time(JSONObject args, String key) throws JSONException {
        OffsetDateTime date = OffsetDateTime.parse(field(args, key, 40));
        if (date.getYear() < 1970 || date.getYear() > 2100) throw new IllegalArgumentException();
        return date.toInstant().toEpochMilli();
    }

    private static String value(Cursor row, int column, int max) {
        String text = row.getString(column);
        return text == null ? "" : text.substring(0, Math.min(text.length(), max));
    }

    private JSONArray contacts(String name) throws Failure, JSONException {
        JSONArray output = new JSONArray();
        Set<String> seen = new HashSet<>();
        // No caller-supplied SQL or wildcard searches.
        if (name.indexOf('%') >= 0 || name.indexOf('_') >= 0) throw new IllegalArgumentException();
        Uri uri = Phone.CONTENT_URI.buildUpon().appendQueryParameter("limit", "20").build();
        try (Cursor rows = resolver.query(uri, new String[]{Phone.DISPLAY_NAME, Phone.NUMBER},
                Phone.DISPLAY_NAME + " LIKE ?", new String[]{"%" + name + "%"}, Phone.DISPLAY_NAME + " ASC")) {
            if (rows == null) throw new Failure(R.string.phone_failed);
            while (output.length() < 10 && rows.moveToNext()) {
                String contact = value(rows, 0, 120);
                String phone = value(rows, 1, 64);
                if (contact.isEmpty() || phone.isEmpty() || !seen.add(contact + "\n" + phone)) continue;
                output.put(new JSONObject().put("name", contact).put("phone", phone));
            }
        }
        return output;
    }

    private JSONArray calendar(long start, long end) throws Failure, JSONException {
        JSONArray output = new JSONArray();
        Uri.Builder uri = Instances.CONTENT_URI.buildUpon();
        ContentUris.appendId(uri, start);
        ContentUris.appendId(uri, end);
        String[] columns = {Instances.TITLE, Instances.BEGIN, Instances.END, Instances.EVENT_LOCATION};
        String filter = Instances.VISIBLE + "=1 AND " + Instances.BEGIN + "<? AND " + Instances.END + ">?";
        String[] window = {Long.toString(end), Long.toString(start)};
        try (Cursor rows = resolver.query(uri.build(), columns, filter, window, Instances.BEGIN + " ASC")) {
            if (rows == null) throw new Failure(R.string.phone_failed);
            while (output.length() < 100 && rows.moveToNext()) {
                output.put(new JSONObject().put("title", value(rows, 0, 300))
                    .put("start", Instant.ofEpochMilli(rows.getLong(1)).toString())
                    .put("end", Instant.ofEpochMilli(rows.getLong(2)).toString())
                    .put("location", value(rows, 3, 500)));
            }
        }
        return output;
    }

    private long personalCalendar() throws Failure {
        // Exclude shared, subscribed and hidden calendars even if writable.
        String where = Calendars.VISIBLE + "=1 AND " + Calendars.CALENDAR_ACCESS_LEVEL
            + ">=" + Calendars.CAL_ACCESS_OWNER;
        try (Cursor rows = resolver.query(Calendars.CONTENT_URI, new String[]{Calendars._ID, Calendars.IS_PRIMARY},
                where, null, Calendars._ID + " ASC")) {
            if (rows == null) throw new Failure(R.string.phone_failed);
            long first = -1;
            while (rows.moveToNext()) {
                if (rows.getInt(1) == 1) return rows.getLong(0);
                if (first == -1) first = rows.getLong(0);
            }
            if (first != -1) return first;
            throw new Failure(R.string.phone_no_calendar);
        }
    }

    // Durable idempotency across process restarts. If the provider commits
    // before this app can record its reply, leave a pending receipt and ask
    // the owner to check the calendar. Never retry an uncertain write.
    private static final class Receipts extends SQLiteOpenHelper {
        Receipts(Context context) { super(context, "calendar-receipts.db", null, 1); }
        @Override public void onCreate(SQLiteDatabase db) {
            db.execSQL("CREATE TABLE receipt (operation TEXT PRIMARY KEY, input TEXT NOT NULL, event TEXT)");
        }
        @Override public void onUpgrade(SQLiteDatabase db, int before, int after) { throw new IllegalStateException(); }
    }

    private static String digest(String input) {
        try {
            byte[] hash = MessageDigest.getInstance("SHA-256").digest(input.getBytes(StandardCharsets.UTF_8));
            return Base64.getEncoder().encodeToString(hash);
        } catch (NoSuchAlgorithmException impossible) { throw new AssertionError(impossible); }
    }

    private JSONObject create(String key, long start, long end, String title, String location, boolean reminder)
            throws Failure, JSONException {
        String operation = digest(key);
        String input = digest(new JSONArray().put(start).put(end).put(title).put(location).put(reminder).toString());
        try (Receipts receipts = new Receipts(context)) {
            SQLiteDatabase db = receipts.getWritableDatabase();
            String[] selection = {operation};
            try (Cursor row = db.rawQuery("SELECT input,event FROM receipt WHERE operation=?", selection)) {
                if (row.moveToFirst()) {
                    if (!input.equals(row.getString(0))) throw new Failure(R.string.phone_changed);
                    if (row.isNull(1)) throw new Failure(R.string.phone_uncertain);
                    return new JSONObject().put("id", row.getString(1));
                }
            }
            ArrayList<ContentProviderOperation> batch = new ArrayList<>();
            batch.add(ContentProviderOperation.newInsert(Events.CONTENT_URI)
                .withValue(Events.CALENDAR_ID, personalCalendar())
                .withValue(Events.TITLE, title).withValue(Events.EVENT_LOCATION, location)
                .withValue(Events.DTSTART, start).withValue(Events.DTEND, end)
                .withValue(Events.EVENT_TIMEZONE, TimeZone.getDefault().getID())
                .withValue(Events.HAS_ALARM, reminder ? 1 : 0).build());
            if (reminder) batch.add(ContentProviderOperation.newInsert(Reminders.CONTENT_URI)
                .withValueBackReference(Reminders.EVENT_ID, 0)
                .withValue(Reminders.MINUTES, 0).withValue(Reminders.METHOD, Reminders.METHOD_ALERT).build());
            ContentValues receipt = new ContentValues();
            receipt.put("operation", operation);
            receipt.put("input", input);
            if (db.insertWithOnConflict("receipt", null, receipt, SQLiteDatabase.CONFLICT_IGNORE) < 0)
                throw new Failure(R.string.phone_uncertain);
            try {
                require(WRITE_CALENDAR);
                ContentProviderResult[] results = resolver.applyBatch(CalendarContract.AUTHORITY, batch);
                String id = Long.toString(ContentUris.parseId(results[0].uri));
                receipt.put("event", id);
                if (db.update("receipt", receipt, "operation=?", selection) != 1)
                    throw new Failure(R.string.phone_uncertain);
                return new JSONObject().put("id", id);
            } catch (RuntimeException | OperationApplicationException | RemoteException ex) {
                throw new Failure(R.string.phone_uncertain);
            }
        }
    }
}
