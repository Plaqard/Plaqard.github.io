(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  document.documentElement.classList.add('js');

  // Fade/slide reveals
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
  }, { rootMargin: '0px 0px -10% 0px', threshold: 0.1 });
  document.querySelectorAll('.reveal, .scale-in').forEach((el) => io.observe(el));
  if (reduce) return;

  // Parallax + scroll-driven model rotation, one rAF per frame, transform only
  const heroImg = document.querySelector('.hero-bg img');
  const pxImgs = [...document.querySelectorAll('.px img')];
  const modelWrap = document.querySelector('.model-wrap');
  const robot = document.getElementById('robot');
  let userOrbit = false, ticking = false;
  robot?.addEventListener('pointerdown', () => { userOrbit = true; });

  function frame() {
    ticking = false;
    const vh = innerHeight, y = scrollY;
    if (heroImg && y < vh * 1.2) heroImg.style.transform = `translate3d(0,${y * 0.3}px,0) scale(${1 + y / vh * 0.08})`;
    for (const img of pxImgs) {
      const r = img.parentElement.getBoundingClientRect();
      if (r.bottom < 0 || r.top > vh) continue;
      const p = (r.top + r.height / 2 - vh / 2) / vh; // -1..1
      img.style.transform = `translate3d(0,${-8 - p * 8}%,0)`;
    }
    if (robot && modelWrap && !userOrbit && getComputedStyle(robot.parentElement).position === 'sticky') {
      const r = modelWrap.getBoundingClientRect();
      const t = Math.min(1, Math.max(0, -r.top / (r.height - vh)));
      robot.cameraOrbit = `${-30 + t * 300}deg ${80 - t * 15}deg auto`;
    }
  }
  addEventListener('scroll', () => { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }, { passive: true });
  frame();

  // On mobile (no sticky), fall back to auto-rotate
  if (robot && matchMedia('(max-width:760px)').matches) robot.setAttribute('auto-rotate', '');
})();
