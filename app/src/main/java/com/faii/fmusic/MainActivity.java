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

    private int insetAtas, insetBawah;

    /** Halaman digambar sampai ke balik status bar dan tombol navigasi. */
    private void layarPenuh() {
        android.view.Window w = getWindow();
        w.setStatusBarColor(0);
        w.setNavigationBarColor(0);
        w.setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        w.getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION);
        if (Build.VERSION.SDK_INT >= 28) {
            android.view.WindowManager.LayoutParams p = w.getAttributes();
            p.layoutInDisplayCutoutMode = android.view.WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            w.setAttributes(p);
        }
        if (Build.VERSION.SDK_INT >= 29) {
            w.setStatusBarContrastEnforced(false);
            w.setNavigationBarContrastEnforced(false);
        }
    }

    private void kirimInset() {
        web.evaluateJavascript("document.documentElement.style.setProperty('--sat','" + insetAtas
                + "px');document.documentElement.style.setProperty('--sab','" + insetBawah + "px')", null);
    }

    /** Tanda bahwa permintaan datang dari APK ini: waktu + HMAC, dikirim sebagai cookie. */
    private void pasangKunci() {
        try {
            String waktu = String.valueOf(System.currentTimeMillis() / 1000);
            javax.crypto.Mac mac = javax.crypto.Mac.getInstance("HmacSHA256");
            mac.init(new javax.crypto.spec.SecretKeySpec(getString(R.string.app_key).getBytes("UTF-8"), "HmacSHA256"));
            StringBuilder sig = new StringBuilder();
            for (byte b : mac.doFinal(waktu.getBytes("UTF-8"))) sig.append(String.format("%02x", b & 255));
            android.webkit.CookieManager c = android.webkit.CookieManager.getInstance();
            c.setCookie(getString(R.string.app_url), "fmkey=" + waktu + "." + sig + "; Path=/; Max-Age=2592000; Secure; HttpOnly");
            c.flush();
        } catch (Exception e) {
            android.util.Log.e("FMusic", "kunci aplikasi gagal dibuat", e);
        }
    }

    // layar mati / aplikasi di belakang: animasi dihentikan, musik tetap jalan
    private void layar(boolean mati) {
        if (web != null) web.evaluateJavascript("document.body&&document.body.classList.toggle('layar-mati'," + mati + ")", null);
    }

    @Override protected void onStart() { super.onStart(); layar(false); }
    @Override protected void onStop() { layar(true); super.onStop(); }

    private static long ukuran(java.io.File f) {
        java.io.File[] isi = f.listFiles();
        if (isi == null) return f.length();
        long total = 0;
        for (java.io.File x : isi) total += ukuran(x);
        return total;
    }

    @Override protected void onResume() {
        super.onResume();
        pasangKunci();
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        instance = this;
        layarPenuh();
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
            @Override public void onPageFinished(WebView v, String url) { loaded = true; kirimInset(); openPending(); }
            @SuppressWarnings("deprecation")
            @Override public boolean shouldOverrideUrlLoading(WebView v, String url) {
                Uri u = Uri.parse(url);
                if (Uri.parse(home).getHost().equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                Uri u = r.getUrl();
                if (Uri.parse(home).getHost().equals(u.getHost())) return false;
                try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignored) { }
                return true;
            }
        });
        android.widget.FrameLayout root = new android.widget.FrameLayout(this);
        root.addView(web);
        root.setOnApplyWindowInsetsListener((v, in) -> {
            int bawah = in.getSystemWindowInsetBottom();
            int keyboard = bawah > in.getStableInsetBottom() ? bawah : 0;
            v.setPadding(0, 0, 0, keyboard);
            float d = getResources().getDisplayMetrics().density;
            insetAtas = Math.round(in.getSystemWindowInsetTop() / d);
            insetBawah = keyboard > 0 ? 0 : Math.round(bawah / d);
            kirimInset();
            return in;
        });
        setContentView(root);
        // buang cache sementara kalau sudah besar (lagu offline tidak ikut terhapus)
        if (ukuran(getCacheDir()) > 80L * 1024 * 1024) web.clearCache(true);
        pasangKunci();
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
