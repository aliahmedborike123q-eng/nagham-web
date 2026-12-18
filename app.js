/* نغم — Arabic music player
   Free & legal sources only (Internet Archive 78rpm / public-domain & CC recordings) */
(function () {
  'use strict';

  var CATALOG = window.CATALOG || [];
  var STORE = 'nagham.v2';

  /* ---------------- state ---------------- */
  var state = {
    likes: [],
    playlists: [],
    recent: [],
    queue: [],
    index: -1,
    shuffle: false,
    repeat: 'off', // off | all | one
    volume: 0.85,
    muted: false
  };

  function load() {
    try {
      var raw = localStorage.getItem(STORE);
      if (raw) {
        var s = JSON.parse(raw);
        Object.keys(state).forEach(function (k) { if (s[k] !== undefined) state[k] = s[k]; });
      }
    } catch (e) {}
  }
  function save() {
    try { localStorage.setItem(STORE, JSON.stringify(state)); } catch (e) {}
  }

  /* ---------------- helpers ---------------- */
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var byId = {};
  CATALOG.forEach(function (t) { byId[t.id] = t; });

  function hash(str) {
    var h = 0;
    for (var i = 0; i < str.length; i++) { h = (h * 31 + str.charCodeAt(i)) | 0; }
    return Math.abs(h);
  }
  function grad(seed) {
    var h = hash(seed || 'نغم');
    var a = h % 360, b = (a + 42 + (h % 60)) % 360;
    return 'linear-gradient(135deg,hsl(' + a + ' 58% 26%),hsl(' + b + ' 72% 15%) 55%,hsl(' + a + ' 40% 10%))';
  }
  function glyph(name) { return (name || 'ن').trim().charAt(0); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function fmt(sec) {
    sec = Math.max(0, Math.floor(sec || 0));
    var m = Math.floor(sec / 60), s = sec % 60;
    return m + ':' + (s < 10 ? '0' : '') + s;
  }
  function toast(msg) {
    var el = $('#toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(el._t);
    el._t = setTimeout(function () { el.classList.remove('show'); }, 2400);
  }
  function artists() {
    var seen = {}, out = [];
    CATALOG.forEach(function (t) {
      if (!seen[t.artist]) {
        seen[t.artist] = { name: t.artist, count: 0, tracks: [] };
        out.push(seen[t.artist]);
      }
      seen[t.artist].count++;
      seen[t.artist].tracks.push(t);
    });
    return out.sort(function (a, b) { return b.count - a.count; });
  }
  function artistTracks(name) { return CATALOG.filter(function (t) { return t.artist === name; }); }

  var COLLECTIONS = [
    { id: 'c-tarab', name: 'طرب كلاسيكي', desc: 'أصوات وألحان من زمن الفن الجميل', filter: function (t) { return t.genre === 'طرب كلاسيكي'; } },
    { id: 'c-taqsim', name: 'تقسيم وآلات', desc: 'معزوفات وتقسيمات شرقية', filter: function (t) { return t.genre === 'تقسيم وآلات'; } },
    { id: 'c-raqs', name: 'رقص شرقي', desc: 'إيقاعات ومقامات راقصة', filter: function (t) { return t.genre === 'رقص شرقي'; } },
    { id: 'c-rare', name: 'أسطوانات نادرة', desc: 'تسجيلات لم تُنشر من قبل على الإنترنت', filter: function (t) { return /نادر/.test(t.title); } },
    { id: 'c-all', name: 'كل الأغاني', desc: 'المكتبة كاملة', filter: function () { return true; } }
  ];
  function collectionTracks(id) {
    var c = COLLECTIONS.filter(function (x) { return x.id === id; })[0];
    if (c) return CATALOG.filter(c.filter);
    var p = state.playlists.filter(function (x) { return x.id === id; })[0];
    if (p) return p.tracks.map(function (tid) { return byId[tid]; }).filter(Boolean);
    return [];
  }
  function collectionName(id) {
    var c = COLLECTIONS.filter(function (x) { return x.id === id; })[0];
    if (c) return c.name;
    var p = state.playlists.filter(function (x) { return x.id === id; })[0];
    return p ? p.name : 'قائمة';
  }

  /* ---------------- audio ---------------- */
  var audio = $('#audio');
  var player = $('#player');
  var prefetchEl = new Audio();
  prefetchEl.preload = 'auto';
  prefetchEl.muted = true;

  function current() { return state.index >= 0 ? byId[state.queue[state.index]] : null; }

  function setLoading(on) {
    player.dataset.loading = on ? 'true' : 'false';
    var el = $('#npStatus');
    if (el) el.textContent = on ? 'جاري التحميل…' : '';
  }

  function markPlayStart() {
    window.__naghamT0 = (window.performance || Date).now();
  }

  function recordTTFA() {
    if (!window.__naghamT0) return;
    var ms = Math.round((window.performance || Date).now() - window.__naghamT0);
    window.__naghamT0 = 0;
    try {
      var list = JSON.parse(localStorage.getItem('nagham.ttfa') || '[]');
      list.push(ms);
      localStorage.setItem('nagham.ttfa', JSON.stringify(list.slice(-20)));
    } catch (e) {}
  }

  var AUDIO_CACHE = 'nagham-audio-v1';
  var blobURLs = {};

  function getCachedURL(t) {
    return new Promise(function (resolve) {
      if (blobURLs[t.id]) { resolve(blobURLs[t.id]); return; }
      if (!('caches' in window)) { resolve(null); return; }
      caches.open(AUDIO_CACHE).then(function (c) {
        return c.match(t.stream).then(function (hit) {
          if (!hit) { resolve(null); return; }
          return hit.blob().then(function (b) {
            var u = URL.createObjectURL(b);
            blobURLs[t.id] = u;
            resolve(u);
          });
        });
      }).catch(function () { resolve(null); });
    });
  }

  function cacheTrack(t) {
    if (!t || !('caches' in window)) return;
    caches.open(AUDIO_CACHE).then(function (c) {
      return c.match(t.stream).then(function (hit) {
        if (hit) return null;
        return fetch(t.stream, { mode: 'cors' }).then(function (res) {
          if (res && res.ok) return c.put(t.stream, res.clone());
        });
      });
    }).catch(function () {});
  }

  function prefetchNext() {
    try {
      if (!state.queue.length) return;
      var i = state.shuffle ? Math.floor(Math.random() * state.queue.length) : state.index + 1;
      if (i >= state.queue.length) i = 0;
      var nt = byId[state.queue[i]];
      if (!nt || nt.id === (current() || {}).id) return;
      if (prefetchEl.dataset.id !== nt.id) {
        prefetchEl.dataset.id = nt.id;
        prefetchEl.src = nt.stream;
        cacheTrack(nt);
      }
    } catch (e) {}
  }

  function setQueue(ids, startIndex) {
    state.queue = ids.slice();
    state.index = typeof startIndex === 'number' ? startIndex : 0;
    save();
  }

  function playTrack(track, list) {
    if (!track) return;
    markPlayStart();
    var ids = (list && list.length) ? list.map(function (t) { return t.id; }) : [track.id];
    var idx = ids.indexOf(track.id);
    setQueue(ids, idx < 0 ? 0 : idx);
    loadCurrent(true);
  }

  function loadCurrent(autoplay) {
    var t = current();
    if (!t) return;
    var same = audio.dataset.trackId === t.id && audio.src;
    if (!same) {
      audio.dataset.trackId = t.id;
      setLoading(true);
      markPlayStart();
      getCachedURL(t).then(function (cached) {
        if (audio.dataset.trackId !== t.id) return;
        audio.src = cached || t.stream;
        audio.load();
        if (autoplay) audio.play().catch(function () {});
        if (!cached) cacheTrack(t);
      });
      prefetchNext();
    }
    audio.volume = state.muted ? 0 : state.volume;
    renderNowPlaying();
    renderQueue();
    markPlayingRow();
    if (autoplay) {
      audio.play().catch(function () {
        setLoading(false);
        toast('تعذّر التشغيل — جرّب أغنية أخرى');
      });
    }
    if ('mediaSession' in navigator) {
      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: t.title, artist: t.artist, album: t.album || 'نغم'
        });
      } catch (e) {}
    }
  }

  function togglePlay() {
    var t = current();
    if (!t) {
      var first = CATALOG[0];
      if (first) playTrack(first, CATALOG);
      return;
    }
    if (audio.paused) audio.play().catch(function () { toast('تعذّر التشغيل'); });
    else audio.pause();
  }

  function next(auto) {
    if (!state.queue.length) return;
    if (state.repeat === 'one' && auto) { audio.currentTime = 0; audio.play(); return; }
    var i;
    if (state.shuffle) {
      i = Math.floor(Math.random() * state.queue.length);
      if (state.queue.length > 1 && i === state.index) i = (i + 1) % state.queue.length;
    } else {
      i = state.index + 1;
      if (i >= state.queue.length) {
        if (state.repeat === 'off') { audio.pause(); return; }
        i = 0;
      }
    }
    state.index = i;
    save();
    loadCurrent(true);
  }
  function prev() {
    if (!state.queue.length) return;
    if (audio.currentTime > 3) { audio.currentTime = 0; return; }
    var i = state.index - 1;
    if (i < 0) i = state.queue.length - 1;
    state.index = i;
    save();
    loadCurrent(true);
  }

  audio.addEventListener('timeupdate', function () {
    var d = audio.duration || (current() ? current().duration : 0);
    var pct = d ? (audio.currentTime / d) * 100 : 0;
    $('#progressFill').style.width = pct + '%';
    $('#curTime').textContent = fmt(audio.currentTime);
    $('#durTime').textContent = fmt(d);
  });
  audio.addEventListener('progress', function () {
    if (!audio.buffered.length || !audio.duration) return;
    var end = audio.buffered.end(audio.buffered.length - 1);
    $('#progressBuf').style.width = (end / audio.duration) * 100 + '%';
  });
  audio.addEventListener('playing', function () {
    setLoading(false);
    recordTTFA();
    prefetchNext();
  });
  audio.addEventListener('canplay', function () { setLoading(false); });
  audio.addEventListener('waiting', function () { setLoading(true); });
  audio.addEventListener('play', function () {
    player.dataset.playing = 'true';
    markPlayingRow();
    addRecent(current());
  });
  audio.addEventListener('pause', function () {
    player.dataset.playing = 'false';
    markPlayingRow();
  });
  audio.addEventListener('ended', function () { next(true); });
  audio.addEventListener('error', function () {
    var t = current();
    if (t && t.archive && audio.dataset.triedFallback !== t.id && audio.src.indexOf(t.archive) < 0) {
      audio.dataset.triedFallback = t.id;
      audio.src = t.archive;
      audio.load();
      audio.play().catch(function () {});
      return;
    }
    setLoading(false);
    if (audio.src) toast('تعذّر تحميل المقطع — تحقّق من الاتصال');
  });
  audio.addEventListener('loadedmetadata', function () {
    $('#durTime').textContent = fmt(audio.duration);
  });

  function addRecent(t) {
    if (!t) return;
    state.recent = [t.id].concat(state.recent.filter(function (x) { return x !== t.id; })).slice(0, 24);
    save();
  }

  /* ---------------- now playing UI ---------------- */
  function renderNowPlaying() {
    var t = current();
    if (!t) return;
    player.dataset.empty = 'false';
    var cov = $('#npCover');
    cov.style.background = grad(t.artist);
    cov.innerHTML = '<span class="glyph">' + esc(glyph(t.artist)) + '</span>';
    $('#npTitle').textContent = t.title;
    $('#npArtist').textContent = t.artist;
    $('#npLike').classList.toggle('active', state.likes.indexOf(t.id) >= 0);
  }

  function markPlayingRow() {
    var t = current();
    $$('.track').forEach(function (row) {
      row.classList.toggle('playing', !!t && row.dataset.id === t.id && !audio.paused);
    });
    $$('.q-item').forEach(function (row) {
      row.classList.toggle('playing', !!t && row.dataset.id === t.id);
    });
  }

  /* ---------------- views ---------------- */
  function coverEl(name, cls) {
    return '<div class="cover ' + (cls || '') + '" style="background:' + grad(name) + '"><span class="glyph">' + esc(glyph(name)) + '</span></div>';
  }

  function trackRow(t, i, list) {
    var isLiked = state.likes.indexOf(t.id) >= 0;
    return '' +
      '<div class="track" data-id="' + t.id + '" data-list="' + esc(list) + '">' +
        '<div class="num">' + (i + 1) + '</div>' +
        '<div class="mini-cover" style="background:' + grad(t.artist) + '">' + esc(glyph(t.artist)) + '</div>' +
        '<div class="t-main"><div class="t-title">' + esc(t.title) + '</div>' +
          '<div class="t-artist">' + esc(t.artist) + '</div></div>' +
        '<div class="t-album">' + esc(t.album) + '</div>' +
        '<div class="t-dur">' + fmt(t.duration) + '</div>' +
        '<div class="t-actions">' +
          '<button class="icon-btn like ' + (isLiked ? 'active' : '') + '" data-act="like" title="أعجبني" aria-label="أعجبني">' +
            '<svg viewBox="0 0 24 24"><path d="M12 20s-7-4.6-7-9.4A4.1 4.1 0 0 1 12 7a4.1 4.1 0 0 1 7 3.6C19 15.4 12 20 12 20z"/></svg></button>' +
          '<button class="icon-btn" data-act="add" title="أضف إلى قائمة" aria-label="أضف إلى قائمة">' +
            '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg></button>' +
          '<button class="icon-btn" data-act="download" title="تحميل" aria-label="تحميل">' +
            '<svg viewBox="0 0 24 24"><path d="M12 3v12M7 11l5 5 5-5M4 20h16"/></svg></button>' +
        '</div>' +
      '</div>';
  }

  function trackList(tracks, listId) {
    if (!tracks.length) return '<div class="empty">لا توجد أغاني هنا بعد.</div>';
    return '<div class="tracks">' + tracks.map(function (t, i) { return trackRow(t, i, listId); }).join('') + '</div>';
  }

  function cardForArtist(a) {
    return '<div class="card" data-go="#/artist/' + encodeURIComponent(a.name) + '">' +
      coverEl(a.name) +
      '<div class="card-title">' + esc(a.name) + '</div>' +
      '<div class="card-sub">' + a.count + ' أغنية</div></div>';
  }
  function cardForTrack(t, listId) {
    return '<div class="card" data-track="' + t.id + '" data-list="' + esc(listId) + '">' +
      '<div class="cover" style="background:' + grad(t.artist) + '"><span class="glyph">' + esc(glyph(t.artist)) + '</span>' +
        '<button class="play-fab" aria-label="تشغيل"><svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg></button></div>' +
      '<div class="card-title">' + esc(t.title) + '</div>' +
      '<div class="card-sub">' + esc(t.artist) + '</div></div>';
  }
  function cardForCollection(c) {
    var n = CATALOG.filter(c.filter).length;
    return '<div class="card" data-go="#/playlist/' + c.id + '">' +
      '<div class="cover" style="background:' + grad(c.name + 'collection') + '"><span class="glyph">' + esc(glyph(c.name)) + '</span>' +
        '<button class="play-fab" aria-label="تشغيل"><svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z"/></svg></button></div>' +
      '<div class="card-title">' + esc(c.name) + '</div>' +
      '<div class="card-sub">' + n + ' أغنية</div></div>';
  }
  function cardForPlaylist(p) {
    return '<div class="card" data-go="#/playlist/' + p.id + '">' +
      '<div class="cover" style="background:' + grad(p.name + 'pl') + '"><span class="glyph">' + esc(glyph(p.name)) + '</span></div>' +
      '<div class="card-title">' + esc(p.name) + '</div>' +
      '<div class="card-sub">' + p.tracks.length + ' أغنية</div></div>';
  }

  function viewHome() {
    var all = artists();
    var tarab = CATALOG.filter(function (t) { return t.genre === 'طرب كلاسيكي'; }).slice(0, 10);
    var taqsim = CATALOG.filter(function (t) { return t.genre === 'تقسيم وآلات' || t.genre === 'رقص شرقي'; });
    var rare = CATALOG.filter(function (t) { return /نادر/.test(t.title); }).slice(0, 10);

    return '' +
      '<section class="hero">' +
        '<h1>موسيقى عربية، بجودة عالية ومجانًا</h1>' +
        '<p>' + CATALOG.length + ' تسجيلًا أصليًا من أسطوانات نادرة وموسيقى مرخّصة للاستخدام الحر — تشغيل مباشر، تحميل، وقوائم تشغيل خاصة بك. كل الأغاني هنا مجانية وقانونية.</p>' +
        '<div class="hero-actions">' +
          '<button class="btn" id="heroPlay"><svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M7 4l13 8-13 8z"/></svg> شغّل الآن</button>' +
          '<a class="btn ghost" href="#/playlist/c-tarab">طرب كلاسيكي</a>' +
          '<a class="btn ghost" href="#/search">ابحث عن مطرب</a>' +
        '</div>' +
      '</section>' +

      '<section class="section"><div class="section-head"><h2>المطربون</h2>' +
        '<a class="more" href="#/library">الكل</a></div>' +
        '<div class="row">' + all.slice(0, 8).map(cardForArtist).join('') + '</div></section>' +

      '<section class="section"><div class="section-head"><h2>طرب كلاسيكي</h2>' +
        '<a class="more" href="#/playlist/c-tarab">الكل</a></div>' +
        '<div class="row">' + tarab.map(function (t) { return cardForTrack(t, 'c-tarab'); }).join('') + '</div></section>' +

      '<section class="section"><div class="section-head"><h2>تقسيم وآلات</h2>' +
        '<a class="more" href="#/playlist/c-taqsim">الكل</a></div>' +
        '<div class="row">' + taqsim.map(function (t) { return cardForTrack(t, 'c-taqsim'); }).join('') + '</div></section>' +

      '<section class="section"><div class="section-head"><h2>قوائم جاهزة</h2></div>' +
        '<div class="row">' + COLLECTIONS.map(cardForCollection).join('') + '</div></section>' +

      '<section class="section"><div class="section-head"><h2>أسطوانات نادرة</h2>' +
        '<a class="more" href="#/playlist/c-rare">الكل</a></div>' +
        '<div class="row">' + rare.map(function (t) { return cardForTrack(t, 'c-rare'); }).join('') + '</div></section>';
  }

  function viewSearch(q) {
    q = (q || '').trim();
    var pool = CATALOG;
    var hits = q ? pool.filter(function (t) {
      var s = (t.title + ' ' + t.artist + ' ' + t.album).toLowerCase();
      return q.toLowerCase().split(/\s+/).every(function (w) { return s.indexOf(w) >= 0; });
    }) : pool.slice(0, 20);
    var artistHits = artists().filter(function (a) { return !q || a.name.indexOf(q) >= 0; });

    return '' +
      '<div class="page-head"><div class="kicker">بحث</div>' +
      '<h1>' + (q ? 'نتائج: ' + esc(q) : 'كل الأغاني') + '</h1>' +
      '<p>' + hits.length + ' أغنية' + (q ? '' : ' — اكتب في صندوق البحث بالأعلى') + '</p></div>' +
      (q && artistHits.length ? '<div class="pill-row">' + artistHits.map(function (a) {
        return '<a class="pill" href="#/artist/' + encodeURIComponent(a.name) + '">' + esc(a.name) + '</a>';
      }).join('') + '</div>' : '') +
      trackList(hits, 'search');
  }

  function viewArtist(name) {
    var list = artistTracks(name);
    if (!list.length) return '<div class="empty">لا يوجد مطرب بهذا الاسم.</div>';
    var total = list.reduce(function (s, t) { return s + t.duration; }, 0);
    return '' +
      '<div class="artist-head">' + coverEl(name) +
        '<div class="artist-meta"><div class="kicker">مطرب</div>' +
        '<h1>' + esc(name) + '</h1>' +
        '<p>' + list.length + ' أغنية · ' + Math.round(total / 60) + ' دقيقة · تسجيلات مجانية وقانونية</p></div>' +
      '</div>' +
      '<div class="hero-actions" style="margin-bottom:22px">' +
        '<button class="btn" data-play-artist="' + esc(name) + '">' +
        '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M7 4l13 8-13 8z"/></svg> شغّل الكل</button>' +
        '<button class="btn ghost" data-shuffle-artist="' + esc(name) + '">تشغيل عشوائي</button>' +
      '</div>' +
      trackList(list, 'artist:' + name);
  }

  function viewPlaylist(id) {
    var list = collectionTracks(id);
    var name = collectionName(id);
    var c = COLLECTIONS.filter(function (x) { return x.id === id; })[0];
    var isUser = !c;
    return '' +
      '<div class="page-head"><div class="kicker">' + (isUser ? 'قائمتي' : 'قائمة جاهزة') + '</div>' +
      '<h1>' + esc(name) + '</h1>' +
      '<p>' + list.length + ' أغنية · ' + Math.round(list.reduce(function (s, t) { return s + t.duration; }, 0) / 60) + ' دقيقة' +
      (c && c.desc ? ' · ' + esc(c.desc) : '') + '</p></div>' +
      '<div class="hero-actions" style="margin-bottom:22px">' +
        '<button class="btn" data-play-collection="' + esc(id) + '">' +
        '<svg viewBox="0 0 24 24" fill="currentColor" stroke="none"><path d="M7 4l13 8-13 8z"/></svg> شغّل القائمة</button>' +
        (isUser ? '<button class="btn ghost" data-rename-playlist="' + esc(id) + '">إعادة تسمية</button>' +
                  '<button class="btn ghost" data-delete-playlist="' + esc(id) + '">حذف القائمة</button>' : '') +
      '</div>' +
      (list.length ? trackList(list, id) : '<div class="empty">القائمة فاضية — اضغط «+» على أي أغنية لإضافتها.</div>');
  }

  function viewLibrary() {
    var liked = state.likes.map(function (id) { return byId[id]; }).filter(Boolean);
    var recent = state.recent.map(function (id) { return byId[id]; }).filter(Boolean);
    return '' +
      '<div class="page-head"><div class="kicker">مكتبتي</div><h1>مكتبتك</h1>' +
      '<p>' + liked.length + ' أغنية أعجبتك · ' + state.playlists.length + ' قائمة خاصة</p></div>' +

      '<section class="section"><div class="section-head"><h2>قوائمي</h2>' +
        '<button class="pill" id="newPlaylistBtn2">+ قائمة جديدة</button></div>' +
        (state.playlists.length ? '<div class="row">' + state.playlists.map(cardForPlaylist).join('') + '</div>'
          : '<div class="empty">لا توجد قوائم بعد. اضغط «+ قائمة جديدة» ثم أضف الأغاني من زر «+» بجانب كل أغنية.</div>') +
      '</section>' +

      '<section class="section"><div class="section-head"><h2>أعجبني</h2></div>' +
        (liked.length ? trackList(liked, 'liked') : '<div class="empty">لم تُعجب بأغنية بعد — اضغط القلب بجانب أي أغنية.</div>') +
      '</section>' +

      '<section class="section"><div class="section-head"><h2>سمعتها قريبًا</h2></div>' +
        (recent.length ? trackList(recent, 'recent') : '<div class="empty">لم تشغّل شيئًا بعد.</div>') +
      '</section>';
  }

  function viewCredits() {
    var src = {};
    CATALOG.forEach(function (t) {
      var k = t.license || 'غير محدد';
      src[k] = (src[k] || 0) + 1;
    });
    return '' +
      '<div class="page-head"><div class="kicker">المصادر</div><h1>المصادر والتراخيص</h1>' +
      '<p>كل موسيقى «نغم» من مصادر مجانية وقانونية، وكل تسجيل مسجّل اسمه ورخصته هنا. لا يوجد أي محتوى مقرصن.</p></div>' +
      '<div class="note">' +
        '<strong>ليه مفيش أغاني حديثة لمطربين مشهورين؟</strong>' +
        '<p>لأن مفيش مصدر مجاني وقانوني لأغانيهم. الأغاني التجارية الحديثة ملك شركات الإنتاج، ومينفعش تتضاف للتطبيق إلا بترخيص مدفوع. عشان كده مكتبة «نغم» كلها تسجيلات كلاسيكية أصلية من أسطوانات 78 لفة (أسمهان، محمد عبد الوهاب، فريد الأطرش، صباح، سهام رفقي، تقسيمات الحاج إبراهيم…) من عشرينيات وأربعينيات القرن الماضي، وتسجيلات نادرة مالهاش نسخة على الإنترنت — كلها ملكية عامة أو مرخّصة Creative Commons، ومجانية بالكامل.</p>' +
        '<p>أي أغنية تنزّلها من هنا قانونية 100%، وتقدر تستخدمها وتشاركها.</p>' +
      '</div>' +
      '<div class="credit-list">' +
        '<div class="credit"><div><div class="c-name">Internet Archive — مجموعة أسطوانات 78 لفة</div>' +
        '<div class="c-src">تسجيلات عربية من عشرينيات وأربعينيات القرن الماضي، ملكية عامة أو مرخّصة Creative Commons.</div></div>' +
        '<a href="https://archive.org/details/78rpm" target="_blank" rel="noopener">archive.org</a></div>' +
        Object.keys(src).map(function (k) {
          return '<div class="credit"><div><div class="c-name">' + esc(k) + '</div>' +
            '<div class="c-src">' + src[k] + ' تسجيلًا</div></div></div>';
        }).join('') +
      '</div>' +
      '<section class="section" style="margin-top:26px"><div class="section-head"><h2>تفاصيل كل أغنية</h2></div>' +
      '<div class="credit-list">' + CATALOG.map(function (t) {
        return '<div class="credit"><div><div class="c-name">' + esc(t.title) + ' — ' + esc(t.artist) + '</div>' +
          '<div class="c-src">' + esc(t.license) + (t.year ? ' · ' + esc(t.year) : '') + '</div></div>' +
          '<a href="' + esc(t.sourceUrl) + '" target="_blank" rel="noopener">المصدر</a></div>';
      }).join('') + '</div></section>';
  }

  /* ---------------- router ---------------- */
  function route() {
    var h = location.hash.replace(/^#/, '') || '/';
    var view = $('#view');
    var parts = h.split('/').filter(Boolean);
    var html = '';

    if (parts[0] === 'artist') html = viewArtist(decodeURIComponent(parts[1] || ''));
    else if (parts[0] === 'playlist') html = viewPlaylist(parts[1] || '');
    else if (parts[0] === 'search') {
      var q = '';
      var qi = h.indexOf('?q=');
      if (qi >= 0) q = decodeURIComponent(h.slice(qi + 3));
      html = viewSearch(q);
      var si = $('#searchInput');
      if (document.activeElement !== si) si.value = q;
    }
    else if (parts[0] === 'library') html = viewLibrary();
    else if (parts[0] === 'credits') html = viewCredits();
    else html = viewHome();

    view.innerHTML = html;
    view.scrollTop = 0;
    $('#main').scrollTop = 0;

    var r = parts[0] || 'home';
    $$('.nav-item').forEach(function (a) { a.classList.toggle('active', a.dataset.route === r); });
    $$('.tabbar a').forEach(function (a) { a.classList.toggle('active', a.dataset.route === r); });
    renderPlaylistSidebar();
    markPlayingRow();
  }

  /* ---------------- playlist sidebar ---------------- */
  function renderPlaylistSidebar() {
    var box = $('#playlistList');
    var items = COLLECTIONS.slice(0, 3).map(function (c) {
      return '<div class="pl-item" data-go="#/playlist/' + c.id + '"><span class="pl-dot"></span><span>' + esc(c.name) + '</span></div>';
    }).join('');
    items += state.playlists.map(function (p) {
      return '<div class="pl-item" data-go="#/playlist/' + p.id + '"><span class="pl-dot"></span><span>' + esc(p.name) + '</span></div>';
    }).join('');
    box.innerHTML = items + (state.playlists.length ? '' : '<div class="pl-empty">أنشئ قائمتك الأولى بزر «+» بالأعلى.</div>');
  }

  /* ---------------- queue drawer ---------------- */
  function renderQueue() {
    var body = $('#queueBody');
    if (!state.queue.length) { body.innerHTML = '<div class="empty">القائمة فاضية.</div>'; return; }
    body.innerHTML = state.queue.map(function (id, i) {
      var t = byId[id];
      if (!t) return '';
      return '<div class="q-item" data-qi="' + i + '" data-id="' + id + '">' +
        '<div class="mini-cover" style="background:' + grad(t.artist) + '">' + esc(glyph(t.artist)) + '</div>' +
        '<div class="q-meta"><div class="q-title">' + esc(t.title) + '</div>' +
        '<div class="q-artist">' + esc(t.artist) + '</div></div>' +
        '<span class="t-dur">' + fmt(t.duration) + '</span></div>';
    }).join('');
  }

  /* ---------------- actions ---------------- */
  function toggleLike(id) {
    var i = state.likes.indexOf(id);
    if (i >= 0) state.likes.splice(i, 1); else state.likes.push(id);
    save();
    renderNowPlaying();
    route();
    toast(i >= 0 ? 'أُزيلت من «أعجبني»' : 'أُضيفت إلى «أعجبني»');
  }

  function download(t) {
    if (!t) return;
    toast('جاري تحميل «' + t.title + '»…');
    fetch(t.stream, { mode: 'cors' })
      .then(function (r) { if (!r.ok) throw 0; return r.blob(); })
      .then(function (b) {
        var a = document.createElement('a');
        a.href = URL.createObjectURL(b);
        a.download = (t.artist + ' - ' + t.title + '.mp3').replace(/[\\/:*?"<>|]/g, '');
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 8000);
        toast('تم التحميل');
      })
      .catch(function () {
        window.open(t.stream, '_blank', 'noopener');
        toast('فتحنا الملف في تبويب جديد — احفظه من هناك');
      });
  }

  function addToPlaylist(id) {
    if (!state.playlists.length) {
      openModal('قائمة جديدة', '', function (name) {
        if (!name) return;
        var p = { id: 'p' + Date.now(), name: name, tracks: [id] };
        state.playlists.push(p);
        save(); renderPlaylistSidebar(); route();
        toast('أُنشئت «' + name + '» وأُضيفت الأغنية');
      });
      return;
    }
    var names = state.playlists.map(function (p, i) { return (i + 1) + ') ' + p.name; }).join('   ');
    var choice = window.prompt('أضف إلى أي قائمة؟ اكتب الرقم:\n' + names + '\nأو اكتب اسمًا جديدًا:', '1');
    if (!choice) return;
    var n = parseInt(choice, 10);
    var p;
    if (!isNaN(n) && state.playlists[n - 1]) p = state.playlists[n - 1];
    else { p = { id: 'p' + Date.now(), name: choice.trim(), tracks: [] }; state.playlists.push(p); }
    if (p.tracks.indexOf(id) < 0) p.tracks.push(id);
    save(); renderPlaylistSidebar(); route();
    toast('أُضيفت إلى «' + p.name + '»');
  }

  /* ---------------- modal ---------------- */
  var modalCb = null;
  function openModal(title, value, cb) {
    $('#modalTitle').textContent = title;
    $('#modalInput').value = value || '';
    $('#modalBack').hidden = false;
    modalCb = cb;
    setTimeout(function () { $('#modalInput').focus(); }, 40);
  }
  function closeModal() { $('#modalBack').hidden = true; modalCb = null; }
  $('#modalCancel').onclick = closeModal;
  $('#modalOk').onclick = function () {
    var v = $('#modalInput').value.trim();
    var cb = modalCb;
    closeModal();
    if (cb) cb(v);
  };
  $('#modalInput').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') $('#modalOk').click();
  });

  /* ---------------- events ---------------- */
  document.addEventListener('click', function (e) {
    var go = e.target.closest('[data-go]');
    if (go) { location.hash = go.dataset.go; return; }

    var track = e.target.closest('.track');
    if (track) {
      var id = track.dataset.id;
      var actBtn = e.target.closest('[data-act]');
      var t = byId[id];
      if (actBtn) {
        e.stopPropagation();
        var act = actBtn.dataset.act;
        if (act === 'like') toggleLike(id);
        else if (act === 'download') download(t);
        else if (act === 'add') addToPlaylist(id);
        return;
      }
      var listId = track.dataset.list || '';
      var list = listId.indexOf('artist:') === 0
        ? artistTracks(listId.slice(7))
        : collectionTracks(listId);
      if (!list.length) list = CATALOG;
      playTrack(t, list);
      return;
    }

    var card = e.target.closest('.card[data-track]');
    if (card) {
      var ct = byId[card.dataset.track];
      var cl = card.dataset.list === 'c-taqsim'
        ? CATALOG.filter(function (x) { return x.genre === 'تقسيم وآلات' || x.genre === 'رقص شرقي'; })
        : collectionTracks(card.dataset.list);
      playTrack(ct, cl.length ? cl : CATALOG);
      return;
    }

    var pa = e.target.closest('[data-play-artist]');
    if (pa) { var al = artistTracks(pa.dataset.playArtist); playTrack(al[0], al); return; }
    var sa = e.target.closest('[data-shuffle-artist]');
    if (sa) {
      var sl = artistTracks(sa.dataset.shuffleArtist);
      state.shuffle = true; $('#shuffleBtn').classList.add('active');
      playTrack(sl[Math.floor(Math.random() * sl.length)], sl);
      return;
    }
    var pc = e.target.closest('[data-play-collection]');
    if (pc) { var cl2 = collectionTracks(pc.dataset.playCollection); if (cl2.length) playTrack(cl2[0], cl2); return; }

    var rp = e.target.closest('[data-rename-playlist]');
    if (rp) {
      var pid = rp.dataset.renamePlaylist;
      var pl = state.playlists.filter(function (x) { return x.id === pid; })[0];
      openModal('إعادة تسمية', pl ? pl.name : '', function (v) {
        if (pl && v) { pl.name = v; save(); route(); }
      });
      return;
    }
    var dp = e.target.closest('[data-delete-playlist]');
    if (dp) {
      var did = dp.dataset.deletePlaylist;
      state.playlists = state.playlists.filter(function (x) { return x.id !== did; });
      save(); location.hash = '#/library'; route();
      toast('حُذفت القائمة');
      return;
    }

    var qi = e.target.closest('.q-item');
    if (qi) {
      state.index = parseInt(qi.dataset.qi, 10);
      save(); loadCurrent(true);
      return;
    }
  });

  document.addEventListener('click', function (e) {
    if (e.target.closest('#heroPlay')) {
      playTrack(CATALOG[0], CATALOG);
    }
    if (e.target.closest('#newPlaylistBtn') || e.target.closest('#newPlaylistBtn2')) {
      openModal('قائمة جديدة', '', function (name) {
        if (!name) return;
        state.playlists.push({ id: 'p' + Date.now(), name: name, tracks: [] });
        save(); renderPlaylistSidebar(); route();
        toast('أُنشئت «' + name + '»');
      });
    }
  });

  $('#playBtn').addEventListener('click', togglePlay);
  $('#nextBtn').addEventListener('click', function () { next(false); });
  $('#prevBtn').addEventListener('click', prev);
  $('#shuffleBtn').addEventListener('click', function () {
    state.shuffle = !state.shuffle;
    this.classList.toggle('active', state.shuffle);
    save();
    toast(state.shuffle ? 'التشغيل العشوائي مفعّل' : 'التشغيل العشوائي متوقف');
  });
  $('#repeatBtn').addEventListener('click', function () {
    state.repeat = state.repeat === 'off' ? 'all' : state.repeat === 'all' ? 'one' : 'off';
    this.classList.toggle('active', state.repeat !== 'off');
    save();
    toast(state.repeat === 'off' ? 'التكرار متوقف' : state.repeat === 'all' ? 'تكرار القائمة' : 'تكرار الأغنية');
  });
  $('#npLike').addEventListener('click', function () {
    var t = current(); if (t) toggleLike(t.id);
  });
  $('#downloadBtn').addEventListener('click', function () { download(current()); });
  $('#muteBtn').addEventListener('click', function () {
    state.muted = !state.muted;
    audio.volume = state.muted ? 0 : state.volume;
    save();
  });
  $('#volume').addEventListener('input', function () {
    state.volume = this.value / 100;
    state.muted = false;
    audio.volume = state.volume;
    this.style.background = 'linear-gradient(90deg,var(--gold) 0%,var(--gold) ' + this.value + '%,rgba(255,255,255,.16) ' + this.value + '%)';
    save();
  });
  $('#queueBtn').addEventListener('click', function () {
    $('#queue').classList.toggle('open');
  });
  $('#queueClose').addEventListener('click', function () { $('#queue').classList.remove('open'); });

  var prog = $('#progress');
  function seekFromEvent(e) {
    var r = prog.getBoundingClientRect();
    var x = (e.touches ? e.touches[0].clientX : e.clientX) - r.left;
    // RTL: visual left is the end of the bar
    var pct = 1 - Math.min(1, Math.max(0, x / r.width));
    if (audio.duration) audio.currentTime = pct * audio.duration;
  }
  var dragging = false;
  prog.addEventListener('pointerdown', function (e) { dragging = true; seekFromEvent(e); });
  window.addEventListener('pointermove', function (e) { if (dragging) seekFromEvent(e); });
  window.addEventListener('pointerup', function () { dragging = false; });

  $('#searchInput').addEventListener('input', function () {
    var q = this.value.trim();
    if (q) location.hash = '#/search?q=' + encodeURIComponent(q);
    else if (location.hash.indexOf('#/search') === 0) location.hash = '#/search';
  });
  $('#searchInput').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') this.blur();
  });
  $('#backBtn').addEventListener('click', function () { history.back(); });
  $('#fwdBtn').addEventListener('click', function () { history.forward(); });

  document.addEventListener('keydown', function (e) {
    if (e.target.tagName === 'INPUT') return;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    else if (e.code === 'ArrowRight') { audio.currentTime = Math.max(0, audio.currentTime - 5); }
    else if (e.code === 'ArrowLeft') { audio.currentTime = Math.min(audio.duration || 0, audio.currentTime + 5); }
  });

  window.addEventListener('hashchange', route);

  /* ---------------- boot ---------------- */
  load();
  $('#volume').value = Math.round(state.volume * 100);
  $('#volume').style.background = 'linear-gradient(90deg,var(--gold) 0%,var(--gold) ' + Math.round(state.volume * 100) + '%,rgba(255,255,255,.16) ' + Math.round(state.volume * 100) + '%)';
  audio.volume = state.volume;
  $('#shuffleBtn').classList.toggle('active', state.shuffle);
  $('#repeatBtn').classList.toggle('active', state.repeat !== 'off');
  route();
  if (state.queue.length && state.index >= 0) {
    var t = current();
    if (t) { audio.src = t.stream; renderNowPlaying(); renderQueue(); }
  } else {
    renderQueue();
  }

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('sw.js').catch(function () {});
    });
  }
})();
