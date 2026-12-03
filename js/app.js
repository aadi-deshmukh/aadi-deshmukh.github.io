'use strict';

(() => {
  const SECTION_IDS = ['home', 'research', 'projects', 'writing', 'about'];
  const HASH_ALIASES = {
    overview: 'home',
    landscape: 'home',
    'research-and-writing': 'research',
    'projects-and-engineering': 'projects',
    background: 'about',
  };

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const state = {
    data: null,
    activeNav: 'home',
    activeResearchTag: null,
    emailParts: null,
    continuumController: null,
  };

  const els = {
    srAnnouncer: document.getElementById('sr-announcer'),
    siteHeader: document.getElementById('site-header'),
    loadError: document.getElementById('load-error'),
    continuumCanvas: document.getElementById('continuum-canvas'),
    heroWebglCanvas: document.getElementById('hero-webgl-canvas'),
    heroForegroundCanvas: document.getElementById('hero-foreground-canvas'),
    heroSection: document.getElementById('home'),
    primaryNav: document.getElementById('primary-nav'),
    navLinks: Array.from(document.querySelectorAll('.primary-nav .nav-link')),
    navIndicator: document.getElementById('nav-indicator'),
    mobileMenuBtn: document.getElementById('mobile-menu-btn'),
    mobileDrawer: document.getElementById('mobile-drawer'),
    mobileNavLinks: Array.from(document.querySelectorAll('.mobile-nav-link')),
    heroEyebrow: document.getElementById('hero-eyebrow'),
    heroHeadlineMain: document.getElementById('hero-headline-main'),
    heroHeadlineAccent: document.getElementById('hero-headline-accent'),
    heroLead: document.getElementById('hero-lead'),
    heroCtaLabel: document.getElementById('hero-cta-label'),
    heroScrollCue: document.getElementById('hero-scroll-cue'),
    heroPortraitImg: document.getElementById('hero-portrait-img'),
    portraitCaptionText: document.getElementById('portrait-caption-text'),
    profileStatus: document.getElementById('profile-status'),
    profileLocation: document.getElementById('profile-location'),
    thesisHeadline: document.getElementById('thesis-headline'),
    overviewParagraphs: document.getElementById('overview-paragraphs'),
    landscapeGrid: document.getElementById('landscape-grid'),
    overviewPillars: document.getElementById('overview-pillars'),
    researchFilterBar: document.getElementById('research-filter-bar'),
    researchList: document.getElementById('research-list'),
    projectsDossier: document.getElementById('projects-dossier'),
    writingShelf: document.getElementById('writing-shelf'),
    aboutKicker: document.getElementById('about-kicker'),
    aboutHeading: document.getElementById('about-heading'),
    aboutOrientations: document.getElementById('about-orientations'),
    aboutCoordinates: document.getElementById('about-coordinates'),
    backgroundList: document.getElementById('background-list'),
    obfuscatedEmail: document.getElementById('obfuscated-email'),
    copyEmailBtn: document.getElementById('copy-email-btn'),
    copyBtnText: document.querySelector('#copy-email-btn .copy-btn-text'),
    footerLinks: document.getElementById('footer-links'),
  };

  /* ------------------------------------------------------------------------
     Helpers
     ------------------------------------------------------------------------ */
  function createEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (typeof text === 'string') el.textContent = text;
    return el;
  }

  function announce(message) {
    if (!els.srAnnouncer) return;
    els.srAnnouncer.textContent = '';
    requestAnimationFrame(() => {
      els.srAnnouncer.textContent = message;
    });
  }

  function createExternalAnchor(link, className) {
    const a = createEl('a', className);
    a.href = link.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    a.append(document.createTextNode(link.label));
    const arrow = createEl('span', 'link-ext', ' ↗');
    arrow.setAttribute('aria-hidden', 'true');
    a.append(arrow);
    return a;
  }

  function renderTags(tags) {
    const row = createEl('div', 'tag-row');
    (tags || []).forEach(tag => {
      row.append(createEl('span', 'mono-tag', tag));
    });
    return row;
  }

  function resolveSectionFromHash(rawHash) {
    const cleaned = (rawHash || '').replace(/^#/, '').trim().toLowerCase();
    if (!cleaned) return null;
    if (SECTION_IDS.includes(cleaned)) return cleaned;
    return HASH_ALIASES[cleaned] || null;
  }

  /* ------------------------------------------------------------------------
     Content Rendering (Single Source of Truth: content.json)
     ------------------------------------------------------------------------ */
  function renderProfileAndHero(data) {
    const profile = data.profile || {};
    const hero = data.hero || {};

    if (profile.name && profile.tagline) {
      document.title = `${profile.name} — ${profile.tagline}`;
    }
    if (els.profileStatus) els.profileStatus.textContent = profile.status || '';
    if (els.profileLocation) els.profileLocation.textContent = profile.location || '';

    if (els.heroEyebrow && hero.eyebrow) els.heroEyebrow.textContent = hero.eyebrow;
    if (els.heroHeadlineMain && hero.headlineMain) els.heroHeadlineMain.textContent = hero.headlineMain;
    if (els.heroHeadlineAccent && hero.headlineAccent) els.heroHeadlineAccent.textContent = hero.headlineAccent;
    if (els.heroLead && hero.lead) els.heroLead.textContent = hero.lead;
    if (els.heroCtaLabel && hero.ctaLabel) els.heroCtaLabel.textContent = hero.ctaLabel;
    if (els.heroScrollCue && hero.scrollCue) els.heroScrollCue.textContent = hero.scrollCue;
    if (els.heroPortraitImg && hero.portraitAlt) els.heroPortraitImg.alt = hero.portraitAlt;
    if (els.portraitCaptionText && hero.portraitCaption) els.portraitCaptionText.textContent = hero.portraitCaption;

    const links = Array.isArray(profile.links) ? profile.links : [];
    if (els.footerLinks) {
      els.footerLinks.replaceChildren(...links.map(link => createExternalAnchor(link)));
    }

    if (Array.isArray(profile.emailParts) && profile.emailParts.length === 4) {
      state.emailParts = profile.emailParts;
      const [user, last, domain, tld] = profile.emailParts;
      if (els.obfuscatedEmail) {
        els.obfuscatedEmail.textContent = `${user} (dot) ${last} (at) ${domain} (dot) ${tld}`;
      }
    }
  }

  function renderOverview(overview) {
    if (!overview) return;
    if (els.thesisHeadline) els.thesisHeadline.textContent = overview.headline || '';

    if (els.overviewParagraphs) {
      const paragraphs = (overview.paragraphs || []).map(text => createEl('p', '', text));
      els.overviewParagraphs.replaceChildren(...paragraphs);
    }

    if (els.overviewPillars) {
      const pillars = (overview.pillars || []).map(pillar => {
        const plate = createEl('article', 'pillar-plate');
        plate.append(
          createEl('span', 'pillar-index', `PILLAR ${pillar.number || ''}`),
          createEl('h3', '', pillar.title || ''),
          createEl('p', '', pillar.summary || '')
        );
        return plate;
      });
      els.overviewPillars.replaceChildren(...pillars);
    }
  }

  function renderLandscape(items) {
    if (!els.landscapeGrid) return;
    const list = Array.isArray(items) ? items : [];
    const plates = list.map((dest, idx) => {
      const link = createEl('a', `landscape-plate landscape-plate--${idx}`);
      link.href = dest.target || `#${dest.id}`;
      link.setAttribute('data-reveal', '');

      const top = createEl('div', 'plate-top');
      top.append(
        createEl('span', 'plate-roman', dest.index || ''),
        createEl('span', 'plate-kicker', dest.kicker || '')
      );

      const mid = createEl('div');
      mid.append(
        createEl('h3', 'plate-title', dest.title || ''),
        createEl('p', 'plate-summary', dest.summary || '')
      );

      const foot = createEl('div', 'plate-foot');
      foot.append(
        createEl('span', '', dest.cta || 'Explore'),
        createEl('span', 'plate-arrow', '→')
      );

      link.append(top, mid, foot);
      return link;
    });
    els.landscapeGrid.replaceChildren(...plates);
  }

  function toggleResearchDrawer(item, trigger, forceState) {
    const shouldOpen = typeof forceState === 'boolean'
      ? forceState
      : !item.classList.contains('is-open');

    item.classList.toggle('is-open', shouldOpen);
    trigger.setAttribute('aria-expanded', shouldOpen ? 'true' : 'false');

    const pillText = trigger.querySelector('.drawer-toggle-text');
    if (pillText) {
      pillText.textContent = shouldOpen ? 'Close' : 'Abstract';
    }
  }

  function getUniqueResearchTags(entries) {
    const seen = new Set();
    const tags = [];
    (entries || []).forEach(entry => {
      (entry.tags || []).forEach(tag => {
        if (tag && !seen.has(tag)) {
          seen.add(tag);
          tags.push(tag);
        }
      });
    });
    return tags;
  }

  function setResearchTagFilter(tag) {
    const nextTag = tag && state.activeResearchTag !== tag ? tag : null;
    state.activeResearchTag = nextTag;

    if (els.researchFilterBar) {
      els.researchFilterBar.querySelectorAll('.filter-chip').forEach(chip => {
        const chipTag = chip.dataset.tag || '';
        const isPressed = nextTag === null ? chipTag === '' : chipTag === nextTag;
        chip.setAttribute('aria-pressed', isPressed ? 'true' : 'false');
      });
    }

    const entries = (state.data && state.data.research) || [];
    renderResearch(entries);
    if (state.continuumController) state.continuumController.refreshBounds();
    announce(
      nextTag
        ? `Filtered research by ${nextTag}`
        : 'Showing all research entries'
    );
  }

  function renderResearchFilters(entries) {
    if (!els.researchFilterBar) return;
    const tags = getUniqueResearchTags(entries);
    if (tags.length === 0) {
      els.researchFilterBar.hidden = true;
      return;
    }
    els.researchFilterBar.hidden = false;

    const allBtn = createEl('button', 'filter-chip', 'All');
    allBtn.type = 'button';
    allBtn.dataset.tag = '';
    allBtn.setAttribute('aria-pressed', state.activeResearchTag === null ? 'true' : 'false');
    allBtn.addEventListener('click', () => setResearchTagFilter(null));

    const tagButtons = tags.map(tag => {
      const btn = createEl('button', 'filter-chip', tag);
      btn.type = 'button';
      btn.dataset.tag = tag;
      btn.setAttribute('aria-pressed', state.activeResearchTag === tag ? 'true' : 'false');
      btn.addEventListener('click', () => setResearchTagFilter(tag));
      return btn;
    });

    els.researchFilterBar.replaceChildren(allBtn, ...tagButtons);
  }

  function renderResearch(entries) {
    if (!els.researchList) return;
    const fullList = Array.isArray(entries) ? entries : [];
    const activeTag = state.activeResearchTag;
    const indexedList = fullList
      .map((entry, originalIndex) => ({ entry, originalIndex }))
      .filter(({ entry }) => !activeTag || (entry.tags || []).includes(activeTag));

    if (indexedList.length === 0) {
      const empty = createEl('li', 'research-empty', 'No research entries match this tag.');
      els.researchList.replaceChildren(empty);
      return;
    }

    const nodes = indexedList.map(({ entry, originalIndex }) => {
      const item = createEl('li', 'research-item');
      item.id = `research-entry-${originalIndex}`;

      const drawerId = `research-drawer-${originalIndex}`;
      const trigger = createEl('button', 'research-trigger');
      trigger.type = 'button';
      trigger.setAttribute('aria-expanded', 'false');
      trigger.setAttribute('aria-controls', drawerId);

      const aside = createEl('div', 'research-aside');
      aside.append(createEl('span', 'research-date', entry.date || ''));
      if (entry.status) {
        aside.append(createEl('span', 'status-badge', entry.status));
      }

      const main = createEl('div', 'research-main');
      const topRow = createEl('div', 'research-top-row');
      topRow.append(createEl('span', 'research-venue', entry.venue || ''));

      const pill = createEl('span', 'drawer-toggle-pill');
      const pillLabel = createEl('span', 'drawer-toggle-text', 'Abstract');
      const pillPlus = createEl('span', 'drawer-plus', '+');
      pillPlus.setAttribute('aria-hidden', 'true');
      pill.append(pillLabel, pillPlus);
      topRow.append(pill);

      main.append(
        topRow,
        createEl('h3', 'research-title', entry.title || ''),
        createEl('p', 'research-summary', entry.summary || ''),
        renderTags(entry.tags)
      );

      trigger.append(aside, main);

      const drawer = createEl('div', 'research-drawer');
      drawer.id = drawerId;
      const drawerInner = createEl('div', 'research-drawer-inner');
      const drawerBody = createEl('div', 'research-drawer-body');
      drawerBody.append(
        createEl('div', 'drawer-kicker', 'ABSTRACT & NOTES'),
        createEl('p', 'drawer-abstract', entry.abstract || entry.summary || '')
      );

      const linksBox = createEl('div', 'drawer-links');
      const entryLinks = Array.isArray(entry.links) ? entry.links : [];
      if (entryLinks.length > 0) {
        entryLinks.forEach(link => {
          linksBox.append(createExternalAnchor(link, 'drawer-link-pill'));
        });
      } else {
        linksBox.append(
          createEl('span', 'drawer-note', 'Artifact & repository links will appear here upon release.')
        );
      }
      drawerBody.append(linksBox);
      drawerInner.append(drawerBody);
      drawer.append(drawerInner);

      trigger.addEventListener('click', () => {
        toggleResearchDrawer(item, trigger);
      });

      item.append(trigger, drawer);
      return item;
    });

    els.researchList.replaceChildren(...nodes);
  }

  function renderProjects(projects) {
    if (!els.projectsDossier) return;
    const list = Array.isArray(projects) ? projects : [];

    const nodes = list.map((project, idx) => {
      const row = createEl('article', idx % 2 === 1 ? 'dossier-row dossier-row--offset' : 'dossier-row');
      row.setAttribute('data-reveal', '');

      const meta = createEl('div', 'dossier-meta');
      meta.append(
        createEl('span', 'dossier-year', project.year || ''),
        createEl('span', 'dossier-category', project.category || '')
      );

      const body = createEl('div', 'dossier-body');
      body.append(
        createEl('h3', 'dossier-title', project.title || ''),
        createEl('p', 'dossier-summary', project.summary || ''),
        renderTags(project.tags)
      );

      if (Array.isArray(project.links) && project.links.length > 0) {
        const linkRow = createEl('div', 'drawer-links');
        project.links.forEach(link => {
          linkRow.append(createExternalAnchor(link, 'drawer-link-pill'));
        });
        body.append(linkRow);
      }

      row.append(meta, body);
      return row;
    });

    els.projectsDossier.replaceChildren(...nodes);
  }

  function renderWriting(writingList) {
    if (!els.writingShelf) return;
    const entries = Array.isArray(writingList) ? writingList : [];

    const nodes = entries.map(entry => {
      const isReadable = Boolean(entry.readable && entry.slug);
      const item = createEl('article', isReadable ? 'folio-item folio-item--readable' : 'folio-item');

      const spineTone = entry.spineTone === 'gold'
        ? 'folio-spine folio-spine--gold'
        : entry.spineTone === 'iris'
          ? 'folio-spine folio-spine--iris'
          : 'folio-spine';
      item.append(createEl('div', spineTone));

      const body = createEl('div', 'folio-body');

      const meta = createEl('div', 'folio-meta');
      meta.append(
        createEl('span', 'folio-type', entry.type || 'Note'),
        createEl('span', 'folio-status', `${entry.date || ''} · ${entry.readTime || entry.status || ''}`)
      );

      body.append(
        meta,
        createEl('h3', 'folio-title', entry.title || ''),
        createEl('p', 'folio-subtitle', entry.subtitle || entry.excerpt || ''),
        renderTags(entry.tags)
      );

      const actions = createEl('div', 'folio-actions');
      if (isReadable) {
        const readLink = createEl('a', 'folio-read-link');
        readLink.href = `./article.html?slug=${encodeURIComponent(entry.slug)}`;
        readLink.append(
          document.createTextNode('Read working note '),
          createEl('span', '', '→')
        );
        actions.append(readLink, createEl('span', 'status-badge', entry.status || 'Preview'));
      } else {
        actions.append(createEl('span', 'drawer-note', entry.status || 'In Progress'));
      }
      body.append(actions);

      item.append(body);
      return item;
    });

    els.writingShelf.replaceChildren(...nodes);
  }

  function renderAboutAndBackground(about, background) {
    if (about) {
      if (els.aboutKicker && about.kicker) els.aboutKicker.textContent = about.kicker;
      if (els.aboutHeading && about.headline) els.aboutHeading.textContent = about.headline;

      if (els.aboutOrientations && Array.isArray(about.orientations)) {
        const items = about.orientations.map(item => {
          const box = createEl('div', 'orientation-item');
          box.append(
            createEl('div', 'orientation-label', item.label || ''),
            createEl('p', 'orientation-detail', item.detail || '')
          );
          return box;
        });
        els.aboutOrientations.replaceChildren(...items);
      }

      if (els.aboutCoordinates && Array.isArray(about.coordinates)) {
        const frag = document.createDocumentFragment();
        about.coordinates.forEach((city, idx) => {
          frag.append(createEl('span', '', city));
          if (idx < about.coordinates.length - 1) {
            frag.append(createEl('span', 'coord-sep', '·'));
          }
        });
        els.aboutCoordinates.replaceChildren(frag);
      }
    }

    if (els.backgroundList) {
      const list = Array.isArray(background) ? background : [];
      const rows = list.map(item => {
        const row = createEl('div', 'background-row');
        const dt = createEl('dt', 'background-domain', item.domain || '');
        const dd = createEl('dd', 'background-body');
        dd.append(
          createEl('div', 'background-role', item.role || ''),
          createEl('div', 'background-detail', item.detail || ''),
          createEl('p', 'background-notes', item.notes || '')
        );
        row.append(dt, dd);
        return row;
      });
      els.backgroundList.replaceChildren(...rows);
    }
  }

  /* ------------------------------------------------------------------------
     Navigation, Sliding Underline, Scrollspy & Mobile Drawer
     ------------------------------------------------------------------------ */
  function updateNavIndicator(targetLink, instant = false) {
    if (!targetLink || !els.navIndicator) return;
    if (instant) els.navIndicator.classList.add('is-instant');
    els.navIndicator.style.transform = `translateX(${targetLink.offsetLeft}px)`;
    els.navIndicator.style.width = `${targetLink.offsetWidth}px`;
    if (instant) {
      void els.navIndicator.offsetWidth;
      els.navIndicator.classList.remove('is-instant');
    }
  }

  function setActiveNav(sectionId, instant = false) {
    if (!SECTION_IDS.includes(sectionId)) return;
    state.activeNav = sectionId;

    els.navLinks.forEach(link => {
      const isMatch = link.dataset.nav === sectionId;
      link.classList.toggle('is-active', isMatch);
      if (isMatch) {
        link.setAttribute('aria-current', 'location');
        updateNavIndicator(link, instant);
      } else {
        link.removeAttribute('aria-current');
      }
    });

    els.mobileNavLinks.forEach(link => {
      const isMatch = link.dataset.nav === sectionId;
      link.classList.toggle('is-active', isMatch);
    });
  }

  function closeMobileDrawer() {
    if (!els.mobileDrawer || els.mobileDrawer.hidden) return;
    els.mobileDrawer.hidden = true;
    if (els.mobileMenuBtn) els.mobileMenuBtn.setAttribute('aria-expanded', 'false');
  }

  function setupNavigation() {
    if (els.mobileMenuBtn && els.mobileDrawer) {
      els.mobileMenuBtn.addEventListener('click', () => {
        const isOpen = !els.mobileDrawer.hidden;
        els.mobileDrawer.hidden = isOpen;
        els.mobileMenuBtn.setAttribute('aria-expanded', isOpen ? 'false' : 'true');
      });
    }

    els.mobileNavLinks.forEach(link => {
      link.addEventListener('click', () => closeMobileDrawer());
    });

    document.addEventListener('keydown', e => {
      if (e.key === 'Escape') closeMobileDrawer();
    });

    // Scroll header elevation
    const onScrollHeader = () => {
      if (els.siteHeader) {
        els.siteHeader.classList.toggle('is-scrolled', window.scrollY > 18);
      }
    };
    window.addEventListener('scroll', onScrollHeader, { passive: true });
    onScrollHeader();

    // Scrollspy via IntersectionObserver
    if ('IntersectionObserver' in window) {
      const sections = SECTION_IDS.map(id => document.getElementById(id)).filter(Boolean);
      const visibleRatios = new Map();

      const spy = new IntersectionObserver(entries => {
        entries.forEach(entry => {
          visibleRatios.set(entry.target.id, entry.isIntersecting ? entry.intersectionRatio : 0);
        });

        let bestId = state.activeNav;
        let bestScore = -1;
        sections.forEach(sec => {
          const score = visibleRatios.get(sec.id) || 0;
          if (score > bestScore && score > 0) {
            bestScore = score;
            bestId = sec.id;
          }
        });

        if (bestScore > 0 && bestId !== state.activeNav) {
          setActiveNav(bestId, false);
        }
      }, {
        rootMargin: '-20% 0px -55% 0px',
        threshold: [0, 0.15, 0.35, 0.6],
      });

      sections.forEach(sec => spy.observe(sec));
    }

    // Handle initial or updated hash aliases (#overview -> #home, #background -> #about)
    function syncHashTarget(instant) {
      const resolved = resolveSectionFromHash(window.location.hash);
      if (!resolved) return;
      setActiveNav(resolved, instant);
      const targetEl = document.getElementById(resolved);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: prefersReducedMotion.matches || instant ? 'auto' : 'smooth' });
      }
    }

    window.addEventListener('hashchange', () => syncHashTarget(false));
    window.addEventListener('resize', () => {
      const active = els.navLinks.find(l => l.dataset.nav === state.activeNav);
      updateNavIndicator(active, true);
    });

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        const active = els.navLinks.find(l => l.dataset.nav === state.activeNav);
        updateNavIndicator(active, true);
      });
    }

    setActiveNav('home', true);
    if (window.location.hash) {
      requestAnimationFrame(() => syncHashTarget(true));
    }
  }

  function setupScrollReveals() {
    if (prefersReducedMotion.matches || !('IntersectionObserver' in window)) return;
    document.documentElement.classList.add('js-reveal-ready');

    const revealObserver = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-visible');
          revealObserver.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -30px 0px' });

    document.querySelectorAll('[data-reveal]').forEach(el => {
      const rect = el.getBoundingClientRect();
      if (rect.top < window.innerHeight * 0.92) {
        el.classList.add('is-visible');
      } else {
        revealObserver.observe(el);
      }
    });
  }

  /* ------------------------------------------------------------------------
     Scraper-Safe Email Copy (Assembled solely in memory on click)
     ------------------------------------------------------------------------ */
  let copyResetTimer = null;

  async function copyEmailToClipboard() {
    const parts = state.emailParts || ['aadityak', 'deshmukh', 'googlemail', 'com'];
    const atChar = String.fromCharCode(64);
    const assembled = `${parts[0]}.${parts[1]}${atChar}${parts[2]}.${parts[3]}`;

    let copied = false;
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      try {
        await navigator.clipboard.writeText(assembled);
        copied = true;
      } catch {
        copied = false;
      }
    }

    if (!copied) {
      const tmp = document.createElement('textarea');
      tmp.value = assembled;
      tmp.setAttribute('readonly', '');
      tmp.style.position = 'fixed';
      tmp.style.opacity = '0';
      document.body.appendChild(tmp);
      tmp.select();
      try {
        copied = document.execCommand('copy');
      } catch {
        copied = false;
      }
      document.body.removeChild(tmp);
    }

    if (copied && els.copyEmailBtn && els.copyBtnText) {
      els.copyEmailBtn.classList.add('is-copied');
      els.copyBtnText.textContent = 'Copied';
      announce('Email address copied to clipboard');

      clearTimeout(copyResetTimer);
      copyResetTimer = setTimeout(() => {
        els.copyEmailBtn.classList.remove('is-copied');
        els.copyBtnText.textContent = 'Copy';
      }, 2200);
    } else if (els.obfuscatedEmail && window.getSelection) {
      const range = document.createRange();
      range.selectNodeContents(els.obfuscatedEmail);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      if (els.copyBtnText) {
        els.copyBtnText.textContent = 'Select text';
        clearTimeout(copyResetTimer);
        copyResetTimer = setTimeout(() => {
          els.copyBtnText.textContent = 'Copy';
        }, 2200);
      }
    }
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */
  async function init() {
    setupNavigation();

    if (els.copyEmailBtn) {
      els.copyEmailBtn.addEventListener('click', copyEmailToClipboard);
    }

    if (typeof window.createContinuumCanvas === 'function' && els.continuumCanvas) {
      state.continuumController = window.createContinuumCanvas({
        canvas: els.continuumCanvas,
        webglBackCanvas: els.heroWebglCanvas,
        foregroundCanvas: els.heroForegroundCanvas,
        heroSection: els.heroSection,
        prefersReducedMotion,
      });
    }

    try {
      const response = await fetch('./content.json', { cache: 'no-cache' });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      state.data = data;

      renderProfileAndHero(data);
      renderOverview(data.overview);
      renderLandscape(data.landscape);
      renderResearchFilters(data.research);
      renderResearch(data.research);
      renderProjects(data.projects);
      renderWriting(data.writing);
      renderAboutAndBackground(data.about, data.background);

      setupScrollReveals();
      if (state.continuumController) {
        requestAnimationFrame(() => state.continuumController.refreshBounds());
      }
    } catch (err) {
      if (els.loadError) {
        els.loadError.hidden = false;
        els.loadError.textContent =
          'Unable to load content.json. Please serve this site over HTTP (for example, python3 -m http.server) or reload the page.';
      }
      if (els.profileStatus) els.profileStatus.textContent = 'Content unavailable';
      console.error('Failed to load content.json:', err);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
