// worker.js — SoundCloud search & player untuk Cloudflare Workers
// Opsional: bind KV namespace bernama SC_KV agar client_id tersimpan permanen.

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

const HTML = "<!DOCTYPE html>\n<html lang=\"id\">\n<head>\n<meta charset=\"UTF-8\">\n<meta name=\"viewport\" content=\"width=device-width, initial-scale=1, viewport-fit=cover\">\n<title>kaset — musik lewat kaca</title>\n<script src=\"https://cdn.jsdelivr.net/npm/hls.js@1\"></script>\n<style>\n  :root {\n    --bg: #1a1a1a; --bg-a: #2a2a2a; --bg-b: #111;\n    --surface: rgba(30,30,30,.6); --surface-2: rgba(40,40,40,.6); --surface-act: rgba(50,50,50,.7);\n    --player: rgba(25,25,25,.88); --border: #3a3a3a;\n    --text: #e8e6e1; --text2: #c9c4b8; --muted: #8a857b; --faint: #6b675e;\n    --accent: #d4a574; --accent-hi: #e0b98a; --on-accent: #1a1a1a; --like: #e07a5f; --track: #333;\n    --glow: rgba(212,165,116,.3);\n  }\n  [data-theme=\"light\"] {\n    --bg: #f2f0eb; --bg-a: #fbfaf7; --bg-b: #e6e2d8;\n    --surface: rgba(255,255,255,.7); --surface-2: rgba(255,255,255,.9); --surface-act: #fff;\n    --player: rgba(250,248,243,.93); --border: #c8c4b8;\n    --text: #1a1a1a; --text2: #3d3a33; --muted: #6b675e; --faint: #8a857b;\n    --accent: #a67c52; --accent-hi: #b88c60; --on-accent: #fff; --like: #c4553a; --track: #d8d3c6;\n    --glow: rgba(166,124,82,.25);\n  }\n\n  * { margin: 0; padding: 0; box-sizing: border-box; -webkit-tap-highlight-color: transparent; }\n\n  body {\n    background: var(--bg); color: var(--text);\n    font-family: Georgia, 'Times New Roman', serif;\n    min-height: 100vh; line-height: 1.5; overflow-x: hidden;\n  }\n  body::before {\n    content: \"\"; position: fixed; inset: 0; z-index: -2; pointer-events: none;\n    background: radial-gradient(ellipse at center, var(--bg-a) 0%, var(--bg) 70%, var(--bg-b) 100%);\n  }\n  body::after {\n    content: \"\"; position: fixed; inset: 0; z-index: 9999; pointer-events: none;\n    background-image: url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='120'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='2'/%3E%3C/filter%3E%3Crect width='120' height='120' filter='url(%23n)' opacity='0.25'/%3E%3C/svg%3E\");\n    opacity: .35; mix-blend-mode: overlay;\n  }\n\n  .app { max-width: 480px; margin: 0 auto; min-height: 100vh; display: flex; flex-direction: column; padding-bottom: 170px; position: relative; z-index: 1; }\n\n  /* header */\n  .header {\n    display: flex; align-items: center; justify-content: space-between;\n    padding: calc(24px + env(safe-area-inset-top, 0px)) 20px 12px;\n    background: var(--surface); backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px);\n    border-bottom: 2px solid var(--border); border-radius: 0 0 12px 12px; margin-bottom: 8px;\n  }\n  .logo { display: flex; align-items: baseline; gap: 6px; }\n  .logo-mark { font-size: 30px; font-weight: 700; color: var(--accent); letter-spacing: -2px; transform: rotate(-5deg); text-shadow: 0 0 8px var(--glow); }\n  .logo-text { font-size: 15px; font-weight: 500; color: var(--text2); letter-spacing: 1px; }\n  .icon-btn {\n    width: 36px; height: 36px; background: var(--surface); border: 2px solid var(--border); border-radius: 50%;\n    color: var(--muted); font-size: 16px; cursor: pointer; display: flex; align-items: center; justify-content: center; transition: all .2s;\n  }\n  .icon-btn:hover { border-color: var(--accent); color: var(--accent); }\n\n  /* search */\n  .search-bar {\n    margin: 8px 20px; background: var(--surface); backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px);\n    border: 2px solid var(--border); border-radius: 10px; padding: 10px 16px; display: flex; align-items: center; gap: 12px; transition: border-color .2s;\n  }\n  .search-bar:focus-within { border-color: var(--accent); }\n  .search-bar input { flex: 1; min-width: 0; background: transparent; border: none; outline: none; color: var(--text); font-size: 16px; font-family: Georgia, serif; }\n  .search-bar input::placeholder { color: var(--faint); font-style: italic; }\n  .search-icon { color: var(--faint); font-size: 16px; }\n  .clear-btn { background: none; border: none; color: var(--faint); font-size: 16px; cursor: pointer; display: none; }\n  .clear-btn.show { display: block; }\n\n  .content { flex: 1; padding: 8px 20px; }\n  .page { display: none; }\n  .page.active { display: block; animation: fadeIn .3s ease; }\n  @keyframes fadeIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }\n\n  .section-title {\n    font-size: 18px; font-weight: 700; margin: 22px 0 12px; display: flex; align-items: baseline; justify-content: space-between;\n    letter-spacing: -.5px; border-bottom: 1px solid var(--border); padding-bottom: 8px;\n  }\n  .section-title small { font-size: 12px; font-weight: 400; color: var(--accent); font-style: italic; }\n\n  /* hero */\n  .hero { background: var(--surface); backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px); border: 2px solid var(--border); border-radius: 12px; padding: 16px 18px; margin-bottom: 4px; position: relative; overflow: hidden; }\n  .hero::before { content: \"\"; position: absolute; top: -20px; right: -20px; width: 80px; height: 80px; background: var(--glow); border-radius: 50%; filter: blur(30px); pointer-events: none; }\n  .hero::after { content: \"↗\"; position: absolute; top: 12px; right: 16px; font-size: 20px; color: var(--faint); }\n  .hero h2 { font-size: 20px; color: var(--accent); margin-bottom: 4px; text-shadow: 0 0 12px var(--glow); }\n  .hero p { font-size: 13px; color: var(--muted); margin-bottom: 12px; font-style: italic; }\n  .hero-btn { background: var(--accent); border: none; color: var(--on-accent); padding: 8px 18px; border-radius: 8px; font-size: 14px; font-weight: 700; cursor: pointer; font-family: Georgia, serif; transition: background .2s, transform .15s; }\n  .hero-btn:hover { background: var(--accent-hi); transform: scale(1.02); }\n\n  /* chips */\n  .chips { display: flex; gap: 8px; overflow-x: auto; padding: 14px 0 4px; scrollbar-width: none; }\n  .chips::-webkit-scrollbar { display: none; }\n  .chip { padding: 6px 16px; background: var(--surface); border: 2px solid var(--border); border-radius: 20px; font-size: 13px; font-weight: 600; white-space: nowrap; cursor: pointer; color: var(--muted); transition: all .2s; }\n  .chip.active { background: var(--accent); border-color: var(--accent); color: var(--on-accent); font-weight: 700; }\n  .chip:hover { border-color: var(--accent); }\n\n  /* cover */\n  .cv { position: relative; overflow: hidden; display: flex; align-items: center; justify-content: center; color: rgba(255,255,255,.92); font-weight: 700; text-shadow: 0 2px 6px rgba(0,0,0,.45); flex-shrink: 0; }\n  .cv img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; }\n\n  /* album grid */\n  .album-grid { display: flex; gap: 12px; overflow-x: auto; scroll-snap-type: x proximity; scroll-padding: 0 20px; margin: 0 -20px; padding: 2px 20px 8px; scrollbar-width: none; }\n  .album-grid::-webkit-scrollbar { display: none; }\n  .album-card { background: var(--surface); backdrop-filter: blur(20px); -webkit-backdrop-filter: blur(20px); border: 2px solid var(--border); border-radius: 10px; padding: 8px; cursor: pointer; transition: border-color .2s, transform .2s; flex: 0 0 136px; min-width: 0; scroll-snap-align: start; }\n  .album-card:hover, .album-card.active { border-color: var(--accent); transform: translateY(-3px); }\n  .album-cover { width: 100%; aspect-ratio: 1; border-radius: 8px; margin-bottom: 8px; font-size: 28px; letter-spacing: -2px; }\n  .album-title, .album-artist, .track-name, .track-artist, .player-track-name, .player-track-artist { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n  .album-title { font-size: 14px; font-weight: 700; }\n  .album-artist { font-size: 12px; color: var(--muted); font-style: italic; }\n\n  /* track list */\n  .track-list { display: flex; flex-direction: column; gap: 4px; }\n  .track-item { display: flex; align-items: center; gap: 12px; padding: 10px 8px; border-radius: 8px; cursor: pointer; background: var(--surface); border: 1px solid transparent; transition: background .2s, border-color .2s; }\n  .track-item:hover { background: var(--surface-2); border-color: var(--border); }\n  .track-item.active { background: var(--surface-act); border-color: var(--accent); border-left: 3px solid var(--accent); }\n  .track-num { width: 20px; text-align: center; color: var(--faint); font-size: 13px; font-weight: 700; flex-shrink: 0; }\n  .track-item.active .track-num { color: var(--accent); }\n  .track-cover { width: 42px; height: 42px; border-radius: 8px; font-size: 15px; }\n  .track-info { flex: 1; min-width: 0; }\n  .track-name { font-size: 14px; font-weight: 600; }\n  .track-artist { font-size: 12px; color: var(--muted); font-style: italic; }\n  .track-duration { font-size: 12px; color: var(--faint); flex-shrink: 0; }\n  .track-like { background: none; border: none; font-size: 18px; color: var(--faint); cursor: pointer; padding: 4px 6px; flex-shrink: 0; transition: color .2s, transform .15s; }\n  .track-like:hover { color: var(--text); transform: scale(1.1); }\n  .track-like.liked { color: var(--like); }\n  .badge { display: inline-block; margin-left: 6px; padding: 0 6px; font-size: 10px; font-weight: 700; border: 1px solid var(--accent); color: var(--accent); border-radius: 10px; vertical-align: 2px; font-style: normal; }\n\n  .msg { text-align: center; color: var(--faint); padding: 30px 0; font-size: 14px; font-style: italic; }\n  .msg button { margin-top: 10px; background: none; border: 2px solid var(--border); color: var(--accent); border-radius: 8px; padding: 6px 14px; font-family: Georgia, serif; cursor: pointer; }\n\n  /* eq */\n  .eq { display: flex; align-items: flex-end; gap: 2px; height: 14px; justify-content: center; }\n  .eq span { width: 2px; background: var(--accent); animation: eqBounce 1s ease-in-out infinite; }\n  .eq span:nth-child(1) { height: 6px; } .eq span:nth-child(2) { height: 12px; animation-delay: .2s; }\n  .eq span:nth-child(3) { height: 8px; animation-delay: .4s; } .eq span:nth-child(4) { height: 14px; animation-delay: .1s; }\n  .eq span:nth-child(5) { height: 5px; animation-delay: .3s; }\n  .eq.paused span { animation-play-state: paused; height: 3px; }\n  @keyframes eqBounce { 0%,100% { transform: scaleY(.4); } 50% { transform: scaleY(1); } }\n\n  /* player */\n  .player {\n    position: fixed; bottom: calc(60px + env(safe-area-inset-bottom, 0px)); left: 0; right: 0; margin: 0 auto; width: 100%; max-width: 480px;\n    background: var(--player); backdrop-filter: blur(30px); -webkit-backdrop-filter: blur(30px);\n    border-top: 2px solid var(--border); padding: 10px 16px 10px; z-index: 100; box-shadow: 0 -8px 30px rgba(0,0,0,.35);\n  }\n  .player-progress { width: 100%; height: 4px; background: var(--track); border-radius: 4px; cursor: pointer; position: relative; margin: 4px 0 4px; }\n  .player-progress::before { content: \"\"; position: absolute; left: 0; right: 0; top: -10px; bottom: -10px; }\n  .player-progress-fill { height: 100%; background: var(--accent); border-radius: 4px; width: 0; position: relative; }\n  .player-progress-fill::after { content: \"\"; position: absolute; right: -4px; top: 50%; transform: translateY(-50%); width: 8px; height: 8px; background: var(--accent); border-radius: 50%; box-shadow: 0 0 8px var(--glow); }\n  .player-time { display: flex; justify-content: space-between; font-size: 10px; color: var(--faint); margin-bottom: 6px; }\n  .player-info { display: flex; align-items: center; gap: 10px; }\n  .player-cover { width: 44px; height: 44px; border-radius: 8px; font-size: 16px; background: var(--track); }\n  .player-track-info { flex: 1; min-width: 0; }\n  .player-track-name { font-size: 14px; font-weight: 700; }\n  .player-track-artist { font-size: 12px; color: var(--muted); font-style: italic; }\n  .player-controls { display: flex; align-items: center; gap: 4px; flex-shrink: 0; }\n  .ctrl-btn { background: none; border: none; color: var(--text2); font-size: 20px; cursor: pointer; transition: color .2s, transform .15s; display: flex; align-items: center; justify-content: center; padding: 6px; }\n  .ctrl-btn:hover { color: var(--accent); transform: scale(1.1); }\n  .ctrl-btn.play-btn { width: 42px; height: 42px; background: var(--accent); border-radius: 50%; color: var(--on-accent); font-size: 16px; margin: 0 2px; box-shadow: 0 4px 16px var(--glow); padding: 0; }\n  .ctrl-btn.play-btn:hover { background: var(--accent-hi); color: var(--on-accent); }\n\n  /* bottom nav */\n  .bottom-nav {\n    position: fixed; bottom: 0; left: 0; right: 0; margin: 0 auto; width: 100%; max-width: 480px;\n    height: calc(60px + env(safe-area-inset-bottom, 0px)); padding-bottom: env(safe-area-inset-bottom, 0px);\n    background: var(--player); backdrop-filter: blur(30px); -webkit-backdrop-filter: blur(30px);\n    border-top: 2px solid var(--border); display: flex; align-items: center; justify-content: space-around; z-index: 99;\n  }\n  .nav-indicator { position: absolute; top: 5px; height: 50px; left: 0; width: 0; background: var(--glow); border-radius: 12px; box-shadow: inset 0 0 0 1px var(--accent); transition: left .4s cubic-bezier(.4,0,.2,1), width .4s cubic-bezier(.4,0,.2,1); pointer-events: none; }\n  .nav-item { display: flex; flex-direction: column; align-items: center; gap: 4px; font-size: 11px; font-weight: 600; color: var(--faint); cursor: pointer; background: none; border: none; padding: 8px 16px; border-radius: 12px; transition: all .3s; position: relative; z-index: 1; font-family: Georgia, serif; }\n  .nav-item:hover, .nav-item.active { color: var(--accent); }\n  .nav-item.active { font-weight: 700; }\n  .nav-item.active .nav-icon { transform: scale(1.15); }\n  .nav-icon { font-size: 20px; line-height: 1; transition: transform .3s; }\n\n  /* toast */\n  .toast { position: fixed; top: 20px; left: 50%; transform: translateX(-50%) translateY(-90px); background: var(--surface-act); border: 2px solid var(--border); color: var(--text); padding: 10px 20px; border-radius: 8px; font-size: 13px; font-weight: 600; z-index: 10000; transition: transform .4s cubic-bezier(.34,1.56,.64,1); box-shadow: 0 8px 30px rgba(0,0,0,.4); max-width: 90%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }\n  .toast.show { transform: translateX(-50%) translateY(0); }\n\n  ::-webkit-scrollbar { width: 4px; height: 4px; }\n  ::-webkit-scrollbar-thumb { background: #444; border-radius: 4px; }\n  @media (max-width: 380px) { .hero h2 { font-size: 18px; } .section-title { font-size: 16px; } .nav-item { padding: 6px 12px; } }\n</style>\n</head>\n<body>\n\n<div class=\"app\">\n  <div class=\"header\">\n    <div class=\"logo\"><span class=\"logo-mark\">k</span><span class=\"logo-text\">aset</span></div>\n    <button class=\"icon-btn\" id=\"themeBtn\" title=\"Mode\">◐</button>\n  </div>\n\n  <div class=\"search-bar\">\n    <span class=\"search-icon\">⌕</span>\n    <input type=\"search\" id=\"searchInput\" placeholder=\"cari lagu / artis...\" enterkeyhint=\"search\" autocomplete=\"off\">\n    <button class=\"clear-btn\" id=\"clearBtn\" aria-label=\"hapus\">✕</button>\n  </div>\n\n  <div class=\"content\">\n\n    <!-- BERANDA -->\n    <div class=\"page active\" id=\"page-home\">\n      <div class=\"hero\">\n        <h2>mix harian</h2>\n        <p id=\"heroSub\">tangga lagu yang lagi ramai hari ini</p>\n        <button class=\"hero-btn\" id=\"heroBtn\">▶ putar</button>\n      </div>\n      <div class=\"chips\" id=\"genreChips\"></div>\n\n      <div id=\"homeBody\"><div class=\"msg\">memuat musik...</div></div>\n    </div>\n\n    <!-- CARI -->\n    <div class=\"page\" id=\"page-search\">\n      <div class=\"section-title\"><span>hasil</span><small id=\"searchInfo\"></small></div>\n      <div class=\"chips\" style=\"padding-top:0\"><div class=\"chip active\" id=\"fullChip\">hanya lagu full</div></div>\n      <div class=\"track-list\" id=\"searchResults\"><div class=\"msg\">ketik judul lagu atau nama artis di atas</div></div>\n    </div>\n\n    <!-- PUSTAKA -->\n    <div class=\"page\" id=\"page-library\">\n      <div class=\"section-title\"><span>lagu favorit</span><small id=\"likedCount\"></small></div>\n      <div class=\"track-list\" id=\"likedList\"></div>\n      <div class=\"section-title\"><span>terakhir diputar</span></div>\n      <div class=\"track-list\" id=\"recentList\"></div>\n    </div>\n\n  </div>\n</div>\n\n<audio id=\"audio\" preload=\"none\"></audio>\n\n<!-- PLAYER -->\n<div class=\"player\">\n  <div class=\"player-progress\" id=\"progress\"><div class=\"player-progress-fill\" id=\"progressFill\"></div></div>\n  <div class=\"player-time\"><span id=\"tCur\">0:00</span><span id=\"tDur\">0:00</span></div>\n  <div class=\"player-info\">\n    <div class=\"player-cover cv\" id=\"playerCover\">♪</div>\n    <div class=\"player-track-info\">\n      <div class=\"player-track-name\" id=\"playerName\">pilih lagu</div>\n      <div class=\"player-track-artist\" id=\"playerArtist\">—</div>\n    </div>\n    <div class=\"player-controls\">\n      <button class=\"ctrl-btn\" id=\"prevBtn\" title=\"sebelumnya\">⏮</button>\n      <button class=\"ctrl-btn play-btn\" id=\"playBtn\" title=\"putar/jeda\">▶</button>\n      <button class=\"ctrl-btn\" id=\"nextBtn\" title=\"berikutnya\">⏭</button>\n    </div>\n  </div>\n</div>\n\n<!-- NAV -->\n<div class=\"bottom-nav\" id=\"bottomNav\">\n  <div class=\"nav-indicator\" id=\"navIndicator\"></div>\n  <button class=\"nav-item active\" data-page=\"home\"><span class=\"nav-icon\">⌂</span><span>beranda</span></button>\n  <button class=\"nav-item\" data-page=\"search\"><span class=\"nav-icon\">⌕</span><span>cari</span></button>\n  <button class=\"nav-item\" data-page=\"library\"><span class=\"nav-icon\">▤</span><span>pustaka</span></button>\n</div>\n\n<div class=\"toast\" id=\"toast\"></div>\n\n<script>\n// ========== UTIL ==========\nconst $ = (id) => document.getElementById(id);\nconst esc = (s) => String(s ?? '').replace(/[&<>\"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '\"': '&quot;', \"'\": '&#39;' }[c]));\nconst store = {\n  get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },\n  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} }\n};\nconst PALETTE = ['#5b5bd6', '#e05a7a', '#d97706', '#0ea5e9', '#00b4a0', '#8b5cf6', '#f43f5e', '#f97316', '#06b6d4', '#22c55e'];\nconst colorOf = (id) => PALETTE[Math.abs(Number(id) || 0) % PALETTE.length];\nconst initial = (t) => (t.title || '?').replace(/[^\\p{L}\\p{N} ]/gu, '').trim().split(/\\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || '♪';\nconst fmt = (ms) => { const s = Math.max(0, Math.floor((ms || 0) / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };\nconst coverInner = (t) => esc(initial(t)) + (t.artwork ? `<img src=\"${esc(t.artwork)}\" alt=\"\" loading=\"lazy\" onerror=\"this.remove()\">` : '');\n\nasync function api(url) {\n  const res = await fetch(url);\n  let data = {};\n  try { data = await res.json(); } catch {}\n  if (!res.ok) throw new Error(data.error || 'HTTP ' + res.status);\n  return data;\n}\n\n// ========== TEMA ==========\nfunction applyTheme(t) { document.documentElement.dataset.theme = t; }\napplyTheme(store.get('kaset_theme', 'dark'));\n$('themeBtn').onclick = () => {\n  const next = document.documentElement.dataset.theme === 'light' ? 'dark' : 'light';\n  applyTheme(next); store.set('kaset_theme', next); toast(next === 'dark' ? 'mode gelap' : 'mode terang');\n};\n\n// ========== STATE ==========\nconst GENRES = { semua: '', pop: 'pop hits', rock: 'rock', edm: 'edm', jazz: 'jazz', 'lo-fi': 'lofi', akustik: 'acoustic', 'hip-hop': 'hip hop', klasik: 'classical' };\nconst stale = (list) => list.map((t) => ({ ...t, _stale: true }));\nconst L = {\n  home: [], search: [],\n  liked: stale(store.get('kaset_liked', [])),\n  recent: stale(store.get('kaset_recent', []))\n};\nconst S = { queue: [], qi: -1, playing: false, loading: false, page: 'home', genre: 'semua', fullOnly: true, homeState: 'loading', homeErr: '', searchMsg: '' };\nconst saveList = (k, list) => store.set(k, list.map(({ _stale, ...r }) => r));\nconst isLiked = (id) => L.liked.some((t) => t.id === id);\nconst curTrack = () => S.queue[S.qi] || null;\nconst findTrack = (id) => [L.home, L.search, L.liked, L.recent, S.queue].flat().find((t) => t.id === id);\n\n// ========== RENDER ==========\nfunction row(t, list, i, withNum) {\n  const cur = curTrack();\n  const active = cur && cur.id === t.id;\n  const liked = isLiked(t.id);\n  const num = active && S.playing ? '<div class=\"eq\"><span></span><span></span><span></span><span></span><span></span></div>' : (i + 1);\n  return `<div class=\"track-item${active ? ' active' : ''}\" data-play=\"${list}\" data-i=\"${i}\">\n    ${withNum ? `<div class=\"track-num\">${num}</div>` : ''}\n    <div class=\"track-cover cv\" style=\"background:${colorOf(t.id)}\">${coverInner(t)}</div>\n    <div class=\"track-info\"><div class=\"track-name\">${esc(t.title)}${t.snipped ? '<span class=\"badge\">30s</span>' : ''}</div><div class=\"track-artist\">${esc(t.artist)}</div></div>\n    <button class=\"track-like${liked ? ' liked' : ''}\" data-like=\"${t.id}\" aria-label=\"favorit\">${liked ? '♥' : '♡'}</button>\n    <div class=\"track-duration\">${fmt(t.duration)}</div>\n  </div>`;\n}\n\nfunction renderHome() {\n  const body = $('homeBody');\n  if (S.homeState === 'loading') { body.innerHTML = '<div class=\"msg\">memuat musik...</div>'; return; }\n  if (S.homeState === 'error') { body.innerHTML = `<div class=\"msg\">gagal memuat: ${esc(S.homeErr)}<br><button id=\"retryHome\">coba lagi</button></div>`; return; }\n  if (!L.home.length) { body.innerHTML = '<div class=\"msg\">belum ada lagu di sini</div>'; return; }\n  const cur = curTrack();\n  const grid = L.home.slice(0, 6).map((t, i) => `\n    <div class=\"album-card${cur && cur.id === t.id ? ' active' : ''}\" data-play=\"home\" data-i=\"${i}\">\n      <div class=\"album-cover cv\" style=\"background:${colorOf(t.id)}\">${coverInner(t)}</div>\n      <div class=\"album-title\">${esc(t.title)}</div>\n      <div class=\"album-artist\">${esc(t.artist)}</div>\n    </div>`).join('');\n  const rest = L.home.slice(6).map((t, k) => row(t, 'home', k + 6, true)).join('');\n  body.innerHTML = `\n    <div class=\"section-title\"><span>lagi ramai</span></div>\n    <div class=\"album-grid\">${grid}</div>\n    ${rest ? `<div class=\"section-title\"><span>lagu teratas</span></div><div class=\"track-list\">${rest}</div>` : ''}`;\n}\n\nfunction renderSearch() {\n  const box = $('searchResults');\n  if (S.searchMsg) { box.innerHTML = `<div class=\"msg\">${esc(S.searchMsg)}</div>`; return; }\n  box.innerHTML = L.search.map((t, i) => row(t, 'search', i, false)).join('');\n}\n\nfunction renderLibrary() {\n  $('likedCount').textContent = L.liked.length ? L.liked.length + ' lagu' : '';\n  $('likedList').innerHTML = L.liked.length\n    ? L.liked.map((t, i) => row(t, 'liked', i, true)).join('')\n    : '<div class=\"msg\">tekan ♡ di lagu mana saja untuk menyimpannya</div>';\n  $('recentList').innerHTML = L.recent.length\n    ? L.recent.map((t, i) => row(t, 'recent', i, true)).join('')\n    : '<div class=\"msg\">belum ada yang diputar</div>';\n}\n\nfunction renderAll() { renderHome(); renderSearch(); renderLibrary(); }\n\nfunction renderChips() {\n  $('genreChips').innerHTML = Object.keys(GENRES).map((g) => `<div class=\"chip${g === S.genre ? ' active' : ''}\" data-genre=\"${esc(g)}\">${esc(g)}</div>`).join('');\n}\n\n// ========== DATA ==========\nasync function loadHome() {\n  S.homeState = 'loading'; renderHome();\n  $('heroSub').textContent = S.genre === 'semua' ? 'tangga lagu yang lagi ramai hari ini' : 'pilihan ' + S.genre + ' buat kamu';\n  const g = S.genre;\n  try {\n    const url = g === 'semua'\n      ? '/api/home?limit=20'\n      : '/api/search?limit=20&fullOnly=1&q=' + encodeURIComponent(GENRES[g]);\n    const data = await api(url);\n    if (g !== S.genre) return;\n    L.home = data.tracks || [];\n    S.homeState = 'ok';\n  } catch (e) {\n    if (g !== S.genre) return;\n    S.homeState = 'error'; S.homeErr = e.message;\n  }\n  renderHome();\n}\n\nlet searchTok = 0, searchTimer = null;\nasync function doSearch(q) {\n  q = q.trim();\n  const tok = ++searchTok;\n  if (!q) { L.search = []; S.searchMsg = 'ketik judul lagu atau nama artis di atas'; $('searchInfo').textContent = ''; renderSearch(); return; }\n  S.searchMsg = 'mencari \"' + q + '\"...'; L.search = []; renderSearch();\n  try {\n    const data = await api('/api/search?limit=20&fullOnly=' + (S.fullOnly ? 1 : 0) + '&q=' + encodeURIComponent(q));\n    if (tok !== searchTok) return;\n    L.search = data.tracks || [];\n    S.searchMsg = L.search.length ? '' : 'nggak ketemu, coba kata lain';\n    $('searchInfo').textContent = L.search.length ? L.search.length + ' lagu' : '';\n  } catch (e) {\n    if (tok !== searchTok) return;\n    L.search = []; S.searchMsg = 'error: ' + e.message;\n  }\n  renderSearch();\n}\n\n// ========== PLAYER ==========\nconst audio = $('audio');\nlet hls = null, loadTok = 0;\n\nfunction destroyHls() { if (hls) { hls.destroy(); hls = null; } }\n\nfunction playList(name, i) {\n  const list = L[name];\n  if (!list || !list[i]) return;\n  S.queue = list.slice(); S.qi = i;\n  loadAndPlay();\n}\n\nasync function loadAndPlay() {\n  const t = curTrack();\n  if (!t) return;\n  const tok = ++loadTok;\n  destroyHls(); audio.pause();\n  S.loading = true; S.playing = false; updatePlayerUI(); renderAll();\n  try {\n    if (t._stale) {\n      const r = await api('/api/track?id=' + t.id);\n      if (tok !== loadTok) return;\n      Object.assign(t, r.track, { _stale: false });\n    }\n    if (!t.transcodingUrl) throw new Error('lagu ini tidak bisa diputar');\n    const params = new URLSearchParams({ url: t.transcodingUrl });\n    if (t.track_authorization) params.set('auth', t.track_authorization);\n    const d = await api('/api/stream?' + params.toString());\n    if (tok !== loadTok) return;\n\n    if (t.protocol === 'hls' && window.Hls && Hls.isSupported()) {\n      hls = new Hls();\n      hls.loadSource(d.url);\n      hls.attachMedia(audio);\n      hls.on(Hls.Events.MANIFEST_PARSED, () => audio.play().catch(() => {}));\n      hls.on(Hls.Events.ERROR, (_, e) => { if (e.fatal) fail('error HLS: ' + e.details, tok); });\n    } else {\n      audio.src = d.url;\n      await audio.play();\n    }\n    S.loading = false;\n    addRecent(t); setMedia(t); updatePlayerUI();\n  } catch (e) {\n    fail(e.message, tok);\n  }\n}\n\nfunction fail(msg, tok) {\n  if (tok !== loadTok) return;\n  S.loading = false; S.playing = false; updatePlayerUI(); renderAll();\n  toast(msg);\n}\n\nfunction addRecent(t) {\n  const { _stale, ...clean } = t;\n  L.recent = [{ ...clean, _stale: false }, ...L.recent.filter((x) => x.id !== t.id)].slice(0, 20);\n  saveList('kaset_recent', L.recent);\n  renderLibrary();\n}\n\nfunction nextTrack() { if (S.queue.length) { S.qi = (S.qi + 1) % S.queue.length; loadAndPlay(); } }\nfunction prevTrack() {\n  if (!S.queue.length) return;\n  if (audio.currentTime > 3) { audio.currentTime = 0; return; }\n  S.qi = (S.qi - 1 + S.queue.length) % S.queue.length; loadAndPlay();\n}\nfunction togglePlay() {\n  if (!curTrack()) { if (L.home.length) playList('home', 0); return; }\n  if (S.loading) return;\n  if (audio.paused) audio.play().catch(() => {}); else audio.pause();\n}\n\nfunction updatePlayerUI() {\n  const t = curTrack();\n  const cover = $('playerCover');\n  if (t) {\n    cover.style.background = colorOf(t.id); cover.innerHTML = coverInner(t);\n    $('playerName').textContent = S.loading ? 'memuat: ' + t.title : t.title;\n    $('playerArtist').textContent = t.artist;\n  } else {\n    cover.style.background = ''; cover.textContent = '♪';\n    $('playerName').textContent = 'pilih lagu'; $('playerArtist').textContent = '—';\n  }\n  $('playBtn').textContent = S.loading ? '…' : S.playing ? '❚❚' : '▶';\n}\n\naudio.addEventListener('play', () => { S.playing = true; updatePlayerUI(); renderAll(); });\naudio.addEventListener('pause', () => { if (S.loading) return; S.playing = false; updatePlayerUI(); renderAll(); });\naudio.addEventListener('ended', nextTrack);\naudio.addEventListener('timeupdate', () => {\n  const d = audio.duration;\n  if (!isFinite(d) || !d) return;\n  $('progressFill').style.width = (audio.currentTime / d * 100) + '%';\n  $('tCur').textContent = fmt(audio.currentTime * 1000);\n  $('tDur').textContent = fmt(d * 1000);\n});\naudio.addEventListener('error', () => { if (audio.src && !hls) fail('gagal memutar lagu', loadTok); });\n\n$('progress').addEventListener('click', (e) => {\n  const d = audio.duration;\n  if (!isFinite(d) || !d) return;\n  const r = e.currentTarget.getBoundingClientRect();\n  audio.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * d;\n});\n\nfunction setMedia(t) {\n  if (!('mediaSession' in navigator)) return;\n  navigator.mediaSession.metadata = new MediaMetadata({\n    title: t.title, artist: t.artist,\n    artwork: t.artwork ? [{ src: t.artwork, sizes: '300x300' }] : []\n  });\n}\nif ('mediaSession' in navigator) {\n  const ms = navigator.mediaSession;\n  ms.setActionHandler('play', () => audio.play().catch(() => {}));\n  ms.setActionHandler('pause', () => audio.pause());\n  ms.setActionHandler('previoustrack', prevTrack);\n  ms.setActionHandler('nexttrack', nextTrack);\n}\n\n// ========== LIKE ==========\nfunction toggleLike(id) {\n  const t = findTrack(id);\n  if (!t) return;\n  if (isLiked(id)) { L.liked = L.liked.filter((x) => x.id !== id); toast('dihapus dari favorit'); }\n  else { const { _stale, ...c } = t; L.liked = [{ ...c, _stale: false }, ...L.liked]; toast('ditambahkan ke favorit'); }\n  saveList('kaset_liked', L.liked);\n  renderAll();\n}\n\n// ========== NAVIGASI ==========\nfunction updateNavIndicator() {\n  const el = document.querySelector('.nav-item.active'), ind = $('navIndicator'), nav = $('bottomNav');\n  if (!el) return;\n  ind.style.left = (el.getBoundingClientRect().left - nav.getBoundingClientRect().left) + 'px';\n  ind.style.width = el.getBoundingClientRect().width + 'px';\n}\nfunction go(page) {\n  S.page = page;\n  document.querySelectorAll('.page').forEach((p) => p.classList.toggle('active', p.id === 'page-' + page));\n  document.querySelectorAll('.nav-item').forEach((n) => n.classList.toggle('active', n.dataset.page === page));\n  updateNavIndicator();\n  window.scrollTo({ top: 0 });\n}\n\n// ========== TOAST ==========\nlet toastTimer = null;\nfunction toast(msg) {\n  const el = $('toast');\n  el.textContent = msg; el.classList.add('show');\n  clearTimeout(toastTimer);\n  toastTimer = setTimeout(() => el.classList.remove('show'), 2400);\n}\n\n// ========== EVENT ==========\ndocument.addEventListener('click', (e) => {\n  const like = e.target.closest('[data-like]');\n  if (like) { e.stopPropagation(); toggleLike(Number(like.dataset.like)); return; }\n  const play = e.target.closest('[data-play]');\n  if (play) { playList(play.dataset.play, Number(play.dataset.i)); return; }\n  const chip = e.target.closest('[data-genre]');\n  if (chip) { S.genre = chip.dataset.genre; renderChips(); loadHome(); return; }\n  if (e.target.id === 'retryHome') loadHome();\n});\n\ndocument.querySelectorAll('.nav-item').forEach((n) => n.addEventListener('click', () => {\n  go(n.dataset.page);\n  if (n.dataset.page === 'search') $('searchInput').focus();\n}));\n$('heroBtn').onclick = () => playList('home', 0);\n$('playBtn').onclick = togglePlay;\n$('nextBtn').onclick = nextTrack;\n$('prevBtn').onclick = prevTrack;\n\nconst input = $('searchInput');\ninput.addEventListener('input', () => {\n  $('clearBtn').classList.toggle('show', !!input.value);\n  clearTimeout(searchTimer);\n  if (input.value.trim()) go('search');\n  searchTimer = setTimeout(() => doSearch(input.value), 450);\n});\ninput.addEventListener('keydown', (e) => {\n  if (e.key === 'Enter') { clearTimeout(searchTimer); input.blur(); go('search'); doSearch(input.value); }\n});\n$('clearBtn').onclick = () => { input.value = ''; $('clearBtn').classList.remove('show'); doSearch(''); input.focus(); };\n$('fullChip').onclick = (e) => {\n  S.fullOnly = !S.fullOnly;\n  e.currentTarget.classList.toggle('active', S.fullOnly);\n  if (input.value.trim()) doSearch(input.value);\n};\nwindow.addEventListener('resize', updateNavIndicator);\n\n// ========== MULAI ==========\nrenderChips(); renderAll(); updatePlayerUI(); updateNavIndicator(); loadHome();\n</script>\n</body>\n</html>\n";

let memClientId = null;
let refreshPromise = null;

async function scrapeClientId() {
  const page = await fetch('https://soundcloud.com/', { headers: { 'User-Agent': UA } });
  if (!page.ok) throw new Error(`Gagal buka soundcloud.com (HTTP ${page.status})`);
  const html = await page.text();

  const re = /client_id\s*[:=]\s*["']([a-zA-Z0-9]{25,})["']/;
  const inline = html.match(re);
  if (inline) return inline[1];

  const scripts = [...html.matchAll(/<script[^>]+src="(https:\/\/[^"]*sndcdn\.com[^"]*\.js)"/g)]
    .map((m) => m[1])
    .reverse();

  for (const src of scripts) {
    try {
      const r = await fetch(src, { headers: { 'User-Agent': UA } });
      if (!r.ok) continue;
      const m = (await r.text()).match(re);
      if (m) return m[1];
    } catch {
      // lanjut ke script berikutnya
    }
  }
  throw new Error('Gagal mendapatkan client_id SoundCloud.');
}

async function getClientId(env, force = false) {
  if (!force) {
    if (memClientId) return memClientId;
    if (env.SC_KV) {
      const saved = await env.SC_KV.get('client_id');
      if (saved) return (memClientId = saved);
    }
  }
  if (!refreshPromise) {
    refreshPromise = scrapeClientId()
      .then(async (id) => {
        memClientId = id;
        if (env.SC_KV) await env.SC_KV.put('client_id', id);
        return id;
      })
      .finally(() => {
        refreshPromise = null;
      });
  }
  return refreshPromise;
}

async function scFetch(env, buildUrl, retried = false) {
  const clientId = await getClientId(env, false);
  const res = await fetch(buildUrl(clientId), {
    headers: { 'User-Agent': UA, Origin: 'https://soundcloud.com', Referer: 'https://soundcloud.com/' }
  });

  if ((res.status === 401 || res.status === 403) && !retried) {
    await getClientId(env, true);
    return scFetch(env, buildUrl, true);
  }
  if (!res.ok) throw new Error(`SoundCloud API HTTP ${res.status}`);
  return res.json();
}

const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' }
  });

function mapTrack(t) {
  const tr = t.media?.transcodings || [];
  const hls = tr.find((x) => x.format?.protocol === 'hls');
  const progressive = tr.find((x) => x.format?.protocol === 'progressive');
  const chosen = progressive || hls;

  const policy = t.policy || '';
  const isShortPreview =
    typeof t.full_duration === 'number' && t.full_duration > t.duration && t.duration <= 31000;
  const snipped = Boolean(chosen?.snipped) || policy === 'SNIP' || isShortPreview;

  return {
    id: t.id,
    title: t.title,
    artist: t.user?.username || 'Unknown',
    duration: t.duration || 0,
    policy,
    artwork: t.artwork_url ? t.artwork_url.replace('-large', '-t300x300') : t.user?.avatar_url || '',
    track_authorization: t.track_authorization || '',
    transcodingUrl: chosen?.url || null,
    protocol: progressive ? 'progressive' : hls ? 'hls' : null,
    snipped
  };
}

const playable = (t) => !t.snipped && t.policy !== 'SNIP' && t.transcodingUrl;

async function handleHome(url, env) {
  const limit = Math.min(parseInt(url.searchParams.get('limit') || '20', 10) || 20, 30);
  try {
    let tracks = [];
    try {
      const data = await scFetch(
        env,
        (cid) =>
          `https://api-v2.soundcloud.com/charts?kind=top&genre=soundcloud%3Agenres%3Aall-music&high_tier_only=false&limit=${limit * 2}&client_id=${cid}`
      );
      tracks = (data.collection || []).map((it) => mapTrack(it.track || it)).filter(playable);
    } catch {
      // charts gagal -> fallback ke pencarian
    }
    if (!tracks.length) {
      const data = await scFetch(
        env,
        (cid) =>
          `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent('top hits')}&client_id=${cid}&limit=${Math.min(limit * 3, 50)}`
      );
      tracks = (data.collection || []).map(mapTrack).filter(playable);
    }
    const res = json({ tracks: tracks.slice(0, limit) });
    res.headers.set('Cache-Control', 'public, max-age=300');
    return res;
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

async function handleTrack(url, env) {
  const id = url.searchParams.get('id') || '';
  if (!/^\d+$/.test(id)) return json({ error: 'id tidak valid.' }, 400);
  try {
    const t = await scFetch(env, (cid) => `https://api-v2.soundcloud.com/tracks/${id}?client_id=${cid}`);
    return json({ track: mapTrack(t) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

async function handleSearch(url, env) {
  const q = (url.searchParams.get('q') || '').trim();
  const limit = Math.min(parseInt(url.searchParams.get('limit') || '15', 10) || 15, 30);
  const fo = url.searchParams.get('fullOnly');
  const fullOnly = fo === '1' || fo === 'true';

  if (!q) return json({ error: 'Parameter q wajib diisi.' }, 400);

  try {
    const fetchLimit = fullOnly ? Math.min(limit * 3, 50) : limit;
    const data = await scFetch(
      env,
      (cid) =>
        `https://api-v2.soundcloud.com/search/tracks?q=${encodeURIComponent(q)}&client_id=${cid}&limit=${fetchLimit}`
    );

    let tracks = (data.collection || []).map(mapTrack);

    if (fullOnly) tracks = tracks.filter(playable);
    return json({ tracks: tracks.slice(0, limit) });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

async function handleStream(url, env) {
  const transcodingUrl = url.searchParams.get('url');
  const auth = url.searchParams.get('auth') || '';

  if (!transcodingUrl || !transcodingUrl.startsWith('https://api-v2.soundcloud.com/')) {
    return json({ error: 'URL transcoding tidak valid.' }, 400);
  }

  try {
    const data = await scFetch(env, (cid) => {
      const params = new URLSearchParams({ client_id: cid });
      if (auth) params.set('track_authorization', auth);
      const sep = transcodingUrl.includes('?') ? '&' : '?';
      return `${transcodingUrl}${sep}${params.toString()}`;
    });
    if (!data.url) return json({ error: 'Stream URL tidak tersedia.' }, 404);
    return json({ url: data.url });
  } catch (err) {
    return json({ error: err.message }, 500);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === '/') {
      return new Response(HTML, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
    }
    if (url.pathname === '/api/home') return handleHome(url, env);
    if (url.pathname === '/api/track') return handleTrack(url, env);
    if (url.pathname === '/api/search') return handleSearch(url, env);
    if (url.pathname === '/api/stream') return handleStream(url, env);
    if (url.pathname === '/favicon.ico') return new Response(null, { status: 204 });
    return json({ error: 'Not found' }, 404);
  }
};
