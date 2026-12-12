/* Pembaca artikel, lightbox galeri, komentar, reaksi, dan laporan pada berita-detail.html. */
(async function () {
  const { esc, tanggal, estimasiBaca } = window.BK;
  const id = new URLSearchParams(location.search).get('id');
  const box = document.getElementById('artikel');
  let beritaAda = false;
  let galleryPhotos = [];
  let articleTitleText = '';
  try {
    const r = await fetch('/api/berita/' + encodeURIComponent(id || ''));
    if (!r.ok) throw new Error();
    const b = await r.json();
    beritaAda = true;
    articleTitleText = b.judul;
    document.title = b.judul + ' | Bakesbangpol Kabupaten Ponorogo';
    const readTime = estimasiBaca ? estimasiBaca(b.isi) : '1 menit baca';
    const waShareUrl = 'https://wa.me/?text=' + encodeURIComponent(b.judul + ' — ' + location.href);
    galleryPhotos = [b.gambar, ...(b.galeri || [])].filter(Boolean);
    const paragraf = esc(b.isi).split(/\n{2,}/)
      .map((p) => `<p class="mb-5">${p.replace(/\n/g, '<br>')}</p>`).join('');
    box.innerHTML = `
      <header class="mx-auto max-w-4xl">
        <nav aria-label="Breadcrumb" class="mb-3 flex flex-wrap items-center gap-1.5 text-xs font-semibold text-slate-500">
          <a href="/" class="hover:text-primary-dark">Beranda</a>
          <span aria-hidden="true">&rsaquo;</span>
          <a href="/berita.html" class="hover:text-primary-dark">Berita</a>
          <span aria-hidden="true">&rsaquo;</span>
          <a href="/berita.html?kategori=${encodeURIComponent(b.kategori)}" class="text-primary-dark hover:underline">${esc(b.kategori)}</a>
        </nav>
        <p class="inline-flex rounded-full bg-sky-100 px-3 py-1 text-sm font-semibold text-primary-dark">${esc(b.kategori)}</p>
        <h1 class="mt-4 text-3xl font-bold leading-[1.15] tracking-tight text-ink sm:text-4xl md:text-5xl">${esc(b.judul)}</h1>
        <div class="mt-5 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-5">
          <div class="flex flex-wrap items-center gap-3 text-sm text-slate-500">
            <span class="inline-flex items-center gap-1.5"><svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/></svg><time datetime="${esc(b.tanggal)}">${tanggal(b.tanggal)}</time></span>
            <span aria-hidden="true">&middot;</span>
            <span class="inline-flex items-center gap-1.5 font-medium text-slate-600"><svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>${esc(readTime)}</span>
          </div>
          <div class="flex flex-wrap items-center gap-2">
            <a href="${esc(waShareUrl)}" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-bold text-emerald-800 transition hover:bg-emerald-100">WhatsApp</a>
            <button id="bagikan-berita" type="button" class="inline-flex items-center gap-2 rounded-full border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-primary-dark transition hover:border-sky-300 hover:bg-sky-50"><svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 10.7 6.8-4.4m-6.8 7 6.8 4.3"/></svg>Bagikan / Salin</button>
            <span id="bagikan-status" class="text-xs font-semibold text-emerald-700" role="status"></span>
          </div>
        </div>
      </header>
      ${b.gambar ? `<button type="button" data-photo-index="0" aria-label="Perbesar gambar sampul berita" class="group relative mt-7 block w-full overflow-hidden rounded-2xl border border-slate-200 bg-slate-100 shadow-sm"><img src="${esc(b.gambar)}" alt="${esc(b.judul)}" class="max-h-[34rem] w-full object-cover transition duration-500 group-hover:scale-[1.015]"><span class="absolute bottom-3 right-3 rounded-lg bg-ink px-2.5 py-1 text-xs font-bold text-white shadow-md">Perbesar foto</span></button>` : ''}
      <div class="mx-auto mt-8 max-w-3xl text-base leading-8 text-slate-700 sm:text-lg sm:leading-9">${paragraf}</div>
      ${(b.galeri && b.galeri.length) ? `
        <section class="mx-auto mt-10 max-w-4xl border-t border-slate-200 pt-8">
          <div class="flex items-center justify-between gap-2">
            <h2 class="text-xl font-bold text-ink">Galeri foto kegiatan</h2>
            <span class="rounded-full bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">${b.galeri.length} foto</span>
          </div>
          <div class="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
            ${b.galeri.map((src, i) => `<button type="button" data-photo-index="${(b.gambar ? 1 : 0) + i}" class="group relative overflow-hidden rounded-xl border border-slate-200 bg-slate-100"><img src="${esc(src)}" alt="Foto ${i + 1} dari berita" loading="lazy" class="h-40 w-full object-cover transition duration-300 group-hover:scale-105"></button>`).join('')}
          </div>
        </section>` : ''}`;
  } catch {
    box.innerHTML = '<div class="rounded-2xl border border-slate-200 bg-white p-8"><h1 class="text-2xl font-bold text-ink sm:text-3xl">Berita tidak ditemukan</h1><p class="mt-3 text-slate-600">Berita ini mungkin sudah dihapus atau alamat tautan tidak lengkap. Lihat berita lain di <a class="font-semibold text-accent underline" href="/berita.html">daftar berita</a>.</p></div>';
  }

  const lbDialog = document.getElementById('berita-lightbox');
  const lbImg = document.getElementById('berita-lightbox-img');
  const lbTitle = document.getElementById('berita-lightbox-title');
  const lbCount = document.getElementById('berita-lightbox-count');
  const lbPrev = document.getElementById('berita-lightbox-prev');
  const lbNext = document.getElementById('berita-lightbox-next');
  let lbIndex = 0;

  function updateLightbox() {
    if (!galleryPhotos.length) return;
    lbImg.src = galleryPhotos[lbIndex];
    lbImg.alt = `${articleTitleText} — foto ${lbIndex + 1}`;
    lbTitle.textContent = articleTitleText;
    lbCount.textContent = `${lbIndex + 1} / ${galleryPhotos.length}`;
    lbPrev.disabled = lbIndex === 0;
    lbNext.disabled = lbIndex === galleryPhotos.length - 1;
  }

  box.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-photo-index]');
    if (!btn || !galleryPhotos.length) return;
    lbIndex = Math.max(0, Math.min(galleryPhotos.length - 1, Number(btn.dataset.photoIndex) || 0));
    updateLightbox();
    lbDialog.showModal();
  });
  lbPrev.addEventListener('click', () => { if (lbIndex > 0) { lbIndex--; updateLightbox(); } });
  lbNext.addEventListener('click', () => { if (lbIndex < galleryPhotos.length - 1) { lbIndex++; updateLightbox(); } });
  document.getElementById('berita-lightbox-close').addEventListener('click', () => lbDialog.close());
  lbDialog.addEventListener('click', (e) => { if (e.target === lbDialog) lbDialog.close(); });
  document.addEventListener('keydown', (e) => {
    if (!lbDialog.open) return;
    if (e.key === 'ArrowLeft' && lbIndex > 0) { lbIndex--; updateLightbox(); }
    else if (e.key === 'ArrowRight' && lbIndex < galleryPhotos.length - 1) { lbIndex++; updateLightbox(); }
  });

  if (beritaAda) {
    const section = document.getElementById('komentar-section');
    const list = document.getElementById('komentar-list');
    const form = document.getElementById('komentar-form');
    const status = document.getElementById('komentar-status');
    const reportDialog = document.getElementById('lapor-dialog');
    const reportForm = document.getElementById('lapor-form');
    section.classList.remove('hidden');
    document.getElementById('komentar-nama').value = localStorage.getItem('bk-nama-komentar') || '';

    async function send(url, body) {
      const response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      let data;
      try { data = await response.json(); }
      catch { throw new Error('Respons server tidak valid. Silakan coba lagi.'); }
      if (!response.ok) throw new Error(data.error || 'Permintaan gagal. Silakan coba lagi.');
      return data;
    }

    function waktu(value) {
      return new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(value));
    }

    async function loadComments() {
      const response = await fetch('/api/berita/' + encodeURIComponent(id) + '/komentar');
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'Komentar tidak dapat dimuat.');
      document.getElementById('komentar-total').textContent = '(' + data.total + ')';
      const groups = new Map();
      data.items.forEach((item) => {
        const key = item.parentId || '';
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(item);
      });
      function render(parentId) {
        return (groups.get(parentId || '') || []).map((item) => `
          <li class="rounded-xl bg-white p-4 ring-1 ring-ink/10">
            <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
              <p class="font-semibold text-ink">${esc(item.nama)}</p>
              <time class="text-xs text-slate-500" datetime="${esc(item.createdAt)}">${esc(waktu(item.createdAt))}</time>
            </div>
            <p class="mt-2 whitespace-pre-wrap break-words text-slate-700">${esc(item.isi)}</p>
            <div class="mt-3 flex flex-wrap gap-2 text-sm">
              <button type="button" data-react="suka" data-id="${esc(item.id)}" aria-pressed="${item.reaksiSaya === 'suka'}" class="rounded-md px-2 py-1 ring-1 ring-ink/15 hover:bg-cream">Suka ${item.suka}</button>
              <button type="button" data-react="tidak-suka" data-id="${esc(item.id)}" aria-pressed="${item.reaksiSaya === 'tidak-suka'}" class="rounded-md px-2 py-1 ring-1 ring-ink/15 hover:bg-cream">Tidak suka ${item.tidakSuka}</button>
              <button type="button" data-reply="${esc(item.id)}" data-name="${esc(item.nama)}" class="rounded-md px-2 py-1 font-semibold text-primary-dark hover:bg-primary/15">Balas</button>
              <button type="button" data-report="${esc(item.id)}" class="rounded-md px-2 py-1 text-slate-500 hover:bg-red-50 hover:text-red-700">Laporkan</button>
            </div>
            ${(groups.get(item.id) || []).length ? `<ul class="mt-4 space-y-3 border-l-2 border-primary/40 pl-3 sm:ml-4 sm:pl-4">${render(item.id)}</ul>` : ''}
          </li>`).join('');
      }
      const html = render('');
      list.innerHTML = html || '<li class="rounded-xl bg-white p-5 text-slate-600 ring-1 ring-ink/10">Belum ada komentar. Jadilah yang pertama berkomentar.</li>';
    }

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const button = document.getElementById('komentar-kirim');
      const name = document.getElementById('komentar-nama');
      const textarea = document.getElementById('komentar-isi');
      button.disabled = true;
      status.textContent = 'Mengirim...';
      try {
        await send('/api/berita/' + encodeURIComponent(id) + '/komentar', {
          nama: name.value, isi: textarea.value, parentId: document.getElementById('komentar-parent').value
        });
        localStorage.setItem('bk-nama-komentar', name.value.trim());
        textarea.value = '';
        document.getElementById('komentar-parent').value = '';
        document.getElementById('komentar-batal-balas').classList.add('hidden');
        document.getElementById('komentar-kirim').textContent = 'Kirim komentar';
        status.textContent = 'Komentar terkirim dan menunggu persetujuan admin.';
        await loadComments();
      } catch (error) {
        status.textContent = error.message;
      } finally {
        button.disabled = false;
      }
    });

    document.getElementById('komentar-batal-balas').addEventListener('click', () => {
      document.getElementById('komentar-parent').value = '';
      document.getElementById('komentar-kirim').textContent = 'Kirim komentar';
      document.getElementById('komentar-batal-balas').classList.add('hidden');
    });

    list.addEventListener('click', async (e) => {
      const reaction = e.target.closest('[data-react]');
      const reply = e.target.closest('[data-reply]');
      const report = e.target.closest('[data-report]');
      try {
        if (reaction) {
          await send('/api/komentar/' + encodeURIComponent(reaction.dataset.id) + '/reaksi', { reaksi: reaction.dataset.react });
          await loadComments();
        } else if (reply) {
          document.getElementById('komentar-parent').value = reply.dataset.reply;
          document.getElementById('komentar-kirim').textContent = 'Kirim balasan';
          document.getElementById('komentar-batal-balas').classList.remove('hidden');
          status.textContent = 'Membalas ' + reply.dataset.name;
          document.getElementById('komentar-isi').focus();
          form.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else if (report) {
          reportForm.dataset.commentId = report.dataset.report;
          reportDialog.showModal();
        }
      } catch (error) {
        status.textContent = error.message;
      }
    });

    document.getElementById('lapor-batal').addEventListener('click', () => reportDialog.close());
    reportForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await send('/api/komentar/' + encodeURIComponent(reportForm.dataset.commentId) + '/laporan', {
          alasan: document.getElementById('lapor-alasan').value,
          detail: document.getElementById('lapor-detail').value
        });
        reportDialog.close();
        reportForm.reset();
        status.textContent = 'Laporan telah dikirim kepada admin.';
      } catch (error) {
        status.textContent = error.message;
      }
    });

    const shareButton = document.getElementById('bagikan-berita');
    if (shareButton) {
      shareButton.addEventListener('click', async () => {
        const shareStatus = document.getElementById('bagikan-status');
        try {
          if (navigator.share) await navigator.share({ title: document.title, url: location.href });
          else {
            await navigator.clipboard.writeText(location.href);
            shareStatus.textContent = 'Tautan disalin.';
          }
        } catch (error) {
          if (error.name !== 'AbortError') shareStatus.textContent = 'Tidak dapat membagikan tautan dari browser ini.';
        }
      });
    }

    try {
      await loadComments();
    } catch (error) {
      list.innerHTML = `<li class="text-sm text-red-700">${esc(error.message)}</li>`;
    }
  }

  try {
    const response = await fetch('/api/berita?limit=4');
    if (!response.ok) throw new Error('Berita terkait belum dapat dimuat.');
    const d = await response.json();
    if (!Array.isArray(d.items)) throw new Error('Respons berita terkait tidak valid.');
    const lain = d.items.filter((b) => b.id !== id).slice(0, 4);
    document.getElementById('lain').innerHTML = lain.length ? lain.map((b) => `
      <a href="/berita-detail.html?id=${encodeURIComponent(b.id)}" class="group flex gap-3 rounded-xl p-2 transition hover:bg-cream focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        ${b.gambar
          ? `<img src="${esc(b.gambar)}" alt="" width="96" height="72" loading="lazy" decoding="async" class="h-[4.5rem] w-24 shrink-0 rounded-lg bg-cream object-cover">`
          : `<span class="flex h-[4.5rem] w-24 shrink-0 items-center justify-center rounded-lg bg-sky-100 font-display text-2xl font-bold text-primary-dark" aria-hidden="true">B</span>`}
        <span class="min-w-0">
          <span class="block text-xs font-medium text-slate-500">${tanggal(b.tanggal)}</span>
          <span class="mt-1 line-clamp-3 block text-sm font-bold leading-snug text-ink group-hover:text-primary-dark">${esc(b.judul)}</span>
        </span>
      </a>`).join('') : '<p class="text-sm text-slate-500">Belum ada berita lainnya.</p>';
  } catch (error) {
    console.error('Berita terkait gagal dimuat:', error);
    document.getElementById('lain').innerHTML = '<p class="text-sm text-red-700" role="status">Berita lainnya belum dapat dimuat. Silakan coba beberapa saat lagi.</p>';
  }
})();
