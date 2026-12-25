// Project details: click a project anywhere on the page (the work index, a chapter, its journey
// visual, a part of a visual, a tool chip, a number, or a pin on the hero robot) and a drawing sheet
// slides in with how it works, step by step, what I did, and what the numbers mean.
// Facts come only from my resume and the text already on this page.
// Open from code: window.dispatchEvent(new CustomEvent('details:open', { detail: { key, step } })).
(() => {
  const P = {
    xlerobot: {
      title: 'XLeRobot Pro', when: 'Oct 2026 – now', org: 'Correll Lab · Notre Dame', role: 'Undergraduate Researcher', at: 'w-xlerobot',
      lede: 'I built the lab’s XLeRobot Pro and its software, then gave it SLAM and autonomous navigation from a single depth camera, so researchers can deploy vision-language-action (VLA) policies on a robot that knows where it is.',
      flowTitle: 'From camera to wheels',
      steps: [
        { chip: 'RealSense', t: 'See: a depth camera', d: 'A RealSense camera on the robot’s head. Every frame gives a color image and a depth image, how far away each pixel is.', chips: ['RealSense'] },
        { chip: 'RTAB-Map', t: 'Map and locate: SLAM', d: 'RTAB-Map matches what the camera sees against what it has seen before, so it builds the room’s map and works out where the robot is on it at the same time.', chips: ['RTAB-Map'] },
        { chip: 'Nav2', t: 'Plan: Nav2', d: 'ROS 2’s navigation stack. Given a goal on the map, it plans a path through free space and sends speed commands to the base.', chips: ['Nav2'] },
        { chip: 'Omniwheels', t: 'Move: the omniwheel base', d: 'Omniwheels have rollers around their rims, so the base can drive sideways as well as forward and turn on the spot.', chips: ['3 omniwheels'] },
      ],
      did: [
        'Assembled and deployed the XLeRobot Pro research platform: built the hardware and configured its onboard software (ROS, LeRobot, motor drivers) in 3 weeks, versus 6 months for an earlier build at the lab’s Boulder site.',
        'Deployed a ROS 2 SLAM and Nav2 navigation stack to map the lab, giving researchers the localization and navigation foundation for VLA policy deployment.',
      ],
      nums: [
        { b: '3 weeks', s: 'to build and bring up the robot', m: 'An earlier build at the lab’s Boulder site took 6 months.' },
        { b: '5 × 2.5 m', s: 'first room mapped, 9 Nov 2026', m: 'Mapped by RTAB-Map, from the robot’s depth camera.' },
      ],
      tools: ['ROS 2', 'LeRobot', 'RTAB-Map', 'Nav2', 'RealSense', 'Motor drivers'],
      links: [{ t: 'Watch the simulated robot at Home, the middle of the map', href: '#now' }],
    },
    rover: {
      title: 'Domer Rover', when: 'Sep 2026 – now', org: 'Domer Rover', role: 'Developer', at: 'w-rover',
      lede: 'Eyes for an autonomous rover: a low-latency vision pipeline that runs on the rover itself and finds its target, a hammer.',
      flowTitle: 'From camera to detection',
      steps: [
        { chip: 'ZED camera', t: 'See: a stereo camera', d: 'The ZED has two lenses a known distance apart, like a pair of eyes; the difference between the two images gives depth.', chips: ['ZED'] },
        { chip: 'Settings tester', t: 'Tune: a camera settings tester', d: 'A tool I wrote that benchmarks the ZED’s settings with the rover’s other programs running. 15 FPS came out as the best operating point.', chips: [] },
        { chip: 'Jetson', t: 'Compute: NVIDIA Jetson', d: 'A small onboard computer with a GPU, so the ROS vision pipeline runs on the rover rather than on a laptop.', chips: ['Jetson', 'ROS'] },
        { chip: 'YOLOv8', t: 'Detect: YOLOv8', d: 'An object detector. I merged 8,000+ training images from several sources, reconciled their class labels, and fine-tuned it to recognize the rover’s target.', chips: ['YOLOv8'] },
      ],
      did: [
        'Developed a low-latency ROS vision pipeline on NVIDIA Jetson, including a ZED stereo camera configuration tester, and benchmarked under full system load to select 15 FPS as the best operating point.',
        'Fine-tuned YOLOv8 on 8,000+ images merged from several sources, first reconciling mismatched class annotations into one consistent label set.',
      ],
      nums: [
        { b: '8,000+', s: 'training images', m: 'Merged from several sources, with their labels reconciled into one set.' },
        { b: '15 FPS', s: 'best operating point', m: 'Measured under full system load, alongside the rover’s other onboard programs.' },
      ],
      tools: ['Python', 'C++', 'ROS', 'YOLOv8', 'NVIDIA Jetson', 'ZED'],
      links: [],
    },
    theater: {
      title: 'Planetarium software', when: 'Sep 2026 – now', org: 'Digital Visualization Theater', role: 'Developer', at: 'w-theater',
      lede: 'A Python wrapper for Digistar, the engine behind the planetarium dome, plus running the live shows themselves.',
      flowTitle: 'From the dome to Python',
      steps: [
        { chip: 'Digistar', t: 'The engine: Digistar', d: 'The planetarium’s show software. It renders the sky and everything else in a show onto the dome.', chips: ['Digistar'] },
        { chip: 'Introspection', t: 'Ask the live scene', d: 'The wrapper inspects the running engine at runtime: which entities exist, which class each belongs to, and which attributes it has.', chips: [] },
        { chip: 'Python objects', t: 'Turn entities into objects', d: 'Symbol resolution maps those live entities, classes and attributes onto Python objects that a script can read and change.', chips: ['Python'] },
        { chip: 'Live shows', t: 'Run the show', d: 'I also run live productions, adapting the sequence in real time to the audience’s questions.', chips: [] },
      ],
      did: [
        'Wrote a Python API wrapper for Digistar with runtime scene introspection and symbol resolution, mapping live engine entities, classes and attributes into Python objects.',
        'Run live planetarium productions, adapting sequences in real time to audience questions.',
      ],
      nums: [],
      tools: ['Python', 'JavaScript', 'Digistar'],
      links: [],
    },
    nist: {
      title: 'Agents that read the schema', when: 'May – Aug 2026', org: 'NIST · Gaithersburg, Maryland', role: 'Software Developer Intern', at: 'w-nist',
      lede: 'A Model Context Protocol (MCP) server that lets AI agents answer plain-language questions from NIST databases, by reading each database’s schema before querying it.',
      flowTitle: 'One question, start to finish',
      steps: [
        { chip: 'User', t: 'A question', d: 'Someone asks an AI agent something that needs data from one of NIST’s databases.', chips: [] },
        { chip: 'AI agent', t: 'The agent picks a tool', d: 'The agent decides which tools to call, and with what, to answer the question.', chips: [] },
        { chip: 'MCP server', t: 'My MCP server', d: 'MCP is a standard way for agents to call tools. My server, written in Python with FastMCP, gives the agent four: find records, read the documentation, inspect the schema, and query.', chips: [] },
        { chip: 'Schema', t: 'Read the schema first', d: 'Before querying, the agent reads what the database holds, so it uses the real field names instead of guessing them.', chips: [] },
        { chip: 'Capped results', t: 'Keep the answer small', d: 'An agent can only hold so much text at once (its context). Large query results are capped before they reach it, to limit how much they use.', chips: [] },
        { chip: 'yabadaba', t: 'One API, many databases', d: 'yabadaba is NIST’s database abstraction layer, so one interface reaches MongoDB, CDCS and local stores.', chips: [] },
      ],
      did: [
        'Built an MCP server in Python (FastMCP) that lets AI agents answer natural-language questions from databases managed with yabadaba, NIST’s Python framework for MongoDB, CDCS and local file databases.',
        'Designed a 4-tool workflow covering record discovery, documentation, schema inspection and querying, guiding agents to real field names and capping large query results.',
        'Automated startup, health monitoring and clean shutdown of the server and its Open WebUI chat interface.',
        'Finished early and prototyped an analytics dashboard with disk-based caching and vectorized NumPy operations.',
      ],
      nums: [{ b: '4 tools', s: 'from finding a record to querying it', m: 'Record discovery, documentation, schema inspection and querying.' }],
      tools: ['Python', 'MCP', 'FastMCP', 'yabadaba', 'Open WebUI', 'NumPy'],
      links: [{ t: 'yabadaba on GitHub', href: 'https://github.com/usnistgov/yabadaba' }],
    },
    huibin: {
      title: 'How fresh is this food?', when: 'Sep 2025 – Oct 2026', org: 'HB Lab · Notre Dame', role: 'Undergraduate Researcher', at: 'exp-huibin',
      lede: 'One network looks at a photo of a food sample and says both how fresh it is and how long it has been stored.',
      flowTitle: 'From photo to two answers',
      steps: [
        { chip: 'Images', t: 'Collect: an image pipeline', d: 'A pipeline that standardized a 42,936-image dataset, automatically cropping each photo to the sample (region-of-interest extraction).', chips: [] },
        { chip: 'ResNet-18', t: 'Learn: ResNet-18', d: 'A convolutional neural network with 18 layers whose skip connections let it train deep without losing the signal. One shared network feeds two heads.', chips: [] },
        { chip: 'Grade head', t: 'Answer 1: freshness grade', d: 'The first head sorts the sample into one of 3 freshness classes: 99.5% correct on 7,226 held-out images.', chips: [] },
        { chip: 'Time head', t: 'Answer 2: storage time', d: 'The second head predicts how long the sample has been stored, within 1.4 hours on average.', chips: [] },
      ],
      did: [
        'Trained a multi-task ResNet-18 in PyTorch to grade food freshness into 3 classes: 99.5% accuracy on 7,226 held-out images, and storage time predicted to within 1.4 hours (mean absolute error) from a single photo.',
        'Designed an image pipeline with automated region-of-interest extraction to standardize a 42,936-image dataset.',
        'Built an iOS app in Swift with TensorFlow Lite and interactive segmentation. It extracts CIELAB color values from the part of the photo you select, to quantify food degradation with an ordinary phone camera.',
        'Co-authored a bioRxiv preprint and a manuscript under review, with a related U.S. provisional patent application.',
      ],
      nums: [
        { b: '99.5%', s: 'classification accuracy', m: 'Share of the 7,226 held-out images given the right freshness class.' },
        { b: '1.4 h', s: 'storage-time error (MAE)', m: 'Mean absolute error: on average, the predicted storage time is off by 1.4 hours.' },
        { b: '42,936', s: 'images in the dataset', m: 'Collected and cropped by the pipeline.' },
      ],
      tools: ['PyTorch', 'ResNet-18', 'Swift', 'TensorFlow Lite', 'Multi-task learning', 'Region-of-interest extraction'],
      links: [{ t: 'Paper: edible microneedles (under review)', href: '#pub-microneedles' }, { t: 'Preprint: FiberPro 1.0', href: '#pub-fiberpro' }],
    },
    nycu: {
      title: 'Is Gaussian Splatting VR’s silver bullet?', when: 'Dec 2023 – Aug 2024', org: 'NYCU · Hsinchu, Taiwan', role: 'Research Assistant', at: 'exp-nycu',
      lede: 'Which way of storing a 3D object makes VR feel best on a headset? I built the testbed and ran the user study to find out.',
      flowTitle: 'How the study worked',
      steps: [
        { chip: 'Four formats', t: 'Four 3D representations', d: 'The same objects in four 3D representations, including meshes and 3D Gaussian Splatting (3DGS), which draws a scene as millions of small colored blobs.', chips: [] },
        { chip: 'Unity testbed', t: 'A VR testbed in Unity', d: 'I built it. 3DGS held 72 FPS on every object, against 1–9 FPS for complex meshes, and cut storage by up to 99%.', chips: [] },
        { chip: '0 / 3 / 6 DoF', t: 'Three ways to move', d: 'Degrees of freedom: 0 DoF is a fixed view, 3 DoF lets you turn your head, and 6 DoF also lets you move around the object.', chips: [] },
        { chip: '252 sessions', t: 'The user study', d: '252 sessions with 12 participants, comparing the four representations across three ways of moving.', chips: [] },
        { chip: 'Finding', t: 'The answer', d: '3D Gaussian Splatting earned the best average presence and cybersickness scores in the study.', chips: [] },
      ],
      did: [
        'Ran a 252-session VR user study with 12 participants, comparing four 3D representations across 0, 3 and 6 DoF interaction modes. It led to a first-author paper on presence and cybersickness at IEEE MIPR 2024.',
        'Created a Unity VR testbed where 3D Gaussian Splatting held 72 FPS on every object (against 1–9 FPS for complex meshes) and cut storage by up to 99%.',
      ],
      nums: [
        { b: '8×', s: 'the frame rate of complex meshes, or better', m: '72 FPS against 1–9 FPS. Low frame rates in a headset feel jerky and can cause motion sickness.' },
        { b: '99%', s: 'less storage, at most', m: 'Which matters on a standalone headset.' },
        { b: '252', s: 'study sessions', m: '12 participants, across four representations and three interaction modes.' },
      ],
      tools: ['Unity', '3D Gaussian Splatting', 'VR'],
      links: [{ t: 'Paper: IEEE MIPR 2024', href: '#pub-mipr' }],
    },
  };
  const ORDER = ['xlerobot', 'rover', 'nist', 'huibin', 'nycu', 'theater'];   // grouped by kind, like the room bar
  const PAGE = { xlerobot: 'xlerobot', rover: 'rover', theater: 'planetarium', nist: 'nist', huibin: 'food', nycu: 'vr' };   // work/<name>/, made by tools/pages.mjs
  const NAME = { xlerobot: 'XLeRobot', rover: 'Domer Rover', theater: 'Planetarium', nist: 'NIST', huibin: 'HB Lab', nycu: 'NYCU' };

  // ---------- the sheet ----------
  const dlg = document.createElement('dialog');
  dlg.className = 'detail';
  dlg.setAttribute('aria-labelledby', 'dt-title');
  dlg.innerHTML = `
    <div class="dt-box">
      <header class="dt-head">
        <p class="dt-when"></p>
        <button type="button" class="dt-close" aria-label="Close">✕</button>
        <h2 id="dt-title"></h2>
        <p class="dt-role"></p>
      </header>
      <div class="dt-body">
        <p class="dt-lede"></p>
        <section class="dt-sec">
          <h3><span class="dt-flowtitle"></span><em>click a step</em></h3>
          <div class="dt-flow" role="tablist" aria-label="Steps"></div>
          <div class="dt-step" role="tabpanel" aria-live="polite"><p class="dt-stepn"></p><b></b><p class="dt-stepd"></p></div>
        </section>
        <section class="dt-sec dt-numsec"><h3>What the numbers mean</h3><div class="dt-nums"></div></section>
        <section class="dt-sec"><h3>What I did</h3><ul class="dt-did"></ul></section>
        <section class="dt-sec"><h3>Tools</h3><p class="dt-tags"></p></section>
        <p class="dt-links"></p>
      </div>
      <footer class="dt-foot">
        <button type="button" class="dt-nav" data-dir="-1"></button>
        <span class="dt-count"></span>
        <button type="button" class="dt-nav" data-dir="1"></button>
      </footer>
    </div>`;
  document.body.append(dlg);
  const $ = (s) => dlg.querySelector(s);
  const flow = $('.dt-flow'), body = $('.dt-body');
  let cur = null, step = 0, opener = null;

  function setStep(i, focus) {
    const s = P[cur].steps;
    step = (i + s.length) % s.length;
    flow.querySelectorAll('button').forEach((b, j) => {
      b.setAttribute('aria-selected', j === step);
      b.tabIndex = j === step ? 0 : -1;
      b.classList.toggle('past', j < step);
    });
    $('.dt-stepn').textContent = `Step ${step + 1} of ${s.length}`;
    $('.dt-step b').textContent = s[step].t;
    $('.dt-stepd').textContent = s[step].d;
    $('.dt-step').classList.remove('swap'); void $('.dt-step').offsetWidth; $('.dt-step').classList.add('swap');
    if (focus) flow.children[step].focus();
  }
  function render(key, st = 0, focusNums = false) {
    cur = key;
    const p = P[key], i = ORDER.indexOf(key);
    $('.dt-when').textContent = `${p.when} · ${p.org}`;
    $('#dt-title').textContent = p.title;
    $('.dt-role').textContent = p.role;
    $('.dt-lede').textContent = p.lede;
    $('.dt-flowtitle').textContent = p.flowTitle;
    flow.innerHTML = '';
    p.steps.forEach((s, j) => {
      const b = document.createElement('button');
      b.type = 'button'; b.role = 'tab'; b.id = 'dt-tab-' + j;
      b.innerHTML = `<i>${String(j + 1).padStart(2, '0')}</i>${s.chip}`;
      b.addEventListener('click', () => setStep(j));
      flow.append(b);
    });
    setStep(st);
    $('.dt-numsec').hidden = !p.nums.length;
    $('.dt-nums').innerHTML = p.nums.map((n) => `<div><b>${n.b}</b><span>${n.s}</span><p>${n.m}</p></div>`).join('');
    $('.dt-did').innerHTML = p.did.map((d) => `<li>${d}</li>`).join('');
    $('.dt-tags').innerHTML = p.tools.map((t) => `<span>${t}</span>`).join('');
    const links = [{ t: 'Show it on the map', href: '#' + p.at }, { t: 'Open as a page to share', href: '/work/' + PAGE[key] + '/' }, ...p.links];
    $('.dt-links').innerHTML = links.map((l) => `<a class="xlink" href="${l.href}"${l.href.startsWith('http') ? ' target="_blank" rel="noopener"' : ''}>${l.t}${l.href.startsWith('http') ? ' ↗' : ' →'}</a>`).join('');
    const prev = ORDER[(i + ORDER.length - 1) % ORDER.length], next = ORDER[(i + 1) % ORDER.length];
    const [bp, bn] = dlg.querySelectorAll('.dt-nav');
    bp.textContent = `← ${NAME[prev]}`; bp.dataset.key = prev;
    bn.textContent = `${NAME[next]} →`; bn.dataset.key = next;
    $('.dt-count').textContent = `${String(i + 1).padStart(2, '0')} / ${String(ORDER.length).padStart(2, '0')}`;
    body.scrollTop = 0;
    if (focusNums && p.nums.length) requestAnimationFrame(() => $('.dt-numsec').scrollIntoView({ block: 'start' }));
    history.replaceState(history.state, '', '#more-' + key);
  }
  function open(key, st = 0, focusNums = false) {
    if (!P[key]) return;
    if (!dlg.open) { opener = document.activeElement; dlg.showModal(); }
    render(key, st, focusNums);
    $('.dt-close').focus({ preventScroll: true });
  }
  function close() { if (dlg.open) dlg.close(); }
  dlg.addEventListener('close', () => {
    history.replaceState(history.state, '', location.pathname + location.search);
    opener?.focus?.({ preventScroll: true });
  });
  $('.dt-close').addEventListener('click', close);
  dlg.addEventListener('click', (e) => {
    if (e.target === dlg) close();   // the backdrop
    const nav = e.target.closest('.dt-nav');
    if (nav) render(nav.dataset.key);
    const a = e.target.closest('.dt-links a');
    if (a && a.getAttribute('href').startsWith('#')) {   // in-page: close the sheet, then scroll there
      e.preventDefault();
      const href = a.getAttribute('href');
      opener = null;
      close();
      if (window.mapGo) window.mapGo(href); else document.querySelector(href)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  });
  flow.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { setStep(step + 1, true); e.preventDefault(); }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') { setStep(step - 1, true); e.preventDefault(); }
  });
  dlg.addEventListener('keydown', (e) => {
    if (e.target.closest('.dt-flow')) return;
    if (e.key === 'ArrowRight') { setStep(step + 1); e.preventDefault(); }
    if (e.key === 'ArrowLeft') { setStep(step - 1); e.preventDefault(); }
  });
  window.addEventListener('details:open', (e) => open(e.detail.key, e.detail.step || 0));

  // ---------- triggers ----------
  // anything marked data-more opens its project; data-step picks the step
  document.addEventListener('click', (e) => {
    const t = e.target.closest('[data-more]');
    if (!t || dlg.contains(t)) return;
    e.preventDefault();
    open(t.dataset.more, +(t.dataset.step || 0), t.hasAttribute('data-nums'));
  });
  // tool chips in a chapter: open at the matching step
  document.querySelectorAll('.chapter').forEach((ch) => {
    const key = ch.dataset.ch, p = P[key];
    if (!p) return;
    ch.querySelectorAll('.pipeline li').forEach((li) => {
      const label = li.textContent.trim();
      const j = p.steps.findIndex((s) => s.chips.includes(label));
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label; b.dataset.more = key;
      if (j >= 0) b.dataset.step = j;
      b.setAttribute('aria-label', `${label}: how it fits into ${NAME[key]}`);
      li.textContent = ''; li.append(b);
    });
    ch.querySelectorAll('.stat').forEach((st) => {
      st.dataset.more = key; st.setAttribute('data-nums', '');
      st.tabIndex = 0; st.setAttribute('role', 'button');
      st.setAttribute('aria-label', `${st.textContent.replace(/\s+/g, ' ').trim()}: what this number means`);
      st.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(key, 0, true); } });
    });
    const more = document.createElement('button');
    more.type = 'button'; more.className = 'more'; more.dataset.more = key;
    more.innerHTML = 'How it works<i class="ar" aria-hidden="true" data-a="→"></i>';
    const anchor = ch.querySelector('.pipeline, .stats, .stat, .xlinks') || ch.lastElementChild;
    anchor.before(more);
  });
  if (location.hash.startsWith('#more-')) open(location.hash.slice(6));
})();
