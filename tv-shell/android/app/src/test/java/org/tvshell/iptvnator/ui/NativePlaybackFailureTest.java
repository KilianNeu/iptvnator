package org.tvshell.iptvnator.ui;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertNull;

import org.junit.Test;

import java.util.Arrays;
import java.util.Collections;
import java.util.List;

public class NativePlaybackFailureTest {
    private static final List<ExternalPlayer.Candidate> INSTALLED = Arrays.asList(
        new ExternalPlayer.Candidate("org.xbmc.kodi", "Kodi"),
        new ExternalPlayer.Candidate("org.videolan.vlc", "VLC"));

    @Test
    public void prefersTheChosenPlayerThenVlc() {
        assertEquals("Kodi", NativePlaybackFailure.choose(INSTALLED, "org.xbmc.kodi").label);
        assertEquals("VLC", NativePlaybackFailure.choose(INSTALLED, null).label);
        assertEquals("VLC", NativePlaybackFailure.choose(INSTALLED, "gone.app").label);
    }

    @Test
    public void takesWhatIsThereWithoutVlc() {
        assertEquals("Kodi", NativePlaybackFailure.choose(INSTALLED.subList(0, 1), null).label);
        assertNull(NativePlaybackFailure.choose(Collections.emptyList(), null));
    }
}
