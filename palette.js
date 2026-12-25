// Command menu: Cmd/Ctrl+K or "/" opens it. Jump to any part of the page, open a project's details
// (`details:open` events, see details.js) or a link.
(() => {
  const ITEMS = [
    { g: 'Details', t: 'XLeRobot · how it works', k: 'robot slam nav2 correll', more: 'xlerobot' },
    { g: 'Details', t: 'Domer Rover · vision pipeline', k: 'yolo jetson zed', more: 'rover' },
    { g: 'Details', t: 'NIST · MCP server', k: 'agents database', more: 'nist' },
    { g: 'Details', t: 'HB Lab · food freshness', k: 'huibin resnet images', more: 'huibin' },
    { g: 'Details', t: 'NYCU · VR study', k: 'gaussian splatting unity', more: 'nycu' },
    { g: 'Details', t: 'Planetarium · Digistar wrapper', k: 'theater python', more: 'theater' },
    { g: 'Go to', t: 'Now · the middle of the map', k: 'home hero top start', go: '#now' },
    { g: 'Go to', t: 'Whole map', k: 'overview zoom out work index', go: '#map-all' },
    { g: 'Go to', t: 'XLeRobot · Correll Lab', k: 'slam nav2 rtab-map', go: '#w-xlerobot' },
    { g: 'Go to', t: 'Domer Rover', k: 'yolo jetson vision', go: '#w-rover' },
    { g: 'Go to', t: 'NIST · MCP agents', k: 'yabadaba database ai', go: '#w-nist' },
    { g: 'Go to', t: 'HB Lab · food freshness', k: 'huibin resnet classification', go: '#exp-huibin' },
    { g: 'Go to', t: 'NYCU · VR study', k: 'gaussian splatting unity', go: '#exp-nycu' },
    { g: 'Go to', t: 'Papers', k: 'publications', go: '#publications' },
    { g: 'Go to', t: 'Planetarium · Digistar', k: 'theater python', go: '#w-theater' },
    { g: 'Go to', t: 'Rust · small programs', k: 'gridrace lostbot sandtable wasm webassembly path planning particle filter falling sand side projects fun', go: '#w-rust' },
    { g: 'Go to', t: 'Contact', k: 'email say hi', go: '#contact' },
    { g: 'Links', t: 'Resume (PDF)', k: 'cv', href: 'assets/Charlie_Hsu_Resume.pdf' },
    { g: 'Links', t: 'GitHub', k: 'code', href: 'https://github.com/Plaqard' },
    { g: 'Links', t: 'LinkedIn', k: 'profile', href: 'https://www.linkedin.com/in/charlie-hsu/' },
    { g: 'Links', t: 'Email me', k: 'contact mail', href: 'mailto:chsu2@nd.edu' },
    { g: 'Links', t: 'Copy email address', k: 'contact clipboard', copy: 'chsu2@nd.edu' },
  ];
  const dlg = document.createElement('dialog');
  dlg.className = 'kbar';
  dlg.setAttribute('aria-label', 'Command menu');
  dlg.innerHTML = '<div class="kbar-box"><input type="text" placeholder="Jump to a project, a paper or a link…" aria-label="Search commands" autocomplete="off" spellcheck="false"><ul role="listbox"></ul><p class="kbar-foot"><span><kbd>↑</kbd><kbd>↓</kbd> choose</span><span><kbd>↵</kbd> go</span><span><kbd>esc</kbd> close</span></p></div>';
  document.body.append(dlg);
  const input = dlg.querySelector('input'), list = dlg.querySelector('ul');
  let shown = [], sel = 0;

  function render() {
    const q = input.value.trim().toLowerCase();
    shown = ITEMS.filter((it) => !q || q.split(/\s+/).every((w) => (it.t + ' ' + it.k + ' ' + it.g).toLowerCase().includes(w)));
    sel = Math.min(sel, Math.max(0, shown.length - 1));
    list.innerHTML = '';
    let g = '';
    shown.forEach((it, i) => {
      if (it.g !== g) { g = it.g; const h = document.createElement('li'); h.className = 'kbar-g'; h.textContent = g; h.setAttribute('role', 'presentation'); list.append(h); }
      const li = document.createElement('li');
      li.role = 'option'; li.id = 'kb-' + i; li.textContent = it.t;
      li.setAttribute('aria-selected', i === sel);
      if (it.href?.startsWith('http')) li.dataset.ext = '↗';
      li.addEventListener('pointermove', () => { if (sel !== i) { sel = i; mark(); } });
      li.addEventListener('click', () => run(it));
      list.append(li);
    });
    if (!shown.length) list.innerHTML = '<li class="kbar-none">Nothing matches.</li>';
    input.setAttribute('aria-activedescendant', shown.length ? 'kb-' + sel : '');
  }
  function mark() {
    list.querySelectorAll('[role=option]').forEach((li) => li.setAttribute('aria-selected', li.id === 'kb-' + sel));
    input.setAttribute('aria-activedescendant', 'kb-' + sel);
    list.querySelector('#kb-' + sel)?.scrollIntoView({ block: 'nearest' });
  }
  function run(it) {
    dlg.close();
    if (it.go) { if (window.mapGo) window.mapGo(it.go); else { document.querySelector(it.go)?.scrollIntoView({ behavior: 'smooth', block: 'start' }); history.replaceState(null, '', it.go); } }
    else if (it.more) window.dispatchEvent(new CustomEvent('details:open', { detail: { key: it.more } }));
    else if (it.copy) navigator.clipboard?.writeText(it.copy).then(() => flash('Copied ' + it.copy), () => flash(it.copy));
    else if (it.href) { if (it.href.startsWith('http')) open(it.href, '_blank', 'noopener'); else location.href = it.href; }
  }
  function flash(msg) {
    const n = document.createElement('p');
    n.className = 'kbar-flash'; n.textContent = msg; n.setAttribute('role', 'status');
    document.body.append(n);
    setTimeout(() => n.remove(), 2200);
  }
  function openMenu() {
    if (dlg.open) return;
    input.value = ''; sel = 0; render();
    dlg.showModal();
    input.focus();
  }
  input.addEventListener('input', () => { sel = 0; render(); });
  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') { sel = (sel + 1) % Math.max(1, shown.length); mark(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { sel = (sel - 1 + shown.length) % Math.max(1, shown.length); mark(); e.preventDefault(); }
    else if (e.key === 'Enter' && shown[sel]) { run(shown[sel]); e.preventDefault(); }
  });
  dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });   // the backdrop
  document.addEventListener('keydown', (e) => {
    const typing = e.target.closest?.('input, textarea, [contenteditable]');
    if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing && !dlg.open)) { e.preventDefault(); openMenu(); }
  });
  document.querySelectorAll('[data-kbar]').forEach((b) => b.addEventListener('click', openMenu));
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  document.querySelectorAll('[data-kbar] kbd').forEach((k) => { k.textContent = mac ? '⌘K' : 'Ctrl K'; });
})();
