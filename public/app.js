// ===== Helper =====
const $app = document.getElementById('app');
const $nav = document.getElementById('nav');
const $toast = document.getElementById('toast');

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeUrl = (u) => (/^https?:\/\//i.test(u || '') ? u : '');

const store = {
  get token() { return localStorage.getItem('token'); },
  get user() { try { return JSON.parse(localStorage.getItem('user')); } catch { return null; } },
  set(token, user) { localStorage.setItem('token', token); localStorage.setItem('user', JSON.stringify(user)); },
  clear() { localStorage.removeItem('token'); localStorage.removeItem('user'); },
};
const isAdmin = () => store.user?.role === 'admin';

let toastTimer;
function toast(msg, type = 'success') {
  $toast.textContent = msg;
  $toast.className = `toast ${type}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $toast.classList.add('hidden'), 3000);
}

async function api(path, { method = 'GET', body } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (store.token) headers.Authorization = `Bearer ${store.token}`;
  const res = await fetch(`/api${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && store.token) {
      store.clear();
      renderNav();
    }
    const err = new Error(data.error || `Error ${res.status}`);
    err.details = data.details;
    throw err;
  }
  return data;
}

const errText = (e) => [e.message, ...(e.details || [])].join('\n');

function renderNav() {
  const u = store.user;
  $nav.innerHTML = u
    ? `${isAdmin() ? '<a class="btn small" href="#/admin/manga/new">+ Tambah Manga</a>' : ''}
       <span class="muted">Halo, ${esc(u.name)} (${esc(u.role)})</span>
       <button class="btn small" id="logout">Keluar</button>`
    : `<a class="btn small" href="#/login">Masuk</a>
       <a class="btn small primary" href="#/register">Daftar</a>`;
  document.getElementById('logout')?.addEventListener('click', () => {
    store.clear();
    renderNav();
    toast('Anda telah keluar');
    location.hash = '#/';
  });
}

const statusLabel = { ongoing: 'Berjalan', completed: 'Tamat', hiatus: 'Hiatus' };
const statusEn = { ongoing: 'Ongoing', completed: 'Completed', hiatus: 'Hiatus' };
const bulan = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
const fmtDate = (s) => {
  const d = new Date(String(s).replace(' ', 'T') + 'Z');
  return isNaN(d) ? '-' : `${bulan[d.getUTCMonth()]} ${d.getUTCDate()}, ${d.getUTCFullYear()}`;
};
const fmtNum = (n) => {
  n = Number(n) || 0;
  if (n >= 1e6) return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1e3) return `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}K`;
  return String(n);
};
const starsHtml = (rating) => {
  const pct = Math.max(0, Math.min(100, ((Number(rating) || 0) / 10) * 100));
  return `<span class="stars" aria-label="Rating ${esc(rating ?? 0)} dari 10">☆☆☆☆☆<span class="stars-fill" style="width:${pct}%">★★★★★</span></span>`;
};
// Local editions are tied to the exact source artwork so a future cover change is respected.
const localCovers = new Map([
  ['queen-bee/66dcd9538eb3a.jpg', 'queen-bee'],
  ['circles/66dcb32d5b5cd.jpg', 'circles'],
  ['ayah-mertua-meniduri-semuanya/6aea08cf9c033.jpg', 'ayah-mertua-meniduri-semuanya'],
  ['my-kingdom/66dcc7d89be76.jpg', 'my-kingdom'],
  ['seks-pengakuan/6b1041168572b.jpg', 'seks-pengakuan'],
  ['sexy-desserts/6a4c5aa8155eb.jpg', 'sexy-desserts'],
]);
function displayCover(url) {
  const prefix = 'https://manhwadesu.email/wp-content/uploads/images/thumbs/';
  const local = url?.startsWith(prefix) && localCovers.get(url.slice(prefix.length));
  return local ? `/covers/${local}.jpg` : safeUrl(url);
}
const coverHtml = (m, cls = 'cover') =>
  displayCover(m.cover_url)
    ? `<img class="${cls}" src="${esc(displayCover(m.cover_url))}" alt="${esc(m.title)}" loading="lazy" referrerpolicy="no-referrer" />`
    : `<div class="${cls} placeholder">📖</div>`;

// ===== Views =====
const phoneLayout = window.matchMedia('(max-width: 700px)');
let popularRequest;
function flagHtml(m) {
  const flag = { Manhwa: 'kr', Manga: 'jp', Manhua: 'cn' }[m.type];
  return flag ? `<img class="shelf-flag" src="https://flagcdn.com/w40/${flag}.png" alt="${esc(m.type)}" loading="lazy">` : '';
}
function shelfCard(m) {
  return `<a class="popular-card" href="#/manga/${m.id}">
    <div class="shelf-cover">${coverHtml(m)}
      ${flagHtml(m)}
      <div class="shelf-meta"><span>${esc(m.type)} · <b>★</b>${m.rating == null ? '—' : Number(m.rating).toFixed(1)}</span>
      <span>${m.latest_chapter == null ? 'Belum ada chapter' : 'Chapter ' + esc(m.latest_chapter)}</span></div>
    </div><strong>${esc(m.title)}</strong></a>`;
}
async function showMobilePopular() {
  if (!phoneLayout.matches || document.querySelector('.mobile-home').hidden) return;
  const shelf = document.querySelector('.mobile-popular');
  try {
    popularRequest ??= api('/manga?sort=today&limit=8');
    const { data } = await popularRequest;
    shelf.querySelector('.popular-track').innerHTML = data.map(shelfCard).join('');
    shelf.hidden = !data.length;
  } catch {
    shelf.hidden = true;
  } finally {
    popularRequest = null;
  }
}
phoneLayout.addEventListener('change', showMobilePopular);

async function showMobileUpdates() {
  const list = document.querySelector('.update-list');
  if (!list || !phoneLayout.matches || list.dataset.loading) return;
  list.dataset.loading = 'true';
  try {
    const { data } = await api('/manga?sort=updated&limit=12');
    list.innerHTML = data.map(m => `<article class="update-row">
      <a class="shelf-cover" href="#/manga/${m.id}" aria-label="${esc(m.title)}">${coverHtml(m)}${flagHtml(m)}</a>
      <div class="update-info">
        <a class="update-title" href="#/manga/${m.id}">${esc(m.title)}</a>
        <a class="update-chapter" href="#/manga/${m.id}/chapter/${m.latest_chapter}">Chapter ${esc(m.latest_chapter)}</a>
        <span class="update-score">${m.rating == null ? 'Belum ada rating' : 'Rating: ' + Number(m.rating).toFixed(1) + '/10 <b>★</b>'}</span>
        ${m.is_color ? '<span class="update-color">Berwarna</span>' : ''}
      </div>
    </article>`).join('') || 'Belum ada update chapter.';
  } catch {
    delete list.dataset.loading;
    list.textContent = 'Update chapter belum dapat dimuat.';
  }
}
phoneLayout.addEventListener('change', showMobileUpdates);

async function viewList(params) {
  const q = params.get('q') || '';
  const genre = params.get('genre') || '';
  const status = params.get('status') || '';
  const page = parseInt(params.get('page')) || 1;
  const labels = { today: 'Terpopuler hari ini', popular: 'Komik Populer', rating: 'Rating Tertinggi', new: 'Komik Baru' };
  const heading = labels[params.get('sort')] || params.get('type') || statusLabel[status] ||
    (params.get('filter') === 'genre' ? 'Cari berdasarkan genre' : 'Daftar Manga');

  $app.innerHTML = `
    <h1>${esc(heading)}</h1>
    <form class="filters" id="filter">
      <input name="q" placeholder="Cari judul / penulis…" value="${esc(q)}" />
      <input name="genre" placeholder="Genre (mis. action)" value="${esc(genre)}" />
      <select name="status">
        <option value="">Semua status</option>
        ${Object.entries(statusLabel).map(([k, v]) => `<option value="${k}" ${k === status ? 'selected' : ''}>${v}</option>`).join('')}
      </select>
      <button class="btn primary">Cari</button>
    </form>
    <div id="list" class="muted">Memuat…</div>`;

  document.getElementById('filter').addEventListener('submit', (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const p = new URLSearchParams(params);
    p.delete('page');
    for (const [k, v] of fd) {
      if (String(v).trim()) p.set(k, String(v).trim());
      else p.delete(k);
    }
    location.hash = `#/komik?${p}`;
  });

  const qs = new URLSearchParams({ page, limit: 12 });
  if (q) qs.set('q', q);
  if (genre) qs.set('genre', genre);
  if (status) qs.set('status', status);
  for (const key of ['sort', 'type']) if (params.has(key)) qs.set(key, params.get(key));
  if (params.get('filter') === 'genre') document.querySelector('#filter [name="genre"]').focus();
  const $list = document.getElementById('list');
  const { data, meta } = await api(`/manga?${qs}`);
  if (!$list.isConnected) return;

  if (!data.length) {
    $list.className = 'empty';
    $list.textContent = 'Tidak ada manga ditemukan.';
    return;
  }
  const link = (p) => {
    const x = new URLSearchParams(params);
    x.set('page', p);
    return `#/komik?${x}`;
  };
  $list.className = '';
  $list.innerHTML = `
    ${document.querySelector('.mobile-home').hidden ? '' : `<section class="mobile-latest" aria-labelledby="latest-title">
      <div class="shelf-heading"><h2 id="latest-title">Komik Terbaru</h2><a href="#/komik?sort=new" aria-label="Lihat semua komik terbaru">→</a></div>
      <div class="popular-track">${data.map(shelfCard).join('')}</div></section>
      <section class="mobile-updates" aria-labelledby="updates-title">
        <div class="shelf-heading"><h2 id="updates-title">Update terbaru</h2></div>
        <div class="update-list">Memuat…</div>
      </section>`}
    <div class="grid">
      ${data.map((m) => `
        <a class="card" href="#/manga/${m.id}">
          ${coverHtml(m)}
          <div class="info">
            <div class="title">${esc(m.title)}</div>
            <div class="author">${esc(m.author)}</div>
            <div class="rel-rate">${m.rating == null ? 'Belum ada rating' : starsHtml(m.rating) + ' ' + Number(m.rating).toFixed(1) + '/10'}</div>
            <span class="badge ${esc(m.status)}">${esc(statusLabel[m.status] || m.status)}</span>
          </div>
        </a>`).join('')}
    </div>
    <div class="pager">
      ${meta.page > 1 ? `<a class="btn" href="${link(meta.page - 1)}">‹ Sebelumnya</a>` : ''}
      <span class="muted">Halaman ${meta.page} / ${meta.totalPages} (${meta.total} manga)</span>
      ${meta.page < meta.totalPages ? `<a class="btn" href="${link(meta.page + 1)}">Berikutnya ›</a>` : ''}
    </div>`;
  void showMobileUpdates();
}

async function viewDetail(id, countView = true) {
  const [m, chapters, bm] = await Promise.all([
    api(`/manga/${id}${countView ? '' : '?view=0'}`),
    api(`/manga/${id}/chapters`),
    store.token ? api(`/manga/${id}/bookmark`).catch(() => ({ bookmarked: false })) : { bookmarked: false },
  ]);
  let bookmarked = bm.bookmarked;
  let followedBy = m.followed_by;
  $app.innerHTML = `
    <div class="hero">
      <div class="hero-bg" id="hero-bg"></div>
      <div class="hero-fade"></div>
    </div>
    <div class="detail">
      <aside class="side">
        <div class="cover-wrap">
          ${coverHtml(m)}
          ${m.is_color ? '<span class="tag-color">🎨 WARNA</span>' : ''}
        </div>
        <div class="side-actions">
          <button class="btn-bookmark bm-toggle" id="bookmark"></button>
          <button class="btn-heart bm-toggle" id="heart" aria-label="Favorit" title="Favorit">
            <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor"><path d="M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z"/></svg>
          </button>
        </div>
        <div class="followed" id="followed">Followed by ${followedBy.toLocaleString('id-ID')} people</div>
        <div class="rating">${starsHtml(m.rating)}<span class="score">${m.rating != null ? Number(m.rating).toFixed(1) : '-'}</span></div>
        <div class="info">
          <div class="info-row"><span>Status</span><span>${esc(statusEn[m.status] || m.status)}</span></div>
          <div class="info-row"><span>Type</span><span>${esc(m.type)}</span></div>
          <div class="info-row"><span>Released</span><span>${esc(m.released ?? '-')}</span></div>
          <div class="info-row"><span>Author</span><span>${esc(m.author || '-')}</span></div>
          <div class="info-row"><span>Artist</span><span>${esc(m.artist || '-')}</span></div>
          <div class="info-row"><span>Posted By</span><span>${esc(m.posted_by)}</span></div>
          <div class="info-row"><span>Posted On</span><span>${fmtDate(m.created_at)}</span></div>
          <div class="info-row"><span>Updated On</span><span>${fmtDate(m.updated_at)}</span></div>
          <div class="info-row"><span>Views</span><span>${fmtNum(m.views)}</span></div>
        </div>
      </aside>
      <div class="main">
        <h1 class="m-title">${esc(m.title)}</h1>
        <div class="m-genres">${m.genres.map((g) => `<a class="genre-pill" href="#/?genre=${encodeURIComponent(g)}">${esc(g)}</a>`).join('')}</div>
        <p class="m-desc">${esc(m.description) || '<span class="muted">Belum ada deskripsi.</span>'}</p>
        ${isAdmin() ? `
          <div class="actions">
            <a class="btn small" href="#/admin/manga/${m.id}/edit">Ubah</a>
            <a class="btn small" href="#/admin/manga/${m.id}/chapter-new">+ Chapter</a>
            <button class="btn small danger" id="del-manga">Hapus Manga</button>
          </div>` : ''}
      </div>
    </div>
  `;

  // ----- Panel chapter (bisa di-scroll + pencarian) -----
  const sorted = [...chapters].sort((a, b) => b.number - a.number);
  const chapterItem = (c) => `
    <li class="ch-item" data-num="${esc(c.number)}">
      <a class="ch-link" href="#/manga/${m.id}/chapter/${esc(c.number)}">
        <span class="ch-name">Chapter ${esc(c.number)}${c.title ? ` — ${esc(c.title)}` : ''}</span>
        <span class="ch-date">${fmtDate(c.created_at)}</span>
      </a>
      ${isAdmin() ? `<button class="btn small danger" data-del="${esc(c.number)}">Hapus</button>` : ''}
      <a class="ch-dl" href="#/manga/${m.id}/chapter/${esc(c.number)}" title="Baca chapter ${esc(c.number)}" aria-label="Baca chapter ${esc(c.number)}">
        <svg viewBox="0 0 24 24" width="28" height="28" fill="currentColor"><path d="M19.35 10.04A7.49 7.49 0 0 0 12 4C9.11 4 6.6 5.64 5.35 8.04A5.994 5.994 0 0 0 0 14c0 3.31 2.69 6 6 6h13c2.76 0 5-2.24 5-5 0-2.64-2.05-4.78-4.65-4.96zM17 13l-5 5-5-5h3V9h4v4h3z"/></svg>
      </a>
    </li>`;
  const chapterPanel = document.createElement('section');
  chapterPanel.className = 'chapter-panel';
  chapterPanel.innerHTML = `
    <h2 class="cp-title">Chapter ${esc(m.title)}</h2>
    <div class="cp-body">
      <input id="ch-search" class="cp-search" type="search" placeholder="Cari Chapter. Contoh: 25 atau 178" autocomplete="off" />
      ${sorted.length
        ? `<ul class="ch-list" id="ch-list">${sorted.map(chapterItem).join('')}</ul>
           <p class="empty hidden" id="ch-empty">Chapter tidak ditemukan.</p>`
        : '<p class="empty">Belum ada chapter.</p>'}
    </div>`;
  $app.querySelector('.detail > .main').appendChild(chapterPanel);

  // Banner: pakai banner_url; jika tidak ada, pakai cover yang di-blur
  const heroBg = document.getElementById('hero-bg');
  const banner = safeUrl(m.banner_url);
  const coverUrl = displayCover(m.cover_url);
  if (banner) {
    heroBg.style.backgroundImage = `url("${encodeURI(banner)}")`;
  } else if (coverUrl) {
    heroBg.style.backgroundImage = `url("${encodeURI(coverUrl)}")`;
    heroBg.classList.add('blur');
  } else {
    heroBg.classList.add('plain');
  }

  document.getElementById('ch-search').addEventListener('input', (e) => {
    const q = e.target.value.trim().toLowerCase();
    let shown = 0;
    chapterPanel.querySelectorAll('.ch-item').forEach((li) => {
      const ok = !q || li.dataset.num.toLowerCase().includes(q) || li.textContent.toLowerCase().includes(q);
      li.classList.toggle('hidden', !ok);
      if (ok) shown++;
    });
    document.getElementById('ch-empty')?.classList.toggle('hidden', shown > 0);
  });

  // ----- Series Terkait -----
  const related = document.createElement('section');
  related.className = 'related';
  $app.appendChild(related);
  api(`/manga/${m.id}/related`)
    .then(({ data }) => {
      if (!data.length) { related.remove(); return; }
      const flag = { Manga: 'jp', Manhwa: 'kr', Manhua: 'cn' };
      related.innerHTML = `
        <h2 class="cp-title">Series Terkait</h2>
        <div class="rel-grid">
          ${data.map((r) => `
            <a class="rel-card" href="#/manga/${r.id}">
              <div class="rel-cover">
                ${displayCover(r.cover_url)
                  ? `<img class="rel-img" src="${esc(displayCover(r.cover_url))}" alt="${esc(r.title)}" loading="lazy" referrerpolicy="no-referrer" />`
                  : '<div class="placeholder">📖</div>'}
                ${r.status === 'completed' ? '<span class="rel-ribbon">COMPLETED</span>' : ''}
                <img class="rel-flag" src="https://flagcdn.com/w40/${flag[r.type] || 'jp'}.png" alt="${esc(r.type)}" loading="lazy" />
                ${r.is_color ? '<span class="tag-color">🎨 WARNA</span>' : ''}
              </div>
              <div class="rel-title">${esc(r.title)}</div>
              <div class="rel-ch">${r.latest_chapter != null ? `Chapter ${esc(r.latest_chapter)}` : 'Belum ada chapter'}</div>
              <div class="rel-rate">${starsHtml(r.rating)}<span>${r.rating != null ? Number(r.rating).toFixed(1) : '-'}</span></div>
            </a>`).join('')}
        </div>`;
    })
    .catch(() => related.remove());

  const $bmBtn = document.getElementById('bookmark');
  const $heart = document.getElementById('heart');
  const paintBookmark = () => {
    $bmBtn.classList.toggle('active', bookmarked);
    $heart.classList.toggle('active', bookmarked);
    $bmBtn.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18" fill="${bookmarked ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M6 3h12v18l-6-4-6 4z"/></svg><span>${bookmarked ? 'Tersimpan' : 'Tambahkan ke Daftar'}</span>`;
    document.getElementById('followed').textContent = `Followed by ${followedBy.toLocaleString('id-ID')} people`;
  };
  paintBookmark();
  $app.querySelectorAll('.bm-toggle').forEach((btn) =>
    btn.addEventListener('click', async () => {
      if (!store.token) {
        toast('Masuk dulu untuk menyimpan bookmark', 'error');
        location.hash = '#/login';
        return;
      }
      $bmBtn.disabled = $heart.disabled = true;
      try {
        await api(`/manga/${m.id}/bookmark`, { method: bookmarked ? 'DELETE' : 'POST' });
        bookmarked = !bookmarked;
        followedBy += bookmarked ? 1 : -1;
        paintBookmark();
        toast(bookmarked ? 'Ditambahkan ke bookmark' : 'Dihapus dari bookmark');
      } catch (e) { toast(e.message, 'error'); }
      $bmBtn.disabled = $heart.disabled = false;
    })
  );

  document.getElementById('del-manga')?.addEventListener('click', async () => {
    if (!confirm(`Hapus manga "${m.title}" beserta semua chapter-nya?`)) return;
    try {
      await api(`/manga/${m.id}`, { method: 'DELETE' });
      toast('Manga dihapus');
      location.hash = '#/';
    } catch (e) { toast(e.message, 'error'); }
  });
  $app.querySelectorAll('[data-del]').forEach((b) =>
    b.addEventListener('click', async () => {
      if (!confirm(`Hapus chapter ${b.dataset.del}?`)) return;
      try {
        await api(`/manga/${m.id}/chapters/${b.dataset.del}`, { method: 'DELETE' });
        toast('Chapter dihapus');
        viewDetail(id, false);
      } catch (e) { toast(e.message, 'error'); }
    })
  );
}

async function viewBookmarks() {
  if (!store.token) {
    $app.innerHTML = '<p class="empty">Masuk dulu untuk melihat bookmark Anda. <a href="#/login">Masuk</a></p>';
    return;
  }
  const { data } = await api('/manga/bookmarks/mine');
  $app.innerHTML = `<h1>Bookmark Saya</h1>${
    data.length
      ? `<div class="grid">${data.map((m) => `
        <a class="card" href="#/manga/${m.id}">
          ${coverHtml(m)}
          <div class="info-card" style="padding:10px">
            <div class="title" style="font-weight:600;font-size:.95rem">${esc(m.title)}</div>
            <div class="muted" style="font-size:.8rem">${esc(m.author)}</div>
          </div>
        </a>`).join('')}</div>`
      : '<p class="empty">Belum ada bookmark.</p>'
  }`;
}

async function viewReader(id, number) {
  const [m, chapters, c] = await Promise.all([
    api(`/manga/${id}`),
    api(`/manga/${id}/chapters`),
    api(`/manga/${id}/chapters/${encodeURIComponent(number)}`),
  ]);
  const idx = chapters.findIndex((x) => x.number === c.number);
  const prev = chapters[idx - 1];
  const next = chapters[idx + 1];
  const nav = `
    <div class="reader-nav">
      ${prev ? `<a class="btn" href="#/manga/${m.id}/chapter/${prev.number}">‹ Chapter ${esc(prev.number)}</a>` : '<span></span>'}
      <a class="btn" href="#/manga/${m.id}">Daftar Chapter</a>
      ${next ? `<a class="btn" href="#/manga/${m.id}/chapter/${next.number}">Chapter ${esc(next.number)} ›</a>` : '<span></span>'}
    </div>`;
  const pages = c.pages.map(safeUrl).filter(Boolean);
  $app.innerHTML = `
    <div class="reader">
      <h2>${esc(m.title)} — Chapter ${esc(c.number)}${c.title ? `: ${esc(c.title)}` : ''}</h2>
      ${nav}
      ${pages.length
        ? pages.map((p, i) => `<img src="${esc(p)}" alt="Halaman ${i + 1}" loading="lazy" referrerpolicy="no-referrer" />`).join('')
        : '<p class="empty">Chapter ini belum memiliki halaman.</p>'}
      ${nav}
    </div>`;
  window.scrollTo(0, 0);
}

function viewAuth(mode) {
  const reg = mode === 'register';
  $app.innerHTML = `
    <div class="panel narrow">
      <h1>${reg ? 'Daftar' : 'Masuk'}</h1>
      <form id="auth">
        ${reg ? '<label>Nama</label><input name="name" required minlength="2" />' : ''}
        <label>Email</label><input name="email" type="email" required />
        <label>Password</label><input name="password" type="password" required ${reg ? 'minlength="8"' : ''} />
        <div class="actions"><button class="btn primary">${reg ? 'Daftar' : 'Masuk'}</button></div>
        <div class="error-text" id="err"></div>
      </form>
      <p class="muted">${reg ? 'Sudah punya akun? <a href="#/login">Masuk</a>' : 'Belum punya akun? <a href="#/register">Daftar</a>'}</p>
    </div>`;
  document.getElementById('auth').addEventListener('submit', async (e) => {
    e.preventDefault();
    const body = Object.fromEntries(new FormData(e.target));
    try {
      const { user, token } = await api(`/auth/${mode}`, { method: 'POST', body });
      store.set(token, user);
      renderNav();
      toast(`Selamat datang, ${user.name}`);
      location.hash = '#/';
    } catch (err) {
      document.getElementById('err').textContent = errText(err);
    }
  });
}

async function viewMangaForm(id) {
  if (!isAdmin()) return deny();
  const m = id
    ? await api(`/manga/${id}?view=0`)
    : { title: '', author: '', artist: '', description: '', status: 'ongoing', genres: [], cover_url: '', type: 'Manga', released: '', is_color: false };
  $app.innerHTML = `
    <div class="panel form-wide">
      <h1>${id ? 'Ubah Manga' : 'Tambah Manga'}</h1>
      <form id="mf">
        <label>Judul</label><input name="title" required value="${esc(m.title)}" />
        <label>Penulis</label><input name="author" required value="${esc(m.author)}" />
        <label>Artist</label><input name="artist" value="${esc(m.artist)}" />
        <label>Tipe</label>
        <select name="type">
          ${['Manga', 'Manhwa', 'Manhua'].map((t) => `<option ${t === m.type ? 'selected' : ''}>${t}</option>`).join('')}
        </select>
        <label>Tahun rilis</label><input name="released" type="number" min="1900" max="2100" value="${esc(m.released ?? '')}" />
        <label>Deskripsi</label><textarea name="description">${esc(m.description)}</textarea>
        <label>Status</label>
        <select name="status">
          ${Object.entries(statusLabel).map(([k, v]) => `<option value="${k}" ${k === m.status ? 'selected' : ''}>${v}</option>`).join('')}
        </select>
        <label>Genre (pisahkan dengan koma)</label><input name="genres" value="${esc(m.genres.join(', '))}" />
        <label>URL Cover (opsional)</label><input name="cover_url" type="url" value="${esc(m.cover_url || '')}" />
        <label>URL Banner (opsional)</label><input name="banner_url" type="url" value="${esc(m.banner_url || '')}" />
        <label class="check-row"><input type="checkbox" name="is_color" ${m.is_color ? 'checked' : ''} /> Berwarna (tampilkan label WARNA)</label>
        <div class="actions">
          <button class="btn primary">Simpan</button>
          <a class="btn" href="${id ? `#/manga/${id}` : '#/'}">Batal</a>
        </div>
        <div class="error-text" id="err"></div>
      </form>
    </div>`;
  document.getElementById('mf').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const body = {
      title: f.title.trim(),
      author: f.author.trim(),
      description: f.description,
      status: f.status,
      genres: f.genres.split(',').map((s) => s.trim()).filter(Boolean),
      cover_url: f.cover_url.trim() || null,
      banner_url: f.banner_url.trim() || null,
      artist: f.artist.trim(),
      type: f.type,
      released: f.released ? Number(f.released) : null,
      is_color: e.target.elements.is_color.checked,
    };
    try {
      const saved = await api(id ? `/manga/${id}` : '/manga', { method: id ? 'PUT' : 'POST', body });
      toast('Manga disimpan');
      location.hash = `#/manga/${saved.id}`;
    } catch (err) {
      document.getElementById('err').textContent = errText(err);
    }
  });
}

async function viewChapterForm(id) {
  if (!isAdmin()) return deny();
  const m = await api(`/manga/${id}`);
  $app.innerHTML = `
    <div class="panel form-wide">
      <h1>Tambah Chapter — ${esc(m.title)}</h1>
      <form id="cf">
        <label>Nomor chapter</label><input name="number" type="number" step="any" min="0.01" required />
        <label>Judul (opsional)</label><input name="title" />
        <label>URL halaman (satu URL per baris)</label>
        <textarea name="pages" style="min-height:160px" placeholder="https://contoh.com/1.jpg"></textarea>
        <div class="actions">
          <button class="btn primary">Simpan</button>
          <a class="btn" href="#/manga/${m.id}">Batal</a>
        </div>
        <div class="error-text" id="err"></div>
      </form>
    </div>`;
  document.getElementById('cf').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const body = {
      number: Number(f.number),
      title: f.title.trim(),
      pages: f.pages.split('\n').map((s) => s.trim()).filter(Boolean),
    };
    try {
      await api(`/manga/${id}/chapters`, { method: 'POST', body });
      toast('Chapter ditambahkan');
      location.hash = `#/manga/${id}`;
    } catch (err) {
      document.getElementById('err').textContent = errText(err);
    }
  });
}

function deny() {
  $app.innerHTML = '<p class="empty">Halaman ini hanya untuk admin. <a href="#/login">Masuk</a></p>';
}

// ===== Router =====
async function route() {
  const [path, query = ''] = (location.hash.slice(1) || '/').split('?');
  const params = new URLSearchParams(query);
  const home = path === '/' && !query;
  document.querySelector('.mobile-home').hidden = !home;
  if (home) void showMobilePopular();
  const tab = home ? 'home' : path === '/bookmarks' ? 'bookmarks' : 'catalog';
  for (const link of document.querySelectorAll('[data-tab]')) {
    if (link.dataset.tab === tab) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  }
  if (window.matchMedia('(max-width: 700px)').matches) window.scrollTo(0, 0);
  let m;
  try {
    if (path === '/' || path === '/komik') await viewList(params);
    else if (path === '/bookmarks') await viewBookmarks();
    else if (path === '/login') viewAuth('login');
    else if (path === '/register') viewAuth('register');
    else if (path === '/admin/manga/new') await viewMangaForm();
    else if ((m = path.match(/^\/admin\/manga\/(\d+)\/edit$/))) await viewMangaForm(m[1]);
    else if ((m = path.match(/^\/admin\/manga\/(\d+)\/chapter-new$/))) await viewChapterForm(m[1]);
    else if ((m = path.match(/^\/manga\/(\d+)\/chapter\/([\d.]+)$/))) await viewReader(m[1], m[2]);
    else if ((m = path.match(/^\/manga\/(\d+)$/))) await viewDetail(m[1]);
    else $app.innerHTML = '<p class="empty">Halaman tidak ditemukan.</p>';
  } catch (e) {
    $app.innerHTML = `<p class="empty">${esc(e.message)}<br><a href="#/">Kembali ke beranda</a></p>`;
  }
}

window.addEventListener('hashchange', route);
const $top = document.getElementById('to-top');
window.addEventListener('scroll', () => $top.classList.toggle('hidden', window.scrollY < 300));
$top.addEventListener('click', () => window.scrollTo({ top: 0, behavior: 'smooth' }));
document.getElementById('search').addEventListener('submit', (e) => {
  e.preventDefault();
  const q = new FormData(e.target).get('q').trim();
  location.hash = q ? `#/?q=${encodeURIComponent(q)}` : '#/';
});
renderNav();
route();
