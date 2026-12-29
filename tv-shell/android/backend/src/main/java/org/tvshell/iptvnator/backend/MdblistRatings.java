package org.tvshell.iptvnator.backend;

import java.util.Collections;
import java.util.List;
import java.util.Map;

/**
 * Ratings of one title from MDBList with the user's own key. The page cannot ask the service itself
 * (CORS). The key arrives in the request body and is in no answer, message or log line.
 */
final class MdblistRatings {

    static final String HOST = "https://api.mdblist.com";
    private static final int TIMEOUT_MS = 15_000;

    private MdblistRatings() {
    }

    /** {@code {status, ratings?}}; status is ok, key, limit or error. */
    static Map<String, Object> answer(HttpFetcher fetcher, String body) {
        Map<String, Object> request = object(body);
        String key = request == null ? null : text(request.get("apiKey"));
        String type = request == null ? null : text(request.get("mediaType"));
        String id = request == null ? null : text(request.get("tmdbId"));
        if (key == null || !key.matches("[A-Za-z0-9_-]{1,128}")) return status("key");
        if (id == null || !id.matches("[1-9][0-9]{0,11}") || !("movie".equals(type) || "show".equals(type))) {
            return status("error");
        }
        String url = HOST + "/tmdb/" + type + "/" + id + "/?apikey=" + key;
        Map<String, Object> media;
        try {
            media = object(fetcher.get(url, Collections.<String, String>emptyMap(), TIMEOUT_MS).body);
        } catch (ProviderException e) {
            if (e.status == 401 || e.status == 403) return status("key");
            if (e.status == 429) return status("limit");
            // An unknown title is an answer: nothing to show, and no reason to ask again.
            return e.status == 404 ? ratings(Collections.emptyList()) : status("error");
        }
        if (media == null) return status("error");
        Object ratings = media.get("ratings");
        if (ratings instanceof List) return ratings((List<?>) ratings);
        String error = String.valueOf(media.get("error")).toLowerCase(java.util.Locale.ROOT);
        if (error.contains("limit")) return status("limit");
        return status(error.contains("key") ? "key" : "error");
    }

    private static Map<String, Object> ratings(List<?> ratings) {
        Map<String, Object> out = status("ok");
        out.put("ratings", ratings);
        return out;
    }

    private static Map<String, Object> status(String status) {
        Map<String, Object> out = Json.object();
        out.put("status", status);
        return out;
    }

    private static String text(Object value) {
        return value == null ? null : String.valueOf(value);
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> object(String text) {
        try {
            Object parsed = Json.parse(text == null ? "" : text);
            return parsed instanceof Map ? (Map<String, Object>) parsed : null;
        } catch (RuntimeException e) {
            return null;
        }
    }
}
