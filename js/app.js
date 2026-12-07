'use strict';

(() => {
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const SCROLL_STATE_KEY = 'sanctuaryArticleScrollState';
  const RETURN_TRANSITION_KEY = 'sanctuaryReturnTransition';
  const RETURN_WORK_KEY = 'sanctuaryReturnWork';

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
    previewProgress: 0,
    previewFallbackRaf: null,
    isLaunchingArticle: false,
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
    worksYearMarker: document.getElementById('works-year-marker'),
    worksYearValue: document.getElementById('works-year-value'),
    worksShelfStep: document.getElementById('works-shelf-step'),
    worksDepthFill: document.getElementById('works-depth-fill'),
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

    // Tier 1 — Ethereal Magnified Work Preview & Tier 2 Curtain
    previewOverlay: document.getElementById('work-preview-overlay'),
    previewBackdrop: document.getElementById('work-preview-backdrop'),
    previewCard: document.getElementById('work-preview-card'),
    previewCloseBtn: document.getElementById('preview-close-btn'),
    previewMeta: document.getElementById('preview-meta'),
    previewStatusBadge: document.getElementById('preview-status-badge'),
    previewTitle: document.getElementById('preview-title'),
    previewByline: document.getElementById('preview-byline'),
    previewVenue: document.getElementById('preview-venue'),
    previewTags: document.getElementById('preview-tags'),
    previewSectionLabel: document.getElementById('preview-section-label'),
    previewAbstract: document.getElementById('preview-abstract'),
    previewHighlightsWrap: document.getElementById('preview-highlights-wrap'),
    previewHighlightsLabel: document.getElementById('preview-highlights-label'),
    previewHighlights: document.getElementById('preview-highlights'),
    previewFooter: document.getElementById('preview-footer'),
    previewReadBtn: document.getElementById('preview-read-btn'),
    previewExternalLink: document.getElementById('preview-external-link'),
    previewExternalLabel: document.getElementById('preview-external-label'),
    previewExternalLinks: document.getElementById('preview-external-links'),
    previewScrollArea: document.getElementById('preview-scroll-area'),
    editorialCurtain: document.getElementById('editorial-curtain'),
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

  function isWorkPreviewOpen() {
    return Boolean(
      els.previewOverlay &&
      !els.previewOverlay.hidden &&
      els.previewOverlay.classList.contains('is-open')
    );
  }

  function isEmailEnvelopeOpen() {
    return Boolean(
      state.stage === 'gallery' &&
      state.activeStation === 'contact' &&
      state.galleryController &&
      typeof state.galleryController.isEmailEnvelopeOpen === 'function' &&
      state.galleryController.isEmailEnvelopeOpen()
    );
  }

  function getCurrentNavDepth() {
    if (isWorkPreviewOpen() || isEmailEnvelopeOpen()) return 3;
    if (state.stage === 'gallery') {
      return state.activeStation === 'overview' ? 1 : 2;
    }
    return 0;
  }

  const navHistory = {
    baseDepth: 0,
    pendingProgrammaticPops: 0,
    deferredQueue: [],
    safetyTimer: null,
    suppressStationHistory: false,
    suppressEnvelopePush: false,
    suppressEnvelopePop: false,
    ignoreHashchangeUntil: 0,
    ignoreHashchangeHash: '',

    makeState(depth, view, extra = {}) {
      return {
        sanctuaryNav: true,
        depth,
        baseDepth: this.baseDepth,
        view,
        ...extra,
      };
    },

    markIgnoreHashchange(hash) {
      this.ignoreHashchangeHash = hash || '';
      this.ignoreHashchangeUntil = performance.now() + 140;
    },

    shouldIgnoreHashchange(hash) {
      if (performance.now() > this.ignoreHashchangeUntil) return false;
      return !this.ignoreHashchangeHash || this.ignoreHashchangeHash === (hash || '');
    },

    clearSafetyTimer() {
      if (this.safetyTimer !== null) {
        clearTimeout(this.safetyTimer);
        this.safetyTimer = null;
      }
    },

    flushDeferredQueue() {
      while (this.pendingProgrammaticPops === 0 && this.deferredQueue.length > 0) {
        const nextFn = this.deferredQueue.shift();
        if (typeof nextFn === 'function') nextFn();
      }
    },

    scheduleOrRun(fn) {
      if (this.pendingProgrammaticPops > 0) {
        this.deferredQueue.push(fn);
      } else {
        fn();
      }
    },

    push(depth, view, hash, extra = {}) {
      this.scheduleOrRun(() => {
        const cur = history.state;
        const nextState = this.makeState(depth, view, extra);
        if (cur && cur.sanctuaryNav && cur.depth === depth) {
          history.replaceState(nextState, '', hash);
        } else {
          history.pushState(nextState, '', hash);
        }
      });
    },

    replace(depth, view, hash, extra = {}) {
      this.scheduleOrRun(() => {
        if (depth < this.baseDepth) this.baseDepth = depth;
        history.replaceState(this.makeState(depth, view, extra), '', hash);
      });
    },

    popOrReplaceTo(targetDepth, view, hash, extra = {}) {
      this.scheduleOrRun(() => {
        const cur = history.state;
        if (
          cur &&
          cur.sanctuaryNav &&
          typeof cur.depth === 'number' &&
          cur.depth > targetDepth &&
          targetDepth >= this.baseDepth
        ) {
          const delta = cur.depth - targetDepth;
          this.pendingProgrammaticPops += 1;
          this.clearSafetyTimer();
          this.safetyTimer = setTimeout(() => {
            this.safetyTimer = null;
            if (this.pendingProgrammaticPops > 0) {
              this.pendingProgrammaticPops = 0;
              history.replaceState(this.makeState(targetDepth, view, extra), '', hash);
              this.flushDeferredQueue();
            }
          }, 250);
          history.go(-delta);
        } else {
          if (targetDepth < this.baseDepth) this.baseDepth = targetDepth;
          history.replaceState(this.makeState(targetDepth, view, extra), '', hash);
        }
      });
    },

    seedInitialHistory(initialRoute, { hadReturnTransition = false, resolvedWorkKey = '' } = {}) {
      if (!initialRoute || initialRoute.stage === 'entrance') {
        this.baseDepth = 0;
        history.replaceState(this.makeState(0, 'entrance'), '', window.location.href);
        return;
      }

      if (resolvedWorkKey) {
        const workHash = `#work/${encodeURIComponent(resolvedWorkKey)}`;
        const cur = history.state;
        if (cur && cur.sanctuaryNav && cur.view === 'work-preview') {
          this.baseDepth = typeof cur.baseDepth === 'number' ? cur.baseDepth : 0;
          history.replaceState(
            this.makeState(3, 'work-preview', { workId: resolvedWorkKey }),
            '',
            workHash
          );
          return;
        }
        if (hadReturnTransition) {
          this.baseDepth = 0;
          history.replaceState(this.makeState(0, 'entrance'), '', '#home');
          history.pushState(this.makeState(1, 'overview'), '', '#pavilion');
          history.pushState(this.makeState(2, 'station', { station: 'works' }), '', '#works');
          history.pushState(
            this.makeState(3, 'work-preview', { workId: resolvedWorkKey }),
            '',
            workHash
          );
          return;
        }
        this.baseDepth = 2;
        history.replaceState(this.makeState(2, 'station', { station: 'works' }), '', '#works');
        history.pushState(
          this.makeState(3, 'work-preview', { workId: resolvedWorkKey }),
          '',
          workHash
        );
        return;
      }

      const station = initialRoute.station || 'overview';
      const depth = station === 'overview' ? 1 : 2;
      const view = station === 'overview' ? 'overview' : 'station';
      const extra = station === 'overview' ? {} : { station };
      const cur = history.state;
      if (cur && cur.sanctuaryNav && cur.depth === depth) {
        this.baseDepth = typeof cur.baseDepth === 'number' ? cur.baseDepth : depth;
      } else {
        this.baseDepth = depth;
      }
      history.replaceState(this.makeState(depth, view, extra), '', hashForStation(station));
    },

    resetTransient() {
      this.clearSafetyTimer();
      this.pendingProgrammaticPops = 0;
      this.deferredQueue.length = 0;
      this.suppressStationHistory = false;
      this.suppressEnvelopePush = false;
      this.suppressEnvelopePop = false;
      this.ignoreHashchangeUntil = 0;
      this.ignoreHashchangeHash = '';
    },
  };

  function getAssembledEmail() {
    const parts = state.emailParts || ['aadityak', 'deshmukh', 'googlemail', 'com'];
    return `${parts[0]}.${parts[1]}${String.fromCharCode(64)}${parts[2]}.${parts[3]}`;
  }

  function formatYearOnly(rawDate, fallbackYear = '') {
    const raw = String(rawDate || fallbackYear || '').trim();
    if (!raw) return '';
    const matches = raw.match(/\b(?:19|20)\d{2}\b/g);
    if (!matches || matches.length === 0) {
      const fbMatches = String(fallbackYear || '').match(/\b(?:19|20)\d{2}\b/g);
      return fbMatches && fbMatches.length > 0 ? fbMatches[0] : raw;
    }
    const unique = [];
    matches.forEach((yr) => {
      if (!unique.includes(yr)) unique.push(yr);
    });
    return unique.length === 1 ? unique[0] : `${unique[0]} – ${unique[unique.length - 1]}`;
  }

  function extractChronoScore(work) {
    if (!work) return 0;
    const explicit = String(work.sortDate || '').trim();
    const isoMatch = explicit.match(/^((?:19|20)\d{2})(?:-(\d{1,2}))?(?:-(\d{1,2}))?$/);
    if (isoMatch) {
      const y = parseInt(isoMatch[1], 10);
      const m = isoMatch[2] ? parseInt(isoMatch[2], 10) : 0;
      const d = isoMatch[3] ? parseInt(isoMatch[3], 10) : 0;
      return y * 10000 + m * 100 + d;
    }
    const raw = `${work.year || ''} ${work.date || ''}`;
    const years = raw.match(/\b(?:19|20)\d{2}\b/g);
    if (years && years.length > 0) {
      const maxYear = Math.max(...years.map((yr) => parseInt(yr, 10)));
      return maxYear * 10000;
    }
    return 0;
  }

  function sortWorksChronologically(rawWorks) {
    if (!Array.isArray(rawWorks)) return [];
    return rawWorks
      .map((work, origIdx) => ({ work, origIdx, score: extractChronoScore(work) }))
      .sort((a, b) => (b.score !== a.score ? b.score - a.score : a.origIdx - b.origIdx))
      .map((item) => item.work);
  }

  function clearArticleScrollMemory() {
    try {
      sessionStorage.removeItem(SCROLL_STATE_KEY);
    } catch (_) {}
  }

  function readArticleScrollMemory() {
    try {
      const raw = sessionStorage.getItem(SCROLL_STATE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch (_) {
      return null;
    }
  }

  function workMatchesScrollMemory(saved, work) {
    if (!saved || saved.eligible !== true || !work) return false;
    const workSlug = work.slug || work.id;
    return Boolean(
      (workSlug && (saved.work === workSlug || saved.workId === workSlug)) ||
      (work.id && (saved.workId === work.id || saved.work === work.id))
    );
  }

  function isPreviewOnlyWork(work) {
    if (!work) return true;
    if (work.previewOnly === true || work.hasFullArticle === false) return true;
    const hasDataUrl = typeof work.articleDataUrl === 'string' && work.articleDataUrl.trim().length > 0;
    const hasBody = Array.isArray(work.body) && work.body.length > 0;
    return !hasDataUrl && !hasBody;
  }

  function collapseStage1CanvasesTo1x1() {
    [els.continuumCanvas, els.heroWebglCanvas, els.heroForegroundCanvas].forEach((c) => {
      if (c) {
        c.width = 1;
        c.height = 1;
      }
    });
  }

  function ensureContinuumController() {
    if (
      !state.continuumController &&
      typeof window.createContinuumCanvas === 'function' &&
      els.continuumCanvas
    ) {
      state.continuumController = window.createContinuumCanvas({
        canvas: els.continuumCanvas,
        webglBackCanvas: els.heroWebglCanvas,
        foregroundCanvas: els.heroForegroundCanvas,
        heroSection: els.entranceStage,
        prefersReducedMotion,
      });
    }
    return state.continuumController;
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
     Tier 1 — Ethereal Magnified Work Preview & Tier 2 Curtain Transition
     ------------------------------------------------------------------------ */
  const PREVIEW_DURATION_MS = 560;

  function evalPreviewBezier(t) {
    if (t <= 0) return 0;
    if (t >= 1) return 1;
    const cx = 3 * 0.22;
    const bx = 3 * (0.36 - 0.22) - cx;
    const ax = 1 - cx - bx;
    let u = t;
    for (let i = 0; i < 6; i += 1) {
      const x = ((ax * u + bx) * u + cx) * u - t;
      if (Math.abs(x) < 1e-6) break;
      const dx = (3 * ax * u + 2 * bx) * u + cx;
      if (Math.abs(dx) < 1e-5) break;
      u = Math.max(0, Math.min(1, u - x / dx));
    }
    const omt = 1 - u;
    return 1 - omt * omt * omt;
  }

  function cancelPreviewFallbackRaf() {
    if (state.previewFallbackRaf !== null) {
      cancelAnimationFrame(state.previewFallbackRaf);
      state.previewFallbackRaf = null;
    }
  }

  function applyPreviewDomProgress(val) {
    const clamped = Math.max(0, Math.min(1, val));
    state.previewProgress = clamped;
    const valStr = clamped.toFixed(4);
    if (els.previewOverlay) {
      els.previewOverlay.style.setProperty('--preview-p', valStr);
    }
    document.documentElement.style.setProperty('--preview-p', valStr);
  }

  function finalizeWorkPreviewCloseDom() {
    if (els.previewOverlay) {
      els.previewOverlay.classList.remove('is-open');
      els.previewOverlay.hidden = true;
    }
    document.body.classList.remove('is-preview-open');
    if (els.exhibitionSpace) {
      delete els.exhibitionSpace.dataset.workPreview;
    }
    if (!isWorkPreviewOpen()) {
      state.activeWorkId = null;
    }
    applyPreviewDomProgress(0);
  }

  function handleWorkPreviewFrame(eased, isOpen, settled) {
    applyPreviewDomProgress(eased);
    if (!isOpen && settled) {
      finalizeWorkPreviewCloseDom();
    }
  }

  function runPreviewFallbackTimeline(targetVal) {
    cancelPreviewFallbackRaf();
    const fromVal = state.previewProgress;
    const startMs = performance.now();
    const step = (now) => {
      const raw = Math.max(0, Math.min(1, (now - startMs) / PREVIEW_DURATION_MS));
      const curve = evalPreviewBezier(raw);
      const val = raw >= 1 ? targetVal : fromVal + (targetVal - fromVal) * curve;
      handleWorkPreviewFrame(val, targetVal > 0.5, raw >= 1);
      if (raw < 1) {
        state.previewFallbackRaf = requestAnimationFrame(step);
      } else {
        state.previewFallbackRaf = null;
      }
    };
    state.previewFallbackRaf = requestAnimationFrame(step);
  }

  function populateWorkPreview(work) {
    state.activeWorkId = work.id;
    const previewOnly = isPreviewOnlyWork(work);
    const catText = work.sublabel
      ? `${work.category || 'Technical Work'} · ${work.sublabel}`
      : (work.category || 'Technical Work');
    const readStr = !previewOnly && work.readingTime ? ` · ${work.readingTime}` : '';
    if (els.previewMeta) els.previewMeta.textContent = `${catText}${readStr}`;

    if (els.previewStatusBadge) {
      const statusText = (work.status || '').trim();
      if (statusText) {
        els.previewStatusBadge.textContent = statusText;
        els.previewStatusBadge.hidden = false;
      } else {
        els.previewStatusBadge.hidden = true;
      }
    }

    if (els.previewTitle) els.previewTitle.textContent = work.title || '';

    const authorsArr = Array.isArray(work.authors) && work.authors.length > 0
      ? work.authors
      : [(state.data && state.data.profile && state.data.profile.name) || 'Aaditya Deshmukh'];
    const dateText = formatYearOnly(work.date, work.year);
    const locationText = (work.location || '').trim();
    const bylineParts = [authorsArr.join(', '), dateText, locationText].filter(Boolean);
    if (els.previewByline) {
      els.previewByline.textContent = bylineParts.join(' · ');
    }

    const roleText = (work.role || '').trim();
    const venueText = (work.venue || '').trim();
    const venueDisplay = roleText && venueText
      ? `${roleText} · ${venueText}`
      : (roleText || venueText);
    if (els.previewVenue) {
      els.previewVenue.textContent = venueDisplay;
      els.previewVenue.hidden = !venueDisplay;
    }

    if (els.previewSectionLabel) {
      els.previewSectionLabel.textContent = work.abstractLabel || 'ABSTRACT';
    }

    const abstractText = (work.abstract || '').trim() || (work.summary || '').trim();
    if (els.previewAbstract) {
      els.previewAbstract.textContent = abstractText;
    }

    const highlights = Array.isArray(work.highlights)
      ? work.highlights.map((h) => String(h || '').trim()).filter(Boolean)
      : [];
    if (els.previewHighlightsWrap && els.previewHighlights) {
      if (highlights.length > 0) {
        if (els.previewHighlightsLabel) {
          els.previewHighlightsLabel.textContent = work.highlightsLabel || 'KEY CONTRIBUTIONS';
        }
        const items = highlights.map((text) => createEl('li', 'preview-highlight-item', text));
        els.previewHighlights.replaceChildren(...items);
        els.previewHighlightsWrap.hidden = false;
      } else {
        els.previewHighlights.replaceChildren();
        els.previewHighlightsWrap.hidden = true;
      }
    }

    if (els.previewTags) {
      const tagEls = (work.tags || []).map((t) => createEl('span', 'mono-tag', t));
      els.previewTags.replaceChildren(...tagEls);
    }

    const externalUrl = typeof work.externalUrl === 'string' ? work.externalUrl.trim() : '';
    const showExternalCta = previewOnly && externalUrl.length > 0;
    const validExternalLinks = Array.isArray(work.externalLinks)
      ? work.externalLinks.filter(
        (l) => l && typeof l.url === 'string' && l.url.trim() && typeof l.label === 'string' && l.label.trim()
      )
      : [];
    const showSecondaryLinks = validExternalLinks.length > 0;
    const showReadFull = !previewOnly;
    const showFooter = showReadFull || showExternalCta || showSecondaryLinks;

    if (els.previewCard) {
      els.previewCard.classList.toggle('work-preview-card--featured', Boolean(work.featured));
      els.previewCard.classList.toggle('work-preview-card--preview-only', previewOnly);
      els.previewCard.classList.toggle('work-preview-card--no-footer', !showFooter);
    }
    if (els.previewReadBtn) {
      els.previewReadBtn.hidden = !showReadFull;
      els.previewReadBtn.disabled = !showReadFull;
    }
    if (els.previewExternalLink) {
      if (showExternalCta) {
        const rawCtaLabel = (work.ctaLabel || 'Learn More ↗').trim();
        const cleanCtaText = rawCtaLabel.replace(/\s*↗\s*$/, '').trim() || 'Learn More';
        els.previewExternalLink.href = externalUrl;
        els.previewExternalLink.target = '_blank';
        els.previewExternalLink.rel = 'noopener noreferrer';
        if (els.previewExternalLabel) {
          els.previewExternalLabel.textContent = cleanCtaText;
        }
        els.previewExternalLink.hidden = false;
      } else {
        els.previewExternalLink.removeAttribute('href');
        els.previewExternalLink.hidden = true;
      }
    }
    if (els.previewExternalLinks) {
      if (showSecondaryLinks) {
        const secondaryAnchors = validExternalLinks.map((link) => {
          const fullLabel = link.label.replace(/\s*↗\s*$/, '').trim();
          const shortLabel = (link.shortLabel || fullLabel).replace(/\s*↗\s*$/, '').trim();
          const a = createEl('a', 'preview-secondary-cta');
          a.href = link.url.trim();
          a.target = '_blank';
          a.rel = 'noopener noreferrer';
          if (shortLabel !== fullLabel) {
            a.setAttribute('aria-label', `${fullLabel} (opens in a new tab)`);
          }
          a.append(document.createTextNode(shortLabel));
          const arrow = createEl('span', 'cta-arrow', '↗');
          arrow.setAttribute('aria-hidden', 'true');
          a.append(arrow);
          return a;
        });
        els.previewExternalLinks.replaceChildren(...secondaryAnchors);
        els.previewExternalLinks.hidden = false;
      } else {
        els.previewExternalLinks.replaceChildren();
        els.previewExternalLinks.hidden = true;
      }
    }
    if (els.previewFooter) {
      els.previewFooter.hidden = !showFooter;
    }

    if (els.previewScrollArea) {
      els.previewScrollArea.scrollTop = 0;
    }
  }

  function openWorkPreview(
    workId,
    triggerEl,
    { instant = false, preserveScrollMemory = false, skipHistorySync = false } = {}
  ) {
    const works = (state.data && Array.isArray(state.data.works)) ? state.data.works : [];
    if (works.length === 0 || !els.previewOverlay) return;
    const idx = Math.max(0, works.findIndex((w) => w.id === workId || w.slug === workId));
    const work = works[idx];

    const savedScroll = readArticleScrollMemory();
    if (!preserveScrollMemory || !workMatchesScrollMemory(savedScroll, work)) {
      clearArticleScrollMemory();
    }

    cancelPreviewFallbackRaf();

    state.folioLastFocus = triggerEl || document.activeElement;
    populateWorkPreview(work);
    if (!skipHistorySync) {
      const workKey = work.slug || work.id;
      navHistory.push(3, 'work-preview', `#work/${encodeURIComponent(workKey)}`, { workId: workKey });
    }

    els.previewOverlay.hidden = false;
    els.previewOverlay.classList.add('is-open');
    document.body.classList.add('is-preview-open');
    if (els.exhibitionSpace) {
      els.exhibitionSpace.dataset.workPreview = 'open';
    }

    const immediate = Boolean(instant) || prefersReducedMotion.matches;
    applyPreviewDomProgress(immediate ? 1 : state.previewProgress);

    const stats = state.galleryController && typeof state.galleryController.getDebugStats === 'function'
      ? state.galleryController.getDebugStats()
      : null;

    if (state.galleryController && (!stats || !stats.webglFailed) && typeof state.galleryController.openWorkPreview === 'function') {
      state.galleryController.openWorkPreview(work.id, immediate);
    } else if (!immediate) {
      runPreviewFallbackTimeline(1);
    }

    if (els.previewReadBtn && !els.previewReadBtn.hidden && !els.previewReadBtn.disabled) {
      els.previewReadBtn.focus({ preventScroll: true });
    } else if (els.previewExternalLink && !els.previewExternalLink.hidden) {
      els.previewExternalLink.focus({ preventScroll: true });
    } else if (els.previewCloseBtn) {
      els.previewCloseBtn.focus({ preventScroll: true });
    }
    announce(`Previewing ${work.title}`);
  }

  function closeWorkPreview(
    instant = false,
    { skipHashUpdate = false, fromPopstate = false, skipHistorySync = false } = {}
  ) {
    clearArticleScrollMemory();
    if (
      !els.previewOverlay ||
      els.previewOverlay.hidden ||
      (!els.previewOverlay.classList.contains('is-open') && !state.activeWorkId)
    ) {
      return;
    }
    cancelPreviewFallbackRaf();
    els.previewOverlay.classList.remove('is-open');
    const closedWorkId = state.activeWorkId;
    state.activeWorkId = null;

    if (fromPopstate) {
      if (state.stage === 'gallery' && state.activeStation === 'works' && window.location.hash !== '#works') {
        navHistory.replace(2, 'station', '#works', { station: 'works' });
      }
    } else if (!skipHashUpdate && !skipHistorySync && state.stage === 'gallery' && state.activeStation === 'works') {
      navHistory.popOrReplaceTo(2, 'station', '#works', { station: 'works' });
    }

    const immediate = Boolean(instant) || prefersReducedMotion.matches;
    const stats = state.galleryController && typeof state.galleryController.getDebugStats === 'function'
      ? state.galleryController.getDebugStats()
      : null;

    if (state.galleryController && (!stats || !stats.webglFailed) && typeof state.galleryController.closeWorkPreview === 'function') {
      state.galleryController.closeWorkPreview(immediate);
      if (immediate) {
        finalizeWorkPreviewCloseDom();
      }
    } else if (immediate) {
      finalizeWorkPreviewCloseDom();
    } else {
      runPreviewFallbackTimeline(0);
    }

    if (state.folioLastFocus && state.folioLastFocus.isConnected && typeof state.folioLastFocus.focus === 'function') {
      state.folioLastFocus.focus({ preventScroll: true });
    } else if (els.worksPlacards && closedWorkId) {
      const placardBtn = els.worksPlacards.querySelector(`[data-work-id="${closedWorkId}"]`);
      if (placardBtn && typeof placardBtn.focus === 'function') {
        placardBtn.focus({ preventScroll: true });
      } else if (els.exhibitionSpace) {
        els.exhibitionSpace.focus({ preventScroll: true });
      }
    }
    state.folioLastFocus = null;
    announce('Returned to Works terrace');
  }

  function launchEditorialReader() {
    if (state.isLaunchingArticle) return;
    const works = (state.data && Array.isArray(state.data.works)) ? state.data.works : [];
    const work = works.find((w) => w.id === state.activeWorkId) || works[0];
    if (!work || isPreviewOnlyWork(work)) return;
    state.isLaunchingArticle = true;

    const workParam = encodeURIComponent(work.slug || work.id);
    const targetUrl = `./article.html?work=${workParam}`;
    const profile = (state.data && state.data.profile) ? state.data.profile : {};

    try {
      sessionStorage.setItem('sanctuaryEditorialTransition', '1');
      sessionStorage.setItem('sanctuaryEditorialPreload', JSON.stringify({
        id: work.id,
        slug: work.slug || work.id,
        title: work.title || '',
        category: work.category || '',
        sublabel: work.sublabel || '',
        status: work.status || '',
        award: work.award || '',
        credits: work.credits || '',
        format: work.format || '',
        abstractLabel: work.abstractLabel || '',
        date: formatYearOnly(work.date, work.year),
        year: formatYearOnly(work.year, work.date),
        venue: work.venue || '',
        readingTime: work.readingTime || '',
        authors: Array.isArray(work.authors) ? work.authors : [],
        supervisors: work.supervisors || '',
        abstract: work.abstract || '',
        summary: work.summary || '',
        tags: Array.isArray(work.tags) ? work.tags : [],
        externalLinks: Array.isArray(work.externalLinks) ? work.externalLinks : [],
        externalLinksLabel: work.externalLinksLabel || '',
        profile: {
          name: profile.name || 'Aaditya Deshmukh',
          location: profile.location || 'London, UK',
          emailParts: Array.isArray(profile.emailParts) ? profile.emailParts : state.emailParts,
          links: Array.isArray(profile.links) ? profile.links : [],
        },
      }));
    } catch (_) {
      // Ignore storage restrictions
    }

    if (prefersReducedMotion.matches || !els.editorialCurtain) {
      window.location.href = targetUrl;
      return;
    }

    const rect = els.previewCard
      ? els.previewCard.getBoundingClientRect()
      : { top: 0, right: window.innerWidth, bottom: window.innerHeight, left: 0 };
    const top = Math.max(0, rect.top);
    const right = Math.max(0, window.innerWidth - rect.right);
    const bottom = Math.max(0, window.innerHeight - rect.bottom);
    const left = Math.max(0, rect.left);

    els.editorialCurtain.classList.remove('is-expanding', 'is-active');
    els.editorialCurtain.style.clipPath = `inset(${top.toFixed(1)}px ${right.toFixed(1)}px ${bottom.toFixed(1)}px ${left.toFixed(1)}px round 20px 20px 0px 0px)`;
    els.editorialCurtain.style.opacity = '0.92';
    void els.editorialCurtain.offsetWidth;

    if (els.previewCard) {
      els.previewCard.classList.add('is-expanding');
    }
    els.editorialCurtain.classList.add('is-expanding', 'is-active');
    els.editorialCurtain.style.opacity = '';

    setTimeout(() => {
      window.location.href = targetUrl;
    }, 410);
  }

  function resetEditorialCurtain() {
    state.isLaunchingArticle = false;
    if (els.previewCard) {
      els.previewCard.classList.remove('is-expanding');
    }
    if (els.editorialCurtain) {
      els.editorialCurtain.classList.remove('is-expanding', 'is-active', 'is-dissolving');
      els.editorialCurtain.style.clipPath = '';
      els.editorialCurtain.style.opacity = '';
    }
  }

  function revealFromReturnVeil() {
    const hadVeil = document.documentElement.classList.contains('has-return-veil');
    if (!hadVeil || !els.editorialCurtain || prefersReducedMotion.matches) {
      document.documentElement.classList.remove('has-return-veil', 'has-sanctuary-return', 'has-direct-sanctuary');
      resetEditorialCurtain();
      return;
    }

    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        if (els.editorialCurtain) {
          els.editorialCurtain.classList.remove('is-expanding', 'is-active');
          els.editorialCurtain.style.clipPath = '';
          els.editorialCurtain.style.opacity = '';
          els.editorialCurtain.classList.add('is-dissolving');
        }
        document.documentElement.classList.remove('has-return-veil', 'has-sanctuary-return', 'has-direct-sanctuary');
        setTimeout(() => {
          if (els.editorialCurtain) {
            els.editorialCurtain.classList.remove('is-dissolving');
          }
        }, 480);
      });
    });
  }

  function handlePageShow(e) {
    if (!e || !e.persisted) return;
    navHistory.resetTransient();
    if (history.state && history.state.sanctuaryNav && typeof history.state.baseDepth === 'number') {
      navHistory.baseDepth = history.state.baseDepth;
    }
    try {
      sessionStorage.removeItem(RETURN_TRANSITION_KEY);
      sessionStorage.removeItem(RETURN_WORK_KEY);
    } catch (_) {}
    document.documentElement.classList.remove('has-return-veil', 'has-sanctuary-return', 'has-direct-sanctuary');
    state.isLaunchingArticle = false;
    if (els.previewCard) {
      els.previewCard.classList.remove('is-expanding');
    }
    if (els.editorialCurtain && els.editorialCurtain.classList.contains('is-active') && !prefersReducedMotion.matches) {
      els.editorialCurtain.classList.remove('is-expanding', 'is-active');
      els.editorialCurtain.style.clipPath = '';
      els.editorialCurtain.style.opacity = '';
      els.editorialCurtain.classList.add('is-dissolving');
      setTimeout(() => {
        if (els.editorialCurtain) {
          els.editorialCurtain.classList.remove('is-dissolving');
        }
      }, 480);
    } else {
      resetEditorialCurtain();
    }
  }

  function handleSingleEscape({ fromPopstate = false } = {}) {
    if (isWorkPreviewOpen()) {
      closeWorkPreview(false, { fromPopstate });
      return true;
    }

    if (state.stage === 'gallery') {
      if (isEmailEnvelopeOpen()) {
        if (fromPopstate) {
          navHistory.suppressEnvelopePop = true;
        }
        state.galleryController.setEmailEnvelopeOpen(false);
        return true;
      }
      if (state.activeStation !== 'overview') {
        if (fromPopstate) {
          navHistory.suppressStationHistory = true;
        }
        if (state.galleryController) {
          state.galleryController.goToStation('overview');
        }
        return true;
      }
      returnToEntrance(false, { fromPopstate });
      return true;
    }

    return false;
  }

  function setupKeyboardAndPreviewEvents() {
    if (els.previewCloseBtn) els.previewCloseBtn.addEventListener('click', () => closeWorkPreview(false));
    if (els.previewBackdrop) els.previewBackdrop.addEventListener('click', () => closeWorkPreview(false));
    if (els.previewReadBtn) els.previewReadBtn.addEventListener('click', launchEditorialReader);

    document.addEventListener('keydown', (e) => {
      if (isWorkPreviewOpen()) {
        if (e.key === 'Escape') {
          e.preventDefault();
          handleSingleEscape({ fromPopstate: false });
          return;
        }
        if (e.key === 'Tab' && els.previewCard) {
          const focusables = Array.from(
            els.previewCard.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')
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
        if (handleSingleEscape({ fromPopstate: false })) {
          e.preventDefault();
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

  async function finishEnterGallery(targetStation, openWorkId, options = {}) {
    const {
      instantPreview = false,
      preserveScrollMemory = false,
      waitForBackdrop = false,
      skipHistorySync = false,
      initialSeed = null,
    } = options;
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
      if (openWorkId && typeof state.galleryController.focusWorkById === 'function') {
        state.galleryController.focusWorkById(openWorkId);
      }
      navHistory.suppressStationHistory = true;
      try {
        await state.galleryController.activate(station);
      } finally {
        navHistory.suppressStationHistory = false;
      }
      if (waitForBackdrop && typeof state.galleryController.whenBackdropReady === 'function') {
        await state.galleryController.whenBackdropReady(1500);
      }
    }

    if (openWorkId) {
      const works = (state.data && Array.isArray(state.data.works)) ? state.data.works : [];
      const matched = works.find((w) => w.id === openWorkId || w.slug === openWorkId);
      const resolvedWorkKey = matched ? (matched.slug || matched.id) : openWorkId;
      openWorkPreview(openWorkId, null, {
        instant: instantPreview,
        preserveScrollMemory,
        skipHistorySync: Boolean(skipHistorySync || initialSeed),
      });
      if (initialSeed) {
        navHistory.seedInitialHistory(initialSeed.route, {
          hadReturnTransition: initialSeed.hadReturnTransition,
          resolvedWorkKey,
        });
      }
    } else {
      clearArticleScrollMemory();
      if (initialSeed) {
        navHistory.seedInitialHistory(initialSeed.route, {
          hadReturnTransition: initialSeed.hadReturnTransition,
        });
      } else if (!skipHistorySync) {
        if (station === 'overview') {
          navHistory.push(1, 'overview', '#pavilion');
        } else {
          navHistory.push(2, 'station', hashForStation(station), { station });
        }
      }
      if (els.exhibitionSpace) {
        els.exhibitionSpace.focus({ preventScroll: true });
      }
    }
    announce('Entered Interactive Architectural Sanctuary');
  }

  function enterExhibition({
    instant = false,
    targetStation = 'overview',
    openWorkId = null,
    instantPreview = false,
    preserveScrollMemory = false,
    waitForBackdrop = false,
    skipHistorySync = false,
  } = {}) {
    if (state.stage === 'entering' || state.stage === 'gallery') {
      if (state.stage === 'gallery' && targetStation && state.galleryController) {
        if (!openWorkId) {
          closeWorkPreview(instant, { skipHashUpdate: true, skipHistorySync: true });
          clearArticleScrollMemory();
        }
        if (skipHistorySync) {
          navHistory.suppressStationHistory = true;
        }
        try {
          state.galleryController.goToStation(targetStation, instant);
        } finally {
          if (skipHistorySync) {
            navHistory.suppressStationHistory = false;
          }
        }
        if (openWorkId) {
          openWorkPreview(openWorkId, null, {
            instant: instantPreview,
            preserveScrollMemory,
            skipHistorySync,
          });
        }
      }
      return Promise.resolve();
    }

    cancelTransition();

    if (els.exhibitionSpace) {
      els.exhibitionSpace.hidden = false;
      els.exhibitionSpace.removeAttribute('aria-hidden');
      els.exhibitionSpace.style.opacity = '0';
    }
    if (state.galleryController) {
      navHistory.suppressStationHistory = true;
      try {
        state.galleryController.prepare(targetStation);
      } finally {
        navHistory.suppressStationHistory = false;
      }
    }

    if (instant || prefersReducedMotion.matches) {
      return finishEnterGallery(targetStation, openWorkId, {
        instantPreview,
        preserveScrollMemory,
        waitForBackdrop,
        skipHistorySync,
      });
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
        finishEnterGallery(targetStation, openWorkId, {
          instantPreview,
          preserveScrollMemory,
          waitForBackdrop,
          skipHistorySync,
        });
      }
    };

    state.transitionRaf = requestAnimationFrame(step);
    return Promise.resolve();
  }

  function finishReturnEntrance({ fromPopstate = false } = {}) {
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

    if (fromPopstate && resolveRouteFromHash(window.location.hash).stage !== 'entrance') {
      navHistory.replace(0, 'entrance', '#home');
    }
    if (els.enterPortalBtn) {
      els.enterPortalBtn.focus({ preventScroll: true });
    }
    announce('Returned to home');
  }

  function returnToEntrance(instant = false, { fromPopstate = false, skipHistorySync = false } = {}) {
    if (state.stage === 'entrance' || state.stage === 'leaving') return;
    clearArticleScrollMemory();
    closeWorkPreview(true, { skipHashUpdate: true, skipHistorySync: true });
    cancelTransition();

    if (!fromPopstate && !skipHistorySync) {
      navHistory.popOrReplaceTo(0, 'entrance', '#home');
    }

    if (els.entranceStage) {
      els.entranceStage.hidden = false;
      els.entranceStage.removeAttribute('aria-hidden');
    }
    if (!state.continuumController) {
      ensureContinuumController();
      if (!instant && !prefersReducedMotion.matches && state.continuumController) {
        state.continuumController.setPortalProgress(1);
      }
    } else {
      state.continuumController.resumeStage();
    }

    if (instant || prefersReducedMotion.matches) {
      finishReturnEntrance({ fromPopstate });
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
        finishReturnEntrance({ fromPopstate });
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

  function applyHashRoute(instant = false, { fromHashChange = false } = {}) {
    const route = resolveRouteFromHash(window.location.hash);
    if (route.stage === 'entrance') {
      clearArticleScrollMemory();
      if (state.stage !== 'entrance') {
        returnToEntrance(instant, { skipHistorySync: fromHashChange });
      }
      if (fromHashChange) {
        navHistory.replace(0, 'entrance', window.location.hash || '#home');
      }
      return;
    }

    enterExhibition({
      instant,
      targetStation: route.station || 'overview',
      openWorkId: route.openWorkId || null,
      instantPreview: Boolean(instant && route.openWorkId),
      preserveScrollMemory: false,
      skipHistorySync: fromHashChange,
    });

    if (fromHashChange) {
      if (route.openWorkId) {
        navHistory.replace(3, 'work-preview', window.location.hash, { workId: route.openWorkId });
      } else if (route.station === 'overview' || !route.station) {
        navHistory.replace(1, 'overview', window.location.hash || '#pavilion');
      } else {
        navHistory.replace(2, 'station', window.location.hash, { station: route.station });
      }
    }
  }

  function handlePopState(event) {
    if (navHistory.pendingProgrammaticPops > 0) {
      navHistory.pendingProgrammaticPops = Math.max(0, navHistory.pendingProgrammaticPops - 1);
      navHistory.markIgnoreHashchange(window.location.hash);
      if (navHistory.pendingProgrammaticPops === 0) {
        navHistory.clearSafetyTimer();
        navHistory.flushDeferredQueue();
      }
      return;
    }

    const curDepth = getCurrentNavDepth();
    const st = event && event.state;
    const isOurs = Boolean(st && st.sanctuaryNav && typeof st.depth === 'number');

    if (isOurs) {
      navHistory.markIgnoreHashchange(window.location.hash);
      if (st.depth < curDepth) {
        if (curDepth - st.depth === 1) {
          handleSingleEscape({ fromPopstate: true });
        } else {
          if (isWorkPreviewOpen()) {
            closeWorkPreview(true, { fromPopstate: true, skipHistorySync: true });
          }
          if (isEmailEnvelopeOpen()) {
            navHistory.suppressEnvelopePop = true;
            state.galleryController.setEmailEnvelopeOpen(false);
          }
          if (st.depth === 0) {
            returnToEntrance(false, { fromPopstate: true });
          } else if (st.depth === 1) {
            navHistory.suppressStationHistory = true;
            try {
              if (state.galleryController) state.galleryController.goToStation('overview');
            } finally {
              navHistory.suppressStationHistory = false;
            }
          } else if (st.depth === 2) {
            navHistory.suppressStationHistory = true;
            try {
              if (state.galleryController) state.galleryController.goToStation(st.station || 'overview');
            } finally {
              navHistory.suppressStationHistory = false;
            }
          }
        }
        return;
      }

      if (st.depth > curDepth) {
        if (st.view === 'overview') {
          enterExhibition({ targetStation: 'overview', skipHistorySync: true });
        } else if (st.view === 'station') {
          enterExhibition({ targetStation: st.station || 'overview', skipHistorySync: true });
        } else if (st.view === 'work-preview') {
          if (state.stage === 'gallery' && state.activeStation === 'works') {
            openWorkPreview(st.workId, null, { skipHistorySync: true });
          } else {
            enterExhibition({
              targetStation: 'works',
              openWorkId: st.workId || null,
              skipHistorySync: true,
            });
          }
        } else if (st.view === 'contact-envelope') {
          if (state.stage === 'gallery' && state.activeStation === 'contact' && state.galleryController) {
            navHistory.suppressEnvelopePush = true;
            state.galleryController.setEmailEnvelopeOpen(true);
          } else {
            enterExhibition({ targetStation: 'contact', skipHistorySync: true });
            if (state.galleryController) {
              navHistory.suppressEnvelopePush = true;
              state.galleryController.setEmailEnvelopeOpen(true);
            }
          }
        }
        return;
      }

      // Same depth reconciliation
      if (st.view === 'station' && isWorkPreviewOpen()) {
        closeWorkPreview(false, { fromPopstate: true });
      } else if (st.view === 'work-preview' && st.workId && st.workId !== state.activeWorkId) {
        openWorkPreview(st.workId, null, { skipHistorySync: true });
      } else if (st.view === 'station' && st.station && st.station !== state.activeStation) {
        navHistory.suppressStationHistory = true;
        try {
          if (state.galleryController) state.galleryController.goToStation(st.station);
        } finally {
          navHistory.suppressStationHistory = false;
        }
      }
      return;
    }

    // Untagged or synthetic PopStateEvent
    const route = resolveRouteFromHash(window.location.hash);
    const activeWorkMatches = Boolean(
      route.openWorkId &&
      state.activeWorkId &&
      (route.openWorkId === state.activeWorkId ||
        (state.data && Array.isArray(state.data.works) && state.data.works.some(
          (w) => (w.id === state.activeWorkId || w.slug === state.activeWorkId) &&
            (w.id === route.openWorkId || w.slug === route.openWorkId)
        )))
    );
    const isExplicitDifferentHash = Boolean(
      (route.openWorkId && !activeWorkMatches) ||
      (route.stage === 'gallery' &&
        route.station &&
        route.station !== state.activeStation &&
        !(curDepth === 3 && route.station === state.activeStation))
    );
    if (isExplicitDifferentHash) {
      return;
    }

    if (curDepth > 0) {
      navHistory.markIgnoreHashchange(window.location.hash);
      handleSingleEscape({ fromPopstate: true });
    }
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */
  async function init() {
    let hadReturnTransition = false;
    let returnWorkSlug = '';
    try {
      hadReturnTransition = sessionStorage.getItem(RETURN_TRANSITION_KEY) === '1';
      returnWorkSlug = sessionStorage.getItem(RETURN_WORK_KEY) || '';
      sessionStorage.removeItem(RETURN_TRANSITION_KEY);
      sessionStorage.removeItem(RETURN_WORK_KEY);
    } catch (_) {}

    let initialRoute = resolveRouteFromHash(window.location.hash);
    if (hadReturnTransition && returnWorkSlug && !initialRoute.openWorkId) {
      initialRoute = { stage: 'gallery', station: 'works', openWorkId: returnWorkSlug };
    }

    if (initialRoute.stage === 'gallery') {
      setStageAttr('gallery');
      collapseStage1CanvasesTo1x1();
      if (els.entranceStage) {
        els.entranceStage.hidden = true;
        els.entranceStage.setAttribute('aria-hidden', 'true');
      }
    } else {
      setStageAttr('entrance');
      clearArticleScrollMemory();
    }
    setupKeyboardAndPreviewEvents();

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
        if (state.galleryController) state.galleryController.stepWorkGlide(-1);
      });
    }
    if (els.worksNextBtn) {
      els.worksNextBtn.addEventListener('click', () => {
        if (state.galleryController) state.galleryController.stepWorkGlide(1);
      });
    }

    if (initialRoute.stage !== 'gallery') {
      ensureContinuumController();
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
        yearMarkerEl: els.worksYearMarker,
        yearValueEl: els.worksYearValue,
        shelfStepEl: els.worksShelfStep,
        depthFillEl: els.worksDepthFill,
        prevBtnEl: els.worksPrevBtn,
        nextBtnEl: els.worksNextBtn,
        prefersReducedMotion,
        onStationChange: (station) => {
          syncStationPanels(station);
          if (station !== 'works') {
            clearArticleScrollMemory();
          }
          if (navHistory.suppressStationHistory) {
            navHistory.suppressStationHistory = false;
          } else if (state.stage === 'gallery' && !isWorkPreviewOpen()) {
            if (station === 'overview') {
              navHistory.popOrReplaceTo(1, 'overview', '#pavilion');
            } else {
              navHistory.push(2, 'station', hashForStation(station), { station });
            }
          }
          announce(`Moved to ${station === 'overview' ? 'Sanctuary Overview' : `${station} station`}`);
        },
        onOpenWork: (workId, triggerEl) => {
          openWorkPreview(workId, triggerEl);
        },
        onWorkPreviewUpdate: (eased, isOpen, settled) => {
          handleWorkPreviewFrame(eased, isOpen, settled);
        },
        onContactAction: (contactKey) => {
          handleContactAction(contactKey);
        },
        onEmailEnvelopeChange: (isOpen) => {
          if (isOpen) {
            if (navHistory.suppressEnvelopePush) {
              navHistory.suppressEnvelopePush = false;
            } else if (state.stage === 'gallery' && state.activeStation === 'contact') {
              navHistory.push(3, 'contact-envelope', '#contact');
            }
          } else if (navHistory.suppressEnvelopePop) {
            navHistory.suppressEnvelopePop = false;
          } else if (
            state.stage === 'gallery' &&
            state.galleryController &&
            state.galleryController.getCurrentStation() === 'contact'
          ) {
            navHistory.popOrReplaceTo(2, 'station', '#contact', { station: 'contact' });
          }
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

    window.addEventListener('popstate', handlePopState);
    window.addEventListener('hashchange', () => {
      if (navHistory.shouldIgnoreHashchange(window.location.hash)) return;
      const route = resolveRouteFromHash(window.location.hash);
      if (
        (route.stage === 'entrance' && state.stage === 'entrance') ||
        (route.stage === 'gallery' &&
          state.stage === 'gallery' &&
          route.station === state.activeStation &&
          ((!route.openWorkId && !isWorkPreviewOpen()) ||
            (route.openWorkId && isWorkPreviewOpen() && route.openWorkId === state.activeWorkId)))
      ) {
        return;
      }
      applyHashRoute(false, { fromHashChange: true });
    });
    window.addEventListener('pageshow', handlePageShow);

    try {
      const response = await fetch('./content.json', { cache: 'no-cache' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (data && Array.isArray(data.works)) {
        data.works = sortWorksChronologically(data.works);
      }
      state.data = data;

      renderProfileAndHero(data);
      renderAbout(data.about);
      renderContact(data.contact);

      if (state.galleryController) {
        state.galleryController.setWorksData(data.works || []);
      }

      if (initialRoute.stage === 'gallery') {
        await finishEnterGallery(
          initialRoute.station || 'overview',
          initialRoute.openWorkId || null,
          {
            instantPreview: Boolean(initialRoute.openWorkId),
            preserveScrollMemory: Boolean(initialRoute.openWorkId),
            waitForBackdrop: Boolean(hadReturnTransition || initialRoute.openWorkId),
            initialSeed: {
              route: initialRoute,
              hadReturnTransition,
            },
          }
        );
      } else {
        navHistory.seedInitialHistory(initialRoute);
      }
    } catch (err) {
      if (els.loadError) {
        els.loadError.hidden = false;
        els.loadError.textContent =
          'Unable to load content.json. Please serve this site over HTTP (for example, python3 -m http.server) or reload the page.';
      }
      if (els.profileStatus) els.profileStatus.textContent = 'Content unavailable';
      console.error('Failed to load content.json:', err);
    } finally {
      revealFromReturnVeil();
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
