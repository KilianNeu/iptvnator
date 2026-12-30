package org.tvshell.iptvnator.ui;

import android.app.Activity;
import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.media.AudioManager;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import java.util.List;
import org.tvshell.iptvnator.ShellApp;

/**
 * Brings the app back after a trailer. The YouTube app shows its own home
 * screen when a video ends or is left with Back, and says nothing about it;
 * what can be seen from here is that its sound has stopped.
 */
final class TrailerReturn {
    static final long POLL_MS = 500;
    /** Long enough for the gap between an advertisement and the trailer. */
    static final long SILENCE_MS = 2_000;
    static final long RETRY_MS = 1_200;
    static final int MAX_ATTEMPTS = 4;
    /** Someone who keeps watching something else has moved on. */
    static final long GIVE_UP_MS = 15 * 60_000;

    private final Activity activity;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable poll = this::check;
    private final Runnable comeBack = this::comeBack;
    private Watch watch;
    private int attempts;

    TrailerReturn(Activity activity) { this.activity = activity; }

    void start() {
        cancel();
        attempts = 0;
        watch = new Watch(SystemClock.elapsedRealtime());
        handler.postDelayed(poll, POLL_MS);
    }

    void cancel() {
        watch = null;
        handler.removeCallbacks(poll);
        handler.removeCallbacks(comeBack);
    }

    private void check() {
        if (watch == null) return;
        AudioManager audio = (AudioManager) activity.getSystemService(Context.AUDIO_SERVICE);
        Watch.Step step = watch.next(SystemClock.elapsedRealtime(), audio != null && audio.isMusicActive());
        if (step == Watch.Step.WAIT) {
            handler.postDelayed(poll, POLL_MS);
            return;
        }
        cancel();
        if (step == Watch.Step.RETURN && !wentHome()) comeBack();
    }

    /** Of other tasks an app sees only the launcher: is that newer than this app's own? */
    @SuppressWarnings("deprecation")
    private boolean wentHome() {
        ActivityManager manager = (ActivityManager) activity.getSystemService(Context.ACTIVITY_SERVICE);
        List<ActivityManager.RunningTaskInfo> tasks = manager == null ? null : manager.getRunningTasks(1);
        return tasks != null && !tasks.isEmpty() && tasks.get(0).baseActivity != null
            && !activity.getPackageName().equals(tasks.get(0).baseActivity.getPackageName());
    }

    /** Some systems leave the other app in front at first; {@link #cancel} ends this once the app is back. */
    private void comeBack() {
        if (activity.isFinishing() || activity.isDestroyed()) return;
        attempts++;
        try {
            if (attempts % 2 == 1) {
                // Not from the activity: Android moves the task of a start to the front only
                // when its source is in front already, or when it has none.
                activity.getApplicationContext().startActivity(new Intent(activity, activity.getClass())
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP));
            } else {
                ActivityManager manager = (ActivityManager) activity.getSystemService(Context.ACTIVITY_SERVICE);
                if (manager != null) manager.moveTaskToFront(activity.getTaskId(), 0);
            }
            Log.i(ShellApp.TAG, "back from the trailer, attempt " + attempts);
        } catch (RuntimeException refused) {
            Log.w(ShellApp.TAG, "could not come back after the trailer", refused);
        }
        if (attempts < MAX_ATTEMPTS) handler.postDelayed(comeBack, RETRY_MS);
    }

    /** The decision without Android, for the unit test. */
    static final class Watch {
        enum Step { WAIT, RETURN, STOP }

        private final long startedAt;
        private long lastSoundAt = -1;

        Watch(long startedAt) { this.startedAt = startedAt; }

        Step next(long now, boolean sound) {
            if (now - startedAt > GIVE_UP_MS) return Step.STOP;
            if (sound) lastSoundAt = now;
            return lastSoundAt >= 0 && now - lastSoundAt >= SILENCE_MS ? Step.RETURN : Step.WAIT;
        }
    }
}
