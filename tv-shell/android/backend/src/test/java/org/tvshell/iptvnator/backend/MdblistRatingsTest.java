package org.tvshell.iptvnator.backend;

import static org.tvshell.iptvnator.backend.TestMain.assertEquals;
import static org.tvshell.iptvnator.backend.TestMain.assertTrue;

import java.util.Map;

public class MdblistRatingsTest {

    private String asked;

    private String answer(final int httpStatus, final String reply, String request) {
        asked = null;
        HttpFetcher fetcher = new HttpFetcher() {
            @Override
            public Result get(String url, Map<String, String> headers, int timeoutMs) throws ProviderException {
                asked = url;
                if (httpStatus != 200) throw new ProviderException(httpStatus, "x");
                return new Result(200, reply, "application/json");
            }

            @Override
            String postJson(String url, String json, int timeoutMs) throws ProviderException {
                return get(url + " " + json, null, timeoutMs).body;
            }
        };
        WebBackend.Response r = new WebBackend(fetcher, "/api").handle("POST", "/mdblist", WebBackendTest.query(), request);
        return Json.write(WebBackendTest.body(r));
    }

    private static final String MOVIE = "{\"apiKey\":\"k1\",\"mediaType\":\"movie\",\"tmdbId\":550}";

    public void testRatings() {
        assertEquals("ratings", "{\"status\":\"ok\",\"ratings\":[{\"source\":\"imdb\",\"value\":8.8}]}",
            answer(200, "{\"title\":\"x\",\"ratings\":[{\"source\":\"imdb\",\"value\":8.8}]}", MOVIE));
        assertEquals("url", "https://api.mdblist.com/tmdb/movie/550/?apikey=k1", asked);
        assertEquals("unknown title", "{\"status\":\"ok\",\"ratings\":[]}", answer(404, "", MOVIE));
    }

    public void testFailures() {
        assertEquals("401", "{\"status\":\"key\"}", answer(401, "", MOVIE));
        assertEquals("429", "{\"status\":\"limit\"}", answer(429, "", MOVIE));
        assertEquals("500", "{\"status\":\"error\"}", answer(500, "", MOVIE));
        assertEquals("html", "{\"status\":\"error\"}", answer(200, "<html>", MOVIE));
        assertEquals("error text", "{\"status\":\"key\"}", answer(200, "{\"error\":\"Invalid API key!\"}", MOVIE));
        assertEquals("limit text", "{\"status\":\"limit\"}", answer(200, "{\"error\":\"API Limit Reached!\"}", MOVIE));
    }

    private static final String BATCH = "{\"apiKey\":\"k1\",\"mediaType\":\"show\",\"tmdbIds\":[1,2,3]}";

    public void testScoresOfManyTitles() {
        assertEquals("average first, then score", "{\"status\":\"ok\",\"scores\":{\"1\":78,\"2\":60}}",
            answer(200, "[{\"ids\":{\"tmdb\":1},\"score\":80,\"score_average\":78},{\"ids\":{\"tmdb\":2},\"score\":60},"
                + "{\"ids\":{\"tmdb\":3},\"score\":null},{\"ids\":{}},null]", BATCH));
        assertEquals("one request", "https://api.mdblist.com/tmdb/show/?apikey=k1 {\"ids\":[1,2,3]}", asked);
        assertEquals("limit", "{\"status\":\"limit\"}", answer(429, "", BATCH));
        assertEquals("limit text", "{\"status\":\"limit\"}", answer(200, "{\"error\":\"API Limit Reached!\"}", BATCH));
        assertEquals("bad id", "{\"status\":\"error\"}", answer(200, "[]", BATCH.replace("[1,2,3]", "[1,\"x\"]")));
        assertEquals("not sent", null, asked);
    }

    /** Nothing from the page reaches the address unchecked. */
    public void testBadInputIsNotSent() {
        for (String bad : new String[] {
            null, "", "[]", "{}",
            "{\"apiKey\":\"a&b=c\",\"mediaType\":\"movie\",\"tmdbId\":1}",
            "{\"apiKey\":\"k\",\"mediaType\":\"../user\",\"tmdbId\":1}",
            "{\"apiKey\":\"k\",\"mediaType\":\"movie\",\"tmdbId\":\"1/../2\"}"}) {
            assertTrue("rejected " + bad, !answer(200, "{\"ratings\":[]}", bad).contains("ok"));
            assertEquals("not sent " + bad, null, asked);
        }
    }
}
