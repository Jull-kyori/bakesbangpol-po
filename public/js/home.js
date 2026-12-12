/* Khusus beranda: tab berita per kategori dan angka yang menghitung naik. */
(function () {
  const { esc, cardBerita, skeletonCards } = window.BK;
  const $ = (s) => document.querySelector(s);
  const fmt = (n, dec) => Number(n).toLocaleString('id-ID', { minimumFractionDigits: dec || 0, maximumFractionDigits: dec || 0 });
  const onFx = (fn) => window.FX ? fn(window.FX) : window.addEventListener('fx:ready', () => fn(window.FX), { once: true });
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ---- Angka menghitung naik saat terlihat ----
  function countUp(el) {
    const end = Number(el.dataset.count) || 0;
    const dec = Number(el.dataset.decimals || 0);
    if (reduce) { el.textContent = fmt(end, dec); return; }
    const t0 = performance.now(), dur = 1400;
    (function step(t) {
      const k = Math.min((t - t0) / dur, 1);
      el.textContent = fmt(end * (1 - Math.pow(1 - k, 3)), dec);
      if (k < 1) requestAnimationFrame(step);
    })(t0);
  }
  function watchCount(el) {
    el.textContent = fmt(0, Number(el.dataset.decimals || 0));
    if (!('IntersectionObserver' in window)) { countUp(el); return; }
    const o = new IntersectionObserver((es) => {
      if (es[0].isIntersecting) { countUp(el); o.disconnect(); }
    }, { threshold: 0.5 });
    o.observe(el);
  }
  function setStat(id, value) {
    const box = $(id);
    if (!box) return;
    if (value == null) { box.classList.add('hidden'); return; } // data tidak tersedia: sembunyikan, jangan tampilkan angka palsu
    const num = box.querySelector('[data-count]');
    num.dataset.count = value;
    watchCount(num);
  }

  document.querySelectorAll('#angka [data-count]').forEach((el) => {
    if (!el.closest('#stat-pegawai, #stat-berita, #stat-dokumentasi')) watchCount(el);
  });

  // ---- Berita: tab kategori ----
  const box = $('#berita-list');
  const tabs = $('#berita-tabs');
  let beritaTotal = null;

  async function loadBerita(kat) {
    box.setAttribute('aria-busy', 'true');
    if (skeletonCards) box.innerHTML = skeletonCards(4, true);
    try {
      const p = new URLSearchParams({ limit: 6 });
      if (kat) p.set('kategori', kat);
      const d = await fetch('/api/berita?' + p).then((r) => r.json());
      box.innerHTML = d.items.length
        ? d.items.map((b, i) => cardBerita(b, i === 0 && d.items.length >= 3)).join('')
        : '<p class="col-span-full rounded-xl bg-cream p-8 text-center text-slate-600">Belum ada berita di kategori ini.</p>';
      onFx((fx) => fx.reveal(box.children));
      return d;
    } catch (e) {
      box.innerHTML = '<p class="col-span-full rounded-xl bg-cream p-8 text-center text-slate-600">Berita belum bisa dimuat. Muat ulang halaman ini beberapa saat lagi.</p>';
    } finally {
      box.removeAttribute('aria-busy');
    }
  }

  function renderTabs(daftar, aktif) {
    tabs.innerHTML = ['', ...daftar].map((k) =>
      `<button type="button" role="tab" data-k="${esc(k)}" aria-selected="${k === aktif}" class="rounded-full px-4 py-2 text-sm font-semibold transition ${k === aktif ? 'bg-primary-dark text-white shadow-xs' : 'bg-white text-ink ring-1 ring-slate-200 hover:bg-sky-100 hover:ring-sky-300'}">${esc(k || 'Semua')}</button>`
    ).join('');
  }

  (async function initBerita() {
    const daftar = await fetch('/api/kategori').then((r) => r.json()).catch(() => []);
    renderTabs(daftar, '');
    tabs.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      renderTabs(daftar, b.dataset.k);
      await loadBerita(b.dataset.k);
    });
    const d = await loadBerita('');
    beritaTotal = d ? d.total : null;
    setStat('#stat-berita', beritaTotal);
  })();

  // ---- Dokumentasi: filter bidang dan lightbox native ----
  const dokumentasiList = $('#dokumentasi-list');
  const dokumentasiTabs = $('#dokumentasi-tabs');
  const dokumentasiMore = $('#dokumentasi-more');
  const dialog = $('#dokumentasi-dialog');
  const dialogImage = $('#dokumentasi-dialog-image');
  const dialogTitle = $('#dokumentasi-dialog-title');
  const dialogMeta = $('#dokumentasi-dialog-meta');
  const dialogCaption = $('#dokumentasi-dialog-caption');
  const dialogPhotoCount = $('#dokumentasi-dialog-count');
  const dialogPhotoPrevious = $('#dokumentasi-dialog-prev');
  const dialogPhotoNext = $('#dokumentasi-dialog-next');
  const documentationRecords = new Map();
  let documentationPhotos = [];
  let documentationPhotoIndex = 0;

  function renderDocumentationTabs(categories, active) {
    dokumentasiTabs.innerHTML = ['', ...categories].map((category) =>
      `<button type="button" role="tab" data-k="${esc(category)}" aria-selected="${category === active}" class="rounded-full px-4 py-2 text-sm font-semibold transition ${category === active ? 'bg-ink text-white shadow-xs' : 'bg-white text-ink ring-1 ring-slate-200 hover:bg-sky-50 hover:ring-sky-300'}">${esc(category || 'Semua')}</button>`
    ).join('');
  }

  function renderDocumentation(items, append) {
    if (!append) documentationRecords.clear();
    items.forEach((item) => documentationRecords.set(item.id, item));
    const markup = items.length ? items.map((item) => `
      <button type="button" data-documentation-id="${esc(item.id)}" aria-label="Lihat dokumentasi: ${esc(item.judul)}" class="group overflow-hidden rounded-xl border border-slate-200 bg-white text-left shadow-sm transition hover:-translate-y-1 hover:border-sky-300 hover:shadow-lg focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent motion-reduce:transform-none motion-reduce:transition-none">
        <span class="relative block aspect-[4/3] overflow-hidden bg-sky-100">
          <img src="${esc(item.gambar)}" alt="" loading="lazy" decoding="async" class="h-full w-full object-cover transition duration-500 group-hover:scale-105 motion-reduce:transform-none motion-reduce:transition-none">
          <span class="absolute left-3 top-3 rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-ink shadow-xs">${esc(item.kategori)}</span>
          ${(1 + (item.galeri || []).length) > 1 ? `<span class="absolute right-3 top-3 rounded-full bg-ink px-3 py-1 text-xs font-semibold text-white shadow-xs">${1 + (item.galeri || []).length} foto</span>` : ''}
          <span class="absolute bottom-3 right-3 flex h-10 w-10 items-center justify-center rounded-full bg-primary-dark text-white shadow-lg transition group-hover:bg-accent" aria-hidden="true">↗</span>
        </span>
        <span class="block p-4">
          <span class="block text-xs font-semibold text-slate-500">${esc(window.BK.tanggal(item.tanggal))}</span>
          <span class="mt-1 block line-clamp-2 font-bold leading-snug text-ink group-hover:text-primary-dark">${esc(item.judul)}</span>
        </span>
      </button>`).join('') :
      '<p class="col-span-full rounded-xl border border-slate-200 bg-white p-8 text-center text-slate-600">Belum ada dokumentasi untuk kategori ini.</p>';
    if (append) dokumentasiList.insertAdjacentHTML('beforeend', markup);
    else dokumentasiList.innerHTML = markup;
    if (items.length) {
      onFx((fx) => fx.reveal(append ? Array.from(dokumentasiList.children).slice(-items.length) : dokumentasiList.children));
    }
  }

  async function loadDocumentation(category, page, append) {
    dokumentasiList.setAttribute('aria-busy', 'true');
    dokumentasiMore.disabled = true;
    try {
      const params = new URLSearchParams({ limit: 8, page });
      if (category) params.set('kategori', category);
      const response = await fetch('/api/dokumentasi?' + params);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      renderDocumentation(data.items, append);
      dokumentasiMore.hidden = data.page >= data.pages;
      if (!category && page === 1) setStat('#stat-dokumentasi', data.total);
      return true;
    } catch (error) {
      dokumentasiList.innerHTML = '<p class="col-span-full rounded-xl bg-white p-8 text-center text-slate-600">Dokumentasi belum bisa dimuat. Coba muat ulang halaman beberapa saat lagi.</p>';
      if (!category) setStat('#stat-dokumentasi', null);
      dokumentasiMore.hidden = true;
      return false;
    } finally {
      dokumentasiList.removeAttribute('aria-busy');
      dokumentasiMore.disabled = false;
    }
  }

  let documentationCategory = '';
  let documentationPage = 1;
  (async function initDocumentation() {
    try {
      const response = await fetch('/api/kategori');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const categories = await response.json();
      renderDocumentationTabs(categories, '');
      dokumentasiTabs.addEventListener('click', async (event) => {
        const button = event.target.closest('button[data-k]');
        if (!button) return;
        renderDocumentationTabs(categories, button.dataset.k);
        documentationCategory = button.dataset.k;
        documentationPage = 1;
        await loadDocumentation(documentationCategory, documentationPage, false);
      });
    } catch (error) {
      renderDocumentationTabs([], '');
    }
    await loadDocumentation(documentationCategory, documentationPage, false);
  })();

  dokumentasiMore.addEventListener('click', async () => {
    const nextPage = documentationPage + 1;
    if (await loadDocumentation(documentationCategory, nextPage, true)) documentationPage = nextPage;
  });

  dokumentasiList.addEventListener('click', (event) => {
    const button = event.target.closest('button[data-documentation-id]');
    if (!button) return;
    const item = documentationRecords.get(button.dataset.documentationId);
    if (!item) return;
    documentationPhotos = [item.gambar, ...(item.galeri || [])].filter(Boolean);
    documentationPhotoIndex = 0;
    dialogTitle.textContent = item.judul;
    dialogMeta.textContent = [
      item.kategori,
      window.BK.tanggal(item.tanggal)
    ].filter(Boolean).join(' · ');
    dialogCaption.textContent = item.keterangan || '';
    function showDocumentationPhoto() {
      dialogImage.src = documentationPhotos[documentationPhotoIndex];
      dialogImage.alt = `${item.judul} — foto ${documentationPhotoIndex + 1}`;
      dialogPhotoCount.textContent = `${documentationPhotoIndex + 1} / ${documentationPhotos.length}`;
      dialogPhotoPrevious.disabled = documentationPhotoIndex === 0;
      dialogPhotoNext.disabled = documentationPhotoIndex === documentationPhotos.length - 1;
    }
    showDocumentationPhoto();
    dialogPhotoPrevious.onclick = () => {
      if (documentationPhotoIndex > 0) {
        documentationPhotoIndex--;
        showDocumentationPhoto();
      }
    };
    dialogPhotoNext.onclick = () => {
      if (documentationPhotoIndex < documentationPhotos.length - 1) {
        documentationPhotoIndex++;
        showDocumentationPhoto();
      }
    };
    dialog.showModal();
    $('#dokumentasi-dialog-close').focus();
  });
  $('#dokumentasi-dialog-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', (event) => {
    if (event.target === dialog) dialog.close();
  });
  dialog.addEventListener('close', () => {
    dialogImage.removeAttribute('src');
    dialogImage.alt = '';
    documentationPhotos = [];
    documentationPhotoIndex = 0;
    dialogPhotoCount.textContent = '';
    dialogPhotoPrevious.disabled = true;
    dialogPhotoNext.disabled = true;
  });

  // ---- Struktur organisasi dinamis ----
  function initials(name) {
    return String(name || '').trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase();
  }

  function memberCard(member, featured) {
    const photo = member.photo
      ? `<img src="${esc(member.photo)}" alt="Foto ${esc(member.name)}" loading="lazy" decoding="async" class="${featured ? 'h-24 w-24' : 'h-14 w-14'} shrink-0 rounded-2xl object-cover ring-2 ring-slate-100">`
      : `<span class="flex ${featured ? 'h-24 w-24 text-2xl' : 'h-14 w-14 text-base'} shrink-0 items-center justify-center rounded-2xl bg-sky-100 font-bold text-primary-dark ring-1 ring-sky-200" aria-label="Foto belum tersedia">${esc(initials(member.name))}</span>`;
    return `<article class="flex min-w-0 items-center gap-3.5 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-xs transition hover:-translate-y-0.5 hover:border-sky-300 hover:shadow-md ${featured ? 'w-full border-0 p-0 shadow-none hover:translate-y-0 hover:shadow-none' : ''}">
      ${photo}
      <div class="min-w-0">
        <h3 class="break-words ${featured ? 'text-lg sm:text-xl' : 'text-sm sm:text-base'} font-bold leading-snug text-ink">${esc(member.name)}</h3>
        <p class="mt-0.5 text-xs sm:text-sm leading-relaxed text-slate-600">${esc(member.position)}</p>
      </div>
    </article>`;
  }

  async function loadStructure() {
    const section = $('#struktur');
    const INITIAL_VISIBLE_MEMBERS = 6;
    try {
      const response = await fetch('/api/struktur');
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (!Array.isArray(data.sections) || !Array.isArray(data.members)) {
        throw new Error('Respons struktur organisasi tidak valid.');
      }
      setStat('#stat-pegawai', data.members.length);
      const orderedMembers = (sectionId) => data.members
        .filter((member) => member.sectionId === sectionId)
        .sort((a, b) => a.order - b.order);
      const leadershipSection = data.sections.find((item) => item.id === 'pimpinan');
      const leadership = leadershipSection ? orderedMembers(leadershipSection.id) : [];
      const departments = data.sections.filter((item) => item.id !== 'pimpinan');
      section.innerHTML = `
        <div class="mx-auto max-w-7xl px-5 sm:px-6">
          <div class="mx-auto max-w-3xl text-center">
            <p class="section-eyebrow">Mengenal organisasi</p>
            <h2 class="section-heading mt-2 text-ink">Struktur organisasi</h2>
            <p class="mt-3 leading-relaxed text-slate-600">Berdasarkan Peraturan Bupati Ponorogo Nomor 12 Tahun 2023. Susunan anggota dan foto diperbarui melalui panel admin.</p>
          </div>
          ${leadership.length ? `<div class="mx-auto mt-9 max-w-2xl">${leadership.map((person) => `
            <div class="rounded-3xl border-2 border-primary-dark bg-white p-6 shadow-lg sm:p-7">
              <div class="mb-3 inline-flex items-center rounded-full bg-sky-100 px-3 py-1 text-xs font-bold uppercase tracking-wider text-primary-dark">Pimpinan Instansi</div>
              <div class="flex flex-col items-center gap-4 text-center sm:flex-row sm:text-left">
                ${memberCard(person, true)}
              </div>
            </div>`).join('')}</div>` : ''}
          <div class="mt-10 grid items-start gap-6 md:grid-cols-2">
            ${departments.map((department) => {
              const members = orderedMembers(department.id);
              const primaryMembers = members.slice(0, INITIAL_VISIBLE_MEMBERS);
              const extraMembers = members.slice(INITIAL_VISIBLE_MEMBERS);
              return `<section class="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm">
                <header class="flex items-start justify-between gap-3 bg-ink px-5 py-5 text-white sm:px-6">
                  <div class="min-w-0">
                    <p class="text-xs font-bold uppercase tracking-[0.14em] text-sky-200">${esc(department.title)}</p>
                    <p class="mt-1.5 text-sm leading-relaxed text-white/80">${esc(department.description)}</p>
                  </div>
                  <span class="shrink-0 rounded-full bg-[#1d4666] px-3 py-1 text-xs font-bold text-sky-200">${members.length} anggota</span>
                </header>
                <div class="p-4 sm:p-5">
                  <div class="grid gap-3">${primaryMembers.map((person) => memberCard(person, false)).join('') || '<p class="text-sm text-slate-500">Belum ada anggota pada bagian ini.</p>'}</div>
                  ${extraMembers.length ? `
                    <div data-extra-members="${esc(department.id)}" class="mt-3 hidden grid-cols-1 gap-3">
                      ${extraMembers.map((person) => memberCard(person, false)).join('')}
                    </div>
                    <button type="button" data-toggle-members="${esc(department.id)}" data-count="${extraMembers.length}" aria-expanded="false" class="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-2.5 text-xs font-bold text-primary-dark transition hover:border-sky-300 hover:bg-sky-50">
                      Lihat ${extraMembers.length} anggota lainnya
                    </button>
                  ` : ''}
                </div>
              </section>`;
            }).join('')}
          </div>
        </div>`;
      section.querySelectorAll('[data-toggle-members]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const id = btn.dataset.toggleMembers;
          const extra = section.querySelector(`[data-extra-members="${id}"]`);
          if (!extra) return;
          const expanded = btn.getAttribute('aria-expanded') === 'true';
          btn.setAttribute('aria-expanded', String(!expanded));
          extra.classList.toggle('hidden', expanded);
          extra.classList.toggle('grid', !expanded);
          btn.textContent = expanded
            ? `Lihat ${btn.dataset.count} anggota lainnya`
            : 'Ringkas daftar anggota';
        });
      });
      if (window.FX) window.FX.reveal(section.querySelectorAll('section, article'));
    } catch (error) {
      console.error('Struktur organisasi gagal dimuat:', error);
      setStat('#stat-pegawai', null);
      section.innerHTML = `<div class="mx-auto max-w-7xl px-5 py-16 text-center sm:px-6"><h2 class="section-heading text-ink">Struktur organisasi</h2><p class="mt-3 text-red-700" role="status">Informasi struktur belum dapat dimuat. Coba muat ulang halaman beberapa saat lagi.</p></div>`;
    }
  }
  loadStructure();

})();
