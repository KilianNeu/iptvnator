package org.tvshell.iptvnator.backend;

import java.util.Arrays;
import java.util.HashSet;
import java.util.Map;
import java.util.Set;

/** The groups a catalogue is reduced to while it downloads. */
final class CatalogGroups {

    private final Set<String> wanted;
    /** Channels are passed on as they are: the app reads more of them than of a film. */
    final boolean wholeRows;

    CatalogGroups(String[] ids, boolean wholeRows) {
        wanted = new HashSet<String>(Arrays.asList(ids));
        this.wholeRows = wholeRows;
    }

    /** Goes by category_id alone, as the app does; a row without a group stays. */
    boolean accepts(Map<String, Object> row) {
        Object value = row.get("category_id");
        String group = value == null ? "" : String.valueOf(value).trim();
        return group.isEmpty() || wanted.contains(group);
    }
}
