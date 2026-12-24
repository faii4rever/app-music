// FMusic - Cloudflare Worker (Fullcode dengan Auto-Download & Offline Mode)

const UA = 'Mozilla/5.0 (Linux; Android 13; Mobile) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36';
const SC_API = 'https://api-v2.soundcloud.com';

// Cache sederhana di memory isolate Cloudflare Worker
let cachedClientId = null;
let clientIdExp = 0;

async function getClientId(force = false) {
  if (!force && cachedClientId && Date.now() < clientIdExp) {
    return cachedClientId;
  }
  const res = await fetch('https://m.soundcloud.com/', {
    headers: { 'User-Agent': UA }
  });
  const html = await res.text();
  const scripts = [...html.matchAll(/https:\/\/a-v2\.sndcdn\.com\/assets\/[^"]+\.js/g)].map(m => m[0]);

  for (const src of scripts.reverse().slice(0, 6)) {
    try {
      const js = await fetch(src, { headers: { 'User-Agent': UA } }).then(r => r.text());
      const m = js.match(/client_id["']?\s*[:=]\s*["']([a-zA-Z0-9]{32})["']/);
      if (m) {
        cachedClientId = m[1];
        clientIdExp = Date.now() + 6 * 3600 * 1000;
        return cachedClientId;
      }
    } catch {}
  }
  throw new Error('Gagal mengambil client_id SoundCloud');
}

async function scFetch(path, params = {}, retry = true) {
  const cid = await getClientId();
  const u = new URL(SC_API + path);
  u.searchParams.set('client_id', cid);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null) u.searchParams.set(k, v);
  }
  const res = await fetch(u.toString(), { headers: { 'User-Agent': UA } });
  if ((res.status === 401 || res.status === 403) && retry) {
    await getClientId(true);
    return scFetch(path, params, false);
  }
  if (!res.ok) throw new Error('SoundCloud HTTP ' + res.status);
  return res.json();
}

function mapTrack(t) {
  if (!t || !t.id) return null;
  const transcodings = (t.media && t.media.transcodings) || [];
  // Prioritaskan progressive (MP3 langsung) supaya gampang di-download & putar offline
  const prog = transcodings.find(x => x.format && x.format.protocol === 'progressive');
  const hls = transcodings.find(x => x.format && x.format.protocol === 'hls');
  const chosen = prog || hls || transcodings[0];

  const artwork = t.artwork_url
    ? t.artwork_url.replace('-large', '-t500x500')
    : (t.user && t.user.avatar_url ? t.user.avatar_url.replace('-large', '-t500x500') : '');

  return {
    id: t.id,
    title: t.title || 'Tanpa Judul',
    artist: (t.user && t.user.username) || 'Unknown',
    duration: Math.round((t.duration || 0) / 1000),
    artwork,
    snipped: Boolean(t.policy === 'SNIP' || (t.duration && t.duration <= 31000)),
    transcodingUrl: chosen ? chosen.url : '',
    protocol: chosen && chosen.format ? chosen.format.protocol : '',
    track_authorization: t.track_authorization || ''
  };
}

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*'
    }
  });
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const p = url.pathname;

    // 1. CORS Preflight
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        headers: {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, OPTIONS',
          'Access-Control-Allow-Headers': '*'
        }
      });
    }

    // 2. Service Worker (supaya web tetap kebuka saat offline / mode pesawat)
    if (p === '/sw.js') {
      return new Response(SW_JS, {
        headers: { 'Content-Type': 'application/javascript; charset=utf-8' }
      });
    }

    // 3. Halaman Utama
    if (p === '/' || p === '/index.html') {
      return new Response(HTML, {
        headers: { 'Content-Type': 'text/html; charset=utf-8' }
      });
    }

    // 4. API Search
    if (p === '/api/search') {
      const q = (url.searchParams.get('q') || '').trim();
      const limit = Number(url.searchParams.get('limit') || 20);
      if (!q) return json({ tracks: [] });
      try {
        const data = await scFetch('/search/tracks', { q, limit });
        const tracks = (data.collection || []).map(mapTrack).filter(Boolean);
        return json({ tracks });
      } catch (e) {
        return json({ error: e.message }, 500);
      }
    }

    // 5. API Detail Track
    if (p === '/api/track') {
      const id = url.searchParams.get('id');
      if (!id) return json({ error: 'ID kosong' }, 400);
      try {
        const data = await scFetch('/tracks/' + encodeURIComponent(id));
        return json({ track: mapTrack(data) });
      } catch (e) {
        return json({ error: e.message }, 500);
      }
    }

    // 6. API Stream URL (untuk pemutaran online)
    if (p === '/api/stream') {
      const transcodingUrl = url.searchParams.get('url');
      const auth = url.searchParams.get('auth') || '';
      if (!transcodingUrl) return json({ error: 'URL kosong' }, 400);
      try {
        const cid = await getClientId();
        const sep = transcodingUrl.includes('?') ? '&' : '?';
        const apiUrl = `${transcodingUrl}${sep}client_id=${cid}${auth ? '&track_authorization=' + encodeURIComponent(auth) : ''}`;
        const r = await fetch(apiUrl, { headers: { 'User-Agent': UA } });
        if (r.status === 401 || r.status === 403) {
          const newCid = await getClientId(true);
          const retryUrl = `${transcodingUrl}${sep}client_id=${newCid}${auth ? '&track_authorization=' + encodeURIComponent(auth) : ''}`;
          const r2 = await fetch(retryUrl, { headers: { 'User-Agent': UA } });
          const d2 = await r2.json();
          if (!d2.url) return json({ error: 'Stream tidak tersedia' }, 404);
          return json({ url: d2.url });
        }
        const d = await r.json();
        if (!d.url) return json({ error: 'Stream tidak tersedia' }, 404);
        return json({ url: d.url });
      } catch (e) {
        return json({ error: e.message }, 500);
      }
    }

    // 7. API Download Proxy (Bypass CORS untuk Auto-Download Offline MP3)
    if (p === '/api/download') {
      const transcodingUrl = url.searchParams.get('url');
      const auth = url.searchParams.get('auth') || '';
      if (!transcodingUrl) return new Response('URL kosong', { status: 400 });
      try {
        let cid = await getClientId();
        const sep = transcodingUrl.includes('?') ? '&' : '?';
        let apiUrl = `${transcodingUrl}${sep}client_id=${cid}${auth ? '&track_authorization=' + encodeURIComponent(auth) : ''}`;
        let metaRes = await fetch(apiUrl, { headers: { 'User-Agent': UA } });
        if (metaRes.status === 401 || metaRes.status === 403) {
          cid = await getClientId(true);
          apiUrl = `${transcodingUrl}${sep}client_id=${cid}${auth ? '&track_authorization=' + encodeURIComponent(auth) : ''}`;
          metaRes = await fetch(apiUrl, { headers: { 'User-Agent': UA } });
        }
        const meta = await metaRes.json();
        if (!meta.url) return new Response('Gagal mendapatkan link audio', { status: 404 });

        const audioRes = await fetch(meta.url, { headers: { 'User-Agent': UA } });
        const headers = new Headers();
        headers.set('Content-Type', audioRes.headers.get('Content-Type') || 'audio/mpeg');
        headers.set('Access-Control-Allow-Origin', '*');
        headers.set('Cache-Control', 'public, max-age=86400');

        return new Response(audioRes.body, {
          status: audioRes.status,
          headers
        });
      } catch (err) {
        return new Response(err.message, { status: 500 });
      }
    }

    // 8. API Lyrics (opsional sederhana)
    if (p === '/api/lyrics') {
      return json({ lyrics: '' });
    }

    return new Response('Not Found', { status: 404 });
  }
};

// ========== SERVICE WORKER ==========
const SW_JS = `
const APP_CACHE = 'fmusic-app-v1';
const ASSETS = ['/', '/index.html'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(APP_CACHE).then(c => c.addAll(ASSETS)).catch(() => {}));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(self.clients.claim());
});

self.addEventListener('fetch', (e) => {
  const u = new URL(e.request.url);
  if (u.pathname.startsWith('/api/')) return;
  if (u.pathname === '/' || u.pathname === '/index.html') {
    e.respondWith(
      fetch(e.request).then(res => {
        const clone = res.clone();
        caches.open(APP_CACHE).then(c => c.put(e.request, clone));
        return res;
      }).catch(() => caches.match('/'))
    );
  }
});
`;

// ========== FRONTEND HTML ==========
const HTML = `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<title>FMusic</title>
<script src="https://cdn.jsdelivr.net/npm/hls.js@latest"></script>
<style>
  :root {
    --bg: #f4f6fb;
    --card: #ffffff;
    --text: #111827;
    --muted: #6b7280;
    --accent: #4f46e5;
    --accent-soft: #eef2ff;
    --border: #e5e7eb;
    --radius: 16px;
  }
  * { box-sizing: border-box; margin: 0; padding: 0; -webkit-tap-highlight-color: transparent; }
  body {
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: var(--bg); color: var(--text);
    padding-bottom: 150px; min-height: 100vh;
  }
  .top-bar {
    position: sticky; top: 0; z-index: 20;
    background: rgba(244, 246, 251, 0.88);
    backdrop-filter: blur(12px);
    padding: 14px 16px; border-bottom: 1px solid var(--border);
    display: flex; align-items: center; justify-content: space-between;
  }
  .brand { font-size: 20px; font-weight: 800; letter-spacing: -0.5px; color: var(--accent); }
  .search-box {
    display: flex; gap: 8px; padding: 12px 16px;
  }
  .search-box input {
    flex: 1; padding: 12px 16px; border-radius: 999px;
    border: 1px solid var(--border); background: var(--card);
    font-size: 14px; outline: none;
  }
  .search-box button {
    padding: 0 20px; border-radius: 999px; border: none;
    background: var(--accent); color: #fff; font-weight: 600; cursor: pointer;
  }
  .container { padding: 0 16px 20px; max-width: 720px; margin: 0 auto; }
  .section-title { font-size: 16px; font-weight: 700; margin: 16px 0 10px; }
  .track-list { display: flex; flex-direction: column; gap: 8px; }
  .track-item {
    display: flex; align-items: center; gap: 12px;
    background: var(--card); padding: 10px 12px; border-radius: 14px;
    border: 1px solid var(--border); cursor: pointer; transition: transform .1s;
  }
  .track-item.active { border-color: var(--accent); background: var(--accent-soft); }
  .track-num { width: 20px; text-align: center; font-size: 12px; color: var(--muted); font-weight: 600; }
  .track-cover {
    width: 46px; height: 46px; border-radius: 10px; overflow: hidden; flex-shrink: 0;
    display: flex; align-items: center; justify-content: center; color: #fff; font-weight: 700;
  }
  .track-cover img { width: 100%; height: 100%; object-fit: cover; }
  .track-info { flex: 1; min-width: 0; }
  .track-name {
    font-size: 14px; font-weight: 600; white-space: nowrap;
    overflow: hidden; text-overflow: ellipsis;
  }
  .track-artist { font-size: 12px; color: var(--muted); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .track-like, .track-act {
    background: none; border: none; font-size: 18px; color: var(--muted);
    cursor: pointer; padding: 6px;
  }
  .track-like.liked { color: #ef4444; }
  .track-duration { font-size: 11px; color: var(--muted); width: 34px; text-align: right; }

  /* Badge */
  .badge {
    display: inline-block; margin-left: 6px; padding: 0 5px; font-size: 9px; font-weight: 700;
    border: 1px solid #f59e0b; color: #f59e0b; border-radius: 6px; vertical-align: 2px;
  }
  .badge-off {
    display: inline-block; margin-left: 6px; padding: 0 5px; font-size: 9px; font-weight: 700;
    border: 1px solid #22c55e; color: #22c55e; border-radius: 6px; vertical-align: 2px;
  }
  .badge-dl {
    display: inline-block; margin-left: 6px; padding: 0 5px; font-size: 9px; font-weight: 700;
    border: 1px solid var(--accent); color: var(--accent); border-radius: 6px; vertical-align: 2px;
  }

  /* Playlist cards */
  .pl-header { display: flex; justify-content: space-between; align-items: center; margin: 12px 0; }
  .btn-sm {
    padding: 8px 14px; border-radius: 999px; border: none;
    background: var(--accent); color: #fff; font-size: 13px; font-weight: 600; cursor: pointer;
  }
  .btn-ghost { background: var(--card); color: var(--text); border: 1px solid var(--border); }
  .pl-card {
    display: flex; align-items: center; justify-content: space-between;
    background: var(--card); padding: 14px; border-radius: 14px;
    border: 1px solid var(--border); margin-bottom: 8px; cursor: pointer;
  }

  /* Mini Player */
  .mini-player {
    position: fixed; bottom: 64px; left: 10px; right: 10px; z-index: 30;
    background: var(--card); border: 1px solid var(--border); border-radius: 16px;
    padding: 10px 12px; display: none; align-items: center; gap: 10px;
    box-shadow: 0 10px 25px rgba(0,0,0,0.08);
  }
  .mini-player.show { display: flex; }
  .mini-progress {
    position: absolute; bottom: 0; left: 12px; right: 12px; height: 3px;
    background: var(--border); border-radius: 999px; overflow: hidden;
  }
  .mini-progress-bar { height: 100%; background: var(--accent); width: 0%; }
  .p-btn {
    width: 36px; height: 36px; border-radius: 50%; border: none;
    background: var(--accent); color: #fff; font-size: 15px; cursor: pointer;
    display: flex; align-items: center; justify-content: center; flex-shrink: 0;
  }

  /* Bottom Nav Sticky */
  .bottom-nav {
    position: fixed; bottom: 0; left: 0; right: 0; z-index: 40;
    height: 60px; background: var(--card); border-top: 1px solid var(--border);
    display: flex; justify-content: space-around; align-items: center;
  }
  .nav-btn {
    background: none; border: none; color: var(--muted);
    font-size: 12px; font-weight: 600; display: flex; flex-direction: column;
    align-items: center; gap: 2px; cursor: pointer; padding: 6px 16px;
  }
  .nav-btn.active { color: var(--accent); }

  /* Modal & Toast */
  .modal-bg {
    position: fixed; inset: 0; background: rgba(0,0,0,0.4); z-index: 60;
    display: none; align-items: center; justify-content: center; padding: 16px;
  }
  .modal-bg.show { display: flex; }
  .modal {
    background: var(--card); width: 100%; max-width: 360px;
    border-radius: 18px; padding: 18px;
  }
  .modal h3 { font-size: 16px; margin-bottom: 12px; }
  .modal input {
    width: 100%; padding: 10px 12px; border: 1px solid var(--border);
    border-radius: 10px; margin-bottom: 12px; outline: none;
  }
  .toast {
    position: fixed; bottom: 140px; left: 50%; transform: translateX(-50%);
    background: #111827; color: #fff; padding: 10px 16px; border-radius: 999px;
    font-size: 13px; z-index: 80; opacity: 0; pointer-events: none; transition: opacity .2s;
    white-space: nowrap;
  }
  .toast.show { opacity: 1; }
  .empty { text-align: center; padding: 30px 16px; color: var(--muted); font-size: 14px; }
  .view { display: none; }
  .view.active { display: block; }
  .eq { display: flex; align-items: flex-end; gap: 2px; height: 14px; justify-content: center; }
  .eq span { width: 2px; height: 6px; background: var(--accent); animation: eq .8s infinite ease-in-out; }
  .eq span:nth-child(2) { animation-delay: .15s; }
  .eq span:nth-child(3) { animation-delay: .3s; }
  @keyframes eq { 0%,100% { height: 4px; } 50% { height: 14px; } }
</style>
</head>
<body>

<div class="top-bar">
  <div class="brand">FMusic</div>
  <div style="font-size:12px;color:var(--muted)" id="net-status">Online</div>
</div>

<!-- VIEW: BERANDA -->
<div id="view-home" class="view active container">
  <div class="section-title">Baru Diputar</div>
  <div id="recent-list" class="track-list"></div>
  <div class="section-title">Lagu Tersimpan Offline</div>
  <div id="offline-list" class="track-list"></div>
</div>

<!-- VIEW: CARI -->
<div id="view-search" class="view container">
  <form class="search-box" id="search-form" style="padding:12px 0">
    <input type="text" id="search-input" placeholder="Cari lagu atau artis..." autocomplete="off">
    <button type="submit">Cari</button>
  </form>
  <div id="search-results" class="track-list">
    <div class="empty">Ketik judul lagu untuk mencari.</div>
  </div>
</div>

<!-- VIEW: PUSTAKA / PLAYLIST -->
<div id="view-lib" class="view container">
  <div id="lib-root">
    <div class="pl-header">
      <div class="section-title" style="margin:0">Playlist Kamu</div>
      <button class="btn-sm" id="btn-new-pl">+ Playlist Baru</button>
    </div>
    <div id="pl-list"></div>
  </div>
  <div id="lib-detail" style="display:none">
    <div class="pl-header">
      <button class="btn-sm btn-ghost" id="btn-back-pl">← Kembali</button>
      <div style="font-weight:700" id="pl-detail-title">Playlist</div>
      <button class="btn-sm btn-ghost" id="btn-del-pl" style="color:#ef4444">Hapus</button>
    </div>
    <div id="pl-tracks" class="track-list"></div>
  </div>
</div>

<!-- MINI PLAYER -->
<div class="mini-player" id="mini-player">
  <div class="track-cover" id="mp-cover" style="background:var(--accent)">♪</div>
  <div class="track-info">
    <div class="track-name" id="mp-title">Belum ada lagu</div>
    <div class="track-artist" id="mp-artist">—</div>
  </div>
  <button class="track-act" id="btn-prev" aria-label="sebelumnya">⏮</button>
  <button class="p-btn" id="btn-play" aria-label="putar">▶</button>
  <button class="track-act" id="btn-next" aria-label="berikutnya">⏭</button>
  <div class="mini-progress"><div class="mini-progress-bar" id="mp-bar"></div></div>
</div>

<!-- BOTTOM NAV -->
<nav class="bottom-nav">
  <button class="nav-btn active" data-tab="home"><span>🏠</span>Beranda</button>
  <button class="nav-btn" data-tab="search"><span>🔍</span>Cari</button>
  <button class="nav-btn" data-tab="lib"><span>📚</span>Pustaka</button>
</nav>

<!-- MODAL TAMBAH KE PLAYLIST -->
<div class="modal-bg" id="modal-pl">
  <div class="modal">
    <h3>Tambah ke Playlist</h3>
    <div id="modal-pl-list" style="margin-bottom:12px;max-height:200px;overflow:auto"></div>
    <input type="text" id="modal-pl-new" placeholder="Atau buat playlist baru...">
    <div style="display:flex;gap:8px;justify-content:flex-end">
      <button class="btn-sm btn-ghost" id="modal-pl-close">Batal</button>
      <button class="btn-sm" id="modal-pl-create">Buat & Tambah</button>
    </div>
  </div>
</div>

<div class="toast" id="toast"></div>
<audio id="audio" preload="auto"></audio>

<script>
// ========== REGISTER SERVICE WORKER ==========
if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}

// ========== UTIL & STORAGE ==========
const store = {
  get(k, d) { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }
};
const esc = (s) => String(s || '').replace(/[&<>"']/g, c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
const fmt = (sec) => {
  sec = Math.max(0, Math.floor(sec || 0));
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
};
const colorOf = (id) => {
  const cols = ['#6366f1','#ec4899','#10b981','#f59e0b','#3b82f6','#8b5cf6'];
  return cols[Math.abs(Number(id) || 0) % cols.length];
};
const coverInner = (t) => t.artwork ? \`<img src="\${esc(t.artwork)}" loading="lazy" alt="">\` : '♪';
const slim = (t) => ({
  id: t.id, title: t.title, artist: t.artist, duration: t.duration,
  artwork: t.artwork, snipped: t.snipped,
  transcodingUrl: t.transcodingUrl, protocol: t.protocol,
  track_authorization: t.track_authorization
});

let toastTimer;
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg; el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 2500);
}

async function api(path) {
  const r = await fetch(path);
  const d = await r.json();
  if (!r.ok) throw new Error(d.error || ('HTTP ' + r.status));
  return d;
}

// ========== STATE ==========
const audio = document.getElementById('audio');
let hls = null;
let loadTok = 0;

const S = {
  tab: 'home',
  queue: [],
  idx: -1,
  playing: false,
  loading: false,
  search: [],
  recent: store.get('fmusic_recent', []),
  likes: new Set(store.get('fmusic_likes', [])),
  openPl: null,
  pendingTrack: null
};
const PL = { list: store.get('fmusic_playlists', []) };

const curTrack = () => S.queue[S.idx] || null;
const isLiked = (id) => S.likes.has(Number(id));
const plById = (id) => PL.list.find(p => p.id === id);
const savePl = () => store.set('fmusic_playlists', PL.list);

// ========== OFFLINE CACHE MANAGER (AUTO-DOWNLOAD MP3) ==========
const OFFLINE_CACHE = 'fmusic-offline-v1';
const OFFLINE_META_KEY = 'fmusic_offline_ids';

const Offline = {
  ids: new Set(store.get(OFFLINE_META_KEY, [])),
  downloading: new Set(),

  saveMeta() { store.set(OFFLINE_META_KEY, [...this.ids]); },
  has(id) { return this.ids.has(Number(id)); },
  isDownloading(id) { return this.downloading.has(Number(id)); },

  async getBlobUrl(id) {
    try {
      const cache = await caches.open(OFFLINE_CACHE);
      const res = await cache.match('/offline-track/' + id);
      if (!res) return null;
      const blob = await res.blob();
      return URL.createObjectURL(blob);
    } catch { return null; }
  },

  async download(t) {
    const id = Number(t.id);
    if (this.has(id) || this.isDownloading(id)) return;
    this.downloading.add(id);
    renderAll();
    try {
      let trackData = t;
      if (!t.transcodingUrl) {
        const r = await api('/api/track?id=' + id);
        trackData = r.track;
      }
      if (!trackData.transcodingUrl) throw new Error('Link audio tidak tersedia');
      const params = new URLSearchParams({ url: trackData.transcodingUrl });
      if (trackData.track_authorization) params.set('auth', trackData.track_authorization);

      const res = await fetch('/api/download?' + params.toString());
      if (!res.ok) throw new Error('Gagal mengunduh');

      const blob = await res.blob();
      const cache = await caches.open(OFFLINE_CACHE);
      await cache.put('/offline-track/' + id, new Response(blob, {
        headers: { 'Content-Type': blob.type || 'audio/mpeg' }
      }));
      this.ids.add(id);
      this.saveMeta();
      toast('✓ Tersimpan offline: ' + t.title);
    } catch (e) {
      toast('Gagal offline: ' + e.message);
    } finally {
      this.downloading.delete(id);
      renderAll();
    }
  },

  async remove(id) {
    id = Number(id);
    try {
      const cache = await caches.open(OFFLINE_CACHE);
      await cache.delete('/offline-track/' + id);
      this.ids.delete(id);
      this.saveMeta();
    } catch {}
  }
};

// ========== RENDERING ==========
function row(t, list, i, withNum = true) {
  const cur = curTrack();
  const active = cur && cur.id === t.id;
  const liked = isLiked(t.id);
  const num = active && S.playing
    ? '<div class="eq"><span></span><span></span><span></span></div>'
    : (i + 1);

  let badge = '';
  if (t.snipped) badge = '<span class="badge">30s</span>';
  else if (Offline.isDownloading(t.id)) badge = '<span class="badge-dl">mengunduh...</span>';
  else if (Offline.has(t.id)) badge = '<span class="badge-off">offline</span>';

  return \`<div class="track-item\${active ? ' active' : ''}" data-play="\${list}" data-i="\${i}">
    \${withNum ? \`<div class="track-num">\${num}</div>\` : ''}
    <div class="track-cover" style="background:\${colorOf(t.id)}">\${coverInner(t)}</div>
    <div class="track-info">
      <div class="track-name">\${esc(t.title)}\${badge}</div>
      <div class="track-artist">\${esc(t.artist)}</div>
    </div>
    <button class="track-like\${liked ? ' liked' : ''}" data-like="\${t.id}">\${liked ? '♥' : '♡'}</button>
    \${list === 'pl'
      ? \`<button class="track-act" data-rmpl="\${t.id}">✕</button>\`
      : \`<button class="track-act" data-add="\${t.id}">＋</button>\`}
    <div class="track-duration">\${fmt(t.duration)}</div>
  </div>\`;
}

function getList(name) {
  if (name === 'search') return S.search;
  if (name === 'recent') return S.recent;
  if (name === 'offline') {
    const map = new Map();
    PL.list.forEach(p => p.tracks.forEach(t => { if (Offline.has(t.id)) map.set(t.id, t); }));
    S.recent.forEach(t => { if (Offline.has(t.id)) map.set(t.id, t); });
    return [...map.values()];
  }
  if (name === 'pl') return (plById(S.openPl) || { tracks: [] }).tracks;
  return [];
}

function renderHome() {
  const rec = getList('recent');
  document.getElementById('recent-list').innerHTML = rec.length
    ? rec.map((t, i) => row(t, 'recent', i)).join('')
    : '<div class="empty">Belum ada riwayat lagu.</div>';

  const off = getList('offline');
  document.getElementById('offline-list').innerHTML = off.length
    ? off.map((t, i) => row(t, 'offline', i)).join('')
    : '<div class="empty">Tambahkan lagu ke playlist agar otomatis terunduh offline.</div>';
}

function renderSearch() {
  const el = document.getElementById('search-results');
  if (!S.search.length) return;
  el.innerHTML = S.search.map((t, i) => row(t, 'search', i)).join('');
}

function renderLibrary() {
  const root = document.getElementById('lib-root');
  const detail = document.getElementById('lib-detail');
  if (S.openPl) {
    const p = plById(S.openPl);
    if (!p) { S.openPl = null; return renderLibrary(); }
    root.style.display = 'none';
    detail.style.display = 'block';
    document.getElementById('pl-detail-title').textContent = p.name;
    document.getElementById('pl-tracks').innerHTML = p.tracks.length
      ? p.tracks.map((t, i) => row(t, 'pl', i)).join('')
      : '<div class="empty">Playlist masih kosong.</div>';
  } else {
    root.style.display = 'block';
    detail.style.display = 'none';
    document.getElementById('pl-list').innerHTML = PL.list.length
      ? PL.list.map(p => \`<div class="pl-card" data-openpl="\${p.id}">
          <div>
            <div style="font-weight:700">\${esc(p.name)}</div>
            <div style="font-size:12px;color:var(--muted)">\${p.tracks.length} lagu</div>
          </div>
          <span>›</span>
        </div>\`).join('')
      : '<div class="empty">Belum ada playlist. Buat satu untuk auto-download offline.</div>';
  }
}

function renderAll() {
  renderHome();
  renderSearch();
  renderLibrary();
}

function updatePlayerUI() {
  const t = curTrack();
  const mp = document.getElementById('mini-player');
  if (!t) { mp.classList.remove('show'); return; }
  mp.classList.add('show');
  document.getElementById('mp-title').textContent = t.title;
  document.getElementById('mp-artist').textContent = t.artist + (Offline.has(t.id) ? ' • Offline' : '');
  const cv = document.getElementById('mp-cover');
  cv.style.background = colorOf(t.id);
  cv.innerHTML = coverInner(t);
  document.getElementById('btn-play').textContent = S.loading ? '…' : (S.playing ? '⏸' : '▶');
}

// ========== PLAYBACK ==========
function destroyHls() {
  if (hls) { try { hls.destroy(); } catch {} hls = null; }
}

function addRecent(t) {
  S.recent = [slim(t), ...S.recent.filter(x => x.id !== t.id)].slice(0, 15);
  store.set('fmusic_recent', S.recent);
}

async function loadAndPlay() {
  const t = curTrack();
  if (!t) return;
  const tok = ++loadTok;
  destroyHls(); audio.pause();
  S.loading = true; S.playing = false;
  updatePlayerUI(); renderAll();

  try {
    // 1. Cek Cache Offline terlebih dahulu
    if (Offline.has(t.id)) {
      const blobUrl = await Offline.getBlobUrl(t.id);
      if (tok !== loadTok) return;
      if (blobUrl) {
        audio.src = blobUrl;
        await audio.play();
        S.loading = false; S.playing = true;
        addRecent(t); updatePlayerUI(); renderAll();
        return;
      }
    }

    // 2. Fallback ke Streaming Online
    if (!t.transcodingUrl) {
      const r = await api('/api/track?id=' + t.id);
      if (tok !== loadTok) return;
      Object.assign(t, r.track);
    }
    const params = new URLSearchParams({ url: t.transcodingUrl });
    if (t.track_authorization) params.set('auth', t.track_authorization);
    const d = await api('/api/stream?' + params.toString());
    if (tok !== loadTok) return;

    if (t.protocol === 'hls' && window.Hls && Hls.isSupported()) {
      hls = new Hls();
      hls.loadSource(d.url);
      hls.attachMedia(audio);
      hls.on(Hls.Events.MANIFEST_PARSED, () => audio.play().catch(() => {}));
      hls.on(Hls.Events.ERROR, (_, e) => { if (e.fatal) toast('Error HLS: ' + e.details); });
    } else {
      audio.src = d.url;
      await audio.play();
    }
    S.loading = false; S.playing = true;
    addRecent(t); updatePlayerUI(); renderAll();
  } catch (e) {
    if (tok !== loadTok) return;
    S.loading = false; S.playing = false;
    updatePlayerUI();
    toast('Gagal memutar: ' + e.message);
  }
}

function playFrom(listName, idx) {
  const arr = getList(listName);
  if (!arr.length) return;
  S.queue = arr.slice();
  S.idx = idx;
  loadAndPlay();
}

// ========== PLAYLIST LOGIC ==========
function addToPlaylist(pid, t) {
  const p = plById(pid);
  if (!p || !t) return;
  if (p.tracks.some(x => x.id === t.id)) { toast('Sudah ada di ' + p.name); return; }
  p.tracks.push(slim(t));
  savePl(); renderLibrary();
  toast('Ditambahkan ke ' + p.name);
  Offline.download(t); // AUTO-DOWNLOAD
}

function createPlaylist(name, t) {
  const p = { id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), name, tracks: [] };
  PL.list.unshift(p);
  if (t) {
    p.tracks.push(slim(t));
    Offline.download(t); // AUTO-DOWNLOAD
  }
  savePl(); renderLibrary();
  toast(t ? 'Playlist dibuat & mulai mengunduh' : 'Playlist dibuat');
}

function openAddModal(t) {
  S.pendingTrack = t;
  const list = document.getElementById('modal-pl-list');
  list.innerHTML = PL.list.length
    ? PL.list.map(p => \`<div class="pl-card" data-pickpl="\${p.id}" style="padding:10px 12px">
        <span style="font-weight:600">\${esc(p.name)}</span>
        <span style="font-size:12px;color:var(--muted)">\${p.tracks.length}</span>
      </div>\`).join('')
    : '<div style="font-size:13px;color:var(--muted);margin-bottom:8px">Belum ada playlist.</div>';
  document.getElementById('modal-pl-new').value = '';
  document.getElementById('modal-pl').classList.add('show');
}

// ========== EVENTS ==========
audio.addEventListener('play', () => { S.playing = true; updatePlayerUI(); renderAll(); });
audio.addEventListener('pause', () => { S.playing = false; updatePlayerUI(); renderAll(); });
audio.addEventListener('timeupdate', () => {
  if (!audio.duration) return;
  document.getElementById('mp-bar').style.width = (audio.currentTime / audio.duration * 100) + '%';
});
audio.addEventListener('ended', () => {
  if (S.idx + 1 < S.queue.length) { S.idx++; loadAndPlay(); }
});

document.getElementById('btn-play').onclick = () => {
  if (!curTrack()) return;
  if (audio.paused) audio.play().catch(() => {}); else audio.pause();
};
document.getElementById('btn-next').onclick = () => {
  if (S.idx + 1 < S.queue.length) { S.idx++; loadAndPlay(); }
};
document.getElementById('btn-prev').onclick = () => {
  if (S.idx > 0) { S.idx--; loadAndPlay(); }
};

document.querySelectorAll('.nav-btn').forEach(btn => {
  btn.onclick = () => {
    const tab = btn.dataset.tab;
    S.tab = tab;
    document.querySelectorAll('.nav-btn').forEach(b => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === 'view-' + tab));
    renderAll();
  };
});

document.getElementById('search-form').onsubmit = async (e) => {
  e.preventDefault();
  const q = document.getElementById('search-input').value.trim();
  if (!q) return;
  document.getElementById('search-results').innerHTML = '<div class="empty">Mencari...</div>';
  try {
    const d = await api('/api/search?q=' + encodeURIComponent(q));
    S.search = d.tracks || [];
    if (!S.search.length) {
      document.getElementById('search-results').innerHTML = '<div class="empty">Tidak ada hasil.</div>';
    } else renderSearch();
  } catch (err) {
    document.getElementById('search-results').innerHTML = '<div class="empty">Error: ' + esc(err.message) + '</div>';
  }
};

document.getElementById('btn-new-pl').onclick = () => {
  const name = prompt('Nama playlist baru:');
  if (name && name.trim()) createPlaylist(name.trim());
};
document.getElementById('btn-back-pl').onclick = () => { S.openPl = null; renderLibrary(); };
document.getElementById('btn-del-pl').onclick = () => {
  const p = plById(S.openPl);
  if (!p || !confirm('Hapus playlist ' + p.name + '?')) return;
  const removedIds = p.tracks.map(t => t.id);
  PL.list = PL.list.filter(x => x.id !== p.id);
  removedIds.forEach(id => {
    if (!PL.list.some(pl => pl.tracks.some(t => t.id === id))) Offline.remove(id);
  });
  S.openPl = null; savePl(); renderAll(); toast('Playlist dihapus');
};

document.getElementById('modal-pl-close').onclick = () => document.getElementById('modal-pl').classList.remove('show');
document.getElementById('modal-pl-create').onclick = () => {
  const name = document.getElementById('modal-pl-new').value.trim();
  if (!name) return;
  createPlaylist(name, S.pendingTrack);
  document.getElementById('modal-pl').classList.remove('show');
};

document.body.addEventListener('click', (e) => {
  const g = (sel) => e.target.closest(sel);
  let el;

  if ((el = g('[data-pickpl]'))) {
    addToPlaylist(el.dataset.pickpl, S.pendingTrack);
    document.getElementById('modal-pl').classList.remove('show');
    return;
  }
  if ((el = g('[data-openpl]'))) {
    S.openPl = el.dataset.openpl;
    renderLibrary();
    return;
  }
  if ((el = g('[data-like]'))) {
    const id = Number(el.dataset.like);
    if (S.likes.has(id)) S.likes.delete(id); else S.likes.add(id);
    store.set('fmusic_likes', [...S.likes]);
    renderAll();
    return;
  }
  if ((el = g('[data-add]'))) {
    const id = Number(el.dataset.add);
    const t = [...S.search, ...S.recent, ...S.queue].find(x => x.id === id);
    if (t) openAddModal(t);
    return;
  }
  if ((el = g('[data-rmpl]'))) {
    const rmId = Number(el.dataset.rmpl);
    const p = plById(S.openPl);
    if (p) {
      p.tracks = p.tracks.filter(x => x.id !== rmId);
      savePl();
      const stillInAny = PL.list.some(pl => pl.tracks.some(t => t.id === rmId));
      if (!stillInAny) Offline.remove(rmId);
      renderAll();
      toast('Dihapus dari playlist');
    }
    return;
  }
  if ((el = g('[data-play]'))) {
    playFrom(el.dataset.play, Number(el.dataset.i));
    return;
  }
});

// Indikator Online / Offline
function updateNet() {
  const el = document.getElementById('net-status');
  el.textContent = navigator.onLine ? 'Online' : 'Offline Mode';
  el.style.color = navigator.onLine ? 'var(--muted)' : '#f59e0b';
}
window.addEventListener('online', updateNet);
window.addEventListener('offline', updateNet);
updateNet();
renderAll();
</script>
</body>
</html>`;
