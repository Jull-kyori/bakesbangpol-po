/* Slideshow berita unggulan pada Hero beranda. */
(async function () {
  document.querySelectorAll('img[data-clear-broken-src]').forEach((img) => {
    img.addEventListener('error', () => img.removeAttribute('src'), { once: true });
  });

  const wrap = document.getElementById('hero-slides');
  const cap = document.getElementById('hero-caption');
  if (!wrap || !cap) return;
  try {
    const d = await fetch('/api/berita?limit=10').then((r) => r.json());
    const slides = (d.items || []).filter((b) => b.gambar).slice(0, 5);
    if (!slides.length) return;

    const { esc, tanggal } = window.BK;
    wrap.innerHTML = slides.map((b, i) =>
      `<img ${i === 0 ? `src="${esc(b.gambar)}" fetchpriority="high"` : `data-src="${esc(b.gambar)}"`} alt="" width="1920" height="1080" sizes="100vw" decoding="async" class="absolute inset-0 h-full w-full object-cover transition-opacity duration-1000 ${i === 0 ? 'opacity-100' : 'opacity-0'}">`
    ).join('');
    const imgs = wrap.querySelectorAll('img');
    const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
    let cur = 0;
    let timer;
    cap.classList.remove('hidden');
    cap.innerHTML = `
      <div class="overflow-hidden rounded-2xl border border-[#285376] border-l-4 border-l-primary bg-ink text-white shadow-2xl">
        <div class="p-4">
          <div class="flex items-center justify-between gap-2 text-xs">
            <span data-slide-cat class="inline-flex rounded-full bg-[#1c4463] px-2.5 py-0.5 font-bold text-sky-200"></span>
            <span data-slide-date class="font-medium text-white/70"></span>
          </div>
          <a data-slide-link class="mt-2 line-clamp-2 block font-display text-sm font-bold leading-snug text-white transition hover:text-sky-300 sm:text-base"></a>
          ${slides.length > 1 ? `<div class="mt-3 flex items-center justify-between gap-3 border-t border-white/10 pt-2.5">
            <div class="flex items-center gap-1.5" role="group" aria-label="Pilih berita unggulan">
              ${slides.map((_, i) => `<button type="button" data-i="${i}" aria-label="Slide ${i + 1} dari ${slides.length}" class="h-2 rounded-full transition-all ${i === cur ? 'w-6 bg-primary' : 'w-2 bg-white/40 hover:bg-white'}"></button>`).join('')}
            </div>
            <div class="flex items-center gap-1">
              <button type="button" data-slide-nav="-1" aria-label="Berita sebelumnya" class="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-[#193d5a] text-sm font-bold text-white transition hover:bg-primary hover:text-ink">&lsaquo;</button>
              <button type="button" data-slide-nav="1" aria-label="Berita berikutnya" class="flex h-7 w-7 items-center justify-center rounded-lg border border-white/15 bg-[#193d5a] text-sm font-bold text-white transition hover:bg-primary hover:text-ink">&rsaquo;</button>
            </div>
          </div>` : ''}
        </div>
        ${slides.length > 1 && !reduceMotion ? '<div class="h-1 w-full bg-[#193d5a]"><span data-slide-bar class="hero-slide-progress block h-full w-full bg-primary"></span></div>' : ''}
      </div>`;

    function restartBar() {
      const bar = cap.querySelector('[data-slide-bar]');
      if (!bar) return;
      bar.classList.remove('hero-slide-progress');
      void bar.offsetWidth;
      bar.classList.add('hero-slide-progress');
    }

    function go(i) {
      const previous = cur;
      cur = (i + slides.length) % slides.length;
      if (!imgs[cur].src && imgs[cur].dataset.src) {
        imgs[cur].src = imgs[cur].dataset.src;
        delete imgs[cur].dataset.src;
      }
      imgs[previous].classList.replace('opacity-100', 'opacity-0');
      imgs[cur].classList.replace('opacity-0', 'opacity-100');
      const slide = slides[cur];
      const link = cap.querySelector('[data-slide-link]');
      const cat = cap.querySelector('[data-slide-cat]');
      const date = cap.querySelector('[data-slide-date]');
      link.href = '/berita-detail.html?id=' + encodeURIComponent(slide.id);
      link.textContent = slide.judul;
      if (cat) cat.textContent = slide.kategori || 'Berita';
      if (date) date.textContent = tanggal(slide.tanggal);
      cap.querySelectorAll('[data-i]').forEach((button, index) => {
        button.classList.toggle('w-6', index === cur);
        button.classList.toggle('bg-primary', index === cur);
        button.classList.toggle('w-2', index !== cur);
        button.classList.toggle('bg-white/40', index !== cur);
        if (index === cur) button.setAttribute('aria-current', 'true');
        else button.removeAttribute('aria-current');
      });
      restartBar();
    }

    function startSlideshow() {
      clearInterval(timer);
      if (slides.length > 1 && !reduceMotion) timer = setInterval(() => go((cur + 1) % slides.length), 5000);
    }

    cap.addEventListener('click', (event) => {
      const nav = event.target.closest('[data-slide-nav]');
      if (nav) {
        go(cur + Number(nav.dataset.slideNav));
        startSlideshow();
        return;
      }
      const button = event.target.closest('[data-i]');
      if (!button) return;
      go(Number(button.dataset.i));
      startSlideshow();
    });

    go(0);
    startSlideshow();
  } catch (e) {
    console.error('Slideshow gagal:', e);
  }
})();
