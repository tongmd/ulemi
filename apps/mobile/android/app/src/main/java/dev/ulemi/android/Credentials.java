package dev.ulemi.android;

import android.app.Activity;
import android.content.Context;
import android.content.SharedPreferences;
import android.hardware.biometrics.BiometricManager;
import android.hardware.biometrics.BiometricPrompt;
import android.os.Build;
import android.os.CancellationSignal;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.function.Consumer;
import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/** The saved session exists under exactly one key. A protected key requires
 * strong biometric authorization for every encrypt or decrypt operation. */
final class Credentials {
    private static final String KEY = "ulemi.workspace", STRONG = KEY + ".biometric";
    private final Activity owner;
    private final SharedPreferences prefs;
    private CancellationSignal active;

    Credentials(Activity owner) {
        this.owner = owner;
        prefs = owner.getSharedPreferences(KEY, Context.MODE_PRIVATE);
    }

    boolean protectedSession() { return prefs.getBoolean("protected", false); }

    boolean available() {
        return Build.VERSION.SDK_INT >= 30 && owner.getSystemService(BiometricManager.class)
            .canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG) == BiometricManager.BIOMETRIC_SUCCESS;
    }

    private Cipher cipher(boolean encrypt, boolean protect) throws Exception {
        String alias = protect ? STRONG : KEY;
        KeyStore store = KeyStore.getInstance("AndroidKeyStore");
        store.load(null);
        SecretKey key = (SecretKey) store.getKey(alias, null);
        if (encrypt && (key == null || protect)) {
            KeyGenerator generator = KeyGenerator.getInstance("AES", "AndroidKeyStore");
            KeyGenParameterSpec.Builder params = new KeyGenParameterSpec.Builder(alias,
                    KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE);
            if (protect) {
                if (Build.VERSION.SDK_INT < 30) throw new IllegalStateException();
                params.setUserAuthenticationRequired(true)
                    .setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
                    .setInvalidatedByBiometricEnrollment(true);
            }
            generator.init(params.build());
            key = generator.generateKey();
        }
        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        if (encrypt) c.init(Cipher.ENCRYPT_MODE, key);
        else c.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128,
            Base64.decode(prefs.getString("iv", ""), Base64.DEFAULT)));
        return c;
    }

    private String decrypt(Cipher cipher) throws Exception {
        byte[] data = Base64.decode(prefs.getString("data", ""), Base64.DEFAULT);
        return new String(cipher.doFinal(data), StandardCharsets.UTF_8);
    }

    private void store(Cipher cipher, String session, boolean protect) throws Exception {
        byte[] data = cipher.doFinal(session.getBytes(StandardCharsets.UTF_8));
        boolean changed = protectedSession() != protect;
        boolean saved = prefs.edit().putString("iv", Base64.encodeToString(cipher.getIV(), Base64.NO_WRAP))
            .putString("data", Base64.encodeToString(data, Base64.NO_WRAP))
            .putBoolean("protected", protect).commit();
        if (!saved) { forget(); throw new IllegalStateException(); }
        if (changed) destroyKey(protect ? KEY : STRONG);
    }

    String read() {
        if (protectedSession() || !prefs.contains("data")) return null;
        try { return decrypt(cipher(false, false)); }
        catch (Exception invalid) { forget(); return null; }
    }

    void remember(String session) {
        if (protectedSession()) return;
        try { store(cipher(true, false), session, false); }
        catch (Exception invalid) { forget(); }
    }

    // Enabling encrypts the live session. Unlocking and disabling both decrypt
    // the protected session, so a forged success callback cannot bypass the key.
    void authenticate(String enable, boolean disable, Consumer<String> result) {
        if (Build.VERSION.SDK_INT < 30 || !available() || active != null) {
            result.accept(null);
            return;
        }
        try { prompt(enable, disable, result); }
        catch (Exception unavailable) { active = null; result.accept(null); }
    }

    private void prompt(String enable, boolean disable, Consumer<String> result) throws Exception {
        if (Build.VERSION.SDK_INT < 30) throw new IllegalStateException();
        Cipher key = cipher(enable != null, true);
        CancellationSignal signal = new CancellationSignal();
        active = signal;
        Consumer<String> finish = value -> {
            if (active != signal) return;
            active = null;
            if (!owner.isDestroyed()) result.accept(value);
        };
        BiometricPrompt dialog = new BiometricPrompt.Builder(owner)
            .setTitle(owner.getString(enable != null ? R.string.protect_login :
                disable ? R.string.unprotect_login : R.string.unlock))
            .setNegativeButton(owner.getString(android.R.string.cancel), owner.getMainExecutor(),
                (d, i) -> finish.accept(null))
            .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
            .build();
        dialog.authenticate(new BiometricPrompt.CryptoObject(key), signal, owner.getMainExecutor(),
            new BiometricPrompt.AuthenticationCallback() {
                @Override public void onAuthenticationError(int code, CharSequence message) { finish.accept(null); }
                @Override public void onAuthenticationSucceeded(BiometricPrompt.AuthenticationResult auth) {
                    if (active != signal) return;
                    String value;
                    try {
                        Cipher used = auth.getCryptoObject().getCipher();
                        if (used != key) throw new IllegalStateException();
                        if (enable != null) { store(used, enable, true); value = enable; }
                        else {
                            value = decrypt(used);
                            if (disable) store(cipher(true, false), value, false);
                        }
                    } catch (Exception failure) { value = null; }
                    finish.accept(value);
                }
            });
    }

    void cancel() { if (active != null) active.cancel(); }

    private void destroyKey(String name) {
        try {
            KeyStore store = KeyStore.getInstance("AndroidKeyStore");
            store.load(null);
            store.deleteEntry(name);
        } catch (Exception ignored) { }
    }

    void forget() {
        if (active != null) { active.cancel(); active = null; }
        prefs.edit().clear().apply();
        destroyKey(KEY);
        destroyKey(STRONG);
    }
}
