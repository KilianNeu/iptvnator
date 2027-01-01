package org.tvshell.iptvnator.backend;

import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** The groups a catalogue is asked for, and what one answer after the other has brought so far. */
final class CatalogGroups {

    private final Set<String> wanted;
    private final Set<String> seen = new HashSet<String>();
    /** Channels are passed on as they are: the app reads more of them than of a film. */
    final boolean wholeRows;
    boolean first = true;
    private String asked;
    private int ofAsked;
    private int ofOthers;

    CatalogGroups(String[] ids, boolean wholeRows) {
        wanted = new HashSet<String>(Arrays.asList(ids));
        this.wholeRows = wholeRows;
    }

    /** The next answer should hold this group only. */
    void ask(String id) {
        asked = id;
        ofAsked = 0;
        ofOthers = 0;
    }

    /** The provider sent its whole list instead, which {@link #accepts} has reduced already. */
    boolean askedInVain() {
        return ofOthers > ofAsked;
    }

    /** Goes by category_id alone, as the app does. */
    boolean accepts(Map<String, Object> row) {
        String group = text(row.get("category_id"));
        if (asked != null) {
            if (asked.equals(group) || listed(row.get("category_ids"))) ofAsked++;
            else ofOthers++;
        }
        if (!group.isEmpty() && !wanted.contains(group)) return false;
        // A title of two groups comes with both of them.
        String id = text(row.containsKey("series_id") ? row.get("series_id") : row.get("stream_id"));
        return id.isEmpty() || seen.add(id);
    }

    private boolean listed(Object groups) {
        if (!(groups instanceof List)) return false;
        for (Object group : (List<?>) groups) if (asked.equals(text(group))) return true;
        return false;
    }

    private static String text(Object value) {
        return value == null ? "" : String.valueOf(value).trim();
    }
}
