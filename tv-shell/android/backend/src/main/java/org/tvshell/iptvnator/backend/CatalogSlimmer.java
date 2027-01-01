package org.tvshell.iptvnator.backend;

import java.io.IOException;
import java.io.Reader;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Map;
import java.util.Set;

/**
 * Copies a movie or series catalogue row by row, keeping only the fields the web app reads from a
 * catalogue row (plot, cast, trailers and the like come from the detail request). Only one row and
 * the slim result are ever in memory, so the provider's list may be far larger than the heap allows
 * for a whole body.
 */
final class CatalogSlimmer {

    private static final int MAX_ROW_CHARS = 1024 * 1024;
    private static final Set<String> KEPT = new HashSet<String>(Arrays.asList(
        "name", "title", "o_name", "original_title", "stream_display_name",
        "stream_id", "series_id", "id", "category_id", "stream_type",
        "stream_icon", "cover", "cover_big", "movie_image", "poster",
        "added", "last_modified", "rating", "rating_imdb",
        "tmdb", "tmdb_id", "release_year", "year", "releaseDate", "release_date",
        "genre", "container_extension", "direct_source", "is_adult"));

    private final Reader in;
    private final char[] buffer = new char[16 * 1024];
    private int pos;
    private int count;
    private final CatalogGroups groups;

    private CatalogSlimmer(Reader in, CatalogGroups groups) {
        this.in = in;
        this.groups = groups;
    }

    /**
     * Appends the slim array to {@code out} and returns null. An answer that is not an array (an
     * error object, an empty body) is returned as text instead, and {@code out} is untouched.
     */
    static String slim(Reader in, Utf8Sink out, long limit) throws IOException {
        return slim(in, out, limit, null);
    }

    /** With {@code groups} only their rows, and without the array's brackets: answers follow each other. */
    static String slim(Reader in, Utf8Sink out, long limit, CatalogGroups groups) throws IOException {
        return new CatalogSlimmer(in, groups).run(out, limit);
    }

    private String run(Utf8Sink out, long limit) throws IOException {
        int c = next();
        if (c == '\uFEFF') c = next();
        while (isSpace(c)) c = next();
        if (c != '[') return rest(c, limit);
        StringBuilder row = new StringBuilder(2048);
        if (groups == null) out.append('[');
        boolean first = groups == null || groups.first;
        while (true) {
            c = next();
            if (c == ',' || isSpace(c)) continue;
            if (c == ']') break;
            if (c == -1) throw new IOException("Incomplete provider response");
            if (c != '{') throw new IOException("Unexpected provider catalog");
            readRow(row);
            Map<String, Object> slim = slimRow(row.toString());
            if (slim == null) continue;
            if (!first) out.append(',');
            first = false;
            if (groups != null) groups.first = false;
            if (groups != null && groups.wholeRows) out.append(row);
            else Json.write(slim, out);
            if (out.length() > limit) throw new HttpFetcher.TooLargeException();
        }
        if (groups == null) out.append(']');
        // To the end of the stream, so a truncated gzip body is still noticed.
        while (next() != -1) pos = count;
        return null;
    }

    /** One balanced object; the opening brace is already consumed. */
    private void readRow(StringBuilder row) throws IOException {
        row.setLength(0);
        row.append('{');
        int depth = 1;
        boolean inString = false;
        boolean escaped = false;
        while (depth > 0) {
            int c = next();
            if (c == -1) throw new IOException("Incomplete provider response");
            if (row.length() >= MAX_ROW_CHARS) throw new HttpFetcher.TooLargeException();
            row.append((char) c);
            if (escaped) escaped = false;
            else if (inString) {
                if (c == '\\') escaped = true;
                else if (c == '"') inString = false;
            } else if (c == '"') inString = true;
            else if (c == '{' || c == '[') depth++;
            else if (c == '}' || c == ']') depth--;
        }
    }

    /** Null for a row that is not valid JSON: one broken title does not cost the whole catalogue. */
    @SuppressWarnings("unchecked")
    private Map<String, Object> slimRow(String text) {
        Map<String, Object> row;
        try {
            row = (Map<String, Object>) Json.parse(text);
        } catch (RuntimeException e) {
            return null;
        }
        if (groups != null) {
            if (!groups.accepts(row)) return null;
            if (groups.wholeRows) return row;
        }
        Iterator<Map.Entry<String, Object>> entries = row.entrySet().iterator();
        while (entries.hasNext()) {
            Map.Entry<String, Object> entry = entries.next();
            Object value = entry.getValue();
            if (value == null || "".equals(value) || !KEPT.contains(entry.getKey())) entries.remove();
        }
        return row;
    }

    private String rest(int c, long limit) throws IOException {
        StringBuilder text = new StringBuilder();
        for (; c != -1; c = next()) {
            if (text.length() >= limit) throw new HttpFetcher.TooLargeException();
            text.append((char) c);
        }
        return text.toString();
    }

    private int next() throws IOException {
        if (pos == count) {
            count = in.read(buffer, 0, buffer.length);
            pos = 0;
            if (count <= 0) {
                count = 0;
                return -1;
            }
        }
        return buffer[pos++];
    }

    private static boolean isSpace(int c) {
        return c == ' ' || c == '\n' || c == '\r' || c == '\t';
    }
}
