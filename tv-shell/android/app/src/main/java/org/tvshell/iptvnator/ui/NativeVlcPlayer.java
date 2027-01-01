package org.tvshell.iptvnator.ui;

import android.app.Activity;
import android.app.AlertDialog;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.util.Log;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.ImageButton;
import android.widget.SeekBar;
import android.widget.TextView;

import org.tvshell.iptvnator.R;
import org.tvshell.iptvnator.ShellApp;
import org.videolan.libvlc.LibVLC;
import org.videolan.libvlc.Media;
import org.videolan.libvlc.MediaPlayer;
import org.videolan.libvlc.util.VLCVideoLayout;

import java.util.ArrayList;
import java.util.Locale;

import dalvik.system.BaseDexClassLoader;

/**
 * VLC's engine inside the native player screen: it takes over when Media3 cannot read a stream.
 * The activity keeps the result, the history and the Back button; this class plays and draws the controls.
 */
final class NativeVlcPlayer {
    interface Listener {
        void onEnded();

        void onFailed();
    }

    private static final long HIDE_AFTER_MS = 4_000;
    /** A stream that shows nothing by then is not going to. */
    private static final long START_TIMEOUT_MS = 40_000;
    private static final int MAX_RECONNECTS = 5;
    private static final long BACK_MS = 15_000;
    private static final long FORWARD_MS = 30_000;

    private final Activity activity;
    private final Listener listener;
    private final boolean live;
    private String url;
    private Bundle headers;
    private int reconnects;
    private long lastReconnect;
    private final boolean captions;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final View controls;
    private final View waiting;
    private final ImageButton pause;
    private final TextView time;
    private final SeekBar progress;
    private LibVLC vlc;
    private MediaPlayer player;
    private boolean started;
    private boolean closed;
    private boolean dragging;
    private long position;
    private long duration;
    private long played;
    private long playingSince;
    private final Runnable hide = () -> hideControls();
    private final Runnable giveUp = () -> fail();

    /** The libraries ship for the processors of TV sticks only; loading a missing one ends the app. */
    static boolean available(Activity activity) {
        ClassLoader loader = activity.getClassLoader();
        return loader instanceof BaseDexClassLoader
            && ((BaseDexClassLoader) loader).findLibrary("vlcjni") != null;
    }

    NativeVlcPlayer(Activity activity, Bundle request, long position, Listener listener) {
        this.activity = activity;
        this.listener = listener;
        this.position = position;
        live = request.getBoolean("live");
        captions = request.getBoolean("captions");
        controls = activity.findViewById(R.id.vlc_controls);
        waiting = activity.findViewById(R.id.vlc_waiting);
        pause = activity.findViewById(R.id.vlc_pause);
        time = activity.findViewById(R.id.vlc_time);
        progress = activity.findViewById(R.id.vlc_progress);
        ((TextView) activity.findViewById(R.id.vlc_title)).setText(request.getString("title"));
    }

    /** A finger shows and hides the controls and drags along the film. */
    private void acceptTouch() {
        activity.findViewById(R.id.vlc_player).setOnClickListener(screen -> {
            if (controls.getVisibility() == View.VISIBLE) controls.setVisibility(View.GONE);
            else showControls();
        });
        progress.setOnSeekBarChangeListener(new SeekBar.OnSeekBarChangeListener() {
            @Override
            public void onProgressChanged(SeekBar bar, int value, boolean fromUser) {
                if (fromUser && duration > 0) time.setText(clock(duration * value / 1000) + " / " + clock(duration));
            }

            @Override
            public void onStartTrackingTouch(SeekBar bar) {
                dragging = true;
                handler.removeCallbacks(hide);
            }

            @Override
            public void onStopTrackingTouch(SeekBar bar) {
                dragging = false;
                if (duration > 0) seekBy(duration * bar.getProgress() / 1000 - position);
                hideLater();
            }
        });
    }

    void start(String url, Bundle headers, float volume) {
        activity.findViewById(R.id.vlc_player).setVisibility(View.VISIBLE);
        acceptTouch();
        waiting.setVisibility(View.VISIBLE);
        pause.setOnClickListener(button -> toggle());
        View back = activity.findViewById(R.id.vlc_rewind);
        View forward = activity.findViewById(R.id.vlc_forward);
        back.setOnClickListener(button -> {
            seekBy(-BACK_MS);
            hideLater();
        });
        forward.setOnClickListener(button -> {
            seekBy(FORWARD_MS);
            hideLater();
        });
        int seekable = live ? View.GONE : View.VISIBLE;
        back.setVisibility(seekable);
        forward.setVisibility(seekable);
        progress.setVisibility(seekable);
        time.setVisibility(seekable);
        activity.findViewById(R.id.vlc_audio).setOnClickListener(button -> chooseAudio());
        activity.findViewById(R.id.vlc_subtitles).setOnClickListener(button -> chooseSubtitles());

        vlc = new LibVLC(activity.getApplicationContext(), new ArrayList<String>());
        player = new MediaPlayer(vlc);
        player.setEventListener(this::onEvent);
        player.attachViews((VLCVideoLayout) activity.findViewById(R.id.vlc_video), null, true, false);
        this.url = url;
        this.headers = headers;
        openMedia();
        player.setVolume(Math.round(volume * 100));
        player.play();
        handler.postDelayed(giveUp, START_TIMEOUT_MS);
    }

    private void openMedia() {
        Media media = new Media(vlc, Uri.parse(url));
        media.setHWDecoderEnabled(true, false);
        media.addOption(":network-caching=3000");
        media.addOption(":http-reconnect");
        media.addOption(":audio-language=" + Locale.getDefault().getLanguage());
        if (position > 0 && !live) media.addOption(":start-time=" + position / 1000);
        if (headers != null) {
            if (headers.getString("user-agent") != null) {
                media.addOption(":http-user-agent=" + headers.getString("user-agent"));
            }
            if (headers.getString("referer") != null) {
                media.addOption(":http-referrer=" + headers.getString("referer"));
            }
        }
        player.setMedia(media);
        media.release();
    }

    /** VLC takes a lost connection for the end. A channel has none, and a film's is known. */
    private boolean endedEarly() {
        return started && (live || (duration > 0 && position < duration - 60_000));
    }

    private void reconnect() {
        if (SystemClock.elapsedRealtime() - lastReconnect > 60_000) reconnects = 0;
        if (++reconnects > MAX_RECONNECTS) {
            fail();
            return;
        }
        lastReconnect = SystemClock.elapsedRealtime();
        waiting.setVisibility(View.VISIBLE);
        handler.postDelayed(() -> {
            if (closed || player == null) return;
            openMedia();
            player.play();
        }, 1500L * reconnects);
    }

    private void onEvent(MediaPlayer.Event event) {
        if (closed) return;
        switch (event.type) {
            case MediaPlayer.Event.Playing:
                if (playingSince == 0) playingSince = SystemClock.elapsedRealtime();
                activity.getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                pause.setImageResource(android.R.drawable.ic_media_pause);
                hideLater();
                break;
            case MediaPlayer.Event.Paused:
                countPlayed();
                activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
                pause.setImageResource(android.R.drawable.ic_media_play);
                break;
            case MediaPlayer.Event.Buffering:
                waiting.setVisibility(event.getBuffering() < 100f ? View.VISIBLE : View.GONE);
                break;
            case MediaPlayer.Event.LengthChanged:
                duration = Math.max(0, event.getLengthChanged());
                break;
            case MediaPlayer.Event.TimeChanged:
                onTime(event.getTimeChanged());
                break;
            case MediaPlayer.Event.EndReached:
                countPlayed();
                // VLC reports a stream that never delivered anything as finished, too.
                if (endedEarly()) reconnect();
                else if (started) listener.onEnded();
                else fail();
                break;
            case MediaPlayer.Event.EncounteredError:
                fail();
                break;
            default:
                break;
        }
    }

    private void onTime(long now) {
        if (now > 0) waiting.setVisibility(View.GONE);
        if (!started && now > 0) {
            started = true;
            handler.removeCallbacks(giveUp);
            waiting.setVisibility(View.GONE);
            // The app decides about subtitles, as it does for the other engine.
            if (!captions && player.getSpuTrack() >= 0) player.setSpuTrack(-1);
        }
        if (now > 0) position = now;
        if (controls.getVisibility() == View.VISIBLE) showTime();
    }

    private void fail() {
        if (closed) return;
        Log.w(ShellApp.TAG, "vlc playback failed, started: " + started);
        listener.onFailed();
    }

    private void countPlayed() {
        if (playingSince > 0) played += SystemClock.elapsedRealtime() - playingSince;
        playingSince = 0;
    }

    boolean started() {
        return started;
    }

    long position() {
        return duration > 0 ? Math.min(duration, position) : position;
    }

    long duration() {
        return duration;
    }

    long playedMs() {
        return played + (playingSince > 0 ? SystemClock.elapsedRealtime() - playingSince : 0);
    }

    void play() {
        if (player != null) player.play();
    }

    void pause() {
        if (player != null && player.isPlaying()) player.pause();
    }

    /** VLC's stop waits for the network, so it runs away from the screen's own thread. */
    void release() {
        if (closed) return;
        closed = true;
        countPlayed();
        handler.removeCallbacksAndMessages(null);
        activity.getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        MediaPlayer oldPlayer = player;
        LibVLC oldVlc = vlc;
        player = null;
        vlc = null;
        if (oldPlayer == null) return;
        oldPlayer.setEventListener(null);
        oldPlayer.detachViews();
        new Thread(() -> {
            oldPlayer.stop();
            oldPlayer.release();
            oldVlc.release();
        }, "vlc-release").start();
    }

    void close() {
        release();
        activity.findViewById(R.id.vlc_player).setVisibility(View.GONE);
    }

    private void toggle() {
        if (player == null) return;
        if (player.isPlaying()) player.pause();
        else player.play();
    }

    private void seekBy(long distance) {
        if (player == null || live || !player.isSeekable()) return;
        long target = Math.max(0, position + distance);
        if (duration > 0) target = Math.min(target, Math.max(0, duration - 5_000));
        position = target;
        player.setTime(target);
        showTime();
    }

    boolean handleKeyEvent(KeyEvent event) {
        if (event.getAction() != KeyEvent.ACTION_DOWN) return false;
        switch (event.getKeyCode()) {
            case KeyEvent.KEYCODE_MEDIA_PLAY_PAUSE:
                toggle();
                break;
            case KeyEvent.KEYCODE_MEDIA_PLAY:
                play();
                break;
            case KeyEvent.KEYCODE_MEDIA_PAUSE:
                pause();
                break;
            case KeyEvent.KEYCODE_MEDIA_REWIND:
                seekBy(-BACK_MS);
                break;
            case KeyEvent.KEYCODE_MEDIA_FAST_FORWARD:
                seekBy(FORWARD_MS);
                break;
            case KeyEvent.KEYCODE_DPAD_CENTER:
            case KeyEvent.KEYCODE_ENTER:
            case KeyEvent.KEYCODE_NUMPAD_ENTER:
            case KeyEvent.KEYCODE_DPAD_LEFT:
            case KeyEvent.KEYCODE_DPAD_RIGHT:
            case KeyEvent.KEYCODE_DPAD_UP:
            case KeyEvent.KEYCODE_DPAD_DOWN:
                if (controls.getVisibility() == View.VISIBLE) {
                    hideLater();
                    return false;
                }
                showControls();
                pause.requestFocus();
                pause.post(pause::requestFocus);
                return true;
            default:
                return false;
        }
        showControls();
        return true;
    }

    private void showControls() {
        controls.setVisibility(View.VISIBLE);
        showTime();
        hideLater();
    }

    private void hideLater() {
        handler.removeCallbacks(hide);
        handler.postDelayed(hide, HIDE_AFTER_MS);
    }

    private void hideControls() {
        // While paused the controls stay: they are the only sign that nothing is stuck.
        if (player != null && player.isPlaying()) controls.setVisibility(View.GONE);
    }

    private void showTime() {
        if (dragging) return;
        time.setText(duration > 0 ? clock(position()) + " / " + clock(duration) : clock(position()));
        progress.setProgress(duration > 0 ? (int) (1000 * position() / duration) : 0);
    }

    private static String clock(long millis) {
        long seconds = millis / 1000;
        return String.format(Locale.ROOT, "%d:%02d:%02d", seconds / 3600, seconds / 60 % 60, seconds % 60);
    }

    private void chooseAudio() {
        if (player != null) choose(R.string.native_playback_audio, player.getAudioTracks(), player.getAudioTrack(), true);
    }

    private void chooseSubtitles() {
        if (player != null) choose(R.string.native_playback_subtitles, player.getSpuTracks(), player.getSpuTrack(), false);
    }

    private void choose(int title, MediaPlayer.TrackDescription[] tracks, int selected, boolean audio) {
        if (tracks == null || tracks.length == 0) return;
        String[] names = new String[tracks.length];
        int checked = -1;
        for (int index = 0; index < tracks.length; index++) {
            names[index] = tracks[index].id < 0 ? activity.getString(R.string.native_playback_off) : tracks[index].name;
            if (tracks[index].id == selected) checked = index;
        }
        new AlertDialog.Builder(activity).setTitle(title)
            .setSingleChoiceItems(names, checked, (dialog, index) -> {
                if (player != null) {
                    if (audio) player.setAudioTrack(tracks[index].id);
                    else player.setSpuTrack(tracks[index].id);
                }
                dialog.dismiss();
            })
            .setNegativeButton(android.R.string.cancel, null).show();
    }
}
