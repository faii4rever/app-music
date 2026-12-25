package com.faii.fmusic;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;

public class MainActivity extends Activity {
    static MainActivity instance;
    private WebView web;
    private String pendingQuery;
    private boolean loaded;

    /** WebView yang tidak ikut "tidur" saat app diminimalkan, supaya lagu tetap jalan. */
    static class BgWebView extends WebView {
        BgWebView(Context c) { super(c); }
        @Override protected void onWindowVisibilityChanged(int v) { super.onWindowVisibilityChanged(View.VISIBLE); }
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        instance = this;
        getWindow().setStatusBarColor(0xFF04070F);
        getWindow().setNavigationBarColor(0xFF1A1A1A);
        web = new BgWebView(this);
        web.setBackgroundColor(0xFF1A1A1A);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        web.addJavascriptInterface(new Bridge(), "FMNative");
        final String home = getString(R.string.app_url);
        pendingQuery = queryOf(getIntent());
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView v, String url) { loaded = true; openPending(); }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (Uri.parse(home).getHost().equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }
        });
        setContentView(web);
        web.loadUrl(home);
        if (Build.VERSION.SDK_INT >= 33) requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 1);
    }

    /** Ambil bagian "t=123" dari link share yang membuka aplikasi. */
    private String queryOf(Intent i) {
        Uri u = i == null ? null : i.getData();
        return u == null ? null : u.getEncodedQuery();
    }

    /** Halaman dimuat tanpa query, lalu link-nya diteruskan ke pemutar. */
    private void openPending() {
        if (pendingQuery == null || !loaded) return;
        String q = org.json.JSONObject.quote("/?" + pendingQuery);
        pendingQuery = null;
        web.evaluateJavascript("history.replaceState(null,''," + q + ");openLink()", null);
    }

    @Override protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        String q = queryOf(i);
        if (q != null) { pendingQuery = q; openPending(); }
    }

    /** Perintah dari notifikasi diteruskan ke pemutar di halaman web. */
    void command(final String name, final long value) {
        web.post(() -> web.evaluateJavascript("window.fmCmd&&fmCmd('" + name + "'," + value + ")", null));
    }

    class Bridge {
        @JavascriptInterface
        public void bar(boolean atas) {
            runOnUiThread(() -> getWindow().setStatusBarColor(atas ? 0xFF04070F : 0xFF1A1A1A));
        }

        @JavascriptInterface
        public void share(String text) {
            Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text);
            runOnUiThread(() -> startActivity(Intent.createChooser(i, "Bagikan lagu")));
        }

        @JavascriptInterface
        public void update(String title, String artist, String art, boolean playing, double position, double duration) {
            Intent i = new Intent(MainActivity.this, MusicService.class)
                    .putExtra("title", title).putExtra("artist", artist).putExtra("art", art)
                    .putExtra("playing", playing).putExtra("position", (long) position).putExtra("duration", (long) duration);
            runOnUiThread(() -> {
                try {
                    if (MusicService.running) startService(i);
                    else if (playing) startForegroundService(i);
                } catch (Exception ignored) { }
            });
        }
    }

    @Override public void onBackPressed() {
        if (web.canGoBack()) web.goBack(); else moveTaskToBack(true);
    }

    @Override protected void onDestroy() {
        stopService(new Intent(this, MusicService.class));
        instance = null;
        web.destroy();
        super.onDestroy();
    }
}
