package org.tvshell.iptvnator.ui;

import android.app.Activity;
import android.util.Log;
import android.view.View;
import android.widget.Button;
import android.widget.TextView;

import androidx.annotation.OptIn;
import androidx.media3.common.C;
import androidx.media3.common.Format;
import androidx.media3.common.PlaybackException;
import androidx.media3.common.Tracks;
import androidx.media3.common.util.UnstableApi;
import androidx.media3.datasource.HttpDataSource;

import org.tvshell.iptvnator.Prefs;
import org.tvshell.iptvnator.R;
import org.tvshell.iptvnator.ShellApp;

import java.util.List;

/** What the viewer sees when the built-in player gives up: the reason, and another player to try. */
@OptIn(markerClass = UnstableApi.class)
final class NativePlaybackFailure {
    private static final String VLC = "org.videolan.vlc";

    private NativePlaybackFailure() {}

    /** Names the error and the formats of the stream. Never its address: that holds the login. */
    static String describe(PlaybackException error, Tracks tracks) {
        StringBuilder detail = new StringBuilder();
        for (Tracks.Group group : tracks.getGroups()) {
            boolean video = group.getType() == C.TRACK_TYPE_VIDEO;
            if (!video && group.getType() != C.TRACK_TYPE_AUDIO) continue;
            for (int index = 0; index < group.length; index++) {
                Format format = group.getTrackFormat(index);
                // An error concerns what was playing, a refusal what the device cannot read.
                if (error == null ? group.isTrackSupported(index) : !group.isTrackSelected(index)) continue;
                append(detail, format.sampleMimeType);
                if (format.codecs != null) detail.append(' ').append(format.codecs);
                if (video && format.width > 0) {
                    detail.append(' ').append(format.width).append('×').append(format.height);
                }
            }
        }
        if (error != null) {
            append(detail, error.getErrorCodeName());
            int status = httpStatus(error);
            if (status > 0) detail.append(" (HTTP ").append(status).append(')');
        }
        String text = detail.toString();
        Log.w(ShellApp.TAG, "native playback failed: " + text);
        return text;
    }

    private static void append(StringBuilder detail, String part) {
        if (part == null) return;
        if (detail.length() > 0) detail.append(", ");
        detail.append(part);
    }

    /** A lost or stalled connection, or a server in trouble. A refusal stays a refusal. */
    static boolean worthRetrying(PlaybackException error) {
        int status = httpStatus(error);
        return error.errorCode / 1000 == 2 && (status == 0 || status >= 500 || providerBusy(error));
    }

    /**
     * IPTV panels answer with numbers of their own (456 to 461) when they turn a stream down,
     * often because the account's previous connection still counts. That passes in seconds.
     */
    static boolean providerBusy(PlaybackException error) {
        int status = httpStatus(error);
        return status == 429 || (status >= 452 && status < 500);
    }

    private static int httpStatus(Throwable error) {
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            if (cause instanceof HttpDataSource.InvalidResponseCodeException) {
                return ((HttpDataSource.InvalidResponseCodeException) cause).responseCode;
            }
        }
        return 0;
    }

    /** The player chosen in the settings, else VLC, else whatever is installed. */
    static ExternalPlayer.Candidate choose(List<ExternalPlayer.Candidate> installed, String preferred) {
        ExternalPlayer.Candidate vlc = null;
        for (ExternalPlayer.Candidate candidate : installed) {
            if (candidate.packageName.equals(preferred)) return candidate;
            if (candidate.packageName.equals(VLC)) vlc = candidate;
        }
        return vlc != null || installed.isEmpty() ? vlc : installed.get(0);
    }

    interface Handover {
        void open(String packageName);
    }

    static void show(Activity activity, String detail, boolean shareable, Handover handover) {
        View panel = activity.findViewById(R.id.native_failure);
        TextView reason = activity.findViewById(R.id.native_failure_detail);
        reason.setText(detail);
        reason.setVisibility(detail == null || detail.isEmpty() ? View.GONE : View.VISIBLE);
        Button external = activity.findViewById(R.id.native_failure_external);
        View back = activity.findViewById(R.id.native_failure_back);
        back.setOnClickListener(button -> activity.finish());
        ExternalPlayer.Candidate player = shareable
            ? choose(ExternalPlayer.installedPlayers(activity), new Prefs(activity).externalPlayerPackage()) : null;
        external.setVisibility(player == null ? View.GONE : View.VISIBLE);
        if (player != null) {
            external.setText(activity.getString(R.string.native_playback_open_with, player.label));
            external.setOnClickListener(button -> handover.open(player.packageName));
        }
        panel.setVisibility(View.VISIBLE);
        View first = player == null ? back : external;
        first.requestFocus();
        // The button only takes the focus once it has been laid out.
        first.post(first::requestFocus);
    }
}
