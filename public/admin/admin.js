(function () {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const form = $('#form');
  const documentationForm = $('#dokumentasi-form');
  const documentationInput = $('#dokumentasi-gambar');
  const structureForm = $('#struktur-form');
  const structurePhotoInput = $('#struktur-photo');
  const sidebar = $('#admin-sidebar-panel');
  const sidebarToggle = $('#admin-sidebar-toggle');
  const sidebarBackdrop = $('#admin-sidebar-backdrop');
  const adminViews = Array.from(document.querySelectorAll('[data-admin-view]'));
  const adminNav = $('#admin-sidebar-nav');
  let sidebarCloseTimer;
  let documentationPreviewUrls = [];
  let coverPreviewUrl = '';
  let galleryPreviewUrls = [];
  let structurePreviewUrl = '';
  let structureData = null;
  let structureEditingId = null;
  let editingId = null;
  let page = 1;
  let adminBeritaQuery = '';
  let adminBeritaKategori = '';
  let adminBeritaSearchTimer;
  let trafficDays = 7;

  function showAdminView(viewId, focusView) {
    const activeView = adminViews.find((view) => view.dataset.adminView === viewId) || adminViews[0];
    if (!activeView) return;

    adminViews.forEach((view) => {
      const active = view === activeView;
      view.hidden = !active;
      view.inert = !active;
      view.setAttribute('aria-hidden', String(!active));
    });
    adminNav.querySelectorAll('a[href*="#"]').forEach((link) => {
      const active = link.hash.slice(1) === activeView.dataset.adminView;
      if (active) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });

    if (focusView) {
      window.scrollTo({ top: 0, behavior: window.FX && window.FX.reduce ? 'auto' : 'smooth' });
      activeView.focus({ preventScroll: true });
    }
  }

  function currentAdminView() {
    return window.location.hash.slice(1) || 'berita-admin';
  }

  showAdminView(currentAdminView(), false);
  window.addEventListener('hashchange', () => showAdminView(currentAdminView(), true));
  window.addEventListener('popstate', () => showAdminView(currentAdminView(), true));
  adminNav.addEventListener('click', (event) => {
    const link = event.target.closest('a[href*="#"]');
    if (!link || !adminViews.some((view) => view.dataset.adminView === link.hash.slice(1))) return;
    event.preventDefault();
    const nextUrl = link.pathname + link.hash;
    if (sidebarToggle && sidebarToggle.getAttribute('aria-expanded') === 'true') setMobileNavOpen(false);
    if (window.location.pathname + window.location.hash !== nextUrl) {
      history.pushState(null, '', nextUrl);
      showAdminView(link.hash.slice(1), true);
    }
  });
  document.addEventListener('click', (event) => {
    const jump = event.target.closest('[data-admin-jump]');
    if (!jump) return;
    const viewId = jump.dataset.adminJump;
    if (!adminViews.some((view) => view.dataset.adminView === viewId)) return;
    event.preventDefault();
    history.pushState(null, '', '/admin/#' + viewId);
    showAdminView(viewId, true);
  });

  function setMobileNavOpen(open) {
    if (!sidebar || !sidebarToggle || !sidebarBackdrop) return;
    clearTimeout(sidebarCloseTimer);
    sidebarToggle.setAttribute('aria-expanded', String(open));
    sidebarToggle.setAttribute('aria-label', open ? 'Tutup navigasi admin' : 'Buka navigasi admin');
    document.body.classList.toggle('admin-nav-open', open);
    document.querySelectorAll('body > main, body > section').forEach((section) => {
      section.inert = open || section.hidden;
    });
    if (open) {
      sidebarBackdrop.classList.remove('hidden');
      requestAnimationFrame(() => sidebarBackdrop.classList.remove('opacity-0'));
      sidebar.classList.remove('-translate-x-full');
      $('#admin-sidebar-close').focus();
    } else {
      sidebarBackdrop.classList.add('opacity-0');
      sidebar.classList.add('-translate-x-full');
      sidebarCloseTimer = setTimeout(() => sidebarBackdrop.classList.add('hidden'), 300);
      if (sidebarToggle.offsetParent !== null) sidebarToggle.focus();
    }
  }

  if (sidebarToggle && sidebarBackdrop) {
    sidebarToggle.addEventListener('click', () => {
      setMobileNavOpen(sidebarToggle.getAttribute('aria-expanded') !== 'true');
    });
    $('#admin-sidebar-close').addEventListener('click', () => setMobileNavOpen(false));
    sidebarBackdrop.addEventListener('click', () => setMobileNavOpen(false));
    document.addEventListener('keydown', (event) => {
      if (sidebarToggle.getAttribute('aria-expanded') !== 'true') return;
      if (event.key === 'Escape') {
        event.preventDefault();
        setMobileNavOpen(false);
        return;
      }
      if (event.key !== 'Tab') return;
      const focusable = Array.from(sidebar.querySelectorAll('a[href], button:not([disabled])'));
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    });
    matchMedia('(min-width: 1024px)').addEventListener('change', (event) => {
      if (event.matches && sidebarToggle.getAttribute('aria-expanded') === 'true') setMobileNavOpen(false);
    });
  }

  async function api(url, opts) {
    const r = await fetch(url, opts);
    if (r.status === 401) { location.href = '/admin/login.html'; throw new Error('Sesi berakhir.'); }
    let d;
    try { d = await r.json(); }
    catch { throw new Error('Respons server tidak valid.'); }
    if (!r.ok) throw new Error(d.error || 'Terjadi kesalahan.');
    if (opts && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(String(opts.method || 'GET').toUpperCase())) {
      setTimeout(() => loadActivity().catch((error) => console.error('Log aktivitas gagal dimuat:', error)), 150);
    }
    return d;
  }

  let toastTimer;
  function toast(msg, ok) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'fixed right-4 top-20 z-50 max-w-sm rounded-xl border px-4 py-3 text-sm font-bold shadow-xl lg:right-6 lg:top-6 ' +
      (ok ? 'border-emerald-300 bg-emerald-50 text-emerald-950' : 'border-rose-300 bg-rose-50 text-rose-950');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.add('hidden'), 4000);
  }

  function today() {
    const d = new Date();
    return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  }

  // ---- Modal Konfirmasi Solid ----
  const confirmDialog = $('#admin-confirm-dialog');
  let confirmResolver = null;
  function askConfirm({ title = 'Konfirmasi tindakan', message = 'Apakah Anda yakin ingin melanjutkan?', confirmText = 'Ya, Hapus' } = {}) {
    if (!confirmDialog || typeof confirmDialog.showModal !== 'function') {
      return Promise.resolve(window.confirm(message));
    }
    if (confirmResolver) confirmResolver(false);
    $('#admin-confirm-title').textContent = title;
    $('#admin-confirm-message').textContent = message;
    $('#admin-confirm-ok').textContent = confirmText;
    return new Promise((resolve) => {
      confirmResolver = resolve;
      confirmDialog.showModal();
      $('#admin-confirm-cancel').focus();
    });
  }
  if (confirmDialog) {
    $('#admin-confirm-cancel').addEventListener('click', () => {
      confirmDialog.close('cancel');
    });
    $('#admin-confirm-ok').addEventListener('click', () => {
      confirmDialog.close('ok');
    });
    confirmDialog.addEventListener('click', (event) => {
      if (event.target === confirmDialog) confirmDialog.close('cancel');
    });
    confirmDialog.addEventListener('close', () => {
      const accepted = confirmDialog.returnValue === 'ok';
      confirmDialog.returnValue = '';
      if (confirmResolver) {
        const resolve = confirmResolver;
        confirmResolver = null;
        resolve(accepted);
      }
    });
  }

  // ---- Drag-and-Drop pada seluruh .admin-upload-zone ----
  document.querySelectorAll('.admin-upload-zone').forEach((zone) => {
    const input = zone.querySelector('input[type="file"]');
    if (!input) return;
    let dragDepth = 0;
    zone.addEventListener('dragenter', (event) => {
      event.preventDefault();
      dragDepth++;
      zone.classList.add('is-dragover');
    });
    zone.addEventListener('dragover', (event) => {
      event.preventDefault();
      zone.classList.add('is-dragover');
    });
    zone.addEventListener('dragleave', () => {
      dragDepth = Math.max(0, dragDepth - 1);
      if (dragDepth === 0) zone.classList.remove('is-dragover');
    });
    zone.addEventListener('drop', (event) => {
      event.preventDefault();
      dragDepth = 0;
      zone.classList.remove('is-dragover');
      const dropped = Array.from((event.dataTransfer && event.dataTransfer.files) || []);
      if (!dropped.length) return;
      try {
        const dt = new DataTransfer();
        (input.multiple ? dropped : [dropped[0]]).forEach((file) => dt.items.add(file));
        input.files = dt.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      } catch {
        toast('Browser tidak mendukung seret berkas langsung; klik kotak untuk memilih foto.', false);
      }
    });
  });

  // ---- Editor Isi Berita: Hitung Kata & Mode Pratinjau ----
  function updateIsiMeta() {
    const meta = $('#isi-meta');
    if (!meta) return;
    const raw = String($('#isi').value || '').trim();
    const words = raw ? raw.split(/\s+/).filter(Boolean).length : 0;
    const mins = Math.max(1, Math.ceil(words / 190));
    meta.textContent = `${words.toLocaleString('id-ID')} kata · ${mins} menit baca`;
  }

  function setIsiPreviewMode(preview) {
    const tabWrite = $('#isi-tab-write');
    const tabPreview = $('#isi-tab-preview');
    const editorWrap = $('#isi-editor-wrap');
    const previewBox = $('#isi-preview-box');
    if (!tabWrite || !tabPreview || !editorWrap || !previewBox) return;
    tabWrite.setAttribute('aria-selected', String(!preview));
    tabPreview.setAttribute('aria-selected', String(preview));
    tabWrite.className = !preview
      ? 'rounded-md bg-white px-2.5 py-1 font-bold text-sky-800 shadow-2xs'
      : 'rounded-md px-2.5 py-1 font-semibold text-slate-600 hover:text-slate-900';
    tabPreview.className = preview
      ? 'rounded-md bg-white px-2.5 py-1 font-bold text-sky-800 shadow-2xs'
      : 'rounded-md px-2.5 py-1 font-semibold text-slate-600 hover:text-slate-900';
    editorWrap.classList.toggle('hidden', preview);
    previewBox.classList.toggle('hidden', !preview);
    if (preview) {
      const judul = $('#judul').value.trim() || 'Judul berita belum diisi';
      const kategori = $('#kategori').value || 'Kategori';
      const tglVal = $('#tanggal').value;
      const tglFormatted = tglVal ? new Date(tglVal + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
      const hapusLama = Boolean(form.querySelector('input[name="hapus_gambar"]')?.checked);
      const savedCover = (!hapusLama && !$('#gambar-lama').classList.contains('hidden')) ? $('#gambar-preview').getAttribute('src') : '';
      const activeCover = coverPreviewUrl || savedCover || '';
      const rawIsi = $('#isi').value.trim();
      const paragraphs = rawIsi
        ? esc(rawIsi).split(/\n{2,}/).map((p) => `<p class="mb-3 leading-relaxed text-slate-700">${p.replace(/\n/g, '<br>')}</p>`).join('')
        : '<p class="italic text-slate-400">Belum ada isi berita untuk ditampilkan.</p>';
      previewBox.innerHTML = `
        <div class="rounded-xl border border-slate-200 bg-white p-4">
          <span class="inline-flex rounded-full bg-sky-100 px-2.5 py-0.5 text-xs font-bold text-sky-800">${esc(kategori)}</span>
          <h3 class="mt-2 font-display text-lg font-bold leading-snug text-slate-900">${esc(judul)}</h3>
          ${tglFormatted ? `<p class="mt-1 text-xs text-slate-500">${esc(tglFormatted)}</p>` : ''}
          ${activeCover ? `<img src="${esc(activeCover)}" alt="" class="mt-3 max-h-48 w-full rounded-xl border border-slate-200 object-cover">` : ''}
          <div class="mt-3 border-t border-slate-100 pt-3 text-sm">${paragraphs}</div>
        </div>`;
    }
  }

  $('#isi').addEventListener('input', updateIsiMeta);
  $('#isi-tab-write').addEventListener('click', () => setIsiPreviewMode(false));
  $('#isi-tab-preview').addEventListener('click', () => setIsiPreviewMode(true));

  function clearBeritaCoverPreview() {
    if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl);
    coverPreviewUrl = '';
    const box = $('#gambar-baru-preview');
    if (!box) return;
    box.classList.add('hidden');
    box.classList.remove('flex');
    $('#gambar-baru-img').removeAttribute('src');
    $('#gambar-baru-nama').textContent = '';
  }

  function clearBeritaGalleryPreview() {
    galleryPreviewUrls.forEach((url) => URL.revokeObjectURL(url));
    galleryPreviewUrls = [];
    const wrap = $('#galeri-baru-wrap');
    if (!wrap) return;
    wrap.classList.add('hidden');
    $('#galeri-baru-isi').replaceChildren();
  }

  function resetForm() {
    editingId = null;
    form.reset();
    clearBeritaCoverPreview();
    clearBeritaGalleryPreview();
    $('#tanggal').value = today();
    $('#form-title').textContent = 'Tulis berita baru';
    $('#submit').textContent = 'Terbitkan';
    $('#cancel').classList.add('hidden');
    $('#gambar-lama').classList.add('hidden');
    $('#galeri-lama').classList.add('hidden');
    $('#galeri-lama-isi').innerHTML = '';
    setIsiPreviewMode(false);
    updateIsiMeta();
  }

  $('#gambar').addEventListener('change', () => {
    clearBeritaCoverPreview();
    const file = $('#gambar').files && $('#gambar').files[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 3 * 1024 * 1024) {
      $('#gambar').value = '';
      toast(file.size > 3 * 1024 * 1024 ? 'Ukuran gambar cover maksimal 3 MB.' : 'Format gambar harus JPG, PNG, atau WebP.', false);
      return;
    }
    coverPreviewUrl = URL.createObjectURL(file);
    $('#gambar-baru-img').src = coverPreviewUrl;
    $('#gambar-baru-nama').textContent = file.name;
    $('#gambar-baru-preview').classList.remove('hidden');
    $('#gambar-baru-preview').classList.add('flex');
  });

  $('#gambar-baru-batal').addEventListener('click', () => {
    $('#gambar').value = '';
    clearBeritaCoverPreview();
  });

  $('#galeri').addEventListener('change', () => {
    clearBeritaGalleryPreview();
    const files = Array.from($('#galeri').files || []);
    if (!files.length) return;
    if (files.length > 10) {
      $('#galeri').value = '';
      toast('Maksimal 10 foto galeri dalam satu berita.', false);
      return;
    }
    const invalid = files.find((f) => !['image/jpeg', 'image/png', 'image/webp'].includes(f.type) || f.size > 3 * 1024 * 1024);
    if (invalid) {
      $('#galeri').value = '';
      toast('Setiap foto galeri harus JPG/PNG/WebP dan maksimal 3 MB.', false);
      return;
    }
    $('#galeri-baru-label').textContent = `${files.length} foto galeri baru dipilih`;
    $('#galeri-baru-isi').innerHTML = files.map((file, index) => {
      const url = URL.createObjectURL(file);
      galleryPreviewUrls.push(url);
      return `<span class="block aspect-square overflow-hidden rounded-lg border border-slate-200 bg-white"><img src="${url}" alt="Foto galeri baru ${index + 1}" class="h-full w-full object-cover"></span>`;
    }).join('');
    $('#galeri-baru-wrap').classList.remove('hidden');
  });

  $('#galeri-baru-batal').addEventListener('click', () => {
    $('#galeri').value = '';
    clearBeritaGalleryPreview();
  });

  async function loadKategori() {
    const k = await api('/api/kategori');
    const options = '<option value="">Pilih kategori</option>' +
      k.map((x) => `<option>${esc(x)}</option>`).join('');
    $('#kategori').innerHTML = options;
    $('#dokumentasi-kategori').innerHTML = options;
    const filterSelect = $('#admin-berita-kategori');
    if (filterSelect) {
      filterSelect.innerHTML = '<option value="">Semua kategori</option>' +
        k.map((x) => `<option value="${esc(x)}">${esc(x)}</option>`).join('');
    }
  }

  function syncAdminBeritaFilterUi() {
    const resetBtn = $('#admin-berita-reset');
    if (resetBtn) {
      resetBtn.classList.toggle('hidden', !(adminBeritaQuery || adminBeritaKategori));
    }
  }

  async function loadList() {
    const params = new URLSearchParams({ limit: '10', page: String(page) });
    if (adminBeritaQuery) params.set('q', adminBeritaQuery);
    if (adminBeritaKategori) params.set('kategori', adminBeritaKategori);
    const d = await api('/api/berita?' + params.toString());
    $('#total').textContent = '(' + d.total + ')';
    if (!adminBeritaQuery && !adminBeritaKategori) {
      const overviewEl = $('#overview-berita-count');
      if (overviewEl) overviewEl.textContent = Number(d.total).toLocaleString('id-ID');
    }
    syncAdminBeritaFilterUi();
    $('#list').innerHTML = d.items.length ? d.items.map((b) => `
      <li class="admin-card flex items-center gap-3.5 sm:gap-4 rounded-2xl bg-white p-3.5 sm:p-4">
        ${b.gambar ? `<img src="${esc(b.gambar)}" alt="" class="h-16 w-16 sm:h-20 sm:w-20 shrink-0 rounded-xl object-cover ring-1 ring-slate-200">`
                   : '<div class="flex h-16 w-16 sm:h-20 sm:w-20 shrink-0 items-center justify-center rounded-xl bg-sky-100 font-display text-lg font-bold text-primary-dark">B</div>'}
        <div class="min-w-0 flex-1">
          <p class="line-clamp-2 text-sm sm:text-base font-bold text-slate-900 leading-snug">${esc(b.judul)}</p>
          <div class="mt-1.5 flex flex-wrap items-center gap-2">
            <span class="inline-flex items-center rounded-full border border-sky-200 bg-sky-50 px-2.5 py-0.5 text-xs font-semibold text-sky-800">${esc(b.kategori)}</span>
            <span class="text-xs text-slate-500">${esc(b.tanggal)}</span>
          </div>
        </div>
        <div class="flex shrink-0 flex-col sm:flex-row items-stretch sm:items-center gap-1.5 sm:gap-2">
          <a href="/berita-detail.html?id=${encodeURIComponent(b.id)}" target="_blank" rel="noopener noreferrer" class="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-center text-xs font-semibold text-slate-700 transition hover:border-slate-300 hover:bg-slate-100" title="Lihat di website">Lihat</a>
          <button data-edit="${esc(b.id)}" class="rounded-xl border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-bold text-sky-800 transition hover:bg-sky-100">Edit</button>
          <button data-del="${esc(b.id)}" class="rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-50">Hapus</button>
        </div>
      </li>`).join('') : `<li class="rounded-2xl border border-slate-200 bg-slate-50 p-8 text-center text-sm text-slate-600">${adminBeritaQuery || adminBeritaKategori ? 'Tidak ada berita yang cocok dengan pencarian/filter.' : 'Belum ada berita. Tulis berita pertama di formulir.'}</li>`;
    if (window.FX) window.FX.reveal($('#list').children);

    let h = '';
    for (let i = 1; i <= d.pages && d.pages > 1; i++) {
      h += `<button data-p="${i}" class="h-9 w-9 rounded-xl text-xs font-bold transition ${i === d.page ? 'bg-sky-600 text-white shadow-xs' : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'}">${i}</button>`;
    }
    $('#pager').innerHTML = h;
  }

  $('#admin-berita-q').addEventListener('input', (event) => {
    clearTimeout(adminBeritaSearchTimer);
    adminBeritaSearchTimer = setTimeout(() => {
      adminBeritaQuery = event.target.value.trim();
      page = 1;
      loadList().catch((err) => toast(err.message, false));
    }, 220);
  });
  $('#admin-berita-kategori').addEventListener('change', (event) => {
    adminBeritaKategori = event.target.value;
    page = 1;
    loadList().catch((err) => toast(err.message, false));
  });
  $('#admin-berita-reset').addEventListener('click', () => {
    adminBeritaQuery = '';
    adminBeritaKategori = '';
    $('#admin-berita-q').value = '';
    $('#admin-berita-kategori').value = '';
    page = 1;
    loadList().catch((err) => toast(err.message, false));
  });

  function updateModerationBadge(pendingCount, newReportCount) {
    const totalNeedsAction = Number(pendingCount || 0) + Number(newReportCount || 0);
    const badge = $('#moderasi-badge');
    if (badge) {
      badge.textContent = String(totalNeedsAction);
      badge.classList.toggle('hidden', totalNeedsAction === 0);
    }
    const overviewEl = $('#overview-moderasi-count');
    if (overviewEl) overviewEl.textContent = totalNeedsAction.toLocaleString('id-ID');
  }

  async function loadModeration() {
    const filter = $('#komentar-status-filter').value;
    const requests = [
      api('/api/admin/laporan-komentar'),
      api('/api/admin/komentar?status=' + encodeURIComponent(filter))
    ];
    if (filter !== 'pending') {
      requests.push(api('/api/admin/komentar?status=pending'));
    }
    const [reports, comments, pendingOnly] = await Promise.all(requests);
    const pendingCount = filter === 'pending' ? comments.items.length : (pendingOnly ? pendingOnly.items.length : 0);
    const newReportCount = reports.items.filter((r) => r.status === 'baru').length;
    updateModerationBadge(pendingCount, newReportCount);
    $('#laporan-list').innerHTML = reports.items.length ? reports.items.map((report) => `
      <li class="rounded-xl border border-ink/10 bg-slate-50/60 p-4 transition hover:bg-white hover:shadow-xs">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${report.status === 'baru' ? 'bg-rose-100 text-rose-800 ring-1 ring-rose-200' : 'bg-slate-100 text-slate-700'}">${report.status === 'baru' ? 'Laporan Baru' : 'Sudah Ditinjau'}</span>
            <p class="font-bold text-ink text-sm">${esc(report.alasan)}</p>
          </div>
          <time class="text-xs text-slate-500 font-mono">${esc(new Date(report.createdAt).toLocaleString('id-ID'))}</time>
        </div>
        <p class="mt-1.5 text-xs font-medium text-primary-dark flex items-center gap-1">
          <svg class="h-3 w-3 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/></svg>
          ${esc(report.judulBerita)}
        </p>
        <div class="mt-2.5 rounded-lg bg-white p-3 ring-1 ring-ink/10 text-xs sm:text-sm">
          <p class="font-semibold text-ink">${esc(report.namaKomentar)}</p>
          <p class="mt-1 text-slate-700 italic">“${esc(report.isiKomentar)}”</p>
        </div>
        ${report.detail ? `<p class="mt-2 text-xs text-slate-600 bg-amber-50/60 p-2 rounded-lg border border-amber-200/60"><strong class="text-amber-800">Catatan pelapor:</strong> ${esc(report.detail)}</p>` : ''}
        <div class="mt-3.5 flex flex-wrap items-center gap-2 border-t border-ink/5 pt-2.5">
          ${report.status === 'baru' ? `<button data-review-report="${esc(report.id)}" class="rounded-xl px-3 py-1.5 text-xs font-bold text-primary-dark ring-1 ring-primary-dark/30 hover:bg-primary/15 transition">Tandai ditinjau</button>` : ''}
          <button data-delete-reported="${esc(report.commentId)}" class="rounded-xl px-3 py-1.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-50 transition">Hapus komentar</button>
          <button data-clear-report="${esc(report.id)}" class="rounded-xl px-3 py-1.5 text-xs text-slate-600 ring-1 ring-ink/15 hover:bg-slate-100 transition">Abaikan laporan</button>
        </div>
      </li>`).join('') : '<li class="rounded-xl bg-slate-50/70 p-4 text-center text-sm text-slate-500 ring-1 ring-ink/10">Belum ada laporan dari pengunjung.</li>';
    $('#komentar-admin-list').innerHTML = comments.items.length ? comments.items.map((comment) => `
      <li class="rounded-xl border border-ink/10 bg-slate-50/60 p-4 transition hover:bg-white hover:shadow-xs">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <span class="flex h-7 w-7 items-center justify-center rounded-full bg-primary/20 text-xs font-bold text-primary-dark">${esc((comment.nama || 'A')[0].toUpperCase())}</span>
            <div>
              <p class="font-bold text-sm text-ink leading-tight">${esc(comment.nama)}${comment.parentId ? ' <span class="text-xs font-normal text-slate-500">(balasan)</span>' : ''}</p>
            </div>
          </div>
          <time class="text-xs text-slate-500 font-mono">${esc(new Date(comment.createdAt).toLocaleString('id-ID'))}</time>
          <p class="w-full break-all text-xs text-slate-500 font-mono">IP pengirim: ${esc(comment.ipAddress || 'tidak tersedia / sudah kedaluwarsa')}</p>
        </div>
        <p class="mt-1.5 text-xs text-primary-dark flex items-center gap-1 font-medium">
          <svg class="h-3 w-3 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/></svg>
          ${esc(comment.judulBerita)}${comment.laporanBaru ? ` · <span class="rounded-full bg-rose-100 px-2 py-0.5 text-[11px] font-bold text-rose-700 ring-1 ring-rose-200">${comment.laporanBaru} laporan</span>` : ''}
        </p>
        <div class="mt-2.5 rounded-lg bg-white p-3 ring-1 ring-ink/10">
          <p class="whitespace-pre-wrap wrap-break-word text-xs sm:text-sm text-slate-700 leading-relaxed">${esc(comment.isi)}</p>
        </div>
        <div class="mt-3 flex flex-wrap items-center justify-between gap-2">
          <span class="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${comment.status === 'pending' ? 'bg-amber-100 text-amber-800 ring-1 ring-amber-200' : comment.status === 'approved' ? 'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-200' : 'bg-rose-100 text-rose-800 ring-1 ring-rose-200'}">
            ${comment.status === 'pending' ? 'Menunggu persetujuan' : comment.status === 'approved' ? 'Ditampilkan' : 'Ditolak'}
          </span>
          <div class="flex flex-wrap items-center gap-2">
            ${comment.status !== 'approved' ? `<button data-moderate="${esc(comment.id)}" data-status="approved" class="rounded-xl px-3 py-1.5 text-xs font-bold text-emerald-700 ring-1 ring-emerald-300 hover:bg-emerald-50 transition">Setujui</button>` : ''}
            ${comment.status !== 'rejected' ? `<button data-moderate="${esc(comment.id)}" data-status="rejected" class="rounded-xl px-3 py-1.5 text-xs font-semibold text-amber-700 ring-1 ring-amber-300 hover:bg-amber-50 transition">Tolak</button>` : ''}
            <button data-delete-comment="${esc(comment.id)}" class="rounded-xl px-3 py-1.5 text-xs font-semibold text-rose-700 ring-1 ring-rose-200 hover:bg-rose-50 transition">Hapus</button>
          </div>
        </div>
      </li>`).join('') : '<li class="rounded-xl bg-slate-50/70 p-4 text-center text-sm text-slate-500 ring-1 ring-ink/10">Belum ada komentar untuk status ini.</li>';
    if (window.FX) {
      window.FX.reveal($('#laporan-list').children);
      window.FX.reveal($('#komentar-admin-list').children);
    }
  }

  async function loadSiteSettings() {
    const settings = await api('/api/admin/site-settings');
    $('#setting-brand').value = settings.brandName;
    $('#setting-organization').value = settings.organizationName;
    $('#setting-district').value = settings.district;
    $('#setting-address').value = settings.address;
    $('#setting-phone').value = settings.phone;
    $('#setting-email').value = settings.email;
    $('#setting-hours').value = settings.serviceHours;
    $('#setting-announcement-enabled').checked = settings.announcementEnabled;
    $('#setting-announcement').value = settings.announcement;
  }

  async function loadActivity() {
    const status = $('#activity-status');
    status.textContent = 'Memuat log aktivitas.';
    const data = await api('/api/admin/aktivitas?limit=50');
    const list = $('#activity-list');
    list.innerHTML = data.items.length ? data.items.map((item) => `
      <tr class="hover:bg-slate-50/70 transition">
        <td class="whitespace-nowrap px-4 py-3.5 font-mono text-xs text-slate-600">${esc(new Date(item.createdAt).toLocaleString('id-ID'))}</td>
        <td class="px-4 py-3.5"><span class="inline-flex items-center rounded-md bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700">${esc(item.actor)}</span></td>
        <td class="px-4 py-3.5 font-semibold text-ink text-xs sm:text-sm">${esc(item.action)}</td>
        <td class="max-w-xs wrap-break-word px-4 py-3.5 text-xs sm:text-sm text-slate-600">${esc(item.detail || '-')}</td>
        <td class="px-4 py-3.5"><span class="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold ${item.outcome === 'berhasil' ? 'bg-emerald-100 text-emerald-800 ring-1 ring-emerald-200' : 'bg-rose-100 text-rose-800 ring-1 ring-rose-200'}">${esc(item.outcome)}</span></td>
      </tr>`).join('') :
      '<tr><td colspan="5" class="px-4 py-6 text-center text-slate-500">Belum ada aktivitas admin.</td></tr>';
    status.textContent = `${data.items.length} aktivitas terbaru dimuat.`;
  }

  function aggregateTrafficBuckets(daily, days) {
    if (!Array.isArray(daily) || !daily.length) return [];
    if (days <= 30) {
      return daily.map((day, idx) => {
        const d = new Date(`${day.date}T00:00:00+07:00`);
        const fullDate = d.toLocaleDateString('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
        const shortLabel = days <= 7
          ? d.toLocaleDateString('id-ID', { weekday: 'short' })
          : (idx % 5 === 0 || idx === daily.length - 1 ? d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' }) : '');
        return {
          label: shortLabel,
          views: Number(day.views) || 0,
          visitors: Number(day.visitors) || 0,
          detail: `${fullDate}: ${(Number(day.views) || 0).toLocaleString('id-ID')} tampilan halaman · ${(Number(day.visitors) || 0).toLocaleString('id-ID')} pengunjung unik`
        };
      });
    }
    const bucketSize = days <= 90 ? 6 : 10;
    const buckets = [];
    for (let i = 0; i < daily.length; i += bucketSize) {
      const slice = daily.slice(i, i + bucketSize);
      const startD = new Date(`${slice[0].date}T00:00:00+07:00`);
      const endD = new Date(`${slice[slice.length - 1].date}T00:00:00+07:00`);
      const views = slice.reduce((sum, item) => sum + (Number(item.views) || 0), 0);
      const visitors = slice.reduce((sum, item) => sum + (Number(item.visitors) || 0), 0);
      const startStr = startD.toLocaleDateString('id-ID', { day: 'numeric', month: 'short' });
      const endStr = endD.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' });
      const showTick = (buckets.length % 3 === 0) || (i + bucketSize >= daily.length);
      buckets.push({
        label: showTick ? startStr : '',
        views,
        visitors,
        detail: `${startStr} – ${endStr}: ${views.toLocaleString('id-ID')} tampilan halaman · ${visitors.toLocaleString('id-ID')} kunjungan harian unik`
      });
    }
    return buckets;
  }

  function renderTrafficChart(daily, days) {
    const root = $('#traffic-chart');
    const detailEl = $('#traffic-chart-detail');
    const buckets = aggregateTrafficBuckets(daily, days || trafficDays);
    if (!buckets.length) {
      root.innerHTML = '<p class="p-6 text-center text-sm text-slate-500">Belum ada data trafik.</p>';
      return;
    }

    const width = 720;
    const height = 240;
    const padding = { top: 24, right: 16, bottom: 36, left: 36 };
    const chartWidth = width - padding.left - padding.right;
    const chartHeight = height - padding.top - padding.bottom;
    const maxValue = Math.max(1, ...buckets.map((b) => b.views));
    const bandWidth = chartWidth / buckets.length;
    const barWidth = Math.max(8, Math.min(36, bandWidth * 0.56));
    const barRadius = barWidth >= 16 ? 6 : 3;
    const baseline = padding.top + chartHeight;

    const grid = [0, 0.5, 1].map((fraction) => {
      const y = padding.top + chartHeight * (1 - fraction);
      const value = Math.round(maxValue * fraction);
      return `<g aria-hidden="true">
        <line x1="${padding.left}" y1="${y}" x2="${width - padding.right}" y2="${y}" stroke="#e2e8f0" stroke-dasharray="4 4"/>
        <text x="${padding.left - 8}" y="${y + 4}" text-anchor="end" fill="#94a3b8" font-size="10" font-family="sans-serif">${value}</text>
      </g>`;
    }).join('');

    const bars = buckets.map((bucket, index) => {
      const value = bucket.views;
      const barHeight = value ? Math.max(6, (value / maxValue) * chartHeight) : 0;
      const x = padding.left + bandWidth * index + (bandWidth - barWidth) / 2;
      const y = baseline - barHeight;
      const detail = bucket.detail;

      const barElement = value > 0
        ? `<rect class="traffic-bar-fill transition-all" x="${x}" y="${y}" width="${barWidth}" height="${barHeight}" rx="${barRadius}" fill="url(#trafficBarGrad)"/>`
        : `<line x1="${x + 2}" y1="${baseline}" x2="${x + barWidth - 2}" y2="${baseline}" stroke="#cbd5e1" stroke-width="2.5" stroke-linecap="round"/>`;

      return `
        <g class="traffic-bar cursor-pointer focus:outline-none" tabindex="0" role="img" aria-label="${esc(detail)}" data-traffic-point="${esc(detail)}">
          <title>${esc(detail)}</title>
          <rect x="${padding.left + bandWidth * index}" y="${padding.top}" width="${bandWidth}" height="${chartHeight}" fill="transparent"/>
          ${barElement}
          ${bucket.label ? `<text x="${x + barWidth / 2}" y="${height - 12}" text-anchor="middle" fill="${value > 0 ? '#0f172a' : '#94a3b8'}" font-size="10.5" font-weight="${value > 0 ? '700' : '500'}" font-family="sans-serif">${esc(bucket.label)}</text>` : ''}
        </g>`;
    });

    root.innerHTML = `<svg class="traffic-bar-svg w-full h-auto overflow-visible" viewBox="0 0 ${width} ${height}" role="img" aria-label="Grafik kunjungan"><defs><linearGradient id="trafficBarGrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stop-color="#38bdf8"/><stop offset="100%" stop-color="#0284c7"/></linearGradient></defs>${grid}<line x1="${padding.left}" y1="${baseline}" x2="${width - padding.right}" y2="${baseline}" stroke="#cbd5e1" stroke-width="1.5"/>${bars.join('')}</svg>`;

    if (detailEl) {
      const latest = buckets[buckets.length - 1];
      detailEl.textContent = latest ? `Terbaru — ${latest.detail}` : 'Arahkan kursor pada batang grafik untuk melihat rincian kunjungan.';
    }

    root.querySelectorAll('[data-traffic-point]').forEach((bar) => {
      const showDetail = () => {
        if (detailEl) detailEl.textContent = bar.dataset.trafficPoint;
      };
      bar.addEventListener('mouseenter', showDetail);
      bar.addEventListener('focus', showDetail);
    });
  }

  function renderTrafficPages(topPages) {
    const colors = ['#0d9488', '#8b5cf6', '#f97316', '#84cc16', '#6366f1'];
    const pageNames = {
      '/': 'Beranda',
      '/berita.html': 'Berita',
      '/berita-detail.html': 'Detail berita',
      '/aspirasi.html': 'Aspirasi',
      '/kebijakan.html': 'Kebijakan & privasi'
    };
    const pages = topPages.map((item, index) => ({
      name: pageNames[item.path] || item.path,
      views: Number(item.views) || 0,
      color: colors[index % colors.length]
    }));
    const total = pages.reduce((sum, item) => sum + item.views, 0);
    const chart = $('#traffic-category-chart');
    $('#traffic-top-page-name').textContent = pages[0] ? pages[0].name : 'Belum ada data';
    $('#traffic-top-page-views').textContent = pages[0]
      ? `${pages[0].views.toLocaleString('id-ID')} tampilan pada rentang terpilih`
      : 'Belum ada kunjungan';
    $('#traffic-donut-total').textContent = total.toLocaleString('id-ID');
    chart.setAttribute('aria-label', `Diagram kunjungan per halaman, total ${total} tampilan`);

    let progress = 0;
    const gradient = pages.filter((item) => item.views > 0).map((item) => {
      const start = progress;
      progress += item.views / total * 100;
      return `${item.color} ${start.toFixed(2)}% ${progress.toFixed(2)}%`;
    });
    chart.style.background = total
      ? `conic-gradient(${gradient.join(', ')})`
      : 'conic-gradient(#e2e8f0 0% 100%)';
    $('#traffic-top-pages').innerHTML = pages.length ? pages.map((item) => {
      const pct = total > 0 ? Math.round((item.views / total) * 100) : 0;
      return `
      <li class="group rounded-xl border border-slate-200/80 bg-slate-50/70 p-3 transition hover:border-slate-300 hover:bg-slate-100/70">
        <div class="flex items-center justify-between text-xs">
          <span class="flex min-w-0 items-center gap-2.5 font-semibold text-slate-800">
            <span class="h-2.5 w-2.5 shrink-0 rounded-full shadow-xs" style="background-color: ${item.color}"></span>
            <span class="truncate">${esc(item.name)}</span>
          </span>
          <span class="ml-2 shrink-0 font-mono font-bold text-slate-900">${item.views.toLocaleString('id-ID')} <span class="font-semibold text-[11px] text-slate-400">(${pct}%)</span></span>
        </div>
        <div class="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
          <div class="h-full rounded-full transition-all duration-500" style="background-color: ${item.color}; width: ${pct}%"></div>
        </div>
      </li>`;
    }).join('') : '<li class="text-xs text-slate-500 py-3 text-center">Belum ada kunjungan pada rentang ini.</li>';
  }

  async function loadTraffic() {
    const status = $('#traffic-status');
    status.textContent = 'Memuat ringkasan trafik.';
    const result = await api('/api/admin/traffic?days=' + trafficDays);
    const today = new Date(`${result.overview.local_date}T00:00:00+07:00`);
    const dateLabel = today.toLocaleDateString('id-ID', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
    });
    $('#traffic-period-label').textContent = `${dateLabel} · Bakesbangpol Ponorogo · Ringkasan ${trafficDays} hari terakhir`;
    $('#traffic-chart-subtitle').textContent = trafficDays <= 30
      ? `${trafficDays} hari terakhir · tampilan halaman per hari`
      : `${trafficDays} hari terakhir · dikelompokkan per ${trafficDays <= 90 ? 6 : 10} hari`;
    $('#traffic-month-label').textContent = `Tampilan ${today.toLocaleDateString('id-ID', { month: 'long', year: 'numeric' })}`;
    $('#traffic-visitors-today').textContent = Number(result.overview.today_visitors).toLocaleString('id-ID');
    const visitorChange = Number(result.overview.today_visitors) - Number(result.overview.yesterday_visitors);
    const changeLabel = visitorChange === 0
      ? 'Sama dengan kemarin'
      : `${visitorChange > 0 ? '+' : '−'}${Math.abs(visitorChange).toLocaleString('id-ID')} dari kemarin`;
    $('#traffic-today-change').textContent = changeLabel;
    $('#traffic-month-views').textContent = Number(result.overview.month_views).toLocaleString('id-ID');
    $('#traffic-views-total').textContent = Number(result.totals.views).toLocaleString('id-ID');
    renderTrafficChart(result.daily, trafficDays);
    renderTrafficPages(result.topPages);
    status.textContent = `Analitik ${trafficDays} hari dimuat.`;
  }

  function clearStructurePhotoPreview() {
    if (structurePreviewUrl) URL.revokeObjectURL(structurePreviewUrl);
    structurePreviewUrl = '';
    $('#struktur-photo-new-preview').classList.add('hidden');
    $('#struktur-photo-new-preview').classList.remove('flex');
    $('#struktur-photo-new-image').removeAttribute('src');
    $('#struktur-photo-new-label').textContent = '';
  }

  function resetStructureForm() {
    structureEditingId = null;
    structureForm.reset();
    clearStructurePhotoPreview();
    $('#struktur-form-kicker').textContent = 'Anggota baru';
    $('#struktur-form-title').textContent = 'Tambah anggota';
    $('#struktur-submit').textContent = 'Simpan anggota';
    $('#struktur-cancel').classList.add('hidden');
    $('#struktur-photo-current').classList.add('hidden');
    $('#struktur-photo-preview').removeAttribute('src');
    $('#struktur-feedback').textContent = '';
    $('#struktur-feedback').className = 'mt-3 text-sm';
  }

  function renderStructure() {
    const root = $('#struktur-admin-list');
    if (!structureData || !Array.isArray(structureData.sections) || !Array.isArray(structureData.members)) {
      root.innerHTML = '<p class="rounded-2xl bg-white p-6 text-sm text-red-700 ring-1 ring-ink/10">Data struktur organisasi tidak valid.</p>';
      return;
    }
    $('#struktur-admin-total').textContent = `${structureData.members.length} anggota · ${structureData.sections.length} bagian`;
    const overviewStruktur = $('#overview-struktur-count');
    if (overviewStruktur) overviewStruktur.textContent = structureData.members.length.toLocaleString('id-ID');
    $('#struktur-section').innerHTML = structureData.sections.map((section) =>
      `<option value="${esc(section.id)}">${esc(section.title)}</option>`
    ).join('');
    root.innerHTML = structureData.sections.map((section) => {
      const members = structureData.members.filter((person) => person.sectionId === section.id)
        .sort((a, b) => a.order - b.order);
      return `<section class="admin-card overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <header class="flex flex-wrap items-end justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-4 sm:px-5">
          <div class="min-w-0">
            <h3 class="font-bold leading-snug text-slate-900">${esc(section.title)}</h3>
            <p class="mt-1 text-xs leading-relaxed text-slate-500">${esc(section.description)}</p>
          </div>
          <span class="rounded-full border border-sky-200 bg-sky-50 px-3 py-1 text-xs font-bold text-sky-800">${members.length} orang</span>
        </header>
        <ul class="grid gap-3 p-4 sm:grid-cols-2 sm:p-5">${members.map((person) => `
          <li class="flex min-w-0 items-center gap-3.5 rounded-xl border border-slate-200 bg-white p-3.5">
            ${person.photo
              ? `<img src="${esc(person.photo)}" alt="" class="h-14 w-14 shrink-0 rounded-xl object-cover ring-1 ring-slate-200">`
              : `<span class="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl bg-sky-100 font-display text-sm font-bold tracking-wider text-primary-dark select-none">${esc(person.name.trim().split(/\s+/).slice(0, 2).map((part) => part[0] || '').join('').toUpperCase())}</span>`}
            <div class="min-w-0 flex-1">
              <p class="line-clamp-2 text-sm font-bold leading-snug text-slate-900">${esc(person.name)}</p>
              <p class="mt-1 line-clamp-2 text-xs leading-relaxed text-slate-500">${esc(person.position)}</p>
            </div>
            <div class="flex shrink-0 flex-col gap-1.5">
              <button type="button" data-edit-structure="${esc(person.id)}" class="rounded-xl border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-bold text-sky-800 transition hover:bg-sky-100">Edit</button>
              <button type="button" data-delete-structure="${esc(person.id)}" aria-label="Hapus ${esc(person.name)}" class="rounded-xl border border-rose-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-50">Hapus</button>
            </div>
          </li>`).join('') || '<li class="rounded-xl bg-slate-50 p-4 text-sm text-slate-500 sm:col-span-2">Belum ada anggota pada bagian ini.</li>'}</ul>
      </section>`;
    }).join('');
    if (window.FX) window.FX.reveal(root.children);
  }

  async function loadStructure() {
    structureData = await api('/api/admin/struktur');
    renderStructure();
  }

  function editStructureMember(member) {
    if (!member) return;
    structureEditingId = member.id;
    structureForm.reset();
    clearStructurePhotoPreview();
    $('#struktur-name').value = member.name;
    $('#struktur-position').value = member.position;
    $('#struktur-section').value = member.sectionId;
    $('#struktur-form-kicker').textContent = 'Perbarui data anggota';
    $('#struktur-form-title').textContent = 'Edit anggota';
    $('#struktur-submit').textContent = 'Simpan perubahan';
    $('#struktur-cancel').classList.remove('hidden');
    $('#struktur-feedback').textContent = '';
    $('#struktur-photo-current').classList.toggle('hidden', !member.photo);
    if (member.photo) $('#struktur-photo-preview').src = member.photo;
    structureForm.scrollIntoView({ behavior: 'smooth', block: 'start' });
    $('#struktur-name').focus({ preventScroll: true });
  }

  structurePhotoInput.addEventListener('change', () => {
    clearStructurePhotoPreview();
    const file = structurePhotoInput.files && structurePhotoInput.files[0];
    if (!file) return;
    const feedback = $('#struktur-feedback');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 3 * 1024 * 1024) {
      structurePhotoInput.value = '';
      feedback.textContent = file.size > 3 * 1024 * 1024
        ? 'Ukuran foto maksimal 3 MB.'
        : 'Foto harus berformat JPG, PNG, atau WebP.';
      feedback.className = 'mt-3 text-sm font-semibold text-red-700';
      return;
    }
    structurePreviewUrl = URL.createObjectURL(file);
    $('#struktur-photo-new-image').src = structurePreviewUrl;
    $('#struktur-photo-new-label').textContent = file.name;
    $('#struktur-photo-new-preview').classList.remove('hidden');
    $('#struktur-photo-new-preview').classList.add('flex');
    $('#struktur-remove-photo').checked = false;
    feedback.textContent = '';
  });

  $('#struktur-remove-photo').addEventListener('change', (event) => {
    if (event.target.checked && structurePhotoInput.files.length) {
      structurePhotoInput.value = '';
      clearStructurePhotoPreview();
    }
  });

  structureForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('#struktur-submit');
    const feedback = $('#struktur-feedback');
    if (structurePhotoInput.files.length && $('#struktur-remove-photo').checked) {
      feedback.textContent = 'Pilih foto baru atau hapus foto lama, bukan keduanya.';
      feedback.className = 'mt-3 text-sm font-semibold text-red-700';
      return;
    }
    button.disabled = true;
    feedback.textContent = 'Menyimpan data anggota...';
    feedback.className = 'mt-3 text-sm text-slate-600';
    try {
      const endpoint = structureEditingId
        ? '/api/admin/struktur/' + encodeURIComponent(structureEditingId)
        : '/api/admin/struktur';
      await api(endpoint, {
        method: structureEditingId ? 'PUT' : 'POST',
        body: new FormData(structureForm)
      });
      toast(structureEditingId ? 'Data anggota diperbarui.' : 'Anggota ditambahkan.', true);
      resetStructureForm();
      await loadStructure();
    } catch (error) {
      feedback.textContent = error.message;
      feedback.className = 'mt-3 text-sm font-semibold text-red-700';
    } finally {
      button.disabled = false;
    }
  });

  $('#struktur-cancel').addEventListener('click', resetStructureForm);
  $('#struktur-admin-list').addEventListener('click', async (event) => {
    const edit = event.target.closest('[data-edit-structure]');
    const remove = event.target.closest('[data-delete-structure]');
    if (edit) {
      editStructureMember(structureData.members.find((member) => member.id === edit.dataset.editStructure));
      return;
    }
    if (!remove) return;
    const memberToRemove = structureData.members.find((member) => member.id === remove.dataset.deleteStructure);
    if (!(await askConfirm({
      title: 'Hapus anggota struktur?',
      message: `Hapus "${memberToRemove ? memberToRemove.name : 'anggota ini'}" dari struktur organisasi Bakesbangpol?`,
      confirmText: 'Ya, Hapus Anggota'
    }))) return;
    remove.disabled = true;
    try {
      await api('/api/admin/struktur/' + encodeURIComponent(remove.dataset.deleteStructure), { method: 'DELETE' });
      toast('Anggota dihapus dari struktur organisasi.', true);
      if (structureEditingId === remove.dataset.deleteStructure) resetStructureForm();
      await loadStructure();
    } catch (error) {
      remove.disabled = false;
      toast(error.message, false);
    }
  });

  async function loadDocumentation() {
    const data = await api('/api/admin/dokumentasi');
    $('#dokumentasi-total').textContent = '(' + data.total + ')';
    const overviewDok = $('#overview-dokumentasi-count');
    if (overviewDok) overviewDok.textContent = Number(data.total).toLocaleString('id-ID');
    $('#dokumentasi-admin-list').innerHTML = data.items.length ? data.items.map((item) => `
      <li class="admin-card flex min-w-0 items-center gap-3.5 rounded-2xl bg-white p-3.5">
        <span class="relative shrink-0">
          <img src="${esc(item.gambar)}" alt="" class="h-16 w-16 sm:h-18 sm:w-18 rounded-xl object-cover ring-1 ring-slate-200">
          ${(1 + (item.galeri || []).length) > 1 ? `<span class="absolute -right-1.5 -top-1.5 rounded-full bg-ink px-2 py-0.5 text-[10px] font-bold text-white shadow-xs">${1 + (item.galeri || []).length} foto</span>` : ''}
        </span>
        <div class="min-w-0 flex-1">
          <p class="line-clamp-2 text-sm font-bold leading-snug text-slate-900">${esc(item.judul)}</p>
          <div class="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <span class="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-700">${esc(item.kategori)}</span>
            <span>${esc(item.tanggal)}</span>
          </div>
        </div>
        <button type="button" data-delete-documentation="${esc(item.id)}" aria-label="Hapus dokumentasi: ${esc(item.judul)}" class="shrink-0 rounded-xl border border-rose-200 bg-white px-3 py-1.5 text-xs font-semibold text-rose-700 transition hover:bg-rose-50">Hapus</button>
      </li>`).join('') :
      '<li class="rounded-2xl border border-slate-200 bg-slate-50 p-6 text-center text-sm text-slate-500 sm:col-span-2">Belum ada foto dokumentasi tersimpan.</li>';
    if (window.FX) window.FX.reveal($('#dokumentasi-admin-list').children);
  }

  function clearDocumentationPreview() {
    documentationPreviewUrls.forEach((url) => URL.revokeObjectURL(url));
    documentationPreviewUrls = [];
    const preview = $('#dokumentasi-preview');
    preview.replaceChildren();
    preview.classList.remove('grid');
    preview.classList.add('hidden');
  }

  documentationInput.addEventListener('change', () => {
    clearDocumentationPreview();
    const files = Array.from(documentationInput.files || []);
    const feedback = $('#dokumentasi-feedback');
    if (files.length > 10) {
      feedback.textContent = 'Pilih maksimal 10 foto dalam satu postingan.';
      feedback.className = 'text-sm font-semibold text-red-700';
      return;
    }
    if (!files.length) return;
    const preview = $('#dokumentasi-preview');
    preview.innerHTML = files.map((file, index) => {
      const url = URL.createObjectURL(file);
      documentationPreviewUrls.push(url);
      return `
        <span class="relative block aspect-square overflow-hidden rounded-lg bg-cream">
          <img src="${url}" alt="Pratinjau foto ${index + 1}" class="h-full w-full object-cover">
          ${index === 0 ? '<span class="absolute bottom-1 left-1 rounded bg-ink/80 px-1.5 py-0.5 text-[10px] font-semibold text-white">Sampul</span>' : ''}
        </span>`;
    }).join('');
    preview.classList.add('grid');
    preview.classList.remove('hidden');
    feedback.textContent = `${files.length} foto dipilih.`;
    feedback.className = 'text-sm text-slate-600';
  });

  documentationForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('#dokumentasi-submit');
    const feedback = $('#dokumentasi-feedback');
    if (!documentationInput.files || !documentationInput.files.length || documentationInput.files.length > 10) {
      feedback.textContent = 'Pilih antara 1 sampai 10 foto untuk diposting.';
      feedback.className = 'text-sm font-semibold text-red-700';
      return;
    }
    let saved = false;
    button.disabled = true;
    feedback.textContent = 'Mengunggah...';
    feedback.className = 'text-sm text-slate-600';
    try {
      await api('/api/admin/dokumentasi', {
        method: 'POST',
        body: new FormData(documentationForm)
      });
      saved = true;
      documentationForm.reset();
      clearDocumentationPreview();
      $('#dokumentasi-tanggal').value = today();
      feedback.textContent = 'Postingan dokumentasi berhasil diterbitkan.';
      feedback.className = 'text-sm font-semibold text-green-800';
    } catch (error) {
      feedback.textContent = error.message;
      feedback.className = 'text-sm font-semibold text-red-700';
    } finally {
      button.disabled = false;
    }
    if (saved) loadDocumentation().catch((error) => toast(error.message, false));
  });

  $('#dokumentasi-admin-list').addEventListener('click', async (event) => {
    const button = event.target.closest('[data-delete-documentation]');
    if (!button) return;
    if (!(await askConfirm({
      title: 'Hapus album dokumentasi?',
      message: 'Postingan dokumentasi beserta foto di dalamnya akan dihapus dari galeri publik.',
      confirmText: 'Ya, Hapus Dokumentasi'
    }))) return;
    button.disabled = true;
    try {
      await api('/api/admin/dokumentasi/' + encodeURIComponent(button.dataset.deleteDocumentation), { method: 'DELETE' });
      toast('Dokumentasi dihapus.', true);
      loadDocumentation().catch((error) => toast(error.message, false));
    } catch (error) {
      button.disabled = false;
      toast(error.message, false);
    }
  });

  $('#site-settings-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = $('#save-site-settings');
    const feedback = $('#site-settings-feedback');
    button.disabled = true;
    feedback.textContent = 'Menyimpan...';
    feedback.className = 'text-sm text-slate-600';
    const settings = {
      brandName: $('#setting-brand').value,
      organizationName: $('#setting-organization').value,
      district: $('#setting-district').value,
      address: $('#setting-address').value,
      phone: $('#setting-phone').value,
      email: $('#setting-email').value,
      serviceHours: $('#setting-hours').value,
      announcementEnabled: $('#setting-announcement-enabled').checked,
      announcement: $('#setting-announcement').value
    };
    try {
      await api('/api/admin/site-settings', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings)
      });
      feedback.textContent = 'Pengaturan berhasil disimpan dan sudah diterapkan.';
      feedback.className = 'text-sm font-semibold text-green-800';
    } catch (error) {
      feedback.textContent = error.message;
      feedback.className = 'text-sm font-semibold text-red-700';
    } finally {
      button.disabled = false;
    }
  });

  async function moderateComment(id, status) {
    if (status === 'rejected' && !(await askConfirm({
      title: 'Tolak komentar ini?',
      message: 'Komentar ini beserta seluruh balasannya akan ditandai ditolak dan disembunyikan dari publik.',
      confirmText: 'Ya, Tolak Komentar'
    }))) return;
    await api('/api/admin/komentar/' + encodeURIComponent(id), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status })
    });
    toast(status === 'approved' ? 'Komentar disetujui dan ditampilkan.' : 'Komentar beserta balasannya ditolak.', true);
    await loadModeration();
  }

  async function deleteComment(id) {
    if (!(await askConfirm({
      title: 'Hapus komentar secara permanen?',
      message: 'Komentar ini beserta semua balasan di bawahnya akan dihapus dan tidak dapat dikembalikan.',
      confirmText: 'Ya, Hapus Komentar'
    }))) return;
    await api('/api/admin/komentar/' + encodeURIComponent(id), { method: 'DELETE' });
    toast('Komentar dan balasannya dihapus.', true);
    await loadModeration();
  }

  $('#laporan-list').addEventListener('click', async (e) => {
    const review = e.target.closest('[data-review-report]');
    const clear = e.target.closest('[data-clear-report]');
    const remove = e.target.closest('[data-delete-reported]');
    try {
      if (review) {
        await api('/api/admin/laporan-komentar/' + encodeURIComponent(review.dataset.reviewReport), { method: 'PATCH' });
        toast('Laporan ditandai sudah ditinjau.', true);
        await loadModeration();
      } else if (clear) {
        await api('/api/admin/laporan-komentar/' + encodeURIComponent(clear.dataset.clearReport), { method: 'DELETE' });
        toast('Laporan dihapus.', true);
        await loadModeration();
      } else if (remove) {
        await deleteComment(remove.dataset.deleteReported);
      }
    } catch (err) { toast(err.message, false); }
  });

  $('#komentar-admin-list').addEventListener('click', async (e) => {
    const moderate = e.target.closest('[data-moderate]');
    const remove = e.target.closest('[data-delete-comment]');
    if (!moderate && !remove) return;
    try {
      if (moderate) await moderateComment(moderate.dataset.moderate, moderate.dataset.status);
      else await deleteComment(remove.dataset.deleteComment);
    }
    catch (err) { toast(err.message, false); }
  });
  $('#komentar-status-filter').addEventListener('change', () => {
    loadModeration().catch((err) => toast(err.message, false));
  });
  $('#refresh-activity').addEventListener('click', () => {
    loadActivity().catch((err) => {
      $('#activity-status').textContent = 'Log aktivitas gagal dimuat.';
      $('#activity-list').innerHTML = '<tr><td colspan="5" class="px-4 py-5 text-center text-red-700">Log aktivitas gagal dimuat. Silakan coba lagi.</td></tr>';
      toast(err.message, false);
    });
  });
  $('#refresh-traffic').addEventListener('click', () => {
    loadTraffic().catch((error) => {
      $('#traffic-status').textContent = 'Analitik trafik gagal dimuat.';
      $('#traffic-chart').innerHTML = '<p class="p-6 text-center text-sm text-red-700">Data trafik gagal dimuat. Silakan coba lagi.</p>';
      toast(error.message, false);
    });
  });
  document.querySelectorAll('[data-traffic-days]').forEach((button) => {
    button.addEventListener('click', () => {
      trafficDays = Number(button.dataset.trafficDays);
      document.querySelectorAll('[data-traffic-days]').forEach((item) => {
        const selected = item === button;
        item.setAttribute('aria-pressed', String(selected));
        item.className = selected
          ? 'inline-flex h-8 items-center rounded-lg bg-white px-3 text-xs font-bold text-primary-dark shadow-xs'
          : 'inline-flex h-8 items-center rounded-lg px-3 text-xs font-semibold text-slate-600 hover:bg-white hover:text-ink';
      });
      loadTraffic().catch((error) => {
        $('#traffic-status').textContent = 'Analitik trafik gagal dimuat.';
        toast(error.message, false);
      });
    });
  });

  $('#list').addEventListener('click', async (e) => {
    const ed = e.target.closest('[data-edit]');
    const del = e.target.closest('[data-del]');
    try {
      if (ed) {
        const b = await api('/api/berita/' + encodeURIComponent(ed.dataset.edit));
        editingId = b.id;
        form.reset();
        clearBeritaCoverPreview();
        clearBeritaGalleryPreview();
        $('#judul').value = b.judul;
        $('#kategori').value = b.kategori;
        $('#tanggal').value = b.tanggal;
        $('#isi').value = b.isi;
        setIsiPreviewMode(false);
        updateIsiMeta();
        $('#gambar-lama').classList.toggle('hidden', !b.gambar);
        if (b.gambar) $('#gambar-preview').src = b.gambar;
        
        const gal = b.galeri || [];
        $('#galeri-lama').classList.toggle('hidden', !gal.length);
        $('#galeri-lama-isi').innerHTML = gal.map((src) => `
          <label class="block text-sm">
            <img src="${esc(src)}" alt="" class="h-20 w-full rounded-lg object-cover">
            <span class="mt-1 flex items-center gap-1"><input type="checkbox" name="hapus_galeri" value="${esc(src)}"> Hapus</span>
          </label>`).join('');
        $('#form-title').textContent = 'Edit berita';
        $('#submit').textContent = 'Simpan perubahan';
        $('#cancel').classList.remove('hidden');
        window.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (del) {
        if (!(await askConfirm({
          title: 'Hapus berita ini?',
          message: 'Berita beserta komentar terkait akan dihapus permanen dan tidak bisa dibatalkan.',
          confirmText: 'Ya, Hapus Berita'
        }))) return;
        await api('/api/berita/' + encodeURIComponent(del.dataset.del), { method: 'DELETE' });
        if (editingId === del.dataset.del) resetForm();
        toast('Berita dihapus.', true);
        await loadList();
      }
    } catch (err) { toast(err.message, false); }
  });

  $('#pager').addEventListener('click', (e) => {
    const b = e.target.closest('[data-p]');
    if (b) { page = +b.dataset.p; loadList(); }
  });

  $('#cancel').addEventListener('click', resetForm);

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#submit');
    btn.disabled = true;
    try {
      const url = editingId ? '/api/berita/' + encodeURIComponent(editingId) : '/api/berita';
      await api(url, { method: editingId ? 'PUT' : 'POST', body: new FormData(form) });
      toast(editingId ? 'Perubahan disimpan.' : 'Berita diterbitkan.', true);
      resetForm();
      page = 1;
      await loadList();
    } catch (err) { toast(err.message, false); }
    btn.disabled = false;
  });

  $('#logout').addEventListener('click', async () => {
    await fetch('/api/logout', { method: 'POST' });
    location.href = '/admin/login.html';
  });

  (async function init() {
    try {
      await api('/api/admin/me');
      resetForm();
      await loadKategori();
      await loadList();
      await loadModeration();
      await loadSiteSettings();
      resetStructureForm();
      await loadStructure();
      $('#dokumentasi-tanggal').value = today();
      await loadDocumentation();
      await loadTraffic();
      await loadActivity().catch((error) => {
        $('#activity-status').textContent = 'Log aktivitas tidak tersedia.';
        $('#activity-list').innerHTML = '<tr><td colspan="5" class="px-4 py-5 text-center text-red-700">Log aktivitas tidak dapat dimuat. Periksa pembaruan server dan migrasi database.</td></tr>';
        console.error('Log aktivitas gagal dimuat:', error);
      });
      setInterval(() => {
        if (document.hidden) return;
        loadActivity().catch((error) => console.error('Log aktivitas gagal dimuat:', error));
        loadTraffic().catch((error) => console.error('Analitik trafik gagal dimuat:', error));
      }, 60000);
    } catch (e) {
      if (!location.pathname.endsWith('/login.html')) toast(e.message, false);
    }
  })();
})();
