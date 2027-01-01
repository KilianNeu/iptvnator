package org.tvshell.iptvnator.backend;

import static org.tvshell.iptvnator.backend.TestMain.assertEquals;
import static org.tvshell.iptvnator.backend.TestMain.assertTrue;

import com.sun.net.httpserver.HttpServer;
import java.io.IOException;
import java.io.OutputStream;
import java.io.StringReader;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.util.zip.GZIPOutputStream;

public class CatalogSlimmerTest {

    private static String slim(String text) throws IOException {
        Utf8Sink out = new Utf8Sink();
        String rest = CatalogSlimmer.slim(new StringReader(text), out, 1 << 20);
        return rest == null ? new String(out.toByteArray(), "UTF-8") : "text:" + rest;
    }

    public void testKeepsOnlyCatalogFields() throws Exception {
        assertEquals("slim row",
            "[{\"name\":\"A \\\"}]\\\" ü\",\"stream_id\":1,\"rating\":7.50,\"category_id\":\"3\"},{\"stream_id\":2}]",
            slim("\uFEFF [ {\"num\":1,\"name\":\"A \\\"}]\\\" \\u00fc\",\"stream_id\":1,\"rating\":7.50,\"plot\":\"x\","
                + "\"category_id\":\"3\",\"category_ids\":[3,{\"a\":1}],\"added\":null,\"stream_icon\":\"\"} ,\n{\"stream_id\":2}]"));
        assertEquals("empty", "[]", slim("[]"));
    }

    public void testBrokenRowIsSkippedAndOtherAnswersStayText() throws Exception {
        assertEquals("bad escape", "[{\"stream_id\":2}]", slim("[{\"name\":\"a\\q\",\"stream_id\":1},{\"stream_id\":2}]"));
        assertEquals("object", "text:{\"user_info\":{\"auth\":0}}", slim("{\"user_info\":{\"auth\":0}}"));
        assertEquals("empty body", "text:", slim(""));
    }

    public void testTruncatedAndOversizedCatalogsFail() throws Exception {
        for (String cut : new String[] {"[{\"stream_id\":1}", "[{\"stream_id\":1", "["}) {
            try {
                slim(cut);
                throw new TestMain.AssertionFailed("truncated catalog accepted: " + cut);
            } catch (IOException expected) {
                // never shown as a complete list
            }
        }
        try {
            CatalogSlimmer.slim(new StringReader("[{\"stream_id\":1},{\"stream_id\":2}]"), new Utf8Sink(), 20);
            throw new TestMain.AssertionFailed("slim result over the cap accepted");
        } catch (HttpFetcher.TooLargeException expected) {
            // the held result stays bounded
        }
    }

    /** Only the wanted groups are requested; a provider that cannot do that still gives the same list. */
    public void testWantedGroupsOnly() throws Exception {
        final String[] rows = {
            "{\"num\":1,\"stream_id\":1,\"category_id\":\"1\",\"category_ids\":[1,2]}",
            "{\"num\":2,\"stream_id\":2,\"category_id\":\"2\"}",
            "{\"num\":3,\"stream_id\":3,\"category_id\":\"3\"}",
            "{\"num\":4,\"stream_id\":4,\"category_id\":\"3\"}"};
        final java.util.List<String> asked = new java.util.concurrent.CopyOnWriteArrayList<String>();
        HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/", exchange -> {
            String query = exchange.getRequestURI().getQuery();
            String path = exchange.getRequestURI().getPath();
            java.util.regex.Matcher group = java.util.regex.Pattern.compile("category_id=(\\d+)").matcher(query);
            String id = group.find() ? group.group(1) : "all";
            asked.add(id + (query.contains("onlyCategories") ? "!" : ""));
            StringBuilder out = new StringBuilder();
            for (String row : rows) {
                boolean member = row.contains("category_id\":\"" + id) || ("2".equals(id) && row.contains("[1,2]"));
                if ("all".equals(id) || path.startsWith("/deaf") || member) out.append(out.length() == 0 ? "" : ",").append(row);
            }
            boolean refuse = path.startsWith("/refuses") && !"all".equals(id);
            byte[] body = ("9".equals(id) && !path.startsWith("/deaf") ? "" : "[" + out + "]").getBytes("UTF-8");
            exchange.sendResponseHeaders(refuse ? 503 : 200, body.length == 0 ? -1 : body.length);
            if (body.length > 0) exchange.getResponseBody().write(body);
            exchange.close();
        });
        server.start();
        try {
            String base = "http://127.0.0.1:" + server.getAddress().getPort();
            String[][] cases = {{"/good", "1,2,9"}, {"/deaf", "1"}, {"/refuses", "1,all"}};
            for (String[] test : cases) {
                for (String action : new String[] {"get_vod_streams", "get_live_streams"}) {
                    asked.clear();
                    WebBackend backend = new WebBackend(new HttpFetcher(), "/api");
                    String target = WebBackendTest.register(backend, base + test[0]);
                    WebBackend.Response r = backend.handle("GET", "/xtream", WebBackendTest.query("targetId", target,
                        "action", action, "onlyCategories", "1,2,9"), null);
                    String list = "get_live_streams".equals(action) ? rows[0] + "," + rows[1]
                        : "{\"stream_id\":1,\"category_id\":\"1\"},{\"stream_id\":2,\"category_id\":\"2\"}";
                    assertEquals(test[0] + action, "{\"action\":\"" + action + "\",\"payload\":[" + list + "]}", r.bodyText());
                    assertEquals(test[0] + " requests", test[1], String.join(",", asked));
                }
            }
        } finally {
            server.stop(0);
        }
    }

    /** End to end over HTTP: a list larger than the whole-body cap arrives, plain and gzipped. */
    public void testCatalogLargerThanTheBodyCap() throws Exception {
        final StringBuilder plot = new StringBuilder();
        while (plot.length() < 8000) plot.append("lorem ipsum ");
        final byte[] row = ("{\"stream_id\":1,\"name\":\"Film\",\"plot\":\"" + plot + "\"}").getBytes("UTF-8");
        final long rows = HttpFetcher.MAX_BODY_BYTES / row.length + 10;
        HttpServer server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/", exchange -> {
            boolean gzip = exchange.getRequestURI().getPath().startsWith("/gz");
            if (gzip) exchange.getResponseHeaders().set("Content-Encoding", "gzip");
            exchange.sendResponseHeaders(200, 0);
            try (OutputStream raw = exchange.getResponseBody(); OutputStream out = gzip ? new GZIPOutputStream(raw) : raw) {
                out.write('[');
                for (long i = 0; i < rows; i++) {
                    if (i > 0) out.write(',');
                    out.write(row);
                }
                out.write(']');
            }
        });
        server.start();
        try {
            String base = "http://127.0.0.1:" + server.getAddress().getPort();
            for (String path : new String[] {"/plain", "/gz"}) {
                WebBackend backend = new WebBackend(new HttpFetcher(), "/api");
                String target = WebBackendTest.register(backend, base + path);
                WebBackend.Response r = backend.handle("GET", "/xtream",
                    WebBackendTest.query("targetId", target, "action", "get_vod_streams"), null);
                assertTrue(path + " slim body", r.bodyLength() < 200 + rows * 40);
                Object payload = WebBackendTest.body(r).get("payload");
                assertEquals(path + " rows", Long.valueOf(rows), Long.valueOf(((java.util.List<?>) payload).size()));
            }
        } finally {
            server.stop(0);
        }
    }
}
