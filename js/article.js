'use strict';

(() => {
  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  if ('scrollRestoration' in history) {
    try {
      history.scrollRestoration = 'manual';
    } catch (_) {}
  }

  const SCROLL_STATE_KEY = 'sanctuaryArticleScrollState';
  const RETURN_TRANSITION_KEY = 'sanctuaryReturnTransition';
  const RETURN_WORK_KEY = 'sanctuaryReturnWork';
  const RETURN_HONOUR_KEY = 'sanctuaryReturnHonour';

  const els = {
    srAnnouncer: document.getElementById('sr-announcer'),
    arrivalVeil: document.getElementById('editorial-arrival-veil'),
    progressBar: document.getElementById('reading-progress-bar'),
    errorBox: document.getElementById('article-error'),
    backSanctuary: document.getElementById('article-back-sanctuary'),
    footerBack: document.getElementById('article-footer-back'),
    headerTitle: document.getElementById('article-header-title'),
    tocToggle: document.getElementById('article-toc-toggle'),
    tocAside: document.getElementById('article-toc-aside'),
    tocNav: document.getElementById('article-toc'),
    hero: document.getElementById('article-hero'),
    type: document.getElementById('article-type'),
    date: document.getElementById('article-date'),
    readtime: document.getElementById('article-readtime'),
    awardBadge: document.getElementById('article-award-badge'),
    title: document.getElementById('article-title'),
    byline: document.getElementById('article-byline'),
    supervisors: document.getElementById('article-supervisors'),
    subtitle: document.getElementById('article-subtitle'),
    tags: document.getElementById('article-tags'),
    abstractSection: document.getElementById('section-abstract'),
    abstractHeading: document.getElementById('abstract-heading'),
    abstractBody: document.getElementById('article-abstract-body'),
    metricsGrid: document.getElementById('article-metrics'),
    externalLinksBar: document.getElementById('article-external-links'),
    externalLinksHeading: document.getElementById('article-coverage-heading'),
    externalLinksPills: document.getElementById('article-coverage-pills'),
    content: document.getElementById('article-content'),
    lightbox: document.getElementById('figure-lightbox'),
    lightboxBackdrop: document.getElementById('lightbox-backdrop'),
    lightboxClose: document.getElementById('lightbox-close-btn'),
    lightboxImg: document.getElementById('lightbox-img'),
    lightboxCaption: document.getElementById('lightbox-caption'),
    obfuscatedEmail: document.getElementById('obfuscated-email'),
    copyEmailBtn: document.getElementById('copy-email-btn'),
    copyBtnText: document.querySelector('#copy-email-btn .copy-btn-text'),
    footerLinks: document.getElementById('footer-links'),
    profileLocation: document.getElementById('profile-location'),
  };

  let emailParts = ['aadityak', 'deshmukh', 'googlemail', 'com'];
  let copyTimer = null;
  let lastLightboxTrigger = null;
  let currentWorkSlug = '';
  let currentWorkId = '';
  let currentCollectionKind = 'work'; // 'work' | 'honour'
  let returnHonourSlug = '';
  let scrollTrackingReady = false;
  let scrollSaveRaf = null;
  let isReturning = false;
  let isNavigatingAwayFromPreview = false;
  let cameFromSanctuary = false;
  let hasReturnSentinel = false;
  let pendingSentinelReturn = false;
  let pendingScrollTargetId = null;

  function isLightboxOpen() {
    return Boolean(els.lightbox && !els.lightbox.hidden);
  }

  function isMobileTocOpen() {
    return Boolean(els.tocAside && els.tocAside.classList.contains('is-mobile-open'));
  }

  const articleNav = {
    backFallbackTimer: null,
    backRequestToken: 0,
    awaitingUiBackToken: 0,

    clearBackFallbackTimer() {
      if (this.backFallbackTimer !== null) {
        clearTimeout(this.backFallbackTimer);
        this.backFallbackTimer = null;
      }
      this.awaitingUiBackToken = 0;
    },

    makeBaseState(slug) {
      return {
        articleBase: true,
        cameFromSanctuary,
        hasReturnSentinel,
        workSlug: slug || currentWorkSlug,
        returnHonourSlug,
      };
    },

    pushOverlay(kind) {
      const cur = history.state;
      if (cur && cur.articleOverlay === kind) return;
      history.pushState(
        {
          articleOverlay: kind,
          cameFromSanctuary,
          hasReturnSentinel,
          workSlug: currentWorkSlug,
          returnHonourSlug,
        },
        '',
        window.location.href
      );
    },

    stepCloseOverlay(kind, fallbackFn) {
      if (this.awaitingUiBackToken !== 0) return;
      const cur = history.state;
      if (cur && cur.articleOverlay === kind) {
        const token = ++this.backRequestToken;
        this.awaitingUiBackToken = token;
        this.backFallbackTimer = setTimeout(() => {
          if (this.awaitingUiBackToken === token) {
            this.awaitingUiBackToken = 0;
            this.backFallbackTimer = null;
            if (typeof fallbackFn === 'function') fallbackFn();
            history.replaceState(this.makeBaseState(), '', window.location.href);
          }
        }, 80);
        history.back();
      } else if (typeof fallbackFn === 'function') {
        fallbackFn();
      }
    },

    seedHistory(slug, arrivedFromSanctuary) {
      let referrerFromSanctuary = false;
      try {
        if (document.referrer) {
          const refUrl = new URL(document.referrer, window.location.href);
          const refPath = refUrl.pathname || '';
          referrerFromSanctuary =
            refUrl.origin === window.location.origin &&
            (refPath === '/' || refPath.endsWith('/') || refPath.endsWith('/index.html'));
        }
      } catch (_) {}

      cameFromSanctuary = Boolean(
        arrivedFromSanctuary === true ||
        (history.state && history.state.cameFromSanctuary) ||
        (referrerFromSanctuary && window.history.length > 1)
      );

      if (cameFromSanctuary) {
        hasReturnSentinel = false;
        history.replaceState(this.makeBaseState(slug), '', window.location.href);
        return;
      }

      hasReturnSentinel = true;
      const cur = history.state;
      if (cur && cur.articleBase && cur.hasReturnSentinel && window.history.length >= 2) {
        history.replaceState(this.makeBaseState(slug), '', window.location.href);
        return;
      }

      history.replaceState(
        { articleSentinel: 'return-preview', workSlug: slug || '', returnHonourSlug },
        '',
        window.location.href
      );
      history.pushState(this.makeBaseState(slug), '', window.location.href);
    },

    resetTransient() {
      this.clearBackFallbackTimer();
      pendingSentinelReturn = false;
      pendingScrollTargetId = null;
    },
  };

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

  function clearArticleScrollMemory() {
    try {
      sessionStorage.removeItem(SCROLL_STATE_KEY);
    } catch (_) {}
  }

  function matchesCurrentWork(saved, slug, id) {
    if (!saved || saved.eligible !== true) return false;
    return Boolean(
      (slug && (saved.work === slug || saved.workId === slug)) ||
      (id && (saved.workId === id || saved.work === id))
    );
  }

  function isPreviewOnlyWork(work) {
    if (!work) return true;
    if (work.previewOnly === true || work.hasFullArticle === false) return true;
    const hasDataUrl = typeof work.articleDataUrl === 'string' && work.articleDataUrl.trim().length > 0;
    const hasBody = Array.isArray(work.body) && work.body.length > 0;
    return !hasDataUrl && !hasBody;
  }

  function saveArticleScrollPosition(force = false) {
    if (isNavigatingAwayFromPreview || !currentWorkSlug) return;
    if (!force && !scrollTrackingReady) return;
    const scrollY = Math.max(0, Math.round(window.scrollY || window.pageYOffset || 0));
    try {
      sessionStorage.setItem(
        SCROLL_STATE_KEY,
        JSON.stringify({
          work: currentWorkSlug,
          workId: currentWorkId || currentWorkSlug,
          scrollY,
          eligible: true,
        })
      );
    } catch (_) {}
  }

  function scheduleScrollSave() {
    if (!scrollTrackingReady || isNavigatingAwayFromPreview || scrollSaveRaf !== null) return;
    scrollSaveRaf = requestAnimationFrame(() => {
      scrollSaveRaf = null;
      saveArticleScrollPosition(false);
    });
  }

  function getReturnTarget(fallbackWorkSlug = '') {
    const effectiveHonourSlug = returnHonourSlug || (currentCollectionKind === 'honour' ? (currentWorkSlug || fallbackWorkSlug) : '');
    if (effectiveHonourSlug) {
      return {
        kind: 'honour',
        slug: effectiveHonourSlug,
        url: `./index.html#honour/${encodeURIComponent(effectiveHonourSlug)}`,
      };
    }
    if (currentCollectionKind === 'honour') {
      return {
        kind: 'honour',
        slug: '',
        url: './index.html#honours',
      };
    }
    const workSlug = currentWorkSlug || fallbackWorkSlug;
    return {
      kind: 'work',
      slug: workSlug,
      url: workSlug ? `./index.html#work/${encodeURIComponent(workSlug)}` : './index.html#works',
    };
  }

  function syncReturnLinks() {
    const target = getReturnTarget();
    if (els.backSanctuary) els.backSanctuary.href = target.url;
    if (els.footerBack) els.footerBack.href = target.url;
  }

  function createEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (typeof text === 'string') el.textContent = text;
    return el;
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

  function renderMathTextInto(container, rawText, { parseEmphasis = true } = {}) {
    const text = String(rawText || '');
    if (!text) return;
    const hasKatex = typeof window.katex !== 'undefined' && typeof window.katex.render === 'function';
    const tokenRe = parseEmphasis
      ? /(\$[^$]+\$)|(`[^`]+`)|\*\*((?:[^*$`]|\$[^$]+\$|`[^`]+`)+?)\*\*|\*((?:[^*$`]|\$[^$]+\$|`[^`]+`)+?)\*|(^|[\s(\["'])_((?:[^_\n$`]|\$[^$]+\$|`[^`]+`)+?)_(?=$|[\s.,;:!?)\]"'])/g
      : /(\$[^$]+\$)|(`[^`]+`)/g;

    let lastIdx = 0;
    let m;
    while ((m = tokenRe.exec(text)) !== null) {
      const leadPrefix = parseEmphasis && m[5] ? m[5] : '';
      const matchStart = m.index + leadPrefix.length;
      if (matchStart > lastIdx) {
        container.append(document.createTextNode(text.slice(lastIdx, matchStart)));
      }
      if (m[1] !== undefined) {
        const latex = m[1].slice(1, -1);
        const span = createEl('span', 'inline-math');
        if (hasKatex) {
          try {
            window.katex.render(latex, span, { displayMode: false, throwOnError: false });
          } catch (_) {
            span.textContent = latex;
          }
        } else {
          span.textContent = latex;
        }
        container.append(span);
      } else if (m[2] !== undefined) {
        container.append(createEl('code', 'inline-code', m[2].slice(1, -1)));
      } else if (parseEmphasis && m[3] !== undefined) {
        const strong = createEl('strong');
        renderMathTextInto(strong, m[3], { parseEmphasis: true });
        container.append(strong);
      } else if (parseEmphasis && (m[4] !== undefined || m[6] !== undefined)) {
        const em = createEl('em');
        renderMathTextInto(em, m[4] !== undefined ? m[4] : m[6], { parseEmphasis: false });
        container.append(em);
      }
      lastIdx = tokenRe.lastIndex;
    }
    if (lastIdx < text.length) {
      container.append(document.createTextNode(text.slice(lastIdx)));
    }
  }

  function updateReadingProgress() {
    if (els.progressBar) {
      const docEl = document.documentElement;
      const max = Math.max(docEl.scrollHeight - window.innerHeight, 1);
      const pct = Math.max(0, Math.min(100, (window.scrollY / max) * 100));
      els.progressBar.style.width = `${pct.toFixed(2)}%`;
    }
    if (els.headerTitle && els.hero) {
      const rect = els.hero.getBoundingClientRect();
      els.headerTitle.classList.toggle('is-visible', rect.bottom < 72);
    }
  }

  function openLightbox(fig, triggerEl) {
    if (!els.lightbox || !els.lightboxImg || !els.lightboxCaption) return;
    lastLightboxTrigger = triggerEl || document.activeElement;
    els.lightboxImg.src = fig.src;
    els.lightboxImg.alt = `${fig.label || 'Figure'}: ${fig.caption || ''}`;
    els.lightboxCaption.replaceChildren();
    const strong = createEl('strong', '', `${fig.label || 'Figure'}: `);
    els.lightboxCaption.append(strong);
    renderMathTextInto(els.lightboxCaption, fig.caption || '');

    els.lightbox.hidden = false;
    document.body.classList.add('is-lightbox-open');
    articleNav.pushOverlay('lightbox');
    if (els.lightboxClose) els.lightboxClose.focus({ preventScroll: true });
  }

  function closeLightboxDom() {
    if (!isLightboxOpen()) return;
    els.lightbox.hidden = true;
    document.body.classList.remove('is-lightbox-open');
    if (els.lightboxImg) els.lightboxImg.src = '';
    if (lastLightboxTrigger && typeof lastLightboxTrigger.focus === 'function') {
      lastLightboxTrigger.focus({ preventScroll: true });
    }
    lastLightboxTrigger = null;
  }

  function closeLightbox({ fromPopstate = false } = {}) {
    if (!isLightboxOpen()) return;
    if (fromPopstate) {
      closeLightboxDom();
    } else {
      articleNav.stepCloseOverlay('lightbox', closeLightboxDom);
    }
  }

  function openMobileToc() {
    if (!els.tocAside) return;
    els.tocAside.classList.add('is-mobile-open');
    if (els.tocToggle) els.tocToggle.setAttribute('aria-expanded', 'true');
    articleNav.pushOverlay('toc');
  }

  function closeMobileTocDom() {
    if (!isMobileTocOpen()) return;
    els.tocAside.classList.remove('is-mobile-open');
    if (els.tocToggle) els.tocToggle.setAttribute('aria-expanded', 'false');
    if (pendingScrollTargetId) {
      const targetId = pendingScrollTargetId;
      pendingScrollTargetId = null;
      history.replaceState(articleNav.makeBaseState(), '', `#${targetId}`);
      const target = document.getElementById(targetId);
      if (target) target.scrollIntoView();
    }
  }

  function closeMobileToc({ fromPopstate = false } = {}) {
    if (!isMobileTocOpen()) return;
    if (fromPopstate) {
      closeMobileTocDom();
    } else {
      articleNav.stepCloseOverlay('toc', closeMobileTocDom);
    }
  }

  function renderEquationBlock(block) {
    const box = createEl('div', 'math-block');
    const head = createEl('div', 'math-header');
    head.append(createEl('span', '', block.label || 'Equation'));
    box.append(head);

    const exprEl = createEl('div', 'math-expression');
    const latex = block.latex || block.expression || '';
    if (typeof window.katex !== 'undefined' && typeof window.katex.render === 'function') {
      try {
        window.katex.render(latex, exprEl, { displayMode: true, throwOnError: false });
      } catch (_) {
        exprEl.textContent = latex;
      }
    } else {
      exprEl.textContent = latex;
    }
    box.append(exprEl);

    if (block.caption) {
      const cap = createEl('div', 'math-caption');
      renderMathTextInto(cap, block.caption);
      box.append(cap);
    }
    return box;
  }

  function renderFigureBlock(block) {
    const isSlide = block.kind === 'slide';
    const fig = createEl('figure', isSlide ? 'article-figure article-figure--slide' : 'article-figure');
    if (block.src) {
      const frameBtn = createEl('button', 'article-figure-frame');
      frameBtn.type = 'button';
      frameBtn.setAttribute('aria-label', `Expand ${block.label || 'figure'}`);
      const img = createEl('img', 'article-figure-img');
      img.src = block.src;
      img.alt = `${block.label || 'Figure'}: ${block.caption || ''}`;
      if (block.width) img.width = block.width;
      if (block.height) img.height = block.height;
      img.loading = 'lazy';
      img.decoding = 'async';
      frameBtn.append(img);
      frameBtn.addEventListener('click', () => openLightbox(block, frameBtn));
      fig.append(frameBtn);
    }
    fig.append(createEl('div', 'article-figure-label', block.label || 'Figure'));
    const cap = createEl('figcaption', 'article-figure-caption');
    renderMathTextInto(cap, block.caption || '');
    fig.append(cap);

    if (Array.isArray(block.takeaways) && block.takeaways.length > 0) {
      const ul = createEl('ul', 'slide-takeaways');
      block.takeaways.forEach((tw) => {
        const li = createEl('li');
        renderMathTextInto(li, tw);
        ul.append(li);
      });
      fig.append(ul);
    }
    return fig;
  }

  function renderListBlock(block, isNested = false) {
    const ordered = Boolean(block && block.ordered);
    const listEl = createEl(
      ordered ? 'ol' : 'ul',
      isNested
        ? (ordered ? 'article-list article-list--nested article-list--ordered' : 'article-list article-list--nested')
        : (ordered ? 'article-list article-list--ordered' : 'article-list')
    );
    (block.items || []).forEach((item) => {
      const li = createEl('li', 'article-list-item');
      const textSpan = createEl('span', 'article-list-text');
      renderMathTextInto(textSpan, item.text || '');
      li.append(textSpan);
      if (Array.isArray(item.children) && item.children.length > 0) {
        li.append(renderListBlock({ ordered: false, items: item.children }, true));
      }
      listEl.append(li);
    });
    return listEl;
  }

  function renderTableBlock(block) {
    const isScrollWrap = block.variant === 'wrap-scroll';
    const wrap = createEl(
      'div',
      isScrollWrap ? 'article-table-wrap article-table-wrap--scroll' : 'article-table-wrap'
    );
    if (block.caption) {
      const captionEl = createEl('div', 'article-table-caption');
      renderMathTextInto(captionEl, block.caption);
      wrap.append(captionEl);
    }
    const tableClass = block.variant === 'compact'
      ? 'article-table article-table--compact'
      : ((block.variant === 'wrap' || isScrollWrap) ? 'article-table article-table--wrap' : 'article-table');
    const table = createEl('table', tableClass);
    if (Array.isArray(block.headers) && block.headers.length > 0) {
      const thead = createEl('thead');
      const tr = createEl('tr');
      block.headers.forEach((h) => {
        const th = createEl('th');
        renderMathTextInto(th, h);
        tr.append(th);
      });
      thead.append(tr);
      table.append(thead);
    }
    if (Array.isArray(block.rows)) {
      const tbody = createEl('tbody');
      block.rows.forEach((row) => {
        const tr = createEl('tr');
        (row || []).forEach((cell) => {
          const td = createEl('td');
          renderMathTextInto(td, cell);
          tr.append(td);
        });
        tbody.append(tr);
      });
      table.append(tbody);
    }
    wrap.append(table);
    return wrap;
  }

  function renderCodeBlock(block) {
    const fig = createEl('figure', 'article-code-block');
    const header = createEl('figcaption', 'article-code-header');
    header.append(createEl('span', 'article-code-label', block.label || 'Code'));
    if (block.language) {
      header.append(createEl('span', 'article-code-lang', String(block.language).toUpperCase()));
    }
    fig.append(header);

    const pre = createEl('pre', 'article-code-pre');
    const code = createEl('code', '', block.code || '');
    pre.append(code);
    fig.append(pre);
    return fig;
  }

  function renderBlocks(blocks) {
    const frag = document.createDocumentFragment();
    (blocks || []).forEach((block) => {
      if (block.type === 'paragraph') {
        const p = createEl('p');
        renderMathTextInto(p, block.text || '');
        frag.append(p);
      } else if (block.type === 'heading') {
        frag.append(createEl('h2', '', block.text || ''));
      } else if (block.type === 'subheading') {
        const isH4 = block.level === 4;
        const subEl = createEl(isH4 ? 'h4' : 'h3', isH4 ? 'dossier-episode-heading' : 'dossier-subheading');
        renderMathTextInto(subEl, block.text || '');
        frag.append(subEl);
      } else if (block.type === 'list') {
        frag.append(renderListBlock(block, false));
      } else if (block.type === 'equation' || block.type === 'math') {
        frag.append(renderEquationBlock(block));
      } else if (block.type === 'figure') {
        frag.append(renderFigureBlock(block));
      } else if (block.type === 'table') {
        frag.append(renderTableBlock(block));
      } else if (block.type === 'code') {
        frag.append(renderCodeBlock(block));
      } else if (block.type === 'callout') {
        const callout = createEl('aside', 'article-callout');
        callout.append(createEl('div', 'article-callout-label', block.label || 'Note'));
        const p = createEl('p');
        renderMathTextInto(p, block.text || '');
        callout.append(p);
        frag.append(callout);
      }
    });
    return frag;
  }

  function renderReferenceItem(ref) {
    const li = createEl('li');
    const text = String(ref.text || '');
    const urlRe = /(https?:\/\/[^\s]+)/g;
    let lastIdx = 0;
    let match;
    while ((match = urlRe.exec(text)) !== null) {
      if (match.index > lastIdx) {
        li.append(document.createTextNode(text.slice(lastIdx, match.index)));
      }
      let rawUrl = match[1];
      let trailing = '';
      if (rawUrl.endsWith('.')) {
        rawUrl = rawUrl.slice(0, -1);
        trailing = '.';
      }
      const a = createEl('a');
      a.href = rawUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      a.textContent = rawUrl;
      li.append(a);
      if (trailing) li.append(document.createTextNode(trailing));
      lastIdx = match.index + match[1].length;
    }
    if (lastIdx < text.length) {
      li.append(document.createTextNode(text.slice(lastIdx)));
    }
    return li;
  }

  function renderStructuredManuscript(article) {
    const frag = document.createDocumentFragment();

    if (Array.isArray(article.sections) && article.sections.length > 0) {
      article.sections.forEach((sec) => {
        const sectionEl = createEl('section', 'article-section');
        sectionEl.id = sec.id || '';

        const tag = sec.level === 3 ? 'h3' : 'h2';
        const heading = createEl(tag);
        if (sec.number && !String(sec.number).startsWith('Appendix')) {
          heading.append(createEl('span', 'sec-num', sec.number));
        }
        renderMathTextInto(heading, sec.title || '');
        sectionEl.append(heading);

        if (Array.isArray(sec.blocks) && sec.blocks.length > 0) {
          sectionEl.append(renderBlocks(sec.blocks));
        }
        frag.append(sectionEl);
      });
    } else if (Array.isArray(article.body) && article.body.length > 0) {
      frag.append(renderBlocks(article.body));
    } else if (article.summary) {
      const p = createEl('p');
      renderMathTextInto(p, article.summary);
      frag.append(p);
    }

    if (Array.isArray(article.acknowledgements) && article.acknowledgements.length > 0) {
      const ackSec = createEl('section', 'article-section');
      ackSec.id = 'section-acknowledgements';
      ackSec.append(createEl('h2', '', 'Acknowledgements'));
      article.acknowledgements.forEach((txt) => {
        const p = createEl('p');
        renderMathTextInto(p, txt);
        ackSec.append(p);
      });
      frag.append(ackSec);
    }

    if (Array.isArray(article.references) && article.references.length > 0) {
      const refSec = createEl('section', 'article-section');
      refSec.id = 'section-references';
      const h2 = createEl('h2');
      const refNum = article.referencesSectionNumber || (article.slug === 'mphys_thesis' ? '7' : '');
      if (refNum) {
        h2.append(createEl('span', 'sec-num', refNum));
      }
      h2.append(document.createTextNode('References'));
      refSec.append(h2);

      const ol = createEl('ol', 'article-references');
      article.references.forEach((ref) => {
        ol.append(renderReferenceItem(ref));
      });
      refSec.append(ol);
      frag.append(refSec);
    }

    const extUrls = new Set(
      (Array.isArray(article.externalLinks) ? article.externalLinks : [])
        .map((l) => (l && typeof l.url === 'string' ? l.url.trim() : ''))
        .filter(Boolean)
    );
    const remainingLinks = (Array.isArray(article.links) ? article.links : []).filter(
      (l) => l && typeof l.url === 'string' && l.url.trim() && !extUrls.has(l.url.trim())
    );
    if (remainingLinks.length > 0) {
      const box = createEl('aside', 'article-callout');
      box.append(createEl('div', 'article-callout-label', 'External Links'));
      const row = createEl('div', 'drawer-links');
      remainingLinks.forEach((link) => {
        const a = createEl('a', 'drawer-link-pill');
        a.href = link.url.trim();
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.textContent = `${link.label} ↗`;
        row.append(a);
      });
      box.append(row);
      frag.append(box);
    }

    return frag;
  }

  function buildToc(article) {
    if (!els.tocNav) return;
    const tocItems = Array.isArray(article.toc) ? article.toc : [];
    if (tocItems.length === 0) {
      if (els.tocAside) els.tocAside.hidden = true;
      if (els.tocToggle) els.tocToggle.hidden = true;
      return;
    }

    const linkMap = new Map();
    const nodes = tocItems.map((item) => {
      const a = createEl('a', item.level === 3 ? 'toc-link toc-link--sub' : 'toc-link');
      a.href = `#${item.id}`;
      a.textContent = item.number && !String(item.number).startsWith('Appendix')
        ? `${item.number} ${item.title}`
        : item.title;
      a.addEventListener('click', (e) => {
        e.preventDefault();
        if (isMobileTocOpen()) {
          pendingScrollTargetId = item.id;
          closeMobileToc();
        } else {
          history.replaceState(articleNav.makeBaseState(), '', `#${item.id}`);
          const target = document.getElementById(item.id);
          if (target) target.scrollIntoView();
        }
      });
      linkMap.set(item.id, a);
      return a;
    });
    els.tocNav.replaceChildren(...nodes);

    if ('IntersectionObserver' in window) {
      const reducedMotionQuery = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
      const observer = new IntersectionObserver(
        (entries) => {
          let lastActive = null;
          entries.forEach((entry) => {
            if (entry.isIntersecting) {
              linkMap.forEach((lnk) => lnk.classList.remove('is-active'));
              const active = linkMap.get(entry.target.id);
              if (active) {
                active.classList.add('is-active');
                lastActive = active;
              }
            }
          });
          if (lastActive && els.tocAside && window.innerWidth >= 1080) {
            const aside = els.tocAside;
            const asideRect = aside.getBoundingClientRect();
            const linkRect = lastActive.getBoundingClientRect();
            const relTop = linkRect.top - asideRect.top;
            const relBottom = linkRect.bottom - asideRect.top;
            if (relTop < 28 || relBottom > aside.clientHeight - 36) {
              const targetScroll = Math.max(0, aside.scrollTop + relTop - aside.clientHeight * 0.35);
              aside.scrollTo({
                top: targetScroll,
                behavior: (reducedMotionQuery && reducedMotionQuery.matches) ? 'auto' : 'smooth',
              });
            }
          }
        },
        { rootMargin: '-18% 0px -68% 0px', threshold: 0 }
      );
      tocItems.forEach((item) => {
        const target = document.getElementById(item.id);
        if (target) observer.observe(target);
      });
    }
  }

  function renderFooter(profile) {
    if (!profile) return;
    if (els.profileLocation) els.profileLocation.textContent = profile.location || 'London, UK';
    if (Array.isArray(profile.emailParts) && profile.emailParts.length === 4) {
      emailParts = profile.emailParts;
      const [user, last, domain, tld] = emailParts;
      if (els.obfuscatedEmail) {
        els.obfuscatedEmail.textContent = `${user} (dot) ${last} (at) ${domain} (dot) ${tld}`;
      }
    }
    if (els.footerLinks && Array.isArray(profile.links)) {
      const anchors = profile.links.map((link) => {
        const a = createEl('a');
        a.href = link.url;
        a.target = '_blank';
        a.rel = 'noopener noreferrer';
        a.append(document.createTextNode(link.label));
        const arrow = createEl('span', 'link-ext', ' ↗');
        arrow.setAttribute('aria-hidden', 'true');
        a.append(arrow);
        return a;
      });
      els.footerLinks.replaceChildren(...anchors);
    }
  }

  async function copyEmailToClipboard() {
    const atChar = String.fromCharCode(64);
    const assembled = `${emailParts[0]}.${emailParts[1]}${atChar}${emailParts[2]}.${emailParts[3]}`;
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
      if (els.srAnnouncer) els.srAnnouncer.textContent = 'Email address copied to clipboard';
      clearTimeout(copyTimer);
      copyTimer = setTimeout(() => {
        els.copyEmailBtn.classList.remove('is-copied');
        els.copyBtnText.textContent = 'Copy';
      }, 2200);
    }
  }

  function navigateBackToSanctuary(e) {
    if (e) e.preventDefault();
    if (isReturning) return;
    isReturning = true;
    saveArticleScrollPosition(true);

    const target = getReturnTarget();
    const targetUrl = target.url;

    try {
      sessionStorage.setItem(RETURN_TRANSITION_KEY, '1');
      if (target.kind === 'honour') {
        if (target.slug) {
          sessionStorage.setItem(RETURN_HONOUR_KEY, target.slug);
        } else {
          sessionStorage.removeItem(RETURN_HONOUR_KEY);
        }
        sessionStorage.removeItem(RETURN_WORK_KEY);
      } else {
        if (target.slug) {
          sessionStorage.setItem(RETURN_WORK_KEY, target.slug);
        } else {
          sessionStorage.removeItem(RETURN_WORK_KEY);
        }
        sessionStorage.removeItem(RETURN_HONOUR_KEY);
      }
    } catch (_) {}

    const performNav = () => {
      if (cameFromSanctuary) {
        let left = false;
        const markLeft = () => { left = true; };
        window.addEventListener('pagehide', markLeft, { once: true });
        history.back();
        setTimeout(() => {
          if (!left) {
            window.removeEventListener('pagehide', markLeft);
            window.location.replace(targetUrl);
          }
        }, 200);
      } else if (hasReturnSentinel) {
        pendingSentinelReturn = true;
        history.back();
        setTimeout(() => {
          if (pendingSentinelReturn) {
            pendingSentinelReturn = false;
            window.location.replace(targetUrl);
          }
        }, 120);
      } else {
        window.location.replace(targetUrl);
      }
    };

    if (prefersReducedMotion.matches || !els.arrivalVeil) {
      performNav();
      return;
    }
    els.arrivalVeil.classList.remove('is-dissolving');
    els.arrivalVeil.classList.add('is-covering');
    setTimeout(performNav, 240);
  }

  function renderExternalLinksBar(barEl, headingEl, pillsEl, links, labelText) {
    if (!barEl || !pillsEl) return;
    const valid = Array.isArray(links)
      ? links.filter((l) => l && typeof l.url === 'string' && l.url.trim() && typeof l.label === 'string' && l.label.trim())
      : [];
    if (valid.length === 0) {
      pillsEl.replaceChildren();
      barEl.hidden = true;
      return;
    }
    if (headingEl) {
      headingEl.textContent = labelText || 'Official event coverage & film';
    }
    const anchors = valid.map((link) => {
      const a = createEl('a', 'article-coverage-pill');
      a.href = link.url.trim();
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      const cleanLabel = link.label.replace(/\s*↗\s*$/, '').trim();
      a.append(document.createTextNode(`${cleanLabel} `));
      const arrow = createEl('span', 'coverage-pill-arrow', '↗');
      arrow.setAttribute('aria-hidden', 'true');
      a.append(arrow);
      return a;
    });
    pillsEl.replaceChildren(...anchors);
    barEl.hidden = false;
  }

  function hydrateArticleHeader(article, profile) {
    if (!article) return;
    if (article.title) {
      document.title = `${article.title} — Aaditya Deshmukh`;
    }
    const awardText = (article.award || '').trim();
    const subLower = String(article.sublabel || '').trim().toLowerCase();
    const showSublabel = article.sublabel && !(awardText && subLower && awardText.toLowerCase().includes(subLower));
    const catText = showSublabel
      ? `${article.category || 'Technical Monograph'} — ${article.sublabel}`
      : (article.category || 'Technical Monograph');
    if (els.type) els.type.textContent = catText;
    if (els.date) els.date.textContent = formatYearOnly(article.date, article.year);
    if (els.readtime) els.readtime.textContent = article.readingTime || '';

    if (els.awardBadge) {
      if (awardText) {
        els.awardBadge.textContent = awardText;
        els.awardBadge.hidden = false;
      } else {
        els.awardBadge.hidden = true;
      }
    }

    if (els.title) els.title.textContent = article.title || '';
    if (els.headerTitle) els.headerTitle.textContent = article.title || '';

    const authorsArr = Array.isArray(article.authors) && article.authors.length > 0
      ? article.authors
      : [(profile && profile.name) || 'Aaditya Deshmukh'];
    if (els.byline) {
      els.byline.textContent = article.venue ? `${authorsArr.join(', ')} — ${article.venue}` : authorsArr.join(', ');
    }
    const creditLine = (article.credits || article.supervisors || '').trim();
    if (els.supervisors) {
      if (creditLine) {
        els.supervisors.textContent = creditLine;
        els.supervisors.hidden = false;
      } else {
        els.supervisors.hidden = true;
      }
    }
    if (els.subtitle) {
      if (!article.sections && article.summary) {
        els.subtitle.textContent = article.summary;
        els.subtitle.hidden = false;
      } else {
        els.subtitle.hidden = true;
      }
    }

    if (els.tags) {
      const tagEls = (article.tags || []).map((tag) => createEl('span', 'mono-tag', tag));
      els.tags.replaceChildren(...tagEls);
    }

    if (els.abstractHeading) {
      els.abstractHeading.textContent = article.abstractLabel || 'Abstract';
    }

    const abstractText = (article.abstract || '').trim();
    if (els.abstractSection && els.abstractBody) {
      if (abstractText) {
        els.abstractBody.replaceChildren();
        renderMathTextInto(els.abstractBody, abstractText);
        els.abstractSection.hidden = false;
      } else {
        els.abstractSection.hidden = true;
      }
    }

    if (els.metricsGrid) {
      const metrics = Array.isArray(article.metrics) ? article.metrics : [];
      if (metrics.length > 0) {
        const cards = metrics.map((m) => {
          const card = createEl('div', 'article-metric-card');
          card.append(
            createEl('span', 'article-metric-label', m.label || ''),
            createEl('strong', 'article-metric-value', m.value || ''),
            createEl('span', 'article-metric-detail', m.detail || '')
          );
          return card;
        });
        els.metricsGrid.replaceChildren(...cards);
        els.metricsGrid.hidden = false;
      } else {
        els.metricsGrid.replaceChildren();
        els.metricsGrid.hidden = true;
      }
    }

    renderExternalLinksBar(
      els.externalLinksBar,
      els.externalLinksHeading,
      els.externalLinksPills,
      article.externalLinks,
      article.externalLinksLabel
    );
  }

  function consumeArrivalContext(idOrSlug) {
    let cameFromSanctuary = false;
    let preload = null;
    let returnHonour = '';
    try {
      cameFromSanctuary = sessionStorage.getItem('sanctuaryEditorialTransition') === '1';
      sessionStorage.removeItem('sanctuaryEditorialTransition');
      returnHonour = sessionStorage.getItem(RETURN_HONOUR_KEY) || '';
      sessionStorage.removeItem(RETURN_HONOUR_KEY);
      const rawPreload = sessionStorage.getItem('sanctuaryEditorialPreload');
      sessionStorage.removeItem('sanctuaryEditorialPreload');
      if (rawPreload) {
        const parsed = JSON.parse(rawPreload);
        if (parsed && (!idOrSlug || parsed.slug === idOrSlug || parsed.id === idOrSlug)) {
          preload = parsed;
        }
      }
    } catch (_) {
      cameFromSanctuary = false;
      preload = null;
      returnHonour = '';
    }
    return { cameFromSanctuary, preload, returnHonour };
  }

  function dissolveArrivalVeil() {
    const hadClass = document.documentElement.classList.contains('has-editorial-arrival');
    if (!hadClass || !els.arrivalVeil || prefersReducedMotion.matches) {
      document.documentElement.classList.remove('has-editorial-arrival');
      return;
    }
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        els.arrivalVeil.classList.add('is-dissolving');
        document.documentElement.classList.remove('has-editorial-arrival');
        setTimeout(() => {
          if (els.arrivalVeil) els.arrivalVeil.classList.remove('is-dissolving');
        }, 520);
      });
    });
  }

  async function init() {
    const params = new URLSearchParams(window.location.search);
    const honourParam = params.get('honour');
    if (honourParam) currentCollectionKind = 'honour';
    const idOrSlug = honourParam || params.get('work') || params.get('id') || params.get('slug');
    const { cameFromSanctuary: arrivedFromSanctuary, preload, returnHonour } = consumeArrivalContext(idOrSlug);

    currentWorkSlug = (preload && (preload.slug || preload.id)) || idOrSlug || '';
    currentWorkId = (preload && preload.id) || '';
    if (preload && preload.returnKind === 'honour' && preload.returnSlug) {
      returnHonourSlug = preload.returnSlug;
    } else if (arrivedFromSanctuary && returnHonour) {
      returnHonourSlug = returnHonour;
    } else if (history.state && history.state.returnHonourSlug) {
      returnHonourSlug = history.state.returnHonourSlug;
    } else {
      returnHonourSlug = '';
    }
    syncReturnLinks();
    articleNav.seedHistory(currentWorkSlug, arrivedFromSanctuary);

    if (preload) {
      if (preload.profile) renderFooter(preload.profile);
      hydrateArticleHeader(preload, preload.profile);
    }

    window.addEventListener('pageshow', (e) => {
      if (e && e.persisted) {
        articleNav.resetTransient();
        isReturning = false;
        isNavigatingAwayFromPreview = false;
        document.documentElement.classList.remove('has-editorial-arrival');
        if (els.arrivalVeil) {
          els.arrivalVeil.classList.remove('is-covering', 'is-dissolving');
        }
      }
    });

    window.addEventListener('popstate', (event) => {
      articleNav.clearBackFallbackTimer();
      if (isLightboxOpen()) {
        closeLightbox({ fromPopstate: true });
        return;
      }
      if (isMobileTocOpen()) {
        closeMobileToc({ fromPopstate: true });
        return;
      }
      const st = event && event.state;
      if (st && st.articleSentinel === 'return-preview') {
        pendingSentinelReturn = false;
        isReturning = true;
        saveArticleScrollPosition(true);
        if (!returnHonourSlug && st.returnHonourSlug) {
          returnHonourSlug = st.returnHonourSlug;
        }
        const target = getReturnTarget(st.workSlug || '');
        try {
          sessionStorage.setItem(RETURN_TRANSITION_KEY, '1');
          if (target.kind === 'honour') {
            if (target.slug) {
              sessionStorage.setItem(RETURN_HONOUR_KEY, target.slug);
            } else {
              sessionStorage.removeItem(RETURN_HONOUR_KEY);
            }
            sessionStorage.removeItem(RETURN_WORK_KEY);
          } else {
            if (target.slug) {
              sessionStorage.setItem(RETURN_WORK_KEY, target.slug);
            } else {
              sessionStorage.removeItem(RETURN_WORK_KEY);
            }
            sessionStorage.removeItem(RETURN_HONOUR_KEY);
          }
        } catch (_) {}
        window.location.replace(target.url);
      }
    });

    window.addEventListener('pagehide', () => {
      if (!isNavigatingAwayFromPreview && scrollTrackingReady && currentWorkSlug) {
        saveArticleScrollPosition(true);
      }
    });

    window.addEventListener(
      'scroll',
      () => {
        updateReadingProgress();
        scheduleScrollSave();
      },
      { passive: true }
    );
    window.addEventListener('resize', updateReadingProgress, { passive: true });
    if (els.copyEmailBtn) els.copyEmailBtn.addEventListener('click', copyEmailToClipboard);
    if (els.backSanctuary) els.backSanctuary.addEventListener('click', navigateBackToSanctuary);
    if (els.footerBack) els.footerBack.addEventListener('click', navigateBackToSanctuary);
    document.querySelectorAll('.article-brand-mark, .article-secondary-link').forEach((linkEl) => {
      linkEl.addEventListener('click', () => {
        isNavigatingAwayFromPreview = true;
        clearArticleScrollMemory();
        try {
          sessionStorage.removeItem(RETURN_TRANSITION_KEY);
          sessionStorage.removeItem(RETURN_WORK_KEY);
          sessionStorage.removeItem(RETURN_HONOUR_KEY);
        } catch (_) {}
      });
    });
    if (els.lightboxBackdrop) els.lightboxBackdrop.addEventListener('click', () => closeLightbox());
    if (els.lightboxClose) els.lightboxClose.addEventListener('click', () => closeLightbox());

    if (els.tocToggle && els.tocAside) {
      els.tocToggle.addEventListener('click', () => {
        if (isMobileTocOpen()) {
          closeMobileToc();
        } else {
          openMobileToc();
        }
      });
    }

    function handleArticleEscape({ fromPopstate = false } = {}) {
      if (isLightboxOpen()) {
        closeLightbox({ fromPopstate });
        return true;
      }
      if (isMobileTocOpen()) {
        closeMobileToc({ fromPopstate });
        return true;
      }
      if (!fromPopstate) {
        navigateBackToSanctuary();
        return true;
      }
      return false;
    }

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        handleArticleEscape({ fromPopstate: false });
      }
    });

    try {
      const response = await fetch('./content.json', { cache: 'no-cache' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      renderFooter(data.profile);

      const works = Array.isArray(data.works) ? data.works : [];
      const funWorks = Array.isArray(data.funWorks) ? data.funWorks : [];
      const honours = Array.isArray(data.honours) ? data.honours : [];
      let baseWork = null;
      if (honourParam) {
        baseWork = honours.find((h) => h.slug === idOrSlug || h.id === idOrSlug) || null;
        if (baseWork) currentCollectionKind = 'honour';
      }
      if (!baseWork) {
        baseWork = works.find((w) => w.slug === idOrSlug || w.id === idOrSlug)
          || funWorks.find((w) => w.slug === idOrSlug || w.id === idOrSlug)
          || null;
      }
      if (!baseWork && idOrSlug) {
        baseWork = honours.find((h) => h.slug === idOrSlug || h.id === idOrSlug) || null;
        if (baseWork) currentCollectionKind = 'honour';
      }
      if (!baseWork) {
        baseWork = works[0] || honours[0];
      }
      if (!baseWork) throw new Error('No work entry found in content.json');

      if (isPreviewOnlyWork(baseWork)) {
        const workKey = baseWork.slug || baseWork.id;
        const hashPrefix = currentCollectionKind === 'honour' ? 'honour' : 'work';
        const fallbackHash = currentCollectionKind === 'honour' ? 'honours' : 'works';
        const redirectTarget = workKey
          ? `./index.html#${hashPrefix}/${encodeURIComponent(workKey)}`
          : `./index.html#${fallbackHash}`;
        try {
          sessionStorage.setItem(RETURN_TRANSITION_KEY, '1');
          if (workKey) sessionStorage.setItem(RETURN_WORK_KEY, workKey);
        } catch (_) {}
        if (els.tocAside) els.tocAside.hidden = true;
        if (els.tocToggle) els.tocToggle.hidden = true;
        if (els.errorBox) {
          els.errorBox.hidden = false;
          els.errorBox.replaceChildren(
            document.createTextNode(
              `${baseWork.title || 'This work'} is available as a sanctuary preview only. `
            ),
            (() => {
              const a = createEl('a', '', 'Return to Sanctuary Preview →');
              a.href = redirectTarget;
              return a;
            })()
          );
        }
        if (hasReturnSentinel) {
          pendingSentinelReturn = true;
          history.back();
          setTimeout(() => {
            if (pendingSentinelReturn) {
              pendingSentinelReturn = false;
              window.location.replace(redirectTarget);
            }
          }, 100);
        } else {
          window.location.replace(redirectTarget);
        }
        return;
      }

      currentWorkSlug = baseWork.slug || baseWork.id || idOrSlug || '';
      currentWorkId = baseWork.id || currentWorkSlug;
      syncReturnLinks();
      if (!history.state || !history.state.articleOverlay) {
        history.replaceState(articleNav.makeBaseState(currentWorkSlug), '', window.location.href);
      }

      const savedScroll = readArticleScrollMemory();
      let restoreY = 0;
      if (savedScroll && matchesCurrentWork(savedScroll, currentWorkSlug, currentWorkId)) {
        if (!window.location.hash && Number.isFinite(savedScroll.scrollY) && savedScroll.scrollY > 0) {
          restoreY = Math.round(savedScroll.scrollY);
        }
      } else {
        clearArticleScrollMemory();
      }

      let article = { ...baseWork };
      if (baseWork.articleDataUrl) {
        const detailResp = await fetch(baseWork.articleDataUrl, { cache: 'no-cache' });
        if (detailResp.ok) {
          const detailJson = await detailResp.json();
          article = { ...article, ...detailJson };
        }
      }

      hydrateArticleHeader(article, data.profile);

      if (els.content) {
        els.content.replaceChildren(renderStructuredManuscript(article));
      }
      buildToc(article);

      if (!window.location.hash) {
        window.scrollTo({ top: restoreY, left: 0, behavior: 'auto' });
        await new Promise((resolve) => requestAnimationFrame(resolve));
        const maxY = Math.max(0, document.documentElement.scrollHeight - window.innerHeight);
        const clampedY = Math.min(restoreY, maxY);
        if (Math.abs(window.scrollY - clampedY) > 2) {
          window.scrollTo({ top: clampedY, left: 0, behavior: 'auto' });
        }
      }

      updateReadingProgress();
      scrollTrackingReady = true;
      saveArticleScrollPosition(false);
    } catch (err) {
      if (els.errorBox) {
        els.errorBox.hidden = false;
        els.errorBox.textContent =
          'Unable to load editorial manuscript. Please serve this site over HTTP (for example, python3 -m http.server).';
      }
      console.error('Failed to load manuscript:', err);
    } finally {
      scrollTrackingReady = true;
      dissolveArrivalVeil();
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
