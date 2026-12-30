package org.tvshell.iptvnator.backend;

import java.util.ArrayList;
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
    static final int MAX_BATCH = 100;

    private MdblistRatings() {
    }

    /** {@code {status, ratings?}}; status is ok, key, limit or error. */
    static Map<String, Object> answer(HttpFetcher fetcher, String body) {
        Map<String, Object> request = object(body);
        String key = request == null ? null : text(request.get("apiKey"));
        String type = request == null ? null : text(request.get("mediaType"));
        String id = request == null ? null : text(request.get("tmdbId"));
        Object ids = request == null ? null : request.get("tmdbIds");
        if (key == null || !key.matches("[A-Za-z0-9_-]{1,128}")) return status("key");
        if (!("movie".equals(type) || "show".equals(type))) return status("error");
        if (ids instanceof List) return scores(fetcher, key, type, (List<?>) ids);
        if (!isId(id)) return status("error");
        String url = HOST + "/tmdb/" + type + "/" + id + "/?apikey=" + key;
        Map<String, Object> media;
        try {
            media = object(fetcher.get(url, Collections.<String, String>emptyMap(), TIMEOUT_MS).body);
        } catch (ProviderException e) {
            // An unknown title is an answer: nothing to show, and no reason to ask again.
            return e.status == 404 ? ratings(Collections.emptyList()) : failure(e);
        }
        if (media == null) return status("error");
        Object ratings = media.get("ratings");
        if (ratings instanceof List) return ratings((List<?>) ratings);
        return refusal(media);
    }

    /** The average score (0-100) of up to {@link #MAX_BATCH} titles with one request. */
    private static Map<String, Object> scores(HttpFetcher fetcher, String key, String type, List<?> ids) {
        List<Object> asked = new ArrayList<Object>();
        for (Object id : ids) {
            if (!isId(text(id)) || asked.size() == MAX_BATCH) return status("error");
            asked.add(Long.valueOf(text(id)));
        }
        if (asked.isEmpty()) return status("error");
        Map<String, Object> body = Json.object();
        body.put("ids", asked);
        Object answer;
        try {
            answer = Json.parse(fetcher.postJson(HOST + "/tmdb/" + type + "/?apikey=" + key, Json.write(body), TIMEOUT_MS));
        } catch (ProviderException e) {
            return failure(e);
        } catch (RuntimeException e) {
            return status("error");
        }
        if (!(answer instanceof List)) return answer instanceof Map ? refusal((Map<?, ?>) answer) : status("error");
        Map<String, Object> scores = Json.object();
        for (Object row : (List<?>) answer) {
            if (!(row instanceof Map)) continue;
            Map<?, ?> media = (Map<?, ?>) row;
            Object found = media.get("ids") instanceof Map ? ((Map<?, ?>) media.get("ids")).get("tmdb") : null;
            Object score = media.get("score_average") instanceof Number ? media.get("score_average") : media.get("score");
            if (isId(text(found)) && score instanceof Number) scores.put(text(found), score);
        }
        Map<String, Object> out = status("ok");
        out.put("scores", scores);
        return out;
    }

    private static boolean isId(String id) {
        return id != null && id.matches("[1-9][0-9]{0,11}");
    }

    private static Map<String, Object> failure(ProviderException e) {
        if (e.status == 401 || e.status == 403) return status("key");
        return status(e.status == 429 ? "limit" : "error");
    }

    private static Map<String, Object> refusal(Map<?, ?> media) {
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
