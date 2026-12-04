'use strict';

(() => {
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const state = {
    data: null,
    stage: 'entrance', // 'entrance' | 'entering' | 'gallery' | 'leaving'
    activeStation: 'overview', // 'overview' | 'works' | 'about' | 'contact'
    activeWorkId: null,
    folioLastFocus: null,
    emailParts: ['aadityak', 'deshmukh', 'googlemail', 'com'],
    continuumController: null,
    galleryController: null,
    transitionRaf: null,
  };

  const els = {
    srAnnouncer: document.getElementById('sr-announcer'),
    loadError: document.getElementById('load-error'),
    brandHomeBtn: document.getElementById('brand-home-btn'),
    sanctuaryBackBtn: document.getElementById('sanctuary-back-btn'),
    sanctuaryBackLabel: document.getElementById('sanctuary-back-label'),
    portalBloom: document.getElementById('portal-bloom'),

    // Stage 1 — Entrance
    continuumCanvas: document.getElementById('continuum-canvas'),
    heroWebglCanvas: document.getElementById('hero-webgl-canvas'),
    heroForegroundCanvas: document.getElementById('hero-foreground-canvas'),
    entranceStage: document.getElementById('entrance-stage'),
    vortexPortalTrigger: document.getElementById('vortex-portal-trigger'),
    enterPortalBtn: document.getElementById('enter-portal-btn'),
    heroEyebrow: document.getElementById('hero-eyebrow'),
    heroHeadlineMain: document.getElementById('hero-headline-main'),
    heroHeadlineAccent: document.getElementById('hero-headline-accent'),
    heroLead: document.getElementById('hero-lead'),
    heroCtaLabel: document.getElementById('hero-cta-label'),
    heroPortraitImg: document.getElementById('hero-portrait-img'),
    portraitCaptionText: document.getElementById('portrait-caption-text'),

    // Stage 2 — 3D Aerodynamic Horizon Pavilion
    exhibitionSpace: document.getElementById('exhibition-space'),
    pavilionCanvas: document.getElementById('pavilion-canvas'),
    pavilionFallback: document.getElementById('pavilion-fallback'),
    stationLabelEls: Array.from(document.querySelectorAll('#station-labels .station-label-pill')),

    // Station UIs
    worksUi: document.getElementById('works-ui'),
    worksPlacards: document.getElementById('works-placards'),
    worksPrevBtn: document.getElementById('works-prev-btn'),
    worksNextBtn: document.getElementById('works-next-btn'),
    worksMobileCounter: document.getElementById('works-mobile-counter'),

    aboutUi: document.getElementById('about-ui'),
    aboutKicker: document.getElementById('about-kicker'),
    aboutHeading: document.getElementById('about-heading'),
    aboutStatement: document.getElementById('about-statement'),
    aboutCoordinates: document.getElementById('about-coordinates'),
    profileStatus: document.getElementById('profile-status'),
    aboutFocusList: document.getElementById('about-focus-list'),
    aboutCredentials: document.getElementById('about-credentials'),

    contactUi: document.getElementById('contact-ui'),
    contactKicker: document.getElementById('contact-kicker'),
    contactHeading: document.getElementById('contact-heading'),
    contactNote: document.getElementById('contact-note'),
    contactEmblemLabels: document.getElementById('contact-emblem-labels'),
    contactEnvelopeActions: document.getElementById('contact-envelope-actions'),
    contactCopyEmailBtn: document.getElementById('contact-copy-email-btn'),
    contactCloseEmailBtn: document.getElementById('contact-close-email-btn'),
    pavilionToast: document.getElementById('pavilion-toast'),

    // Full-Screen Editorial Folio
    folioOverlay: document.getElementById('folio-overlay'),
    folioBackdrop: document.getElementById('folio-backdrop'),
    folioSheet: document.getElementById('folio-sheet'),
    folioCloseBtn: document.getElementById('folio-close-btn'),
    folioMeta: document.getElementById('folio-meta'),
    folioStatusBadge: document.getElementById('folio-status-badge'),
    folioTitle: document.getElementById('folio-title'),
    folioVenue: document.getElementById('folio-venue'),
    folioSummary: document.getElementById('folio-summary'),
    folioTags: document.getElementById('folio-tags'),
    folioAbstractWrap: document.getElementById('folio-abstract-wrap'),
    folioAbstract: document.getElementById('folio-abstract'),
    folioBody: document.getElementById('folio-body'),
    folioActions: document.getElementById('folio-actions'),
    folioPrevBtn: document.getElementById('folio-prev-btn'),
    folioNextBtn: document.getElementById('folio-next-btn'),
    folioCounter: document.getElementById('folio-counter'),
    folioScrollArea: document.getElementById('folio-scroll-area'),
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

  function setStageAttr(stage) {
    state.stage = stage;
    document.body.dataset.stage = stage;
  }

  function updateHashSilently(hashStr) {
    if (!hashStr) return;
    if (window.location.hash !== hashStr) {
      history.replaceState(null, '', hashStr);
    }
  }

  function hashForStation(station) {
    if (station === 'works') return '#works';
    if (station === 'about') return '#about';
    if (station === 'contact') return '#contact';
    return '#pavilion';
  }

  function getAssembledEmail() {
    const parts = state.emailParts || ['aadityak', 'deshmukh', 'googlemail', 'com'];
    return `${parts[0]}.${parts[1]}${String.fromCharCode(64)}${parts[2]}.${parts[3]}`;
  }

  let toastTimer = null;
  function showPavilionToast(message) {
    const toast = els.pavilionToast;
    if (!toast) return;
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    toast.textContent = message;
    toast.hidden = false;
    requestAnimationFrame(() => toast.classList.add('is-visible'));
    toastTimer = setTimeout(() => {
      toast.classList.remove('is-visible');
      setTimeout(() => {
        if (!toast.classList.contains('is-visible')) toast.hidden = true;
      }, 220);
      toastTimer = null;
    }, 2200);
  }

  /* ------------------------------------------------------------------------
     Station UI Synchronization & Unified Top-Left Nav Pill
     ------------------------------------------------------------------------ */
  let backLabelTimer = null;

  function syncSanctuaryBackButton(station) {
    const btn = els.sanctuaryBackBtn;
    const labelEl = els.sanctuaryBackLabel;
    if (!btn || !labelEl) return;

    const isOverview = station === 'overview';
    const nextMode = isOverview ? 'home' : 'overview';
    const nextText = isOverview ? 'Home' : 'Overview';
    const nextAria = isOverview ? 'Return to Home' : 'Return to Sanctuary Overview';

    btn.setAttribute('aria-label', nextAria);
    if (btn.dataset.mode === nextMode && labelEl.textContent === nextText) return;
    btn.dataset.mode = nextMode;

    if (backLabelTimer) {
      clearTimeout(backLabelTimer);
      backLabelTimer = null;
    }

    if (prefersReducedMotion.matches || !btn.isConnected || state.stage !== 'gallery') {
      btn.classList.remove('is-switching');
      labelEl.textContent = nextText;
      return;
    }

    btn.classList.add('is-switching');
    backLabelTimer = setTimeout(() => {
      labelEl.textContent = nextText;
      btn.classList.remove('is-switching');
      backLabelTimer = null;
    }, 120);
  }

  function syncStationPanels(station) {
    state.activeStation = station;
    if (els.exhibitionSpace) {
      els.exhibitionSpace.dataset.station = station;
    }
    syncSanctuaryBackButton(station);

    const panelMap = {
      works: els.worksUi,
      about: els.aboutUi,
      contact: els.contactUi,
    };

    Object.entries(panelMap).forEach(([key, panel]) => {
      if (!panel) return;
      const show = key === station;
      if (show) {
        panel.hidden = false;
        requestAnimationFrame(() => panel.classList.add('is-active'));
      } else {
        panel.classList.remove('is-active');
        panel.hidden = true;
      }
    });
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

    if (els.heroEyebrow && hero.eyebrow) els.heroEyebrow.textContent = hero.eyebrow;
    if (els.heroHeadlineMain && hero.headlineMain) els.heroHeadlineMain.textContent = hero.headlineMain;
    if (els.heroHeadlineAccent && hero.headlineAccent) els.heroHeadlineAccent.textContent = hero.headlineAccent;
    if (els.heroLead && hero.lead) els.heroLead.textContent = hero.lead;
    if (els.heroCtaLabel && hero.ctaLabel) els.heroCtaLabel.textContent = hero.ctaLabel;
    if (els.heroPortraitImg && hero.portraitAlt) els.heroPortraitImg.alt = hero.portraitAlt;
    if (els.portraitCaptionText && hero.portraitCaption) els.portraitCaptionText.textContent = hero.portraitCaption;

    if (Array.isArray(profile.emailParts) && profile.emailParts.length === 4) {
      state.emailParts = profile.emailParts;
      if (state.galleryController && typeof state.galleryController.setEmailParts === 'function') {
        state.galleryController.setEmailParts(state.emailParts);
      }
    }
  }

  function renderAbout(about) {
    if (!about) return;
    if (els.aboutKicker && about.kicker) els.aboutKicker.textContent = about.kicker;
    if (els.aboutHeading && about.headline) els.aboutHeading.textContent = about.headline;
    if (els.aboutStatement && about.statement) els.aboutStatement.textContent = about.statement;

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

    if (els.aboutFocusList && Array.isArray(about.focusAreas)) {
      const items = about.focusAreas.map((item) => {
        const box = createEl('div', 'about-focus-item');
        box.append(
          createEl('div', 'about-focus-label', item.label || ''),
          createEl('p', 'about-focus-detail', item.detail || '')
        );
        return box;
      });
      els.aboutFocusList.replaceChildren(...items);
    }

    if (els.aboutCredentials && Array.isArray(about.credentials)) {
      const rows = about.credentials.map((cred) => {
        const row = createEl('div', 'credential-row');
        const dt = createEl('dt', 'credential-domain', cred.domain || '');
        const dd = createEl('dd', 'credential-body');
        dd.append(
          createEl('div', 'credential-role', cred.role || ''),
          createEl('div', 'credential-detail', cred.detail || ''),
          createEl('p', 'credential-notes', cred.notes || '')
        );
        row.append(dt, dd);
        return row;
      });
      els.aboutCredentials.replaceChildren(...rows);
    }
  }

  function renderContact(contact) {
    if (!contact) return;
    if (els.contactKicker && contact.kicker) els.contactKicker.textContent = contact.kicker;
    if (els.contactHeading && contact.headline) els.contactHeading.textContent = contact.headline;
    if (els.contactNote && contact.note) els.contactNote.textContent = contact.note;
  }

  /* ------------------------------------------------------------------------
     Contact Actions (3D Emblems + Articulated Opening Envelope)
     ------------------------------------------------------------------------ */
  function handleContactAction(contactKey) {
    const links = (state.data && state.data.profile && Array.isArray(state.data.profile.links))
      ? state.data.profile.links
      : [];

    if (contactKey === 'github') {
      const entry = links.find((l) => (l.label || '').toLowerCase() === 'github');
      if (entry && entry.url) window.open(entry.url, '_blank', 'noopener,noreferrer');
      return;
    }

    if (contactKey === 'linkedin') {
      const entry = links.find((l) => (l.label || '').toLowerCase() === 'linkedin');
      if (entry && entry.url) window.open(entry.url, '_blank', 'noopener,noreferrer');
      return;
    }

    if (contactKey === 'email' && state.galleryController) {
      state.galleryController.toggleEmailEnvelope();
    }
  }

  /* ------------------------------------------------------------------------
     Full-Screen Editorial Folio Overlay
     ------------------------------------------------------------------------ */
  function renderFolioBlocks(blocks) {
    const frag = document.createDocumentFragment();
    (blocks || []).forEach((block) => {
      if (block.type === 'paragraph') {
        frag.append(createEl('p', '', block.text || ''));
      } else if (block.type === 'heading') {
        frag.append(createEl('h3', '', block.text || ''));
      } else if (block.type === 'math') {
        const box = createEl('div', 'math-block');
        const head = createEl('div', 'math-header');
        head.append(createEl('span', '', block.label || 'Equation'));
        box.append(head, createEl('div', 'math-expression', block.expression || ''));
        if (block.caption) box.append(createEl('div', 'math-caption', block.caption));
        frag.append(box);
      } else if (block.type === 'figure') {
        const fig = createEl('figure', 'article-figure');
        fig.append(
          createEl('div', 'article-figure-label', block.label || 'Figure'),
          createEl('figcaption', 'article-figure-caption', block.caption || '')
        );
        frag.append(fig);
      } else if (block.type === 'callout') {
        const callout = createEl('aside', 'article-callout');
        callout.append(
          createEl('div', 'article-callout-label', block.label || 'Note'),
          createEl('p', '', block.text || '')
        );
        frag.append(callout);
      }
    });
    return frag;
  }

  function populateFolio(work, index, total) {
    state.activeWorkId = work.id;
    const catText = work.sublabel ? `${work.category} · ${work.sublabel}` : (work.category || 'Work');
    if (els.folioMeta) els.folioMeta.textContent = `${catText} · ${work.year || ''}`;

    if (els.folioStatusBadge) {
      const statusText = (work.status || '').trim();
      if (statusText) {
        els.folioStatusBadge.textContent = statusText;
        els.folioStatusBadge.hidden = false;
      } else {
        els.folioStatusBadge.hidden = true;
      }
    }

    if (els.folioTitle) els.folioTitle.textContent = work.title || '';
    if (els.folioVenue) els.folioVenue.textContent = work.venue || '';
    if (els.folioSummary) els.folioSummary.textContent = work.summary || '';

    if (els.folioTags) {
      const tagEls = (work.tags || []).map((t) => createEl('span', 'mono-tag', t));
      els.folioTags.replaceChildren(...tagEls);
    }

    const abstractText = (work.abstract || '').trim();
    if (els.folioAbstractWrap && els.folioAbstract) {
      if (abstractText) {
        els.folioAbstract.textContent = abstractText;
        els.folioAbstractWrap.hidden = false;
      } else {
        els.folioAbstractWrap.hidden = true;
      }
    }

    if (els.folioBody) {
      const hasBody = Array.isArray(work.body) && work.body.length > 0;
      if (hasBody) {
        els.folioBody.replaceChildren(renderFolioBlocks(work.body));
        els.folioBody.hidden = false;
      } else {
        els.folioBody.replaceChildren();
        els.folioBody.hidden = true;
      }
    }

    if (els.folioActions) {
      const buttons = [];
      if (work.documentUrl && work.documentUrl.trim()) {
        buttons.push(
          createExternalAnchor({ label: 'Read Document / PDF', url: work.documentUrl.trim() }, 'explore-cta folio-doc-btn')
        );
      }
      if (Array.isArray(work.links)) {
        work.links.forEach((link) => {
          if (link && link.url) buttons.push(createExternalAnchor(link, 'drawer-link-pill'));
        });
      }
      if (buttons.length > 0) {
        els.folioActions.replaceChildren(...buttons);
        els.folioActions.hidden = false;
      } else {
        els.folioActions.replaceChildren();
        els.folioActions.hidden = true;
      }
    }

    if (els.folioCounter) {
      els.folioCounter.textContent = `${index + 1} / ${total}`;
    }
    if (els.folioScrollArea) {
      els.folioScrollArea.scrollTop = 0;
    }
  }

  function openFolio(workId, triggerEl) {
    const works = (state.data && Array.isArray(state.data.works)) ? state.data.works : [];
    if (works.length === 0 || !els.folioOverlay) return;
    const idx = Math.max(0, works.findIndex((w) => w.id === workId));
    const work = works[idx];

    state.folioLastFocus = triggerEl || document.activeElement;
    populateFolio(work, idx, works.length);

    els.folioOverlay.hidden = false;
    document.body.classList.add('is-folio-open');
    if (state.galleryController) state.galleryController.setModalPaused(true);

    requestAnimationFrame(() => {
      els.folioOverlay.classList.add('is-open');
      if (els.folioCloseBtn) els.folioCloseBtn.focus();
    });
    announce(`Opened folio for ${work.title}`);
  }

  function closeFolio() {
    if (!els.folioOverlay || els.folioOverlay.hidden) return;
    els.folioOverlay.classList.remove('is-open');
    els.folioOverlay.hidden = true;
    document.body.classList.remove('is-folio-open');
    state.activeWorkId = null;

    if (state.galleryController) state.galleryController.setModalPaused(false);
    if (state.folioLastFocus && typeof state.folioLastFocus.focus === 'function') {
      state.folioLastFocus.focus();
    }
    state.folioLastFocus = null;
    announce('Closed editorial folio');
  }

  function stepFolio(dir) {
    const works = (state.data && Array.isArray(state.data.works)) ? state.data.works : [];
    if (works.length <= 1) return;
    const curIdx = Math.max(0, works.findIndex((w) => w.id === state.activeWorkId));
    const nextIdx = (curIdx + dir + works.length) % works.length;
    populateFolio(works[nextIdx], nextIdx, works.length);
  }

  function setupKeyboardAndFolioEvents() {
    if (els.folioCloseBtn) els.folioCloseBtn.addEventListener('click', closeFolio);
    if (els.folioBackdrop) els.folioBackdrop.addEventListener('click', closeFolio);
    if (els.folioPrevBtn) els.folioPrevBtn.addEventListener('click', () => stepFolio(-1));
    if (els.folioNextBtn) els.folioNextBtn.addEventListener('click', () => stepFolio(1));

    document.addEventListener('keydown', (e) => {
      if (els.folioOverlay && !els.folioOverlay.hidden) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeFolio();
          return;
        }
        if (e.key === 'Tab' && els.folioSheet) {
          const focusables = Array.from(
            els.folioSheet.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')
          ).filter((el) => !el.hidden && el.offsetParent !== null);
          if (focusables.length === 0) return;
          const first = focusables[0];
          const last = focusables[focusables.length - 1];
          if (e.shiftKey && document.activeElement === first) {
            e.preventDefault();
            last.focus();
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault();
            first.focus();
          }
        }
        return;
      }

      if (state.stage === 'gallery' && e.key === 'Escape') {
        if (
          state.activeStation === 'contact' &&
          state.galleryController &&
          state.galleryController.isEmailEnvelopeOpen()
        ) {
          e.preventDefault();
          state.galleryController.setEmailEnvelopeOpen(false);
          return;
        }
        if (state.activeStation !== 'overview') {
          e.preventDefault();
          if (state.galleryController) state.galleryController.goToStation('overview');
        } else {
          e.preventDefault();
          returnToEntrance(false);
        }
      }
    });
  }

  /* ------------------------------------------------------------------------
     Two-Stage Optical Portal Transition (Stage 1 <-> Stage 2)
     ------------------------------------------------------------------------ */
  function cancelTransition() {
    if (state.transitionRaf !== null) {
      cancelAnimationFrame(state.transitionRaf);
      state.transitionRaf = null;
    }
  }

  function applyPortalVisuals(p, direction = 'entering') {
    if (state.continuumController) {
      state.continuumController.setPortalProgress(p);
    }
    if (state.galleryController && typeof state.galleryController.setPortalTransit === 'function') {
      state.galleryController.setPortalTransit(p, direction);
    }
    if (els.entranceStage) {
      els.entranceStage.style.setProperty('--portal-p', p.toFixed(4));
    }
    if (els.portalBloom) {
      const bell = Math.sin(Math.pow(p, 0.85) * Math.PI);
      const bloomOpacity = Math.min(1, bell * 0.94);
      const bloomScale = 0.86 + p * 0.42;
      els.portalBloom.style.opacity = bloomOpacity.toFixed(3);
      els.portalBloom.style.transform = `scale(${bloomScale.toFixed(3)})`;
    }
    if (els.exhibitionSpace) {
      const reveal = Math.max(0, Math.min(1, (p - 0.36) / 0.54));
      els.exhibitionSpace.style.opacity = reveal.toFixed(3);
      const sc = direction === 'entering'
        ? (0.96 + reveal * 0.04)
        : (0.94 + reveal * 0.06);
      els.exhibitionSpace.style.transform = `scale(${sc.toFixed(4)})`;
    }
  }

  async function finishEnterGallery(targetStation, openWorkId) {
    cancelTransition();
    setStageAttr('gallery');

    if (els.entranceStage) {
      els.entranceStage.hidden = true;
      els.entranceStage.setAttribute('aria-hidden', 'true');
      els.entranceStage.style.removeProperty('--portal-p');
    }
    if (els.portalBloom) {
      els.portalBloom.style.opacity = '0';
    }
    if (els.exhibitionSpace) {
      els.exhibitionSpace.hidden = false;
      els.exhibitionSpace.removeAttribute('aria-hidden');
      els.exhibitionSpace.style.opacity = '1';
      els.exhibitionSpace.style.transform = '';
    }

    if (state.continuumController) {
      state.continuumController.suspendStage();
    }

    const station = targetStation || 'overview';
    syncStationPanels(station);
    if (state.galleryController) {
      if (typeof state.galleryController.setPortalTransit === 'function') {
        state.galleryController.setPortalTransit(1, 'idle');
      }
      await state.galleryController.activate(station);
    }

    if (!openWorkId) {
      updateHashSilently(hashForStation(station));
    }

    if (openWorkId) {
      openFolio(openWorkId);
    } else if (els.exhibitionSpace) {
      els.exhibitionSpace.focus({ preventScroll: true });
    }
    announce('Entered Interactive Architectural Sanctuary');
  }

  function enterExhibition({ instant = false, targetStation = 'overview', openWorkId = null } = {}) {
    if (state.stage === 'entering' || state.stage === 'gallery') {
      if (state.stage === 'gallery' && targetStation && state.galleryController) {
        state.galleryController.goToStation(targetStation, instant);
        if (openWorkId) openFolio(openWorkId);
      }
      return;
    }

    cancelTransition();

    if (els.exhibitionSpace) {
      els.exhibitionSpace.hidden = false;
      els.exhibitionSpace.removeAttribute('aria-hidden');
      els.exhibitionSpace.style.opacity = '0';
    }
    if (state.galleryController) {
      state.galleryController.prepare(targetStation);
    }

    if (instant || prefersReducedMotion.matches) {
      finishEnterGallery(targetStation, openWorkId);
      return;
    }

    setStageAttr('entering');
    const DURATION_MS = 1150;
    const startMs = performance.now();

    const step = (now) => {
      const raw = Math.max(0, Math.min(1, (now - startMs) / DURATION_MS));
      const eased = raw < 0.5
        ? 4 * raw * raw * raw
        : 1 - Math.pow(-2 * raw + 2, 3) / 2;

      applyPortalVisuals(eased, 'entering');

      if (raw < 1) {
        state.transitionRaf = requestAnimationFrame(step);
      } else {
        finishEnterGallery(targetStation, openWorkId);
      }
    };

    state.transitionRaf = requestAnimationFrame(step);
  }

  function finishReturnEntrance() {
    cancelTransition();
    setStageAttr('entrance');

    if (els.exhibitionSpace) {
      els.exhibitionSpace.hidden = true;
      els.exhibitionSpace.setAttribute('aria-hidden', 'true');
      els.exhibitionSpace.style.opacity = '';
      els.exhibitionSpace.style.transform = '';
    }
    if (els.portalBloom) {
      els.portalBloom.style.opacity = '0';
    }
    if (els.entranceStage) {
      els.entranceStage.hidden = false;
      els.entranceStage.removeAttribute('aria-hidden');
      els.entranceStage.style.removeProperty('--portal-p');
    }

    if (state.galleryController) {
      if (typeof state.galleryController.setPortalTransit === 'function') {
        state.galleryController.setPortalTransit(0, 'idle');
      }
      state.galleryController.suspend();
    }
    if (state.continuumController) {
      state.continuumController.setPortalProgress(0);
      state.continuumController.resumeStage();
    }

    updateHashSilently('#home');
    if (els.enterPortalBtn) {
      els.enterPortalBtn.focus({ preventScroll: true });
    }
    announce('Returned to home');
  }

  function returnToEntrance(instant = false) {
    if (state.stage === 'entrance' || state.stage === 'leaving') return;
    closeFolio();
    cancelTransition();

    if (els.entranceStage) {
      els.entranceStage.hidden = false;
      els.entranceStage.removeAttribute('aria-hidden');
    }
    if (state.continuumController) {
      state.continuumController.resumeStage();
    }

    if (instant || prefersReducedMotion.matches) {
      finishReturnEntrance();
      return;
    }

    setStageAttr('leaving');
    const DURATION_MS = 1050;
    const startMs = performance.now();

    const step = (now) => {
      const raw = Math.max(0, Math.min(1, (now - startMs) / DURATION_MS));
      const p = 1 - (raw < 0.5 ? 4 * raw * raw * raw : 1 - Math.pow(-2 * raw + 2, 3) / 2);
      applyPortalVisuals(p, 'leaving');

      if (raw < 1) {
        state.transitionRaf = requestAnimationFrame(step);
      } else {
        finishReturnEntrance();
      }
    };

    state.transitionRaf = requestAnimationFrame(step);
  }

  /* ------------------------------------------------------------------------
     Hash Deep Linking
     ------------------------------------------------------------------------ */
  function resolveRouteFromHash(rawHash) {
    const cleaned = (rawHash || '').replace(/^#/, '').trim();
    const lower = cleaned.toLowerCase();
    if (!lower || lower === 'home' || lower === 'entrance') {
      return { stage: 'entrance' };
    }
    if (lower.startsWith('work/')) {
      const id = cleaned.slice(5);
      return { stage: 'gallery', station: 'works', openWorkId: id };
    }
    if (['exhibition', 'works', 'research', 'projects', 'writing'].includes(lower)) {
      return { stage: 'gallery', station: 'works' };
    }
    if (lower === 'about' || lower === 'background') {
      return { stage: 'gallery', station: 'about' };
    }
    if (lower === 'contact') {
      return { stage: 'gallery', station: 'contact' };
    }
    if (lower === 'pavilion' || lower === 'overview') {
      return { stage: 'gallery', station: 'overview' };
    }
    return { stage: 'entrance' };
  }

  function applyHashRoute(instant = false) {
    const route = resolveRouteFromHash(window.location.hash);
    if (route.stage === 'entrance') {
      if (state.stage !== 'entrance') returnToEntrance(instant);
      return;
    }

    enterExhibition({
      instant,
      targetStation: route.station || 'overview',
      openWorkId: route.openWorkId || null,
    });
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */
  async function init() {
    setStageAttr('entrance');
    setupKeyboardAndFolioEvents();

    if (els.enterPortalBtn) {
      els.enterPortalBtn.addEventListener('click', () => enterExhibition({ targetStation: 'overview' }));
      els.enterPortalBtn.addEventListener('mouseenter', () => {
        if (state.continuumController) state.continuumController.setPortalHover(true);
      });
      els.enterPortalBtn.addEventListener('mouseleave', () => {
        if (state.continuumController) state.continuumController.setPortalHover(false);
      });
    }

    if (els.vortexPortalTrigger) {
      els.vortexPortalTrigger.addEventListener('click', () => enterExhibition({ targetStation: 'overview' }));
      els.vortexPortalTrigger.addEventListener('mouseenter', () => {
        if (state.continuumController) state.continuumController.setPortalHover(true);
      });
      els.vortexPortalTrigger.addEventListener('mouseleave', () => {
        if (state.continuumController) state.continuumController.setPortalHover(false);
      });
    }

    if (els.brandHomeBtn) {
      els.brandHomeBtn.addEventListener('click', (e) => {
        if (state.stage !== 'entrance') {
          e.preventDefault();
          returnToEntrance(false);
        }
      });
    }

    if (els.sanctuaryBackBtn) {
      els.sanctuaryBackBtn.addEventListener('click', () => {
        if (state.stage !== 'gallery') return;
        if (state.activeStation === 'overview') {
          returnToEntrance(false);
        } else if (state.galleryController) {
          state.galleryController.goToStation('overview');
        }
      });
    }

    let copyResetTimer = null;
    if (els.contactCopyEmailBtn) {
      els.contactCopyEmailBtn.addEventListener('click', async () => {
        const email = getAssembledEmail();
        let copied = false;
        if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
          try {
            await navigator.clipboard.writeText(email);
            copied = true;
          } catch (_) {
            copied = false;
          }
        }
        if (!copied) {
          const ta = document.createElement('textarea');
          ta.value = email;
          ta.setAttribute('readonly', '');
          ta.style.position = 'fixed';
          ta.style.opacity = '0';
          document.body.appendChild(ta);
          ta.select();
          try {
            copied = document.execCommand('copy');
          } catch (_) {
            copied = false;
          }
          ta.remove();
        }
        if (copyResetTimer) clearTimeout(copyResetTimer);
        els.contactCopyEmailBtn.textContent = 'Copied ✓';
        els.contactCopyEmailBtn.classList.add('is-copied');
        showPavilionToast('Email copied to clipboard');
        announce('Email address copied to clipboard');
        copyResetTimer = setTimeout(() => {
          els.contactCopyEmailBtn.textContent = 'Copy Email';
          els.contactCopyEmailBtn.classList.remove('is-copied');
          copyResetTimer = null;
        }, 2200);
      });
    }

    if (els.contactCloseEmailBtn) {
      els.contactCloseEmailBtn.addEventListener('click', () => {
        if (state.galleryController) state.galleryController.setEmailEnvelopeOpen(false);
      });
    }

    els.stationLabelEls.forEach((btn) => {
      const st = btn.dataset.station;
      btn.addEventListener('click', () => {
        if (state.galleryController && st) state.galleryController.goToStation(st);
      });
      btn.addEventListener('mouseenter', () => {
        if (state.galleryController && st) state.galleryController.highlightStation(st);
      });
      btn.addEventListener('mouseleave', () => {
        if (state.galleryController) state.galleryController.highlightStation(null);
      });
      btn.addEventListener('focus', () => {
        if (state.galleryController && st) state.galleryController.highlightStation(st);
      });
      btn.addEventListener('blur', () => {
        if (state.galleryController) state.galleryController.highlightStation(null);
      });
    });

    if (els.worksPrevBtn) {
      els.worksPrevBtn.addEventListener('click', () => {
        if (state.galleryController) state.galleryController.stepMobileWork(-1);
      });
    }
    if (els.worksNextBtn) {
      els.worksNextBtn.addEventListener('click', () => {
        if (state.galleryController) state.galleryController.stepMobileWork(1);
      });
    }

    if (typeof window.createContinuumCanvas === 'function' && els.continuumCanvas) {
      state.continuumController = window.createContinuumCanvas({
        canvas: els.continuumCanvas,
        webglBackCanvas: els.heroWebglCanvas,
        foregroundCanvas: els.heroForegroundCanvas,
        heroSection: els.entranceStage,
        prefersReducedMotion,
      });
    }

    if (typeof window.createExhibitionGallery === 'function' && els.exhibitionSpace) {
      state.galleryController = window.createExhibitionGallery({
        section: els.exhibitionSpace,
        canvas: els.pavilionCanvas,
        fallbackEl: els.pavilionFallback,
        stationLabelEls: els.stationLabelEls,
        placardsContainer: els.worksPlacards,
        contactLabelsContainer: els.contactEmblemLabels,
        contactEnvelopeActionsEl: els.contactEnvelopeActions,
        emailParts: state.emailParts,
        mobileCounterEl: els.worksMobileCounter,
        prefersReducedMotion,
        onStationChange: (station) => {
          syncStationPanels(station);
          if (state.stage === 'gallery' && (!els.folioOverlay || els.folioOverlay.hidden)) {
            updateHashSilently(hashForStation(station));
          }
          announce(`Moved to ${station === 'overview' ? 'Sanctuary Overview' : `${station} station`}`);
        },
        onOpenWork: (workId, triggerEl) => {
          openFolio(workId, triggerEl);
        },
        onContactAction: (contactKey) => {
          handleContactAction(contactKey);
        },
        onEmailEnvelopeChange: (isOpen) => {
          announce(isOpen ? 'Opened correspondence envelope' : 'Closed correspondence envelope');
        },
        onStarInteract: (action) => {
          if (action === 'spin') {
            announce('Spun 18k gold AD star sculpture');
          }
        },
      });
    }

    window.__getGalleryDebug = () => (state.galleryController ? state.galleryController.getDebugStats() : null);

    window.addEventListener('hashchange', () => applyHashRoute(false));

    try {
      const response = await fetch('./content.json', { cache: 'no-cache' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      state.data = data;

      renderProfileAndHero(data);
      renderAbout(data.about);
      renderContact(data.contact);

      if (state.galleryController) {
        state.galleryController.setWorksData(data.works || []);
      }

      if (window.location.hash) {
        applyHashRoute(true);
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
