package org.tvshell.iptvnator.ui;

import static org.junit.Assert.assertEquals;

import org.junit.Test;
import org.tvshell.iptvnator.ui.TrailerReturn.Watch;
import org.tvshell.iptvnator.ui.TrailerReturn.Watch.Step;

public class TrailerReturnTest {
    @Test public void waitsForTheTrailerToBeHeardFirst() {
        Watch watch = new Watch(0);
        assertEquals(Step.WAIT, watch.next(20_000, false));
        assertEquals(Step.WAIT, watch.next(21_000, true));
        assertEquals(Step.WAIT, watch.next(22_000, false));
        assertEquals(Step.RETURN, watch.next(24_000, false));
    }

    @Test public void aShortGapIsNotTheEnd() {
        Watch watch = new Watch(0);
        watch.next(1_000, true);
        assertEquals(Step.WAIT, watch.next(3_500, false));
        assertEquals(Step.WAIT, watch.next(3_900, true));
        assertEquals(Step.WAIT, watch.next(6_500, false));
    }

    @Test public void givesUpOnSomeoneWhoKeepsWatching() {
        assertEquals(Step.STOP, new Watch(0).next(TrailerReturn.GIVE_UP_MS + 1, true));
    }
}
