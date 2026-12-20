package com.oversea.spinarena;

import android.app.Activity;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.SoundPool;
import android.util.Log;
import java.util.LinkedHashMap;

public final class ShortEffects {
    private static boolean introPending;
    static Activity activity() throws Exception {
        return (Activity) Class.forName("org.cocos2dx.lib.Cocos2dxHelper")
            .getMethod("getActivity").invoke(null);
    }

    public static synchronized String installKey() throws Exception {
        return deviceKey(true);
    }

    static synchronized String deviceKey(boolean tutorial) throws Exception {
        Activity activity = activity();
        android.content.SharedPreferences prefs = activity.getSharedPreferences("player", 0);
        String key = prefs.getString("key", null);
        if (key == null) {
            byte[] bytes = new byte[32];
            new java.security.SecureRandom().nextBytes(bytes);
            StringBuilder hex = new StringBuilder();
            for (byte b : bytes) hex.append(String.format(java.util.Locale.ROOT, "%02x", b & 255));
            key = hex.toString();
            if (!prefs.edit().putString("key", key).commit()) throw new IllegalStateException();
        }
        // Login and session authentication both request the key before the
        // first dialog can be dismissed. Reserve the prompt on the GL thread.
        if (tutorial && !introPending && !prefs.getBoolean("intro", false)) {
            introPending = true;
            activity.runOnUiThread(() -> {
                if (activity.isFinishing() || activity.isDestroyed()) {
                    clearIntro();
                    return;
                }
                new android.app.AlertDialog.Builder(activity)
                .setTitle("Your first battle")
                .setMessage("Start with three tops at level 1. Follow the launch guide and keep your top spinning longer than your opponent.\n\nEarn XP from battles, collect parts and spend gold on upgrades. In Survival, pick a different top each round.\n\nYour login is linked to this installation. Keep your app data when updating.")
                .setPositiveButton("Start training", (dialog, which) ->
                    prefs.edit().putBoolean("intro", true).apply())
                .setOnDismissListener(dialog -> clearIntro())
                .setCancelable(false).show();
            });
        }
        return key;
    }

    private static synchronized void clearIntro() {
        introPending = false;
    }

    private static SoundPool pool;
    private static final LinkedHashMap<String, Sample> samples =
        new LinkedHashMap<>(64, 0.75f, true);

    private static final class Sample {
        int id;
        boolean ready;
        float volume;
    }

    private static synchronized void loaded(SoundPool source, int id, int status) {
        for (Sample sample : samples.values()) {
            if (sample.id != id) continue;
            if (status != 0) {
                sample.id = 0;
                Log.w("SWEffects", "Decode failed " + id);
                return;
            }
            sample.ready = true;
            playSample(sample);
            return;
        }
    }

    private static int playSample(Sample sample) {
        int stream = pool.play(sample.id, sample.volume, sample.volume, 1, 0, 1f);
        Log.d("SWEffects", "sample=" + sample.id + " stream=" + stream);
        return stream;
    }

    // Called from the game's GL thread. A pending load plays once on completion.
    public static synchronized int play(String path, int volume) {
        try {
            if (pool == null) {
                pool = new SoundPool.Builder().setMaxStreams(12).setAudioAttributes(
                    new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_GAME)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build()).build();
                pool.setOnLoadCompleteListener(ShortEffects::loaded);
            }
            Sample sample = samples.get(path);
            if (sample == null) {
                Activity activity = activity();
                try (AssetFileDescriptor asset = activity.getAssets().openFd(path)) {
                    sample = new Sample();
                    sample.id = pool.load(asset, 1);
                }
                if (sample.id == 0) return 0;
                if (samples.size() >= 48) {
                    pool.unload(samples.remove(samples.keySet().iterator().next()).id);
                }
                samples.put(path, sample);
            }
            sample.volume = Math.max(0, Math.min(100, volume)) / 100f;
            if (sample.id == 0) return 0;
            return sample.ready ? playSample(sample) : -1;
        } catch (Exception error) {
            Log.w("SWEffects", "Using engine for " + path, error);
            return 0;
        }
    }
}
