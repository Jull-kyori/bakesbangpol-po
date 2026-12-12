/* Daftar berita, pencarian, filter kategori, dan paginasi pada berita.html. */
(async function () {
  const { esc, cardBerita, skeletonCards } = window.BK;
  const params = new URLSearchParams(location.search);
  const state = {
    kategori: params.get('kategori') || '',
    q: params.get('q') || '',
    page: parseInt(params.get('page'), 10) || 1
  };
  const searchInput = document.getElementById('q');
  const resetButton = document.getElementById('reset-filter');
  searchInput.value = state.q;

  function syncResetButton() {
    resetButton.classList.toggle('hidden', !(state.kategori || state.q || searchInput.value.trim()));
  }

  syncResetButton();

  const kategori = await fetch('/api/kategori').then((r) => r.json()).catch(() => []);
  const chips = document.getElementById('chips');
  chips.innerHTML = ['', ...kategori].map((k) =>
    `<button type="button" data-k="${esc(k)}" aria-pressed="${k === state.kategori}" class="rounded-full px-4 py-2 text-sm font-semibold transition ${k === state.kategori ? 'bg-primary-dark text-white shadow-xs' : 'bg-white text-ink ring-1 ring-slate-200 hover:bg-sky-50 hover:ring-sky-300'}">${esc(k || 'Semua')}</button>`
  ).join('');
  chips.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    state.kategori = b.dataset.k;
    state.page = 1;
    go();
  });
  searchInput.addEventListener('input', syncResetButton);
  resetButton.addEventListener('click', () => {
    state.kategori = '';
    state.q = '';
    state.page = 1;
    searchInput.value = '';
    syncResetButton();
    go();
  });
  document.getElementById('filter').addEventListener('submit', (e) => {
    e.preventDefault();
    state.q = searchInput.value.trim();
    state.page = 1;
    go();
  });

  function go() {
    const p = new URLSearchParams();
    if (state.kategori) p.set('kategori', state.kategori);
    if (state.q) p.set('q', state.q);
    if (state.page > 1) p.set('page', state.page);
    const query = p.toString();
    if (query) location.href = location.pathname + '?' + query;
    else if (location.search) location.href = location.pathname;
    else history.replaceState(null, '', location.pathname);
  }

  const p = new URLSearchParams({ limit: 9, page: state.page });
  if (state.kategori) p.set('kategori', state.kategori);
  if (state.q) p.set('q', state.q);
  const list = document.getElementById('list');
  if (skeletonCards) list.innerHTML = skeletonCards(6, false);
  try {
    const d = await fetch('/api/berita?' + p).then((r) => r.json());
    document.getElementById('info').textContent = d.total + ' berita ditemukan';
    if (!d.items.length) {
      list.innerHTML = '<p class="col-span-full rounded-xl bg-white p-8 text-center text-slate-600">Tidak ada berita yang cocok. Coba kata kunci atau kategori lain.</p>';
    } else {
      list.innerHTML = d.items.map((b) => cardBerita(b)).join('');
    }
    const pager = document.getElementById('pager');
    if (d.pages > 1) {
      let h = '';
      for (let i = 1; i <= d.pages; i++) {
        h += `<button data-p="${i}" class="h-10 w-10 rounded-full text-sm font-semibold transition ${i === d.page ? 'bg-primary-dark text-white shadow-xs' : 'bg-white text-ink ring-1 ring-slate-200 hover:bg-sky-50 hover:ring-sky-300'}" ${i === d.page ? 'aria-current="page"' : ''}>${i}</button>`;
      }
      pager.innerHTML = h;
      pager.addEventListener('click', (e) => {
        const b = e.target.closest('button');
        if (b) {
          state.page = +b.dataset.p;
          go();
        }
      });
    }
  } catch {
    list.innerHTML = '<p class="col-span-full rounded-xl bg-white p-8 text-center text-slate-600">Berita belum bisa dimuat. Muat ulang halaman ini beberapa saat lagi.</p>';
  }
})();
