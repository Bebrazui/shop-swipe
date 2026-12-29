package local.shopswipe;

import android.app.Activity;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.Window;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends Activity {
    private static final String MAGNIT_URL = "https://magnit.ru/webgate/v2/goods/search";
    private static final String STORE_CODE = "992301";
    private static final long CACHE_TTL_MS = 7L * 24L * 60L * 60L * 1000L;
    private static final int SEARCH_LIMIT = 8;

    private static final String OTA_BASE_URL = "https://raw.githubusercontent.com/Bebrazui/shop-swipe/main/public/";
    private static final int BUNDLED_WEB_VERSION = 2;

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final ExecutorService otaExecutor = Executors.newSingleThreadExecutor();
    private final Map<String, CacheEntry> cache = new ConcurrentHashMap<>();
    private final String deviceId = UUID.randomUUID().toString();
    private WebView webView;

    private static class CacheEntry {
        final String json;
        final long createdAt;

        CacheEntry(String json, long createdAt) {
            this.json = json;
            this.createdAt = createdAt;
        }
    }

    private void applySystemBars(final boolean dark) {
        Window window = getWindow();
        if (window == null) return;
        int statusColor = Color.parseColor(dark ? "#111111" : "#f5f5f4");
        int navColor = Color.parseColor(dark ? "#161616" : "#ffffff");
        window.setStatusBarColor(statusColor);
        window.setNavigationBarColor(navColor);
        if (webView != null) {
            webView.setBackgroundColor(statusColor);
        }
        View decor = window.getDecorView();
        int flags = decor.getSystemUiVisibility();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            if (dark) {
                flags &= ~View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            } else {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            if (dark) {
                flags &= ~View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            } else {
                flags |= View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR;
            }
        }
        decor.setSystemUiVisibility(flags);
    }

    private File getOtaDir() {
        return new File(getFilesDir(), "web");
    }

    private String getStartUrl() {
        File otaIndex = new File(getOtaDir(), "index.html");
        if (otaIndex.exists() && otaIndex.length() > 100) {
            return otaIndex.toURI().toString();
        }
        return "file:///android_asset/index.html";
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        webView = new WebView(this);
        webView.setWebViewClient(new WebViewClient());
        applySystemBars(false);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(true);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setLoadsImagesAutomatically(true);

        webView.addJavascriptInterface(new MagnitBridge(), "MagnitBridge");
        setContentView(webView);
        webView.loadUrl(getStartUrl());

        checkGitHubOta();
    }

    private String httpGetString(String urlStr) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setRequestMethod("GET");
        conn.setConnectTimeout(8000);
        conn.setReadTimeout(10000);
        conn.setUseCaches(false);
        conn.setRequestProperty("Cache-Control", "no-cache");
        int status = conn.getResponseCode();
        if (status < 200 || status >= 300) {
            conn.disconnect();
            throw new IllegalStateException("HTTP " + status);
        }
        try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = br.readLine()) != null) {
                sb.append(line).append('\n');
            }
            return sb.toString();
        } finally {
            conn.disconnect();
        }
    }

    private byte[] httpGetBytes(String urlStr) throws Exception {
        HttpURLConnection conn = (HttpURLConnection) new URL(urlStr).openConnection();
        conn.setRequestMethod("GET");
        conn.setConnectTimeout(8000);
        conn.setReadTimeout(12000);
        conn.setUseCaches(false);
        int status = conn.getResponseCode();
        if (status < 200 || status >= 300) {
            conn.disconnect();
            throw new IllegalStateException("HTTP " + status);
        }
        try (InputStream is = conn.getInputStream();
             java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream()) {
            byte[] buf = new byte[4096];
            int n;
            while ((n = is.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            return out.toByteArray();
        } finally {
            conn.disconnect();
        }
    }

    private int readLocalOtaVersion() {
        File verFile = new File(getOtaDir(), "version.json");
        if (!verFile.exists()) return BUNDLED_WEB_VERSION;
        try (FileInputStream fis = new FileInputStream(verFile)) {
            byte[] data = new byte[(int) verFile.length()];
            int read = fis.read(data);
            if (read <= 0) return BUNDLED_WEB_VERSION;
            JSONObject obj = new JSONObject(new String(data, 0, read, StandardCharsets.UTF_8));
            return Math.max(BUNDLED_WEB_VERSION, obj.optInt("version", BUNDLED_WEB_VERSION));
        } catch (Exception e) {
            return BUNDLED_WEB_VERSION;
        }
    }

    private void deleteRecursive(File f) {
        if (f == null || !f.exists()) return;
        if (f.isDirectory()) {
            File[] children = f.listFiles();
            if (children != null) {
                for (File c : children) deleteRecursive(c);
            }
        }
        //noinspection ResultOfMethodCallIgnored
        f.delete();
    }

    private void checkGitHubOta() {
        otaExecutor.execute(() -> {
            try {
                long ts = System.currentTimeMillis();
                String manifestStr = httpGetString(OTA_BASE_URL + "version.json?t=" + ts);
                JSONObject manifest = new JSONObject(manifestStr);
                int remoteVersion = manifest.optInt("version", 0);
                int localVersion = readLocalOtaVersion();
                if (remoteVersion <= localVersion) {
                    return;
                }

                JSONArray files = manifest.optJSONArray("files");
                if (files == null || files.length() == 0) return;

                File tmpDir = new File(getFilesDir(), "web_tmp");
                deleteRecursive(tmpDir);
                if (!tmpDir.mkdirs()) return;

                for (int i = 0; i < files.length(); i++) {
                    String name = files.optString(i, "").trim();
                    if (name.isEmpty() || name.contains("..")) continue;
                    byte[] content = httpGetBytes(OTA_BASE_URL + name + "?t=" + ts);
                    if (content.length == 0) {
                        deleteRecursive(tmpDir);
                        return;
                    }
                    File target = new File(tmpDir, name);
                    File parent = target.getParentFile();
                    if (parent != null && !parent.exists()) {
                        //noinspection ResultOfMethodCallIgnored
                        parent.mkdirs();
                    }
                    try (FileOutputStream fos = new FileOutputStream(target)) {
                        fos.write(content);
                    }
                }

                // Save version.json last so partial updates never bump version
                try (FileOutputStream fos = new FileOutputStream(new File(tmpDir, "version.json"))) {
                    fos.write(manifestStr.getBytes(StandardCharsets.UTF_8));
                }

                File liveDir = getOtaDir();
                File oldDir = new File(getFilesDir(), "web_old");
                deleteRecursive(oldDir);
                if (liveDir.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    liveDir.renameTo(oldDir);
                }
                if (tmpDir.renameTo(liveDir)) {
                    deleteRecursive(oldDir);
                    final String reloadUrl = new File(liveDir, "index.html").toURI().toString();
                    runOnUiThread(() -> {
                        if (webView != null) {
                            Toast.makeText(MainActivity.this, "Обновление v" + remoteVersion, Toast.LENGTH_SHORT).show();
                            webView.loadUrl(reloadUrl);
                        }
                    });
                } else {
                    if (oldDir.exists()) {
                        //noinspection ResultOfMethodCallIgnored
                        oldDir.renameTo(liveDir);
                    }
                    deleteRecursive(tmpDir);
                }
            } catch (Exception ignored) {
                // Offline or GitHub unreachable — stay on cached/bundled build silently
            }
        });
    }

    @Override
    public void onBackPressed() {
        if (webView != null && webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }

    @Override
    protected void onDestroy() {
        executor.shutdownNow();
        otaExecutor.shutdownNow();
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }

    private void deliverResult(final String reqId, final String jsonPayload) {
        runOnUiThread(() -> {
            if (webView == null) return;
            String js = "window.__onMagnitResult("
                    + JSONObject.quote(reqId) + ","
                    + JSONObject.quote(jsonPayload) + ");";
            webView.evaluateJavascript(js, null);
        });
    }

    private String queryMagnit(String rawQuery) throws Exception {
        String q = rawQuery == null ? "" : rawQuery.trim().toLowerCase(Locale.ROOT).replaceAll("\\s+", " ");
        if (q.length() < 2) {
            return new JSONObject().put("error", "Запрос слишком короткий").toString();
        }

        CacheEntry entry = cache.get(q);
        long now = System.currentTimeMillis();
        if (entry != null && (now - entry.createdAt) < CACHE_TTL_MS) {
            return entry.json;
        }

        JSONObject body = new JSONObject();
        body.put("includeAdultGoods", true);
        body.put("pagination", new JSONObject().put("offset", 0).put("limit", SEARCH_LIMIT));
        body.put("sort", new JSONObject().put("order", "desc").put("type", "popularity"));
        body.put("term", q);
        body.put("storeCode", STORE_CODE);
        body.put("storeType", "dostavka");
        body.put("catalogType", "3");

        byte[] payloadBytes = body.toString().getBytes(StandardCharsets.UTF_8);

        HttpURLConnection conn = (HttpURLConnection) new URL(MAGNIT_URL).openConnection();
        conn.setRequestMethod("POST");
        conn.setConnectTimeout(12000);
        conn.setReadTimeout(12000);
        conn.setDoOutput(true);
        conn.setRequestProperty("accept", "application/json");
        conn.setRequestProperty("accept-language", "ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7");
        conn.setRequestProperty("content-type", "application/json");
        conn.setRequestProperty("origin", "https://magnit.ru");
        conn.setRequestProperty("referer", "https://magnit.ru/");
        conn.setRequestProperty("user-agent", "Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36");
        conn.setRequestProperty("x-app-version", "2026.12.28-21.57");
        conn.setRequestProperty("x-client-name", "magnit");
        conn.setRequestProperty("x-device-id", deviceId);
        conn.setRequestProperty("x-device-platform", "Web");
        conn.setRequestProperty("x-device-tag", "disabled");
        conn.setRequestProperty("x-magnit-bff", "1");
        conn.setRequestProperty("x-platform-version", "Windows Chrome 159");
        conn.setFixedLengthStreamingMode(payloadBytes.length);

        try (OutputStream os = conn.getOutputStream()) {
            os.write(payloadBytes);
        }

        int status = conn.getResponseCode();
        InputStream stream = status >= 200 && status < 300 ? conn.getInputStream() : conn.getErrorStream();
        StringBuilder sb = new StringBuilder();
        if (stream != null) {
            try (BufferedReader br = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                String line;
                while ((line = br.readLine()) != null) {
                    sb.append(line);
                }
            }
        }
        conn.disconnect();

        if (status < 200 || status >= 300) {
            return new JSONObject().put("error", "Магнит ответил HTTP " + status).toString();
        }

        JSONObject root = new JSONObject(sb.toString());
        JSONArray rawItems = root.optJSONArray("items");
        JSONArray outItems = new JSONArray();
        if (rawItems != null) {
            for (int i = 0; i < rawItems.length(); i++) {
                JSONObject item = rawItems.optJSONObject(i);
                if (item == null) continue;

                JSONObject out = new JSONObject();
                String id = item.optString("id", "");
                if (id.isEmpty()) id = item.optString("productId", "");
                out.put("id", id);
                out.put("name", item.optString("name", ""));

                if (!item.isNull("price")) {
                    out.put("priceRub", Math.round(item.optDouble("price")) / 100.0);
                } else {
                    out.put("priceRub", JSONObject.NULL);
                }

                JSONObject promo = item.optJSONObject("promotion");
                if (promo != null && !promo.isNull("oldPrice")) {
                    out.put("oldPriceRub", Math.round(promo.optDouble("oldPrice")) / 100.0);
                } else {
                    out.put("oldPriceRub", JSONObject.NULL);
                }
                if (promo != null && !promo.isNull("discountPercent")) {
                    out.put("discountPercent", promo.optInt("discountPercent"));
                } else {
                    out.put("discountPercent", JSONObject.NULL);
                }

                String imageUrl = null;
                JSONArray gallery = item.optJSONArray("gallery");
                if (gallery != null) {
                    for (int g = 0; g < gallery.length(); g++) {
                        JSONObject media = gallery.optJSONObject(g);
                        if (media != null && "IMAGE".equals(media.optString("type"))) {
                            String u = media.optString("url", "");
                            if (!u.isEmpty()) {
                                imageUrl = u;
                                break;
                            }
                        }
                    }
                }
                out.put("imageUrl", imageUrl != null ? imageUrl : JSONObject.NULL);
                JSONObject wObj = item.optJSONObject("weighted");
                boolean isWeighted = wObj != null ? wObj.optBoolean("isWeighted", false) : item.optBoolean("weighted", false);
                out.put("weighted", isWeighted);
                outItems.put(out);
            }
        }

        String resultJson = new JSONObject()
                .put("query", q)
                .put("items", outItems)
                .toString();
        cache.put(q, new CacheEntry(resultJson, now));
        return resultJson;
    }

    public class MagnitBridge {
        @JavascriptInterface
        public void setSystemBars(final String theme) {
            final boolean dark = "dark".equals(theme);
            runOnUiThread(() -> applySystemBars(dark));
        }

        @JavascriptInterface
        public void searchAsync(final String reqId, final String query) {
            executor.execute(() -> {
                try {
                    String json = queryMagnit(query);
                    deliverResult(reqId, json);
                } catch (Exception e) {
                    try {
                        String err = new JSONObject()
                                .put("error", "Ошибка сети: " + e.getClass().getSimpleName())
                                .toString();
                        deliverResult(reqId, err);
                    } catch (Exception ignored) {
                    }
                }
            });
        }
    }
}
