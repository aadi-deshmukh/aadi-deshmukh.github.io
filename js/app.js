'use strict';

(() => {
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  const SCROLL_STATE_KEY = 'sanctuaryArticleScrollState';
  const RETURN_TRANSITION_KEY = 'sanctuaryReturnTransition';
  const RETURN_WORK_KEY = 'sanctuaryReturnWork';
  const RETURN_HONOUR_KEY = 'sanctuaryReturnHonour';

  const state = {
    data: null,
    stage: 'entrance', // 'entrance' | 'entering' | 'gallery' | 'leaving'
    activeStation: 'overview', // 'overview' | 'works' | 'about' | 'honours' | 'contact'
    worksMode: 'research', // 'research' | 'fun'
    activeWorkId: null,
    activePreviewKind: null, // 'work' | 'honour' | null
    folioLastFocus: null,
    emailParts: ['aadityak', 'deshmukh', 'googlemail', 'com'],
    continuumController: null,
    galleryController: null,
    transitionRaf: null,
    stageTransitionId: 0,
    previewProgress: 0,
    previewFallbackRaf: null,
    isLaunchingArticle: false,
    indexOpen: false,
    indexTab: 'research',
    indexOriginStation: 'overview',
    indexLastFocus: null,
    indexCloseTimer: null,
    previewReturnToIndex: null,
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
    worksModeToggle: document.getElementById('works-mode-toggle'),
    worksTabResearch: document.getElementById('works-tab-research'),
    worksTabFun: document.getElementById('works-tab-fun'),
    worksPlacards: document.getElementById('works-placards'),
    worksYearMarker: document.getElementById('works-year-marker'),
    worksYearValue: document.getElementById('works-year-value'),
    worksShelfStep: document.getElementById('works-shelf-step'),
    worksDepthFill: document.getElementById('works-depth-fill'),
    worksArchiveRail: document.getElementById('works-archive-rail'),
    worksRailTooltip: document.getElementById('works-rail-tooltip'),
    worksVolumeCue: document.getElementById('works-volume-cue'),
    worksPrevBtn: document.getElementById('works-prev-btn'),
    worksNextBtn: document.getElementById('works-next-btn'),
    worksMobileCounter: document.getElementById('works-mobile-counter'),
    sanctuaryIndexBtn: document.getElementById('sanctuary-index-btn'),
    pavilionResetViewBtn: document.getElementById('pavilion-reset-view-btn'),

    honoursUi: document.getElementById('honours-ui'),
    honoursPlacards: document.getElementById('honours-placards'),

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
    previewProvenance: document.getElementById('preview-provenance'),
    previewFooter: document.getElementById('preview-footer'),
    previewReadBtn: document.getElementById('preview-read-btn'),
    previewExternalLink: document.getElementById('preview-external-link'),
    previewExternalLabel: document.getElementById('preview-external-label'),
    previewExternalLinks: document.getElementById('preview-external-links'),
    previewScrollArea: document.getElementById('preview-scroll-area'),
    editorialCurtain: document.getElementById('editorial-curtain'),

    // Editorial Monograph Index Overlay
    indexOverlay: document.getElementById('editorial-index-overlay'),
    indexBackdrop: document.getElementById('editorial-index-backdrop'),
    indexSheet: document.getElementById('editorial-index-sheet'),
    indexKicker: document.getElementById('index-overlay-kicker'),
    indexTitle: document.getElementById('index-overlay-title'),
    indexMeta: document.getElementById('index-overlay-meta'),
    indexCloseBtn: document.getElementById('index-close-btn'),
    indexCloseLabel: document.getElementById('index-close-label'),
    indexTabs: document.getElementById('editorial-index-tabs'),
    indexTabButtons: Array.from(document.querySelectorAll('#editorial-index-tabs .editorial-index-tab')),
    indexBody: document.getElementById('editorial-index-body'),
    indexList: document.getElementById('editorial-index-list'),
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

  function hashForStation(station) {
    if (station === 'works') return '#works';
    if (station === 'about') return '#about';
    if (station === 'honours') return '#honours';
    if (station === 'contact') return '#contact';
    return '#pavilion';
  }

  function getCurrentShelf() {
    if (state.galleryController && typeof state.galleryController.getCurrentShelf === 'function') {
      return state.galleryController.getCurrentShelf();
    }
    return 0;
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
    if (state.stage === 'gallery' || state.stage === 'entering') {
      return state.activeStation === 'overview' ? 1 : 2;
    }
    return 0;
  }

  const navHistory = {
    suppressStationHistory: false,
    suppressEnvelopeHistory: false,
    backFallbackTimer: null,
    backRequestToken: 0,
    awaitingUiBackToken: 0,
    ignoreHashchangeUntil: 0,
    ignoreHashchangeHash: '',

    makeState(
      sanctuaryDepth,
      view,
      { station = null, slug = null, shelf = null, worksMode = null, seededFromHash = false } = {}
    ) {
      const resolvedMode = station === 'works'
        ? (worksMode === 'fun' ? 'fun' : (worksMode === 'research' ? 'research' : (state.worksMode || 'research')))
        : null;
      return {
        sanctuaryNav: true,
        sanctuaryDepth,
        view,
        station,
        slug,
        shelf,
        worksMode: resolvedMode,
        seededFromHash: Boolean(seededFromHash),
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

    clearBackFallbackTimer() {
      if (this.backFallbackTimer !== null) {
        clearTimeout(this.backFallbackTimer);
        this.backFallbackTimer = null;
      }
      this.awaitingUiBackToken = 0;
    },

    pushForward(depth, view, hash, extra = {}) {
      const nextState = this.makeState(depth, view, extra);
      const cur = history.state;
      if (cur && cur.sanctuaryNav && cur.sanctuaryDepth === depth) {
        history.replaceState(nextState, '', hash);
      } else {
        history.pushState(nextState, '', hash);
      }
    },

    replaceCurrent(depth, view, hash, extra = {}) {
      history.replaceState(this.makeState(depth, view, extra), '', hash);
    },

    seedInitialHistory(initialRoute, { resolvedWorkKey = '', resolvedHonourKey = '', shelf = null } = {}) {
      if (!initialRoute || initialRoute.stage === 'entrance') {
        history.replaceState(this.makeState(0, 'home'), '', window.location.href);
        return;
      }

      const workKey = resolvedWorkKey || initialRoute.openWorkId || '';
      const honourKey = resolvedHonourKey || initialRoute.openHonourId || '';
      const isWork = Boolean(workKey);
      const isHonour = Boolean(!isWork && honourKey);
      const isEnvelope = Boolean(!isWork && !isHonour && initialRoute.openEnvelope);
      const station = isWork
        ? 'works'
        : (isHonour ? 'honours' : (isEnvelope ? 'contact' : (initialRoute.station || 'overview')));
      const depth = (isWork || isHonour || isEnvelope) ? 3 : (station === 'overview' ? 1 : 2);
      const view = depth === 1
        ? 'pavilion'
        : (depth === 2 ? 'station' : (isWork ? 'work-preview' : (isHonour ? 'honour-preview' : 'contact-envelope')));
      const shelfVal = station === 'works' && typeof shelf === 'number' ? shelf : null;
      const targetHash = isWork
        ? `#work/${encodeURIComponent(workKey)}`
        : (isHonour ? `#honour/${encodeURIComponent(honourKey)}` : (isEnvelope ? '#contact/email' : hashForStation(station)));
      const targetState = this.makeState(depth, view, {
        station,
        slug: isWork ? workKey : (isHonour ? honourKey : null),
        shelf: shelfVal,
      });

      const cur = history.state;
      const hasValidParentChain = Boolean(
        cur &&
        cur.sanctuaryNav &&
        cur.sanctuaryDepth === depth &&
        window.history.length >= depth + 1
      );
      if (hasValidParentChain) {
        history.replaceState(targetState, '', targetHash);
        return;
      }

      history.replaceState(this.makeState(0, 'home'), '', '#home');
      history.pushState(this.makeState(1, 'pavilion', { station: 'overview' }), '', '#pavilion');
      if (depth >= 2) {
        const st2Station = isWork ? 'works' : (isHonour ? 'honours' : (isEnvelope ? 'contact' : (initialRoute.station || 'works')));
        const st2Shelf = st2Station === 'works' && typeof shelf === 'number' ? shelf : null;
        history.pushState(
          this.makeState(2, 'station', {
            station: st2Station,
            shelf: st2Shelf,
            seededFromHash: Boolean(isWork),
          }),
          '',
          hashForStation(st2Station)
        );
      }
      if (depth >= 3) {
        if (isWork) {
          history.pushState(
            this.makeState(3, 'work-preview', { station: 'works', slug: workKey, shelf: shelfVal }),
            '',
            `#work/${encodeURIComponent(workKey)}`
          );
        } else if (isHonour) {
          history.pushState(
            this.makeState(3, 'honour-preview', { station: 'honours', slug: honourKey, shelf: shelfVal }),
            '',
            `#honour/${encodeURIComponent(honourKey)}`
          );
        } else if (isEnvelope) {
          history.pushState(
            this.makeState(3, 'contact-envelope', { station: 'contact' }),
            '',
            '#contact/email'
          );
        }
      }
    },

    stepBackToDepth(targetDepth, fallbackFn) {
      if (this.awaitingUiBackToken !== 0) return true;
      const currentDepth = getCurrentNavDepth();
      if (currentDepth <= targetDepth) return false;

      const cur = history.state;
      const canUseHistoryBack = Boolean(
        cur &&
        cur.sanctuaryNav &&
        cur.sanctuaryDepth === currentDepth &&
        currentDepth > 0
      );

      if (canUseHistoryBack) {
        const delta = currentDepth - targetDepth;
        const token = ++this.backRequestToken;
        this.awaitingUiBackToken = token;
        this.backFallbackTimer = setTimeout(() => {
          if (this.awaitingUiBackToken === token) {
            this.awaitingUiBackToken = 0;
            this.backFallbackTimer = null;
            if (typeof fallbackFn === 'function') fallbackFn();
          }
        }, 80);
        if (delta === 1) {
          history.back();
        } else {
          history.go(-delta);
        }
        return true;
      }

      if (typeof fallbackFn === 'function') fallbackFn();
      return true;
    },

    resetTransient() {
      this.clearBackFallbackTimer();
      this.suppressStationHistory = false;
      this.suppressEnvelopeHistory = false;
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
    const linkedSlug = String(work.articleSlug || work.workSlug || '').trim();
    return Boolean(
      (workSlug && (saved.work === workSlug || saved.workId === workSlug)) ||
      (work.id && (saved.workId === work.id || saved.work === work.id)) ||
      (linkedSlug && (saved.work === linkedSlug || saved.workId === linkedSlug))
    );
  }

  function isPreviewOnlyWork(work) {
    if (!work) return true;
    if (work.previewOnly === true || work.hasFullArticle === false) return true;
    const hasDataUrl = typeof work.articleDataUrl === 'string' && work.articleDataUrl.trim().length > 0;
    const hasArticleSlug = typeof (work.articleSlug || work.workSlug) === 'string' && String(work.articleSlug || work.workSlug).trim().length > 0;
    const hasBody = Array.isArray(work.body) && work.body.length > 0;
    return !hasDataUrl && !hasArticleSlug && !hasBody;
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

  function syncWorksModeUi(mode) {
    const normalized = mode === 'fun' ? 'fun' : 'research';
    if (els.worksModeToggle) {
      els.worksModeToggle.dataset.activeMode = normalized;
    }
    if (els.worksTabResearch) {
      const active = normalized === 'research';
      els.worksTabResearch.classList.toggle('is-active', active);
      els.worksTabResearch.setAttribute('aria-selected', active ? 'true' : 'false');
    }
    if (els.worksTabFun) {
      const active = normalized === 'fun';
      els.worksTabFun.classList.toggle('is-active', active);
      els.worksTabFun.setAttribute('aria-selected', active ? 'true' : 'false');
    }
  }

  let railTickEls = [];

  function hideRailTooltip() {
    if (!els.worksRailTooltip) return;
    els.worksRailTooltip.classList.remove('is-visible');
    els.worksRailTooltip.setAttribute('aria-hidden', 'true');
  }

  function showRailTooltip(tickBtn, title, year) {
    if (!els.worksRailTooltip || !tickBtn || !els.worksYearMarker) return;
    els.worksRailTooltip.replaceChildren();
    const titleSpan = createEl('span', 'archive-rail-tooltip-title', title || '');
    const yearSpan = createEl('span', 'archive-rail-tooltip-year', year || '');
    els.worksRailTooltip.append(titleSpan, yearSpan);
    els.worksRailTooltip.setAttribute('aria-hidden', 'false');
    els.worksRailTooltip.classList.add('is-visible');

    const markerRect = els.worksYearMarker.getBoundingClientRect();
    const tickRect = tickBtn.getBoundingClientRect();
    const tipRect = els.worksRailTooltip.getBoundingClientRect();
    const halfTip = (tipRect.width || 180) * 0.5;
    const desiredCenter = (tickRect.left + tickRect.width * 0.5) - markerRect.left;
    const minCenter = 8 + halfTip - markerRect.left;
    const maxCenter = (window.innerWidth - 8 - halfTip) - markerRect.left;
    const clampedCenter = Math.max(minCenter, Math.min(maxCenter, desiredCenter));
    els.worksRailTooltip.style.left = `${clampedCenter.toFixed(1)}px`;
  }

  function getActiveWorksListForRail() {
    if (!state.data) return [];
    const list = state.worksMode === 'fun' ? state.data.funWorks : state.data.works;
    return Array.isArray(list) ? list : [];
  }

  function syncArchiveRailUI() {
    const list = getActiveWorksListForRail();
    const total = list.length;
    if (total === 0) {
      if (els.worksVolumeCue) els.worksVolumeCue.textContent = '0 works';
      railTickEls.forEach((btn) => {
        btn.classList.remove('is-active');
        btn.removeAttribute('aria-current');
      });
      return;
    }

    const perShelf = 3;
    const totalShelves = Math.max(1, Math.ceil(total / perShelf));
    let activeShelf = getCurrentShelf();
    if (els.worksShelfStep) {
      const m = String(els.worksShelfStep.textContent || '').trim().match(/^(\d+)\s*\//);
      if (m) {
        activeShelf = Math.max(0, Math.min(totalShelves - 1, parseInt(m[1], 10) - 1));
      }
    }

    const startIdx = activeShelf * perShelf;
    const endIdx = Math.min(startIdx + perShelf - 1, total - 1);
    if (els.worksVolumeCue) {
      const firstNum = startIdx + 1;
      const lastNum = endIdx + 1;
      const cueText = firstNum === lastNum ? `${firstNum} of ${total}` : `${firstNum}–${lastNum} of ${total}`;
      if (els.worksVolumeCue.textContent !== cueText) {
        els.worksVolumeCue.textContent = cueText;
      }
    }
    if (railTickEls.length > 0) {
      railTickEls.forEach((btn, idx) => {
        const isAct = idx >= startIdx && idx <= endIdx;
        btn.classList.toggle('is-active', isAct);
        if (isAct) {
          btn.setAttribute('aria-current', 'true');
        } else {
          btn.removeAttribute('aria-current');
        }
      });
    }
  }

  function rebuildArchiveRail() {
    if (!els.worksArchiveRail) return;
    hideRailTooltip();
    els.worksArchiveRail.replaceChildren();
    railTickEls = [];
    const list = getActiveWorksListForRail();
    const perShelf = 3;
    list.forEach((w, idx) => {
      const title = w.shortTitle || w.title || `Work ${idx + 1}`;
      const year = formatYearOnly(w.year, w.date);
      const shelfIdx = Math.floor(idx / perShelf);
      const btn = createEl('button', 'archive-rail-tick');
      btn.type = 'button';
      if (idx > 0 && idx % perShelf === 0) {
        btn.classList.add('is-shelf-start');
      }
      btn.dataset.workIndex = String(idx);
      btn.dataset.shelfIndex = String(shelfIdx);
      btn.setAttribute('aria-label', `${title}${year ? ` (${year})` : ''} — Jump to shelf ${shelfIdx + 1}`);
      btn.addEventListener('pointerenter', () => showRailTooltip(btn, title, year));
      btn.addEventListener('focus', () => showRailTooltip(btn, title, year));
      btn.addEventListener('pointerleave', hideRailTooltip);
      btn.addEventListener('blur', hideRailTooltip);
      btn.addEventListener('click', () => {
        hideRailTooltip();
        if (state.galleryController && typeof state.galleryController.goToShelf === 'function') {
          state.galleryController.goToShelf(shelfIdx, false);
        }
      });
      els.worksArchiveRail.appendChild(btn);
      railTickEls.push(btn);
    });
    syncArchiveRailUI();
  }

  function setWorksMode(mode, { animated = true, syncHistory = true } = {}) {
    const normalized = mode === 'fun' ? 'fun' : 'research';
    const changed = state.worksMode !== normalized;
    state.worksMode = normalized;
    syncWorksModeUi(normalized);
    hideRailTooltip();
    rebuildArchiveRail();

    if (state.galleryController && typeof state.galleryController.setWorksMode === 'function') {
      state.galleryController.setWorksMode(normalized, { instant: !animated });
    }

    if (
      syncHistory &&
      state.stage === 'gallery' &&
      state.activeStation === 'works' &&
      !isWorkPreviewOpen()
    ) {
      navHistory.replaceCurrent(2, 'station', '#works', {
        station: 'works',
        shelf: 0,
        worksMode: normalized,
      });
    }

    if (changed) {
      announce(normalized === 'fun' ? 'Showing Fun Projects' : 'Showing Professional Research');
    }
  }

  function findWorkAndMode(workIdOrSlug) {
    if (!workIdOrSlug || !state.data) return null;
    const researchList = Array.isArray(state.data.works) ? state.data.works : [];
    const funList = Array.isArray(state.data.funWorks) ? state.data.funWorks : [];
    const rIdx = researchList.findIndex((w) => w.id === workIdOrSlug || w.slug === workIdOrSlug);
    if (rIdx >= 0) {
      return { work: researchList[rIdx], mode: 'research', index: rIdx };
    }
    const fIdx = funList.findIndex((w) => w.id === workIdOrSlug || w.slug === workIdOrSlug);
    if (fIdx >= 0) {
      return { work: funList[fIdx], mode: 'fun', index: fIdx };
    }
    return null;
  }

  function syncStationPanels(station) {
    if (isEditorialIndexOpen()) {
      closeEditorialIndex({ restoreFocus: false, instant: true });
    }
    state.activeStation = station;
    if (els.exhibitionSpace) {
      els.exhibitionSpace.dataset.station = station;
    }
    if (station === 'works') {
      syncWorksModeUi(state.worksMode);
    }
    if (station !== 'contact' && els.contactUi) {
      els.contactUi.classList.remove('is-envelope-open');
    }
    syncSanctuaryBackButton(station);

    const panelMap = {
      works: els.worksUi,
      about: els.aboutUi,
      honours: els.honoursUi,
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
          frag.append(createEl('span', 'coord-sep', '/'));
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

  function getObfuscatedEmailText() {
    const parts = state.emailParts || ['aadityak', 'deshmukh', 'googlemail', 'com'];
    return `${parts[0]} (dot) ${parts[1]} (at) ${parts[2]} (dot) ${parts[3]}`;
  }

  function wireCopyEmailButton(btn) {
    if (!btn) return;
    let copyResetTimer = null;
    btn.addEventListener('click', async () => {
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
      btn.textContent = 'Copied';
      btn.classList.add('is-copied');
      showPavilionToast('Email copied to clipboard');
      announce('Email address copied to clipboard');
      copyResetTimer = setTimeout(() => {
        btn.textContent = 'Copy Email';
        btn.classList.remove('is-copied');
        copyResetTimer = null;
      }, 2200);
    });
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
      if (isEmailEnvelopeOpen()) {
        requestStepBack();
      } else {
        state.galleryController.setEmailEnvelopeOpen(true);
      }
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
      state.activePreviewKind = null;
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

  function extractConciseSentences(text, maxSentences = 2) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return '';
    const matches = clean.match(/[^.!?]+(?:[.!?]+(?=\s|$)|$)/g);
    if (!matches || matches.length === 0) return clean;
    return matches.slice(0, Math.max(1, maxSentences)).map((s) => s.trim()).join(' ');
  }

  function resolveEditorialUrl(work, isHonour = false) {
    if (!work) return 'article.html';
    const linkedArticleSlug = String(work.articleSlug || work.workSlug || '').trim();
    const worksList = (state.data && Array.isArray(state.data.works)) ? state.data.works : [];
    const linkedWork = (isHonour && linkedArticleSlug)
      ? (worksList.find((w) => w.slug === linkedArticleSlug || w.id === linkedArticleSlug) || work)
      : work;
    const targetParamSlug = (isHonour && linkedArticleSlug)
      ? (linkedWork.slug || linkedArticleSlug)
      : (work.slug || work.id);
    const docUrl = typeof work.documentUrl === 'string' ? work.documentUrl.trim() : '';
    if (!isHonour && docUrl.startsWith('article.html?')) {
      return docUrl;
    }
    const workParam = encodeURIComponent(targetParamSlug);
    return (isHonour && !linkedArticleSlug)
      ? `article.html?honour=${workParam}`
      : `article.html?work=${workParam}`;
  }

  function populateWorkPreview(work, kind = 'work', { isFun = false } = {}) {
    state.activeWorkId = work.id;
    state.activePreviewKind = kind;
    const isHonour = kind === 'honour';
    const previewOnly = isPreviewOnlyWork(work);
    const defaultCat = isHonour ? 'Honours & Recognition' : (isFun ? 'Fun Project' : 'Technical Work');
    const dateText = formatYearOnly(work.date, work.year);
    const catBase = work.category || defaultCat;
    const catText = work.sublabel
      ? `${catBase} — ${work.sublabel}`
      : catBase;
    const readStr = !previewOnly && work.readingTime ? ` | ${work.readingTime}` : '';
    if (els.previewMeta) {
      els.previewMeta.textContent = isHonour
        ? [dateText, catBase].filter(Boolean).join(' — ')
        : `${catText}${readStr}`;
    }
    const closeAria = isHonour ? 'Close preview and return to Honours' : 'Close preview and return to Works';
    if (els.previewBackdrop) els.previewBackdrop.setAttribute('aria-label', closeAria);
    if (els.previewCloseBtn) els.previewCloseBtn.setAttribute('aria-label', closeAria);

    if (els.previewStatusBadge) {
      const rawStatus = (work.status || '').trim();
      const lowerStatus = rawStatus.toLowerCase();
      const subLower = String(work.sublabel || '').trim().toLowerCase();
      const redundantStatus =
        !rawStatus ||
        lowerStatus === 'featured' ||
        lowerStatus === 'fun project' ||
        lowerStatus === 'honour' ||
        lowerStatus === 'honours' ||
        (subLower && lowerStatus === subLower);
      if (!redundantStatus) {
        els.previewStatusBadge.textContent = rawStatus;
        els.previewStatusBadge.hidden = false;
      } else {
        els.previewStatusBadge.hidden = true;
      }
    }

    if (els.previewTitle) els.previewTitle.textContent = work.title || '';

    const authorsArr = Array.isArray(work.authors) && work.authors.length > 0
      ? work.authors
      : [(state.data && state.data.profile && state.data.profile.name) || 'Aaditya Deshmukh'];
    const locationText = (work.location || '').trim();
    const roleText = (work.role || '').trim();
    const venueText = (work.venue || '').trim();

    if (isHonour) {
      if (els.previewByline) {
        els.previewByline.textContent = venueText || dateText;
      }
      if (els.previewVenue) {
        els.previewVenue.textContent = '';
        els.previewVenue.hidden = true;
      }
    } else {
      const bylineParts = [authorsArr.join(', '), dateText, locationText].filter(Boolean);
      if (els.previewByline) {
        els.previewByline.textContent = bylineParts.join(' — ');
      }
      const venueDisplay = roleText && venueText
        ? `${roleText} — ${venueText}`
        : (roleText || venueText);
      if (els.previewVenue) {
        els.previewVenue.textContent = venueDisplay;
        els.previewVenue.hidden = !venueDisplay;
      }
    }

    if (els.previewSectionLabel) {
      els.previewSectionLabel.textContent = work.abstractLabel || (isHonour ? 'Recognition' : 'Abstract');
    }

    const rawDescription = isHonour
      ? ((work.description || work.summary || work.abstract || '').trim())
      : ((work.summary || '').trim() || (work.abstract || '').trim());
    const abstractText = isHonour ? extractConciseSentences(rawDescription, 2) : rawDescription;
    if (els.previewAbstract) {
      els.previewAbstract.textContent = abstractText;
    }

    const highlights = !isHonour && Array.isArray(work.highlights)
      ? work.highlights.map((h) => String(h || '').trim()).filter(Boolean)
      : [];
    if (els.previewHighlightsWrap && els.previewHighlights) {
      if (highlights.length > 0) {
        if (els.previewHighlightsLabel) {
          els.previewHighlightsLabel.textContent = work.highlightsLabel || 'Key contributions';
        }
        const items = highlights.map((text) => createEl('li', 'preview-highlight-item', text));
        els.previewHighlights.replaceChildren(...items);
        els.previewHighlightsWrap.hidden = false;
      } else {
        els.previewHighlights.replaceChildren();
        els.previewHighlightsWrap.hidden = true;
      }
    }

    if (els.previewProvenance) {
      const prov = !isHonour ? (work.provenance || work.credit) : null;
      const provText = prov && typeof prov === 'object' ? String(prov.text || '').trim() : '';
      if (provText) {
        const pEl = createEl('p', 'preview-provenance-text');
        const provUrl = String(prov.url || '').trim();
        const linkLabel = String(prov.linkLabel || prov.label || '').trim();
        if (provUrl) {
          const anchor = createEl('a', 'preview-provenance-link');
          anchor.href = provUrl;
          anchor.target = '_blank';
          anchor.rel = 'noopener noreferrer';
          const displayLabel = linkLabel || 'Reference';
          anchor.append(document.createTextNode(displayLabel));
          const arrow = createEl('span', 'link-ext', ' ↗');
          arrow.setAttribute('aria-hidden', 'true');
          anchor.append(arrow);

          const matchIdx = linkLabel ? provText.indexOf(linkLabel) : -1;
          if (matchIdx >= 0) {
            const before = provText.slice(0, matchIdx);
            const after = provText.slice(matchIdx + linkLabel.length);
            if (before) pEl.append(document.createTextNode(before));
            pEl.append(anchor);
            if (after) pEl.append(document.createTextNode(after));
          } else {
            pEl.append(document.createTextNode(`${provText} `), anchor);
          }
        } else {
          pEl.textContent = provText;
        }
        els.previewProvenance.replaceChildren(pEl);
        els.previewProvenance.hidden = false;
      } else {
        els.previewProvenance.replaceChildren();
        els.previewProvenance.hidden = true;
      }
    }

    if (els.previewTags) {
      if (isHonour) {
        els.previewTags.replaceChildren();
        els.previewTags.hidden = true;
      } else {
        const tagEls = (work.tags || []).map((t) => createEl('span', 'mono-tag', t));
        els.previewTags.replaceChildren(...tagEls);
        els.previewTags.hidden = false;
      }
    }

    const githubUrl = typeof work.githubUrl === 'string' ? work.githubUrl.trim() : '';
    const externalUrl = typeof work.externalUrl === 'string' ? work.externalUrl.trim() : '';
    const primaryActionUrl = githubUrl || (previewOnly ? externalUrl : '');
    const isGithubAction = githubUrl.length > 0;
    const showExternalCta = primaryActionUrl.length > 0;
    const rawCombinedLinks = [
      ...(Array.isArray(work.links) ? work.links : []),
      ...(Array.isArray(work.externalLinks) ? work.externalLinks : []),
    ];
    const seenLinkUrls = new Set();
    if (showExternalCta) {
      seenLinkUrls.add(primaryActionUrl);
    }
    const validExternalLinks = rawCombinedLinks.filter((l) => {
      if (!l || typeof l.url !== 'string' || typeof l.label !== 'string') return false;
      const url = l.url.trim();
      const label = l.label.trim();
      if (!url || !label || seenLinkUrls.has(url)) return false;
      seenLinkUrls.add(url);
      return true;
    });
    const showSecondaryLinks = validExternalLinks.length > 0;
    const showReadFull = !previewOnly;
    const showFooter = showReadFull || showExternalCta || showSecondaryLinks;

    if (els.previewCard) {
      els.previewCard.classList.toggle('work-preview-card--featured', Boolean(work.featured));
      els.previewCard.classList.toggle('work-preview-card--honour', isHonour);
      els.previewCard.classList.toggle('work-preview-card--fun', !isHonour && Boolean(isFun));
      els.previewCard.classList.toggle('work-preview-card--preview-only', previewOnly);
      els.previewCard.classList.toggle('work-preview-card--no-footer', !showFooter);
    }
    if (els.previewReadBtn) {
      els.previewReadBtn.hidden = !showReadFull;
      if (showReadFull) {
        els.previewReadBtn.setAttribute('href', resolveEditorialUrl(work, isHonour));
        els.previewReadBtn.removeAttribute('aria-disabled');
      } else {
        els.previewReadBtn.removeAttribute('href');
        els.previewReadBtn.setAttribute('aria-disabled', 'true');
      }
    }
    if (els.previewExternalLink) {
      if (showExternalCta) {
        const cleanCtaText = isGithubAction
          ? 'GitHub'
          : ((work.ctaLabel || 'Learn More ↗').trim().replace(/\s*↗\s*$/, '').trim() || 'Learn More');
        els.previewExternalLink.href = primaryActionUrl;
        els.previewExternalLink.target = '_blank';
        els.previewExternalLink.rel = 'noopener noreferrer';
        const useSecondaryStyle = showReadFull && isGithubAction;
        els.previewExternalLink.classList.toggle('preview-read-cta', !useSecondaryStyle);
        els.previewExternalLink.classList.toggle('preview-external-cta', !useSecondaryStyle);
        els.previewExternalLink.classList.toggle('preview-secondary-cta', useSecondaryStyle);
        els.previewExternalLink.classList.toggle('preview-github-cta', isGithubAction);
        if (isGithubAction) {
          els.previewExternalLink.setAttribute('aria-label', `View ${work.title || 'project'} on GitHub (opens in a new tab)`);
        } else {
          els.previewExternalLink.removeAttribute('aria-label');
        }
        if (els.previewExternalLabel) {
          els.previewExternalLabel.textContent = cleanCtaText;
        }
        els.previewExternalLink.hidden = false;
      } else {
        els.previewExternalLink.removeAttribute('href');
        els.previewExternalLink.removeAttribute('aria-label');
        els.previewExternalLink.classList.remove('preview-github-cta', 'preview-secondary-cta');
        els.previewExternalLink.classList.add('preview-read-cta', 'preview-external-cta');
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
    { instant = false, preserveScrollMemory = false, skipHistorySync = false, fromIndexReturn = null } = {}
  ) {
    if (!els.previewOverlay || !state.data) return;
    let found = findWorkAndMode(workId);
    if (!found) {
      const fallbackList = state.worksMode === 'fun'
        ? (Array.isArray(state.data.funWorks) ? state.data.funWorks : [])
        : (Array.isArray(state.data.works) ? state.data.works : []);
      if (fallbackList.length === 0) return;
      found = { work: fallbackList[0], mode: state.worksMode || 'research', index: 0 };
    }
    const { work, mode, index: idx } = found;
    if (state.worksMode !== mode) {
      setWorksMode(mode, { animated: false, syncHistory: false });
    }

    const savedScroll = readArticleScrollMemory();
    if (!preserveScrollMemory || !workMatchesScrollMemory(savedScroll, work)) {
      clearArticleScrollMemory();
    }

    cancelPreviewFallbackRaf();
    hideRailTooltip();

    state.previewReturnToIndex = fromIndexReturn || null;
    state.folioLastFocus = triggerEl || document.activeElement;
    populateWorkPreview(work, 'work', { isFun: mode === 'fun' });
    if (!skipHistorySync) {
      const workKey = work.slug || work.id;
      const shelf = Math.floor(idx / 3);
      const cur = history.state;
      if (!fromIndexReturn && cur && cur.sanctuaryNav && cur.sanctuaryDepth === 2 && cur.station === 'works') {
        history.replaceState(
          navHistory.makeState(2, 'station', { station: 'works', shelf, worksMode: mode }),
          '',
          '#works'
        );
      }
      navHistory.pushForward(3, 'work-preview', `#work/${encodeURIComponent(workKey)}`, {
        station: 'works',
        slug: workKey,
        shelf,
        worksMode: mode,
      });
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

    if (els.previewCard && typeof els.previewCard.focus === 'function') {
      els.previewCard.focus({ preventScroll: true });
    } else if (els.previewCloseBtn) {
      els.previewCloseBtn.focus({ preventScroll: true });
    }
    announce(`Previewing ${work.title}`);
  }

  function openHonourPreview(
    honourId,
    triggerEl,
    { instant = false, preserveScrollMemory = false, skipHistorySync = false, fromIndexReturn = null } = {}
  ) {
    const honours = (state.data && Array.isArray(state.data.honours)) ? state.data.honours : [];
    if (honours.length === 0 || !els.previewOverlay) return;
    const idx = Math.max(0, honours.findIndex((h) => h.id === honourId || h.slug === honourId));
    const honour = honours[idx];

    const savedScroll = readArticleScrollMemory();
    if (!preserveScrollMemory || !workMatchesScrollMemory(savedScroll, honour)) {
      clearArticleScrollMemory();
    }

    cancelPreviewFallbackRaf();
    hideRailTooltip();

    state.previewReturnToIndex = fromIndexReturn || null;
    state.folioLastFocus = triggerEl || document.activeElement;
    populateWorkPreview(honour, 'honour');
    if (!skipHistorySync) {
      const honourKey = honour.slug || honour.id;
      const cur = history.state;
      if (!fromIndexReturn && cur && cur.sanctuaryNav && cur.sanctuaryDepth === 2 && cur.station === 'honours') {
        history.replaceState(
          navHistory.makeState(2, 'station', { station: 'honours', shelf: null }),
          '',
          '#honours'
        );
      }
      navHistory.pushForward(3, 'honour-preview', `#honour/${encodeURIComponent(honourKey)}`, {
        station: 'honours',
        slug: honourKey,
        shelf: null,
      });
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

    if (state.galleryController && (!stats || !stats.webglFailed) && typeof state.galleryController.openHonourPreview === 'function') {
      state.galleryController.openHonourPreview(honour.id, immediate);
    } else if (!immediate) {
      runPreviewFallbackTimeline(1);
    }

    if (els.previewCard && typeof els.previewCard.focus === 'function') {
      els.previewCard.focus({ preventScroll: true });
    } else if (els.previewCloseBtn) {
      els.previewCloseBtn.focus({ preventScroll: true });
    }
    announce(`Previewing ${honour.title}`);
  }

  function restoreEditorialIndexFromPreview(returnSpec) {
    if (!returnSpec) return;
    state.previewReturnToIndex = null;
    const targetOrigin = returnSpec.originStation || 'overview';
    if (targetOrigin === 'works') {
      const targetMode = returnSpec.originWorksMode === 'fun' ? 'fun' : 'research';
      if (state.worksMode !== targetMode) {
        setWorksMode(targetMode, { animated: false, syncHistory: false });
      }
      if (
        typeof returnSpec.originShelf === 'number' &&
        state.galleryController &&
        typeof state.galleryController.goToShelf === 'function'
      ) {
        state.galleryController.goToShelf(returnSpec.originShelf, true);
      }
    }
    if (state.activeStation !== targetOrigin) {
      goToStationSilently(targetOrigin, true);
    }
    openEditorialIndex(returnSpec.lastFocus || els.sanctuaryIndexBtn || null, {
      tab: returnSpec.tab || 'research',
      scrollTop: returnSpec.scrollTop || 0,
      originStation: targetOrigin,
    });
  }

  function closeWorkPreview(
    instant = false,
    { skipHistorySync = false, suppressIndexRestore = false } = {}
  ) {
    clearArticleScrollMemory();
    const pendingIndexReturn = (!suppressIndexRestore && state.previewReturnToIndex)
      ? state.previewReturnToIndex
      : null;
    if (pendingIndexReturn) {
      state.previewReturnToIndex = null;
    } else if (suppressIndexRestore) {
      state.previewReturnToIndex = null;
    }
    if (!els.previewOverlay || els.previewOverlay.hidden) {
      if (pendingIndexReturn) {
        restoreEditorialIndexFromPreview(pendingIndexReturn);
      }
      return;
    }
    if (!instant && !els.previewOverlay.classList.contains('is-open') && !state.activeWorkId) {
      if (pendingIndexReturn) {
        restoreEditorialIndexFromPreview(pendingIndexReturn);
      }
      return;
    }
    cancelPreviewFallbackRaf();
    els.previewOverlay.classList.remove('is-open');
    const closedWorkId = state.activeWorkId;
    const closedKind = state.activePreviewKind;
    state.activeWorkId = null;
    state.activePreviewKind = null;

    const immediate = Boolean(instant) || Boolean(pendingIndexReturn) || prefersReducedMotion.matches;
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

    if (pendingIndexReturn) {
      state.folioLastFocus = null;
      restoreEditorialIndexFromPreview(pendingIndexReturn);
      return;
    }

    if (state.folioLastFocus && state.folioLastFocus.isConnected && typeof state.folioLastFocus.focus === 'function') {
      state.folioLastFocus.focus({ preventScroll: true });
    } else if (closedKind === 'honour' && els.honoursPlacards && closedWorkId) {
      const placardBtn = els.honoursPlacards.querySelector(`[data-honour-id="${closedWorkId}"]`);
      if (placardBtn && typeof placardBtn.focus === 'function') {
        placardBtn.focus({ preventScroll: true });
      } else if (els.exhibitionSpace) {
        els.exhibitionSpace.focus({ preventScroll: true });
      }
    } else if (els.worksPlacards && closedWorkId) {
      const placardBtn = els.worksPlacards.querySelector(`[data-work-id="${closedWorkId}"]`);
      if (placardBtn && typeof placardBtn.focus === 'function') {
        placardBtn.focus({ preventScroll: true });
      } else if (els.exhibitionSpace) {
        els.exhibitionSpace.focus({ preventScroll: true });
      }
    }
    state.folioLastFocus = null;
    announce(closedKind === 'honour' ? 'Returned to Honours shelf' : 'Returned to Works terrace');
  }

  function launchEditorialReaderForItem(work, isHonour, e, { instantCurtain = false } = {}) {
    if (e && (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || (typeof e.button === 'number' && e.button > 0))) {
      return;
    }
    if (e) e.preventDefault();
    if (state.isLaunchingArticle) return;
    if (!work || isPreviewOnlyWork(work)) return;
    state.isLaunchingArticle = true;

    const linkedArticleSlug = String(work.articleSlug || work.workSlug || '').trim();
    const worksList = (state.data && Array.isArray(state.data.works)) ? state.data.works : [];
    const linkedWork = (isHonour && linkedArticleSlug)
      ? (worksList.find((w) => w.slug === linkedArticleSlug || w.id === linkedArticleSlug) || work)
      : work;
    const articleSource = (isHonour && linkedArticleSlug) ? linkedWork : work;
    const targetUrl = `./${resolveEditorialUrl(work, isHonour)}`;
    const profile = (state.data && state.data.profile) ? state.data.profile : {};

    try {
      sessionStorage.setItem('sanctuaryEditorialTransition', '1');
      if (isHonour) {
        sessionStorage.setItem(RETURN_HONOUR_KEY, work.slug || work.id);
        sessionStorage.removeItem(RETURN_WORK_KEY);
      } else {
        sessionStorage.removeItem(RETURN_HONOUR_KEY);
      }
      sessionStorage.setItem('sanctuaryEditorialPreload', JSON.stringify({
        id: articleSource.id,
        slug: articleSource.slug || articleSource.id,
        title: articleSource.title || '',
        category: articleSource.category || '',
        sublabel: articleSource.sublabel || '',
        status: articleSource.status || '',
        award: articleSource.award || '',
        credits: articleSource.credits || '',
        format: articleSource.format || '',
        abstractLabel: articleSource.abstractLabel || '',
        date: formatYearOnly(articleSource.date, articleSource.year),
        year: formatYearOnly(articleSource.year, articleSource.date),
        venue: articleSource.venue || '',
        readingTime: articleSource.readingTime || '',
        authors: Array.isArray(articleSource.authors) ? articleSource.authors : [],
        supervisors: articleSource.supervisors || '',
        abstract: articleSource.abstract || '',
        summary: articleSource.summary || '',
        tags: Array.isArray(articleSource.tags) ? articleSource.tags : [],
        externalLinks: Array.isArray(articleSource.externalLinks) ? articleSource.externalLinks : [],
        externalLinksLabel: articleSource.externalLinksLabel || '',
        returnKind: isHonour ? 'honour' : 'work',
        returnSlug: work.slug || work.id,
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

    const rect = (!instantCurtain && els.previewCard)
      ? els.previewCard.getBoundingClientRect()
      : { top: 0, right: window.innerWidth, bottom: window.innerHeight, left: 0 };
    const top = Math.max(0, rect.top);
    const right = Math.max(0, window.innerWidth - rect.right);
    const bottom = Math.max(0, window.innerHeight - rect.bottom);
    const left = Math.max(0, rect.left);

    els.editorialCurtain.classList.remove('is-expanding', 'is-active');
    els.editorialCurtain.style.clipPath = `inset(${top.toFixed(1)}px ${right.toFixed(1)}px ${bottom.toFixed(1)}px ${left.toFixed(1)}px round 20px)`;
    els.editorialCurtain.style.opacity = '0.92';
    void els.editorialCurtain.offsetWidth;

    if (!instantCurtain && els.previewCard) {
      els.previewCard.classList.add('is-expanding');
    }
    els.editorialCurtain.classList.add('is-expanding', 'is-active');
    els.editorialCurtain.style.opacity = '';

    setTimeout(() => {
      window.location.href = targetUrl;
    }, instantCurtain ? 240 : 410);
  }

  function launchEditorialReader(e) {
    const isHonour = state.activePreviewKind === 'honour';
    const items = isHonour
      ? ((state.data && Array.isArray(state.data.honours)) ? state.data.honours : [])
      : ((state.data && Array.isArray(state.data.works)) ? state.data.works : []);
    const work = items.find((w) => w.id === state.activeWorkId) || items[0];
    launchEditorialReaderForItem(work, isHonour, e);
  }

  /* ------------------------------------------------------------------------
     Editorial Monograph Index Overlay (Works & Honours)
     ------------------------------------------------------------------------ */
  function isEditorialIndexOpen() {
    return Boolean(state.indexOpen && els.indexOverlay && !els.indexOverlay.hidden);
  }

  function collectIndexExternalLinks(item) {
    if (!item) return [];
    const seen = new Set();
    const out = [];
    const pushLink = (label, url) => {
      if (typeof url !== 'string') return;
      const trimmedUrl = url.trim();
      if (!trimmedUrl || !/^https?:/i.test(trimmedUrl)) return;
      if (seen.has(trimmedUrl)) return;
      seen.add(trimmedUrl);
      const cleanLabel = String(label || 'Link').replace(/\s*↗\s*$/, '').trim() || 'Link';
      out.push({ label: cleanLabel, url: trimmedUrl });
    };
    const arrays = [
      Array.isArray(item.externalLinks) ? item.externalLinks : [],
      Array.isArray(item.links) ? item.links : [],
    ];
    arrays.forEach((arr) => {
      arr.forEach((l) => {
        if (l && l.url) pushLink(l.shortLabel || l.label, l.url);
      });
    });
    if (item.githubUrl) pushLink('GitHub', item.githubUrl);
    if (item.externalUrl) pushLink(item.ctaLabel || 'Learn More', item.externalUrl);
    return out;
  }

  function getDomainAccentClass(item, kind) {
    if (kind === 'honours') return 'is-accent-gold';
    const text = `${item.category || ''} ${item.classification || ''} ${item.motif || ''}`.toLowerCase();
    if (text.includes('safety') || text.includes('collusion') || text.includes('compliance')) {
      return 'is-accent-violet';
    }
    if (text.includes('quantum') || text.includes('photonics') || text.includes('ion') || text.includes('qec') || text.includes('dbr')) {
      return 'is-accent-cyan';
    }
    if (text.includes('physics') || text.includes('micromagnetic') || text.includes('scientific') || text.includes('kinematics')) {
      return 'is-accent-gold';
    }
    return 'is-accent-navy';
  }

  function createIndexEntryRow(item, { kind, mode = 'research', indexInMode = 0 }) {
    const isHonour = kind === 'honours';
    const row = createEl('article', `index-entry-row ${getDomainAccentClass(item, kind)}`);

    const yearCol = createEl('div', 'index-entry-year-col');
    yearCol.append(createEl('span', 'index-entry-year', formatYearOnly(item.year, item.date)));

    const mainCol = createEl('div', 'index-entry-main');
    const titleRow = createEl('div', 'index-entry-title-row');
    const dot = createEl('span', 'index-domain-dot');
    dot.setAttribute('aria-hidden', 'true');
    const titleBtn = createEl('button', 'index-entry-title-btn', item.title || item.shortTitle || '');
    titleBtn.type = 'button';
    titleBtn.addEventListener('click', () => {
      openItemFromIndex(item, { kind, mode, indexInMode });
    });
    titleRow.append(dot, titleBtn);
    mainCol.append(titleRow);

    if (isHonour) {
      const subParts = [];
      if (item.venue || item.sublabel) subParts.push(item.venue || item.sublabel);
      if (item.category) subParts.push(item.category);
      const summaryLine = extractConciseSentences(item.summary || item.abstractPlain || item.abstract || '', 1);
      if (subParts.length > 0) {
        mainCol.append(createEl('div', 'index-entry-class', subParts.join(' · ')));
      }
      if (summaryLine) {
        mainCol.append(createEl('p', 'index-entry-summary', summaryLine));
      }
    } else {
      const classText = item.categoryLabel || item.classification || item.category || '';
      const subText = item.sublabel && !classText.includes(item.sublabel) ? item.sublabel : '';
      const combined = subText ? `${classText} · ${subText}` : classText;
      if (combined) {
        mainCol.append(createEl('div', 'index-entry-class', combined));
      }
    }

    const actionsCol = createEl('div', 'index-entry-actions');
    const previewBtn = createEl('button', 'index-action-pill', 'Preview');
    previewBtn.type = 'button';
    previewBtn.setAttribute('aria-label', `Preview ${item.title || item.shortTitle || 'entry'} in 3D gallery`);
    previewBtn.addEventListener('click', () => {
      openItemFromIndex(item, { kind, mode, indexInMode });
    });
    actionsCol.append(previewBtn);

    if (!isPreviewOnlyWork(item)) {
      const readLink = createEl('a', 'index-action-pill index-action-pill--primary');
      readLink.href = resolveEditorialUrl(item, isHonour);
      readLink.append(document.createTextNode('Read Full'));
      const arrow = createEl('span', 'cta-arrow', '→');
      arrow.setAttribute('aria-hidden', 'true');
      readLink.append(arrow);
      readLink.addEventListener('click', (e) => {
        launchEditorialReaderForItem(item, isHonour, e, { instantCurtain: true });
      });
      actionsCol.append(readLink);
    }

    const extLinks = collectIndexExternalLinks(item);
    extLinks.forEach((link) => {
      const a = createEl('a', 'index-action-pill index-action-pill--ext');
      a.href = link.url;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.append(document.createTextNode(link.label));
      const arrow = createEl('span', 'cta-arrow', '↗');
      arrow.setAttribute('aria-hidden', 'true');
      a.append(arrow);
      actionsCol.append(a);
    });

    row.append(yearCol, mainCol, actionsCol);
    return row;
  }

  function openItemFromIndex(item, { kind, mode, indexInMode }) {
    if (!item) return;
    const returnSpec = {
      tab: state.indexTab || 'research',
      scrollTop: els.indexBody ? els.indexBody.scrollTop : 0,
      originStation: state.indexOriginStation || state.activeStation || 'overview',
      originWorksMode: state.worksMode || 'research',
      originShelf: getCurrentShelf(),
      lastFocus: state.indexLastFocus || els.sanctuaryIndexBtn || null,
    };
    closeEditorialIndex({ restoreFocus: false, instant: true });
    if (kind === 'honours') {
      if (state.activeStation !== 'honours') {
        goToStationSilently('honours', true);
      }
      openHonourPreview(item.id || item.slug, null, { fromIndexReturn: returnSpec });
      return;
    }
    const shelf = Math.floor(indexInMode / 3);
    if (state.worksMode !== mode) {
      setWorksMode(mode, { animated: false, syncHistory: false });
    }
    if (state.activeStation !== 'works') {
      goToStationSilently('works', true);
    }
    if (state.galleryController && typeof state.galleryController.goToShelf === 'function') {
      state.galleryController.goToShelf(shelf, true);
    }
    openWorkPreview(item.id || item.slug, null, { fromIndexReturn: returnSpec });
  }

  function renderEditorialIndexAbout() {
    const about = (state.data && state.data.about) ? state.data.about : {};
    const profile = (state.data && state.data.profile) ? state.data.profile : {};
    const wrap = createEl('section', 'index-about-panel');

    if (about.headline) {
      wrap.append(createEl('h3', 'index-editorial-headline', about.headline));
    }

    const metaRow = createEl('div', 'index-about-meta');
    if (Array.isArray(about.coordinates) && about.coordinates.length > 0) {
      metaRow.append(createEl('span', 'index-about-coords', about.coordinates.join(' / ')));
    }
    if (profile.status) {
      const statusWrap = createEl('span', 'index-about-status');
      const dot = createEl('span', 'status-dot');
      dot.setAttribute('aria-hidden', 'true');
      statusWrap.append(dot, document.createTextNode(profile.status));
      metaRow.append(statusWrap);
    }
    if (metaRow.childNodes.length > 0) {
      wrap.append(metaRow);
    }

    if (about.statement) {
      wrap.append(createEl('p', 'index-about-statement', about.statement));
    }

    if (Array.isArray(about.focusAreas) && about.focusAreas.length > 0) {
      const focusSection = createEl('div', 'index-about-section');
      const hdr = createEl('div', 'index-section-header');
      hdr.append(
        createEl('h4', 'index-section-title', 'Focus Areas'),
        createEl('span', 'index-section-rule')
      );
      const grid = createEl('div', 'index-focus-grid');
      about.focusAreas.forEach((area) => {
        const card = createEl('div', 'index-focus-item');
        card.append(
          createEl('div', 'index-focus-label', area.label || ''),
          createEl('p', 'index-focus-detail', area.detail || '')
        );
        grid.append(card);
      });
      focusSection.append(hdr, grid);
      wrap.append(focusSection);
    }

    if (Array.isArray(about.credentials) && about.credentials.length > 0) {
      const credSection = createEl('div', 'index-about-section');
      const hdr = createEl('div', 'index-section-header');
      hdr.append(
        createEl('h4', 'index-section-title', 'Credentials & Affiliations'),
        createEl('span', 'index-section-rule')
      );
      const dl = createEl('dl', 'index-credentials-list');
      about.credentials.forEach((cred) => {
        const row = createEl('div', 'index-credential-row');
        row.append(
          createEl('dt', 'index-credential-domain', cred.domain || ''),
          (() => {
            const dd = createEl('dd', 'index-credential-body');
            dd.append(
              createEl('div', 'index-credential-role', cred.role || ''),
              createEl('div', 'index-credential-detail', cred.detail || ''),
              createEl('p', 'index-credential-notes', cred.notes || '')
            );
            return dd;
          })()
        );
        dl.append(row);
      });
      credSection.append(hdr, dl);
      wrap.append(credSection);
    }

    return wrap;
  }

  function renderEditorialIndexContact() {
    const contact = (state.data && state.data.contact) ? state.data.contact : {};
    const profile = (state.data && state.data.profile) ? state.data.profile : {};
    const links = Array.isArray(profile.links) ? profile.links : [];

    const wrap = createEl('section', 'index-contact-panel');
    if (contact.headline) {
      wrap.append(createEl('h3', 'index-editorial-headline', contact.headline));
    }
    if (contact.note) {
      wrap.append(createEl('p', 'index-about-statement', contact.note));
    }

    const card = createEl('div', 'index-contact-card');
    const addrBlock = createEl('div', 'index-contact-row');
    addrBlock.append(
      createEl('span', 'index-contact-label', 'Email'),
      createEl('code', 'index-contact-obfuscated', getObfuscatedEmailText())
    );
    const copyBtn = createEl('button', 'index-action-pill index-action-pill--primary', 'Copy Email');
    copyBtn.type = 'button';
    copyBtn.setAttribute('aria-label', 'Copy email address to clipboard');
    wireCopyEmailButton(copyBtn);

    const actions = createEl('div', 'index-contact-actions');
    actions.append(copyBtn);
    links.forEach((l) => {
      if (l && typeof l.url === 'string' && /^https?:/i.test(l.url.trim())) {
        const a = createEl('a', 'index-action-pill index-action-pill--ext');
        a.href = l.url.trim();
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.append(document.createTextNode(l.label || 'Link'));
        const arrow = createEl('span', 'cta-arrow', '↗');
        arrow.setAttribute('aria-hidden', 'true');
        a.append(arrow);
        actions.append(a);
      }
    });

    card.append(addrBlock, actions);
    wrap.append(card);
    return wrap;
  }

  function formatYearSpan(items) {
    const years = [];
    (items || []).forEach((item) => {
      const matches = String(item.year || item.date || '').match(/\b(?:19|20)\d{2}\b/g);
      if (matches) {
        matches.forEach((y) => {
          const num = parseInt(y, 10);
          if (!Number.isNaN(num)) years.push(num);
        });
      }
    });
    if (years.length === 0) return '';
    const minY = Math.min(...years);
    const maxY = Math.max(...years);
    return minY === maxY ? `${maxY}` : `${minY}–${maxY}`;
  }

  function renderEditorialIndex() {
    if (!els.indexList || !state.data) return;
    els.indexList.replaceChildren();

    const research = Array.isArray(state.data.works) ? state.data.works : [];
    const fun = Array.isArray(state.data.funWorks) ? state.data.funWorks : [];
    const honours = Array.isArray(state.data.honours) ? state.data.honours : [];
    const profile = state.data.profile || {};
    const about = state.data.about || {};

    if (els.indexTabs) {
      els.indexTabs.hidden = false;
      els.indexTabButtons.forEach((btn) => {
        const tab = btn.dataset.indexTab || 'research';
        const isAct = tab === state.indexTab;
        btn.classList.toggle('is-active', isAct);
        btn.setAttribute('aria-selected', isAct ? 'true' : 'false');
        const countSpan = btn.querySelector('.index-tab-count');
        if (countSpan) {
          countSpan.textContent = tab === 'research'
            ? String(research.length)
            : (tab === 'fun' ? String(fun.length) : (tab === 'honours' ? String(honours.length) : ''));
        }
      });
    }

    if (els.indexTitle) els.indexTitle.textContent = 'Archive Index';

    const appendEntriesGroup = (heading, items, { kind, mode = 'research' }) => {
      const group = createEl('section', 'index-group-section');
      const header = createEl('div', 'index-section-header');
      header.append(
        createEl('h3', 'index-section-title', heading),
        createEl('span', 'index-section-count', String(items.length).padStart(2, '0')),
        createEl('span', 'index-section-rule')
      );
      const rows = createEl('div', 'index-group-rows');
      items.forEach((item, idx) => {
        rows.append(createIndexEntryRow(item, { kind, mode, indexInMode: idx }));
      });
      group.append(header, rows);
      els.indexList.append(group);
    };

    if (state.indexTab === 'research') {
      if (els.indexKicker) els.indexKicker.textContent = 'Archive Monograph';
      if (els.indexMeta) {
        const span = formatYearSpan(research);
        els.indexMeta.textContent = `${research.length} research works${span ? ` · ${span}` : ''}`;
      }
      appendEntriesGroup('Professional Research', research, { kind: 'works', mode: 'research' });
      return;
    }

    if (state.indexTab === 'fun') {
      if (els.indexKicker) els.indexKicker.textContent = 'Archive Monograph';
      if (els.indexMeta) {
        const span = formatYearSpan(fun);
        els.indexMeta.textContent = `${fun.length} fun projects${span ? ` · ${span}` : ''}`;
      }
      appendEntriesGroup('Fun Projects', fun, { kind: 'works', mode: 'fun' });
      return;
    }

    if (state.indexTab === 'honours') {
      if (els.indexKicker) els.indexKicker.textContent = 'Honours & Recognition';
      if (els.indexMeta) {
        const span = formatYearSpan(honours);
        els.indexMeta.textContent = `${honours.length} honours${span ? ` · ${span}` : ''}`;
      }
      appendEntriesGroup('Honours', honours, { kind: 'honours' });
      return;
    }

    if (state.indexTab === 'about') {
      if (els.indexKicker) els.indexKicker.textContent = about.kicker || 'Background';
      if (els.indexMeta) {
        const coords = Array.isArray(about.coordinates) ? about.coordinates.join(' · ') : '';
        els.indexMeta.textContent = coords || profile.location || 'Oxford · London';
      }
      els.indexList.append(renderEditorialIndexAbout());
      return;
    }

    if (state.indexTab === 'contact') {
      if (els.indexKicker) els.indexKicker.textContent = (state.data.contact && state.data.contact.kicker) || 'Correspondence';
      if (els.indexMeta) els.indexMeta.textContent = profile.location || 'London, UK';
      els.indexList.append(renderEditorialIndexContact());
    }
  }

  function openEditorialIndex(
    triggerEl = null,
    { tab = 'research', scrollTop = 0, originStation = null } = {}
  ) {
    if (!els.indexOverlay || !state.data) return;
    if (state.indexCloseTimer !== null) {
      clearTimeout(state.indexCloseTimer);
      state.indexCloseTimer = null;
    }

    const validTabs = ['research', 'fun', 'honours', 'about', 'contact'];
    const resolvedTab = validTabs.includes(tab) ? tab : 'research';
    const resolvedScrollTop = Math.max(0, Number(scrollTop) || 0);

    state.previewReturnToIndex = null;
    state.indexOpen = true;
    state.indexTab = resolvedTab;
    state.indexOriginStation = originStation || state.activeStation || 'overview';
    state.indexLastFocus = triggerEl || document.activeElement;
    hideRailTooltip();

    const closeDest = state.indexOriginStation === 'overview' ? 'Pavilion' : 'Gallery';
    if (els.indexCloseLabel) els.indexCloseLabel.textContent = closeDest;
    if (els.indexCloseBtn) {
      els.indexCloseBtn.setAttribute('aria-label', `Close index and return to ${closeDest}`);
    }

    renderEditorialIndex();
    if (els.indexBody) els.indexBody.scrollTop = resolvedScrollTop;

    if (state.galleryController && typeof state.galleryController.setModalPaused === 'function') {
      state.galleryController.setModalPaused(true);
    }

    if (els.sanctuaryIndexBtn) {
      els.sanctuaryIndexBtn.setAttribute('aria-expanded', 'true');
    }

    els.indexOverlay.hidden = false;
    document.body.classList.add('is-index-open');
    if (els.indexBody) els.indexBody.scrollTop = resolvedScrollTop;
    requestAnimationFrame(() => {
      if (els.indexOverlay && state.indexOpen) {
        els.indexOverlay.classList.add('is-open');
        if (els.indexBody) els.indexBody.scrollTop = resolvedScrollTop;
      }
    });

    if (els.indexSheet && typeof els.indexSheet.focus === 'function') {
      els.indexSheet.focus({ preventScroll: true });
    } else if (els.indexCloseBtn && typeof els.indexCloseBtn.focus === 'function') {
      els.indexCloseBtn.focus({ preventScroll: true });
    }
    const tabAnnouncements = {
      research: 'Professional Research',
      fun: 'Fun Projects',
      honours: 'Honours',
      about: 'About',
      contact: 'Contact',
    };
    announce(`Opened Archive Index on ${tabAnnouncements[resolvedTab] || 'Professional Research'}`);
  }

  function closeEditorialIndex({ restoreFocus = true, instant = false } = {}) {
    if (!els.indexOverlay) return;
    if (state.indexCloseTimer !== null) {
      clearTimeout(state.indexCloseTimer);
      state.indexCloseTimer = null;
    }

    state.indexOpen = false;
    els.indexOverlay.classList.remove('is-open');
    document.body.classList.remove('is-index-open');

    if (els.sanctuaryIndexBtn) {
      els.sanctuaryIndexBtn.setAttribute('aria-expanded', 'false');
    }

    if (state.galleryController && typeof state.galleryController.setModalPaused === 'function') {
      state.galleryController.setModalPaused(false);
    }

    const finalizeHide = () => {
      if (els.indexOverlay && !state.indexOpen) {
        els.indexOverlay.hidden = true;
      }
    };
    if (instant || prefersReducedMotion.matches) {
      finalizeHide();
    } else {
      state.indexCloseTimer = setTimeout(() => {
        state.indexCloseTimer = null;
        finalizeHide();
      }, 220);
    }

    if (restoreFocus && state.indexLastFocus && typeof state.indexLastFocus.focus === 'function') {
      state.indexLastFocus.focus({ preventScroll: true });
    }
    state.indexLastFocus = null;
    announce(`Returned to ${state.indexOriginStation === 'overview' ? 'Pavilion' : '3D gallery'}`);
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
    if (
      history.state &&
      history.state.sanctuaryNav &&
      history.state.sanctuaryDepth === 3 &&
      (history.state.view === 'work-preview' || history.state.view === 'honour-preview') &&
      !isWorkPreviewOpen()
    ) {
      if (history.state.view === 'honour-preview') {
        const honourKey = history.state.slug || resolveRouteFromHash(window.location.hash).openHonourId;
        if (honourKey) {
          openHonourPreview(honourKey, null, {
            instant: true,
            preserveScrollMemory: true,
            skipHistorySync: true,
          });
        }
      } else {
        const workKey = history.state.slug || resolveRouteFromHash(window.location.hash).openWorkId;
        if (workKey) {
          openWorkPreview(workKey, null, {
            instant: true,
            preserveScrollMemory: true,
            skipHistorySync: true,
          });
        }
      }
    }
    try {
      sessionStorage.removeItem(RETURN_TRANSITION_KEY);
      sessionStorage.removeItem(RETURN_WORK_KEY);
      sessionStorage.removeItem(RETURN_HONOUR_KEY);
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

  function goToStationSilently(station, instant = false) {
    if (!state.galleryController) return;
    navHistory.suppressStationHistory = true;
    try {
      state.galleryController.goToStation(station, instant);
    } finally {
      navHistory.suppressStationHistory = false;
    }
  }

  function setEnvelopeOpenSilently(open) {
    if (els.contactUi) {
      els.contactUi.classList.toggle('is-envelope-open', Boolean(open));
    }
    if (!state.galleryController || typeof state.galleryController.setEmailEnvelopeOpen !== 'function') return;
    navHistory.suppressEnvelopeHistory = true;
    try {
      state.galleryController.setEmailEnvelopeOpen(open);
    } finally {
      navHistory.suppressEnvelopeHistory = false;
    }
  }

  function requestStepBack() {
    const currentDepth = getCurrentNavDepth();
    if (currentDepth <= 0) return false;

    if (currentDepth === 3) {
      if (isWorkPreviewOpen()) {
        if (state.previewReturnToIndex) {
          const originStation = state.previewReturnToIndex.originStation || 'overview';
          const originWorksMode = state.previewReturnToIndex.originWorksMode || 'research';
          const originShelf = typeof state.previewReturnToIndex.originShelf === 'number'
            ? state.previewReturnToIndex.originShelf
            : getCurrentShelf();
          return navHistory.stepBackToDepth(2, () => {
            closeWorkPreview(true, { skipHistorySync: true });
            if (originStation === 'overview') {
              navHistory.replaceCurrent(1, 'pavilion', '#pavilion', { station: 'overview' });
            } else {
              navHistory.replaceCurrent(2, 'station', hashForStation(originStation), {
                station: originStation,
                shelf: originStation === 'works' ? originShelf : null,
                worksMode: originStation === 'works' ? originWorksMode : null,
              });
            }
          });
        }
        if (state.activePreviewKind === 'honour') {
          return navHistory.stepBackToDepth(2, () => {
            closeWorkPreview(false, { skipHistorySync: true });
            navHistory.replaceCurrent(2, 'station', '#honours', { station: 'honours', shelf: null });
          });
        }
        const shelf = getCurrentShelf();
        const mode = state.worksMode || 'research';
        return navHistory.stepBackToDepth(2, () => {
          closeWorkPreview(false, { skipHistorySync: true });
          navHistory.replaceCurrent(2, 'station', '#works', {
            station: 'works',
            shelf,
            worksMode: mode,
          });
        });
      }
      if (isEmailEnvelopeOpen()) {
        return navHistory.stepBackToDepth(2, () => {
          setEnvelopeOpenSilently(false);
          navHistory.replaceCurrent(2, 'station', '#contact', { station: 'contact' });
        });
      }
    }

    if (currentDepth === 2) {
      return navHistory.stepBackToDepth(1, () => {
        goToStationSilently('overview');
        navHistory.replaceCurrent(1, 'pavilion', '#pavilion', { station: 'overview' });
      });
    }

    return navHistory.stepBackToDepth(0, () => {
      returnToEntrance(false, { skipHistorySync: true });
      navHistory.replaceCurrent(0, 'home', '#home');
    });
  }

  function setupKeyboardAndPreviewEvents() {
    if (els.previewCloseBtn) els.previewCloseBtn.addEventListener('click', () => requestStepBack());
    if (els.previewBackdrop) {
      els.previewBackdrop.addEventListener('pointerdown', (e) => {
        if (
          state.galleryController &&
          typeof state.galleryController.beginPreviewSculptureDrag === 'function' &&
          state.galleryController.beginPreviewSculptureDrag(e)
        ) {
          e.preventDefault();
        }
      }, { passive: false });
      els.previewBackdrop.addEventListener('pointermove', (e) => {
        const gc = state.galleryController;
        if (!gc) return;
        if (typeof gc.isMotifDragging === 'function' && gc.isMotifDragging()) {
          els.previewBackdrop.style.cursor = 'grabbing';
        } else if (typeof gc.hitTestPreviewSculpture === 'function' && gc.hitTestPreviewSculpture(e.clientX, e.clientY)) {
          els.previewBackdrop.style.cursor = 'grab';
        } else {
          els.previewBackdrop.style.cursor = '';
        }
      }, { passive: true });
      els.previewBackdrop.addEventListener('click', () => {
        if (
          state.galleryController &&
          typeof state.galleryController.wasRecentMotifDrag === 'function' &&
          state.galleryController.wasRecentMotifDrag()
        ) {
          return;
        }
        requestStepBack();
      });
    }
    if (els.previewReadBtn) els.previewReadBtn.addEventListener('click', launchEditorialReader);
    if (els.sanctuaryIndexBtn) {
      els.sanctuaryIndexBtn.addEventListener('click', () => openEditorialIndex(els.sanctuaryIndexBtn));
    }
    if (els.indexCloseBtn) {
      els.indexCloseBtn.addEventListener('click', () => closeEditorialIndex({ restoreFocus: true }));
    }
    if (els.indexBackdrop) {
      els.indexBackdrop.addEventListener('click', () => closeEditorialIndex({ restoreFocus: true }));
    }
    els.indexTabButtons.forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        const nextTab = tabBtn.dataset.indexTab || 'research';
        if (state.indexTab !== nextTab) {
          state.indexTab = nextTab;
          renderEditorialIndex();
          if (els.indexBody) els.indexBody.scrollTop = 0;
        }
      });
    });

    document.addEventListener('keydown', (e) => {
      if (isEditorialIndexOpen()) {
        if (e.key === 'Escape') {
          e.preventDefault();
          closeEditorialIndex({ restoreFocus: true });
          return;
        }
        if (e.key === 'Tab' && els.indexSheet) {
          const focusables = Array.from(
            els.indexSheet.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])')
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

      if (isWorkPreviewOpen()) {
        if (e.key === 'Escape') {
          e.preventDefault();
          requestStepBack();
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
        if (requestStepBack()) {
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
      openHonourId = null,
      openEnvelope = false,
      targetShelf = null,
      transitionId = state.stageTransitionId,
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

    if (openWorkId) {
      const foundWork = findWorkAndMode(openWorkId);
      if (foundWork && state.worksMode !== foundWork.mode) {
        setWorksMode(foundWork.mode, { animated: false, syncHistory: false });
      }
    }
    const station = targetStation || 'overview';
    syncStationPanels(station);
    if (state.galleryController) {
      if (typeof state.galleryController.setPortalTransit === 'function') {
        state.galleryController.setPortalTransit(1, 'idle');
      }
      if (openWorkId && typeof state.galleryController.focusWorkById === 'function') {
        state.galleryController.focusWorkById(openWorkId);
      } else if (openHonourId && typeof state.galleryController.focusHonourById === 'function') {
        state.galleryController.focusHonourById(openHonourId);
      } else if (
        station === 'works' &&
        typeof targetShelf === 'number' &&
        typeof state.galleryController.goToShelf === 'function'
      ) {
        state.galleryController.goToShelf(targetShelf, true);
      }
      navHistory.suppressStationHistory = true;
      try {
        await state.galleryController.activate(station);
      } finally {
        navHistory.suppressStationHistory = false;
      }
      if (transitionId !== state.stageTransitionId) return;
      if (waitForBackdrop && typeof state.galleryController.whenBackdropReady === 'function') {
        await state.galleryController.whenBackdropReady(1500);
        if (transitionId !== state.stageTransitionId) return;
      }
    }

    if (openWorkId) {
      openWorkPreview(openWorkId, null, {
        instant: instantPreview,
        preserveScrollMemory,
        skipHistorySync: Boolean(skipHistorySync),
      });
    } else if (openHonourId) {
      openHonourPreview(openHonourId, null, {
        instant: instantPreview,
        preserveScrollMemory,
        skipHistorySync: Boolean(skipHistorySync),
      });
    } else {
      clearArticleScrollMemory();
      if (openEnvelope && station === 'contact') {
        setEnvelopeOpenSilently(true);
      }
      if (!skipHistorySync) {
        if (station === 'overview') {
          navHistory.pushForward(1, 'pavilion', '#pavilion', { station: 'overview' });
        } else if (openEnvelope && station === 'contact') {
          navHistory.pushForward(3, 'contact-envelope', '#contact/email', { station: 'contact' });
        } else {
          navHistory.pushForward(2, 'station', hashForStation(station), {
            station,
            shelf: station === 'works' ? getCurrentShelf() : null,
          });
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
    openHonourId = null,
    openEnvelope = false,
    targetShelf = null,
    instantPreview = false,
    preserveScrollMemory = false,
    waitForBackdrop = false,
    skipHistorySync = false,
  } = {}) {
    if (state.stage === 'entering' || state.stage === 'gallery') {
      if (state.stage === 'gallery' && targetStation && state.galleryController) {
        if (!openWorkId && !openHonourId) {
          closeWorkPreview(instant, { skipHistorySync: true });
          clearArticleScrollMemory();
        }
        if (!openEnvelope && isEmailEnvelopeOpen()) {
          setEnvelopeOpenSilently(false);
        }
        if (
          targetStation === 'works' &&
          !openWorkId &&
          typeof targetShelf === 'number' &&
          typeof state.galleryController.goToShelf === 'function'
        ) {
          state.galleryController.goToShelf(targetShelf, true);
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
        } else if (openHonourId) {
          openHonourPreview(openHonourId, null, {
            instant: instantPreview,
            preserveScrollMemory,
            skipHistorySync,
          });
        } else if (openEnvelope && targetStation === 'contact') {
          if (skipHistorySync) {
            setEnvelopeOpenSilently(true);
          } else {
            state.galleryController.setEmailEnvelopeOpen(true);
          }
        }
      }
      return Promise.resolve();
    }

    cancelTransition();
    const myTransitionId = ++state.stageTransitionId;

    if (!skipHistorySync) {
      if (openWorkId) {
        const found = findWorkAndMode(openWorkId);
        const workKey = found ? (found.work.slug || found.work.id) : openWorkId;
        navHistory.pushForward(3, 'work-preview', `#work/${encodeURIComponent(workKey)}`, {
          station: 'works',
          slug: workKey,
          worksMode: found ? found.mode : state.worksMode,
        });
      } else if (openHonourId) {
        const honours = (state.data && Array.isArray(state.data.honours)) ? state.data.honours : [];
        const matched = honours.find((h) => h.id === openHonourId || h.slug === openHonourId);
        const honourKey = matched ? (matched.slug || matched.id) : openHonourId;
        navHistory.pushForward(3, 'honour-preview', `#honour/${encodeURIComponent(honourKey)}`, {
          station: 'honours',
          slug: honourKey,
        });
      } else if (openEnvelope && targetStation === 'contact') {
        navHistory.pushForward(3, 'contact-envelope', '#contact/email', { station: 'contact' });
      } else if (targetStation && targetStation !== 'overview') {
        navHistory.pushForward(2, 'station', hashForStation(targetStation), {
          station: targetStation,
          shelf: targetStation === 'works' && typeof targetShelf === 'number' ? targetShelf : null,
        });
      } else {
        navHistory.pushForward(1, 'pavilion', '#pavilion', { station: 'overview' });
      }
    }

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
        skipHistorySync: true,
        openHonourId,
        openEnvelope,
        targetShelf,
        transitionId: myTransitionId,
      });
    }

    setStageAttr('entering');
    const DURATION_MS = 1150;
    const startMs = performance.now();

    const step = (now) => {
      if (myTransitionId !== state.stageTransitionId) return;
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
          skipHistorySync: true,
          openHonourId,
          openEnvelope,
          targetShelf,
          transitionId: myTransitionId,
        });
      }
    };

    state.transitionRaf = requestAnimationFrame(step);
    return Promise.resolve();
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

    if (els.enterPortalBtn) {
      els.enterPortalBtn.focus({ preventScroll: true });
    }
    announce('Returned to home');
  }

  function returnToEntrance(instant = false) {
    if (state.stage === 'entrance' || state.stage === 'leaving') return;
    clearArticleScrollMemory();
    state.previewReturnToIndex = null;
    closeWorkPreview(true, { skipHistorySync: true, suppressIndexRestore: true });
    setEnvelopeOpenSilently(false);
    cancelTransition();
    const myTransitionId = ++state.stageTransitionId;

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
      finishReturnEntrance();
      return;
    }

    setStageAttr('leaving');
    const DURATION_MS = 1050;
    const startMs = performance.now();

    const step = (now) => {
      if (myTransitionId !== state.stageTransitionId) return;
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
     Hash Deep Linking & Popstate Synchronization
     ------------------------------------------------------------------------ */
  function resolveRouteFromHash(rawHash) {
    const cleaned = (rawHash || '').replace(/^#/, '').trim();
    const lower = cleaned.toLowerCase();
    if (!lower || lower === 'home' || lower === 'entrance') {
      return {
        stage: 'entrance',
        depth: 0,
        view: 'home',
        station: null,
        openWorkId: null,
        openHonourId: null,
        openEnvelope: false,
      };
    }
    if (lower.startsWith('work/')) {
      const rawId = cleaned.slice(5);
      let id = rawId;
      try {
        id = decodeURIComponent(rawId);
      } catch (_) {}
      return {
        stage: 'gallery',
        depth: 3,
        view: 'work-preview',
        station: 'works',
        openWorkId: id,
        openHonourId: null,
        openEnvelope: false,
      };
    }
    if (lower.startsWith('honour/')) {
      const rawId = cleaned.slice(7);
      let id = rawId;
      try {
        id = decodeURIComponent(rawId);
      } catch (_) {}
      return {
        stage: 'gallery',
        depth: 3,
        view: 'honour-preview',
        station: 'honours',
        openWorkId: null,
        openHonourId: id,
        openEnvelope: false,
      };
    }
    if (lower === 'contact/email') {
      return {
        stage: 'gallery',
        depth: 3,
        view: 'contact-envelope',
        station: 'contact',
        openWorkId: null,
        openHonourId: null,
        openEnvelope: true,
      };
    }
    if (['exhibition', 'works', 'research', 'projects', 'writing'].includes(lower)) {
      return {
        stage: 'gallery',
        depth: 2,
        view: 'station',
        station: 'works',
        openWorkId: null,
        openHonourId: null,
        openEnvelope: false,
      };
    }
    if (['honours', 'awards', 'trophies', 'recognition', 'keynotes'].includes(lower)) {
      return {
        stage: 'gallery',
        depth: 2,
        view: 'station',
        station: 'honours',
        openWorkId: null,
        openHonourId: null,
        openEnvelope: false,
      };
    }
    if (lower === 'about' || lower === 'background') {
      return {
        stage: 'gallery',
        depth: 2,
        view: 'station',
        station: 'about',
        openWorkId: null,
        openHonourId: null,
        openEnvelope: false,
      };
    }
    if (lower === 'contact') {
      return {
        stage: 'gallery',
        depth: 2,
        view: 'station',
        station: 'contact',
        openWorkId: null,
        openHonourId: null,
        openEnvelope: false,
      };
    }
    if (lower === 'pavilion' || lower === 'overview') {
      return {
        stage: 'gallery',
        depth: 1,
        view: 'pavilion',
        station: 'overview',
        openWorkId: null,
        openHonourId: null,
        openEnvelope: false,
      };
    }
    return {
      stage: 'entrance',
      depth: 0,
      view: 'home',
      station: null,
      openWorkId: null,
      openHonourId: null,
      openEnvelope: false,
    };
  }

  function applyHashRoute(instant = false, { fromHashChange = false } = {}) {
    const route = resolveRouteFromHash(window.location.hash);
    if (route.stage === 'entrance') {
      clearArticleScrollMemory();
      if (state.stage !== 'entrance') {
        returnToEntrance(instant);
      }
      if (fromHashChange) {
        navHistory.replaceCurrent(0, 'home', window.location.hash || '#home');
      }
      return;
    }

    enterExhibition({
      instant,
      targetStation: route.station || 'overview',
      openWorkId: route.openWorkId || null,
      openHonourId: route.openHonourId || null,
      openEnvelope: Boolean(route.openEnvelope),
      instantPreview: Boolean(instant && (route.openWorkId || route.openHonourId)),
      preserveScrollMemory: false,
      skipHistorySync: fromHashChange,
    });

    if (fromHashChange) {
      if (route.openWorkId) {
        navHistory.replaceCurrent(3, 'work-preview', window.location.hash, {
          station: 'works',
          slug: route.openWorkId,
        });
      } else if (route.openHonourId) {
        navHistory.replaceCurrent(3, 'honour-preview', window.location.hash, {
          station: 'honours',
          slug: route.openHonourId,
        });
      } else if (route.openEnvelope) {
        navHistory.replaceCurrent(3, 'contact-envelope', window.location.hash || '#contact/email', {
          station: 'contact',
        });
      } else if (route.station === 'overview' || !route.station) {
        navHistory.replaceCurrent(1, 'pavilion', window.location.hash || '#pavilion', {
          station: 'overview',
        });
      } else {
        navHistory.replaceCurrent(2, 'station', window.location.hash, {
          station: route.station,
          shelf: route.station === 'works' ? getCurrentShelf() : null,
        });
      }
    }
  }

  function applySanctuaryState(st) {
    const depth = st.sanctuaryDepth;
    if (depth === 0) {
      if (state.stage === 'entrance') return;
      returnToEntrance(false);
      return;
    }

    if (depth === 1) {
      if (state.stage === 'entrance' || state.stage === 'leaving') {
        enterExhibition({ targetStation: 'overview', skipHistorySync: true });
      } else if (state.previewReturnToIndex) {
        const pendingIndexReturn = state.previewReturnToIndex;
        state.previewReturnToIndex = null;
        if (els.previewOverlay && !els.previewOverlay.hidden) {
          closeWorkPreview(true, { skipHistorySync: true, suppressIndexRestore: true });
        }
        if (isEmailEnvelopeOpen()) {
          setEnvelopeOpenSilently(false);
        }
        restoreEditorialIndexFromPreview(pendingIndexReturn);
      } else {
        if (els.previewOverlay && !els.previewOverlay.hidden) {
          closeWorkPreview(true, { skipHistorySync: true });
        }
        if (isEmailEnvelopeOpen()) {
          setEnvelopeOpenSilently(false);
        }
        if (state.activeStation !== 'overview') {
          goToStationSilently('overview');
        }
      }
      return;
    }

    if (depth === 2) {
      if (state.stage !== 'entrance' && state.stage !== 'leaving' && state.previewReturnToIndex) {
        const pendingIndexReturn = state.previewReturnToIndex;
        state.previewReturnToIndex = null;
        if (els.previewOverlay && !els.previewOverlay.hidden) {
          closeWorkPreview(true, { skipHistorySync: true, suppressIndexRestore: true });
        }
        if (isEmailEnvelopeOpen()) {
          setEnvelopeOpenSilently(false);
        }
        restoreEditorialIndexFromPreview(pendingIndexReturn);
        return;
      }
      const targetStation = st.station || 'works';
      const targetShelf = typeof st.shelf === 'number' ? st.shelf : null;
      const targetMode = targetStation === 'works'
        ? (st.seededFromHash ? (state.worksMode || 'research') : (st.worksMode || state.worksMode || 'research'))
        : null;
      if (targetStation === 'works' && targetMode && state.worksMode !== targetMode) {
        setWorksMode(targetMode, { animated: false, syncHistory: false });
      }
      if (state.stage === 'entrance' || state.stage === 'leaving') {
        enterExhibition({
          targetStation,
          targetShelf,
          skipHistorySync: true,
        });
      } else if (
        (targetStation === 'works' && state.activeStation === 'works' && isWorkPreviewOpen()) ||
        (targetStation === 'honours' && state.activeStation === 'honours' && isWorkPreviewOpen())
      ) {
        if (
          targetStation === 'works' &&
          targetShelf !== null &&
          state.galleryController &&
          typeof state.galleryController.goToShelf === 'function' &&
          getCurrentShelf() !== targetShelf
        ) {
          state.galleryController.goToShelf(targetShelf, true);
        }
        closeWorkPreview(false, { skipHistorySync: true });
      } else if (targetStation === 'contact' && state.activeStation === 'contact' && isEmailEnvelopeOpen()) {
        setEnvelopeOpenSilently(false);
      } else {
        if (els.previewOverlay && !els.previewOverlay.hidden) {
          closeWorkPreview(true, { skipHistorySync: true });
        }
        if (isEmailEnvelopeOpen()) {
          setEnvelopeOpenSilently(false);
        }
        if (
          targetStation === 'works' &&
          targetShelf !== null &&
          state.galleryController &&
          typeof state.galleryController.goToShelf === 'function'
        ) {
          state.galleryController.goToShelf(targetShelf, true);
        }
        if (state.activeStation !== targetStation) {
          goToStationSilently(targetStation);
        }
      }
      return;
    }

    if (depth === 3) {
      if (st.view === 'contact-envelope') {
        if (state.stage === 'gallery' && state.activeStation === 'contact') {
          setEnvelopeOpenSilently(true);
        } else {
          enterExhibition({
            targetStation: 'contact',
            openEnvelope: true,
            skipHistorySync: true,
          });
        }
      } else if (st.view === 'honour-preview') {
        const honourKey = st.slug || resolveRouteFromHash(window.location.hash).openHonourId;
        if (state.stage === 'gallery' && state.activeStation === 'honours') {
          if (honourKey && state.galleryController && typeof state.galleryController.focusHonourById === 'function') {
            state.galleryController.focusHonourById(honourKey);
          }
          openHonourPreview(honourKey, null, { skipHistorySync: true });
        } else {
          enterExhibition({
            targetStation: 'honours',
            openHonourId: honourKey || null,
            skipHistorySync: true,
          });
        }
      } else {
        const workKey = st.slug || resolveRouteFromHash(window.location.hash).openWorkId;
        const found = findWorkAndMode(workKey);
        if (found && state.worksMode !== found.mode) {
          setWorksMode(found.mode, { animated: false, syncHistory: false });
        }
        if (state.stage === 'gallery' && state.activeStation === 'works') {
          if (workKey && state.galleryController && typeof state.galleryController.focusWorkById === 'function') {
            state.galleryController.focusWorkById(workKey);
          }
          openWorkPreview(workKey, null, { skipHistorySync: true });
        } else {
          enterExhibition({
            targetStation: 'works',
            openWorkId: workKey || null,
            skipHistorySync: true,
          });
        }
      }
    }
  }

  function handlePopState(event) {
    if (isEditorialIndexOpen()) {
      closeEditorialIndex({ restoreFocus: false, instant: true });
    }
    navHistory.clearBackFallbackTimer();
    navHistory.markIgnoreHashchange(window.location.hash);

    const st = event && event.state;
    if (st && st.sanctuaryNav && typeof st.sanctuaryDepth === 'number') {
      applySanctuaryState(st);
      return;
    }

    applyHashRoute(false, { fromHashChange: true });
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */
  async function init() {
    let hadReturnTransition = false;
    let returnWorkSlug = '';
    let returnHonourSlug = '';
    try {
      hadReturnTransition = sessionStorage.getItem(RETURN_TRANSITION_KEY) === '1';
      returnWorkSlug = sessionStorage.getItem(RETURN_WORK_KEY) || '';
      returnHonourSlug = sessionStorage.getItem(RETURN_HONOUR_KEY) || '';
      sessionStorage.removeItem(RETURN_TRANSITION_KEY);
      sessionStorage.removeItem(RETURN_WORK_KEY);
      sessionStorage.removeItem(RETURN_HONOUR_KEY);
    } catch (_) {}

    let initialRoute = resolveRouteFromHash(window.location.hash);
    if (hadReturnTransition && returnHonourSlug && !initialRoute.openHonourId && !initialRoute.openWorkId) {
      initialRoute = {
        stage: 'gallery',
        depth: 3,
        view: 'honour-preview',
        station: 'honours',
        openWorkId: null,
        openHonourId: returnHonourSlug,
        openEnvelope: false,
      };
    } else if (hadReturnTransition && returnWorkSlug && !initialRoute.openWorkId && !initialRoute.openHonourId) {
      initialRoute = {
        stage: 'gallery',
        depth: 3,
        view: 'work-preview',
        station: 'works',
        openWorkId: returnWorkSlug,
        openHonourId: null,
        openEnvelope: false,
      };
    }

    navHistory.seedInitialHistory(initialRoute, {
      resolvedWorkKey: initialRoute.openWorkId || '',
      resolvedHonourKey: initialRoute.openHonourId || '',
    });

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
          navHistory.stepBackToDepth(0, () => {
            returnToEntrance(false);
            navHistory.replaceCurrent(0, 'home', '#home');
          });
        }
      });
    }

    if (els.sanctuaryBackBtn) {
      els.sanctuaryBackBtn.addEventListener('click', () => {
        if (state.stage !== 'gallery') return;
        if (state.activeStation === 'overview') {
          requestStepBack();
        } else if (isEmailEnvelopeOpen()) {
          navHistory.stepBackToDepth(1, () => {
            setEnvelopeOpenSilently(false);
            goToStationSilently('overview');
            navHistory.replaceCurrent(1, 'pavilion', '#pavilion', { station: 'overview' });
          });
        } else {
          requestStepBack();
        }
      });
    }

    wireCopyEmailButton(els.contactCopyEmailBtn);

    if (els.contactCloseEmailBtn) {
      els.contactCloseEmailBtn.addEventListener('click', () => {
        if (isEmailEnvelopeOpen()) {
          requestStepBack();
        }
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

    const worksTabs = [els.worksTabResearch, els.worksTabFun].filter(Boolean);
    worksTabs.forEach((tabBtn) => {
      tabBtn.addEventListener('click', () => {
        const mode = tabBtn.dataset.worksMode === 'fun' ? 'fun' : 'research';
        setWorksMode(mode, { animated: true, syncHistory: true });
      });
      tabBtn.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowRight' || e.key === 'ArrowLeft' || e.key === 'Home' || e.key === 'End') {
          e.preventDefault();
          const curIdx = worksTabs.indexOf(tabBtn);
          let nextIdx = curIdx;
          if (e.key === 'ArrowRight') nextIdx = (curIdx + 1) % worksTabs.length;
          else if (e.key === 'ArrowLeft') nextIdx = (curIdx - 1 + worksTabs.length) % worksTabs.length;
          else if (e.key === 'Home') nextIdx = 0;
          else if (e.key === 'End') nextIdx = worksTabs.length - 1;
          const nextTab = worksTabs[nextIdx];
          if (nextTab) {
            const nextMode = nextTab.dataset.worksMode === 'fun' ? 'fun' : 'research';
            setWorksMode(nextMode, { animated: true, syncHistory: true });
            nextTab.focus();
          }
        }
      });
    });

    if (els.pavilionResetViewBtn) {
      els.pavilionResetViewBtn.addEventListener('click', () => {
        if (state.galleryController && typeof state.galleryController.resetView === 'function') {
          state.galleryController.resetView(false);
        }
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
        honoursPlacardsContainer: els.honoursPlacards,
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
        resetViewBtnEl: els.pavilionResetViewBtn,
        prefersReducedMotion,
        onStationChange: (station) => {
          syncStationPanels(station);
          if (station !== 'works' && station !== 'honours') {
            clearArticleScrollMemory();
          }
          if (navHistory.suppressStationHistory) {
            navHistory.suppressStationHistory = false;
          } else if (state.stage === 'gallery' && !isWorkPreviewOpen() && station !== 'overview') {
            navHistory.pushForward(2, 'station', hashForStation(station), {
              station,
              shelf: station === 'works' ? getCurrentShelf() : null,
              worksMode: station === 'works' ? state.worksMode : null,
            });
          }
          announce(`Moved to ${station === 'overview' ? 'Sanctuary Overview' : `${station} station`}`);
        },
        onOpenWork: (workId, triggerEl) => {
          openWorkPreview(workId, triggerEl);
        },
        onOpenHonour: (honourId, triggerEl) => {
          openHonourPreview(honourId, triggerEl);
        },
        onWorkPreviewUpdate: (eased, isOpen, settled) => {
          handleWorkPreviewFrame(eased, isOpen, settled);
        },
        onContactAction: (contactKey) => {
          handleContactAction(contactKey);
        },
        onEmailEnvelopeChange: (isOpen) => {
          if (els.contactUi) {
            els.contactUi.classList.toggle('is-envelope-open', Boolean(isOpen));
          }
          if (navHistory.suppressEnvelopeHistory) {
            navHistory.suppressEnvelopeHistory = false;
          } else if (isOpen && state.stage === 'gallery' && state.activeStation === 'contact') {
            navHistory.pushForward(3, 'contact-envelope', '#contact/email', { station: 'contact' });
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
      if (history.state && history.state.sanctuaryNav) return;
      const route = resolveRouteFromHash(window.location.hash);
      const works = (state.data && Array.isArray(state.data.works)) ? state.data.works : [];
      const funWorks = (state.data && Array.isArray(state.data.funWorks)) ? state.data.funWorks : [];
      const honours = (state.data && Array.isArray(state.data.honours)) ? state.data.honours : [];
      const activeWorkMatches = Boolean(
        route.openWorkId &&
        isWorkPreviewOpen() &&
        state.activePreviewKind === 'work' &&
        state.activeWorkId &&
        (route.openWorkId === state.activeWorkId ||
          works.concat(funWorks).some(
            (w) => (w.id === state.activeWorkId || w.slug === state.activeWorkId) &&
              (w.id === route.openWorkId || w.slug === route.openWorkId)
          ))
      );
      const activeHonourMatches = Boolean(
        route.openHonourId &&
        isWorkPreviewOpen() &&
        state.activePreviewKind === 'honour' &&
        state.activeWorkId &&
        (route.openHonourId === state.activeWorkId ||
          honours.some(
            (h) => (h.id === state.activeWorkId || h.slug === state.activeWorkId) &&
              (h.id === route.openHonourId || h.slug === route.openHonourId)
          ))
      );
      if (
        (route.stage === 'entrance' && state.stage === 'entrance') ||
        (route.stage === 'gallery' &&
          state.stage === 'gallery' &&
          route.station === state.activeStation &&
          ((!route.openWorkId && !route.openHonourId && !route.openEnvelope && !isWorkPreviewOpen() && !isEmailEnvelopeOpen()) ||
            activeWorkMatches ||
            activeHonourMatches ||
            (route.openEnvelope && isEmailEnvelopeOpen())))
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
      if (data && Array.isArray(data.funWorks)) {
        data.funWorks = sortWorksChronologically(data.funWorks);
      }
      if (data && Array.isArray(data.honours)) {
        data.honours = sortWorksChronologically(data.honours);
      }
      state.data = data;

      renderProfileAndHero(data);
      renderAbout(data.about);
      renderContact(data.contact);
      rebuildArchiveRail();

      if (els.worksShelfStep && typeof MutationObserver === 'function') {
        const shelfObserver = new MutationObserver(() => {
          syncArchiveRailUI();
        });
        shelfObserver.observe(els.worksShelfStep, {
          childList: true,
          characterData: true,
          subtree: true,
        });
      }

      if (state.galleryController) {
        state.galleryController.setWorksData(data.works || []);
        if (typeof state.galleryController.setFunWorksData === 'function') {
          state.galleryController.setFunWorksData(data.funWorks || []);
        }
        if (typeof state.galleryController.setHonoursData === 'function') {
          state.galleryController.setHonoursData(data.honours || []);
        }
      }

      if (initialRoute.stage === 'gallery') {
        await finishEnterGallery(
          initialRoute.station || 'overview',
          initialRoute.openWorkId || null,
          {
            instantPreview: Boolean(initialRoute.openWorkId || initialRoute.openHonourId),
            preserveScrollMemory: Boolean(initialRoute.openWorkId || initialRoute.openHonourId),
            waitForBackdrop: Boolean(hadReturnTransition || initialRoute.openWorkId || initialRoute.openHonourId),
            openHonourId: initialRoute.openHonourId || null,
            openEnvelope: Boolean(initialRoute.openEnvelope),
            skipHistorySync: true,
          }
        );
        if (
          initialRoute.openWorkId &&
          history.state &&
          history.state.sanctuaryNav &&
          history.state.sanctuaryDepth === 3
        ) {
          const found = findWorkAndMode(initialRoute.openWorkId);
          const resolvedWorkKey = found ? (found.work.slug || found.work.id) : initialRoute.openWorkId;
          const resolvedMode = found ? found.mode : state.worksMode;
          navHistory.replaceCurrent(
            3,
            'work-preview',
            `#work/${encodeURIComponent(resolvedWorkKey)}`,
            {
              station: 'works',
              slug: resolvedWorkKey,
              shelf: getCurrentShelf(),
              worksMode: resolvedMode,
            }
          );
        } else if (
          initialRoute.openHonourId &&
          history.state &&
          history.state.sanctuaryNav &&
          history.state.sanctuaryDepth === 3
        ) {
          const honours = Array.isArray(data.honours) ? data.honours : [];
          const matched = honours.find(
            (h) => h.id === initialRoute.openHonourId || h.slug === initialRoute.openHonourId
          );
          const resolvedHonourKey = matched ? (matched.slug || matched.id) : initialRoute.openHonourId;
          navHistory.replaceCurrent(
            3,
            'honour-preview',
            `#honour/${encodeURIComponent(resolvedHonourKey)}`,
            {
              station: 'honours',
              slug: resolvedHonourKey,
              shelf: null,
            }
          );
        }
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
