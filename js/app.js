'use strict';

(() => {
  const TAB_ORDER = ['overview', 'research', 'projects', 'background'];
  const TAB_ALIASES = {
    'projects-and-engineering': 'projects',
    'research-and-writing': 'research',
  };

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  const state = {
    data: null,
    activeTab: 'overview',
    activeResearchTag: null,
    emailParts: null,
    phaseController: null,
    cmdkItems: [],
    cmdkFiltered: [],
    cmdkSelectedIndex: 0,
    lastFocusedElement: null,
  };

  const els = {
    srAnnouncer: document.getElementById('sr-announcer'),
    loadError: document.getElementById('load-error'),
    profileStatus: document.getElementById('profile-status'),
    profileLocation: document.getElementById('profile-location'),
    profileName: document.getElementById('profile-name'),
    profileTagline: document.getElementById('profile-tagline'),
    headerLinks: document.getElementById('header-links'),
    footerLinks: document.getElementById('footer-links'),
    tabBar: document.querySelector('.tab-bar'),
    tabIndicator: document.getElementById('tab-indicator'),
    tabs: Array.from(document.querySelectorAll('.tab-btn')),
    panels: Array.from(document.querySelectorAll('.tab-panel')),
    countResearch: document.getElementById('count-research'),
    countProjects: document.getElementById('count-projects'),
    overviewHeadline: document.getElementById('overview-headline'),
    overviewParagraphs: document.getElementById('overview-paragraphs'),
    overviewPillars: document.getElementById('overview-pillars'),
    researchFilterBar: document.getElementById('research-filter-bar'),
    researchList: document.getElementById('research-list'),
    projectsGrid: document.getElementById('projects-grid'),
    backgroundList: document.getElementById('background-list'),
    obfuscatedEmail: document.getElementById('obfuscated-email'),
    copyEmailBtn: document.getElementById('copy-email-btn'),
    copyBtnText: document.querySelector('#copy-email-btn .copy-btn-text'),
    phaseCanvas: document.getElementById('phase-canvas'),
    phaseReadout: document.getElementById('phase-readout'),
    phaseToggle: document.getElementById('phase-toggle'),
    regimeButtons: Array.from(document.querySelectorAll('.pill-btn[data-regime]')),
    cmdkTrigger: document.getElementById('cmdk-trigger'),
    cmdkBackdrop: document.getElementById('cmdk-backdrop'),
    cmdkInput: document.getElementById('cmdk-input'),
    cmdkResults: document.getElementById('cmdk-results'),
    cmdkClose: document.getElementById('cmdk-close'),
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

  function resolveTabName(raw) {
    if (!raw) return 'overview';
    const cleaned = raw.replace(/^#/, '').trim().toLowerCase();
    const mapped = TAB_ALIASES[cleaned] || cleaned;
    return TAB_ORDER.includes(mapped) ? mapped : 'overview';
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

  /* ------------------------------------------------------------------------
     Content Rendering (Single Source of Truth: content.json)
     ------------------------------------------------------------------------ */
  function renderProfile(profile) {
    if (!profile) return;
    document.title = `${profile.name} — ${profile.tagline}`;
    els.profileName.textContent = profile.name || '';
    els.profileTagline.textContent = profile.tagline || '';
    els.profileStatus.textContent = profile.status || '';
    els.profileLocation.textContent = profile.location || '';

    const links = Array.isArray(profile.links) ? profile.links : [];
    els.headerLinks.replaceChildren(...links.map(link => createExternalAnchor(link)));
    els.footerLinks.replaceChildren(...links.map(link => createExternalAnchor(link)));

    if (Array.isArray(profile.emailParts) && profile.emailParts.length === 4) {
      state.emailParts = profile.emailParts;
      const [user, last, domain, tld] = profile.emailParts;
      els.obfuscatedEmail.textContent = `${user} (dot) ${last} (at) ${domain} (dot) ${tld}`;
    }
  }

  function renderOverview(overview) {
    if (!overview) return;
    els.overviewHeadline.textContent = overview.headline || '';

    const paragraphs = (overview.paragraphs || []).map(text => createEl('p', '', text));
    els.overviewParagraphs.replaceChildren(...paragraphs);

    const pillars = (overview.pillars || []).map(pillar => {
      const card = createEl('article', 'pillar-card');
      card.append(
        createEl('span', 'pillar-index', pillar.number || ''),
        createEl('h3', '', pillar.title || ''),
        createEl('p', '', pillar.summary || '')
      );
      return card;
    });
    els.overviewPillars.replaceChildren(...pillars);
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
    const fullList = Array.isArray(entries) ? entries : [];
    const activeTag = state.activeResearchTag;
    const indexedList = fullList
      .map((entry, originalIndex) => ({ entry, originalIndex }))
      .filter(({ entry }) => !activeTag || (entry.tags || []).includes(activeTag));

    els.countResearch.textContent = fullList.length ? String(fullList.length) : '';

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
    const list = Array.isArray(projects) ? projects : [];
    els.countProjects.textContent = list.length ? String(list.length) : '';

    const nodes = list.map(project => {
      const card = createEl('article', 'project-card');
      const top = createEl('div');

      const meta = createEl('div', 'project-meta');
      meta.append(
        createEl('span', 'project-year', project.year || ''),
        createEl('span', 'project-category', project.category || '')
      );

      top.append(
        meta,
        createEl('h3', 'project-title', project.title || ''),
        createEl('p', 'project-summary', project.summary || '')
      );

      const footer = createEl('div', 'project-footer');
      footer.append(renderTags(project.tags));

      if (Array.isArray(project.links) && project.links.length > 0) {
        const linkRow = createEl('div', 'project-links');
        project.links.forEach(link => {
          linkRow.append(createExternalAnchor(link, 'drawer-link-pill'));
        });
        footer.append(linkRow);
      }

      card.append(top, footer);
      return card;
    });

    els.projectsGrid.replaceChildren(...nodes);
  }

  function renderBackground(items) {
    const list = Array.isArray(items) ? items : [];
    const nodes = list.map(item => {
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

    els.backgroundList.replaceChildren(...nodes);
  }

  /* ------------------------------------------------------------------------
     Tabbed Navigation + Animated Sliding Indicator + Hash Routing
     ------------------------------------------------------------------------ */
  function updateTabIndicator(targetTab, instant = false) {
    if (!targetTab || !els.tabIndicator) return;
    if (instant) {
      els.tabIndicator.classList.add('is-instant');
    }
    const left = targetTab.offsetLeft;
    const width = targetTab.offsetWidth;
    els.tabIndicator.style.transform = `translateX(${left}px)`;
    els.tabIndicator.style.width = `${width}px`;
    if (instant) {
      // Force layout before removing instant class so future transitions animate smoothly.
      void els.tabIndicator.offsetWidth;
      els.tabIndicator.classList.remove('is-instant');
    }
  }

  function activateTab(tabName, options = {}) {
    const {
      updateHash = true,
      pushHistory = false,
      focusTab = false,
      instantIndicator = false,
    } = options;

    const resolved = resolveTabName(tabName);
    const targetTab = els.tabs.find(t => t.dataset.tab === resolved) || els.tabs[0];
    state.activeTab = resolved;

    els.tabs.forEach(tab => {
      const selected = tab.dataset.tab === resolved;
      tab.setAttribute('aria-selected', selected ? 'true' : 'false');
      tab.tabIndex = selected ? 0 : -1;
    });

    els.panels.forEach(panel => {
      const match = panel.id === `panel-${resolved}`;
      panel.hidden = !match;
      panel.classList.toggle('is-active', match);
    });

    updateTabIndicator(targetTab, instantIndicator);

    if (els.tabBar && els.tabBar.scrollWidth > els.tabBar.clientWidth) {
      targetTab.scrollIntoView({
        inline: 'nearest',
        block: 'nearest',
        behavior: prefersReducedMotion.matches ? 'auto' : 'smooth',
      });
    }

    if (focusTab) {
      targetTab.focus();
    }

    if (updateHash) {
      const nextHash = `#${resolved}`;
      if (window.location.hash !== nextHash) {
        if (pushHistory) {
          history.pushState(null, '', nextHash);
        } else {
          history.replaceState(null, '', nextHash);
        }
      }
    }

    if (state.phaseController) {
      state.phaseController.setTabVisibility(resolved === 'overview');
    }
  }

  function setupTabs() {
    els.tabs.forEach((tab, idx) => {
      tab.addEventListener('click', () => {
        activateTab(tab.dataset.tab, { updateHash: true, pushHistory: true });
      });

      tab.addEventListener('keydown', e => {
        let nextIndex = null;
        if (e.key === 'ArrowRight') {
          nextIndex = (idx + 1) % els.tabs.length;
        } else if (e.key === 'ArrowLeft') {
          nextIndex = (idx - 1 + els.tabs.length) % els.tabs.length;
        } else if (e.key === 'Home') {
          nextIndex = 0;
        } else if (e.key === 'End') {
          nextIndex = els.tabs.length - 1;
        }

        if (nextIndex !== null) {
          e.preventDefault();
          const nextTab = els.tabs[nextIndex];
          activateTab(nextTab.dataset.tab, {
            updateHash: true,
            pushHistory: true,
            focusTab: true,
          });
        }
      });
    });

    document.querySelectorAll('[data-jump]').forEach(btn => {
      btn.addEventListener('click', () => {
        activateTab(btn.dataset.jump, { updateHash: true, pushHistory: true });
        window.scrollTo({ top: 0, behavior: prefersReducedMotion.matches ? 'auto' : 'smooth' });
      });
    });

    window.addEventListener('hashchange', () => {
      activateTab(window.location.hash, { updateHash: false });
    });

    if ('ResizeObserver' in window && els.tabBar) {
      const ro = new ResizeObserver(() => {
        const active = els.tabs.find(t => t.dataset.tab === state.activeTab);
        updateTabIndicator(active, true);
      });
      ro.observe(els.tabBar);
    }

    window.addEventListener('resize', () => {
      const active = els.tabs.find(t => t.dataset.tab === state.activeTab);
      updateTabIndicator(active, true);
    });

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        const active = els.tabs.find(t => t.dataset.tab === state.activeTab);
        updateTabIndicator(active, true);
      });
    }

    const initialTab = window.location.hash ? resolveTabName(window.location.hash) : 'overview';
    activateTab(initialTab, {
      updateHash: Boolean(window.location.hash),
      pushHistory: false,
      instantIndicator: true,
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

    if (copied) {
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
      els.copyBtnText.textContent = 'Select text';
      clearTimeout(copyResetTimer);
      copyResetTimer = setTimeout(() => {
        els.copyBtnText.textContent = 'Copy';
      }, 2200);
    }
  }

  /* ------------------------------------------------------------------------
     Command Palette (Cmd+K / Ctrl+K)
     ------------------------------------------------------------------------ */
  function buildCommandItems(data) {
    const items = [
      { id: 'tab-overview', group: 'Sections', title: 'Overview', kind: 'Tab', run: () => activateTab('overview', { pushHistory: true }) },
      { id: 'tab-research', group: 'Sections', title: 'Research & Writing', kind: 'Tab', run: () => activateTab('research', { pushHistory: true }) },
      { id: 'tab-projects', group: 'Sections', title: 'Projects & Engineering', kind: 'Tab', run: () => activateTab('projects', { pushHistory: true }) },
      { id: 'tab-background', group: 'Sections', title: 'Background & Experience', kind: 'Tab', run: () => activateTab('background', { pushHistory: true }) },
    ];

    getUniqueResearchTags(data.research).forEach((tag, idx) => {
      items.push({
        id: `tag-${idx}`,
        group: 'Filter Research by Tag',
        title: `Filter: ${tag}`,
        kind: 'Tag',
        keywords: `filter tag research ${tag}`,
        run: () => {
          activateTab('research', { pushHistory: true });
          state.activeResearchTag = null;
          setResearchTagFilter(tag);
        },
      });
    });

    (data.research || []).forEach((entry, idx) => {
      items.push({
        id: `res-${idx}`,
        group: 'Research & Projects',
        title: entry.title,
        kind: 'Research',
        keywords: `${entry.venue} ${(entry.tags || []).join(' ')}`,
        run: () => {
          activateTab('research', { pushHistory: true });
          if (state.activeResearchTag !== null) {
            setResearchTagFilter(null);
          }
          const targetItem = document.getElementById(`research-entry-${idx}`);
          if (targetItem) {
            const trigger = targetItem.querySelector('.research-trigger');
            if (trigger) toggleResearchDrawer(targetItem, trigger, true);
            targetItem.scrollIntoView({ behavior: prefersReducedMotion.matches ? 'auto' : 'smooth', block: 'nearest' });
          }
        },
      });
    });

    (data.projects || []).forEach((proj, idx) => {
      items.push({
        id: `proj-${idx}`,
        group: 'Research & Projects',
        title: proj.title,
        kind: 'Project',
        keywords: `${proj.category} ${(proj.tags || []).join(' ')}`,
        run: () => {
          activateTab('projects', { pushHistory: true });
        },
      });
    });

    items.push({
      id: 'action-copy-email',
      group: 'Actions & Links',
      title: 'Copy email address',
      kind: 'Action',
      keywords: 'contact mail email clipboard',
      run: () => {
        copyEmailToClipboard();
      },
    });

    ((data.profile && data.profile.links) || []).forEach((link, idx) => {
      items.push({
        id: `link-${idx}`,
        group: 'Actions & Links',
        title: `Open ${link.label}`,
        kind: 'External',
        keywords: `link profile ${link.label}`,
        run: () => {
          window.open(link.url, '_blank', 'noopener,noreferrer');
        },
      });
    });

    state.cmdkItems = items;
  }

  function renderCmdkResults() {
    const query = (els.cmdkInput.value || '').trim().toLowerCase();
    state.cmdkFiltered = state.cmdkItems.filter(item => {
      if (!query) return true;
      const haystack = `${item.title} ${item.kind} ${item.group || ''} ${item.keywords || ''}`.toLowerCase();
      return haystack.includes(query);
    });

    if (state.cmdkSelectedIndex >= state.cmdkFiltered.length) {
      state.cmdkSelectedIndex = Math.max(0, state.cmdkFiltered.length - 1);
    }

    if (state.cmdkFiltered.length === 0) {
      els.cmdkResults.replaceChildren(
        createEl('li', 'cmdk-empty', 'No matching sections, tags, papers, or actions.')
      );
      return;
    }

    const fragment = document.createDocumentFragment();
    let lastGroup = null;
    let selectedEl = null;

    state.cmdkFiltered.forEach((item, idx) => {
      if (item.group && item.group !== lastGroup) {
        lastGroup = item.group;
        const header = createEl('li', 'cmdk-group-label', item.group);
        header.setAttribute('role', 'presentation');
        fragment.append(header);
      }

      const li = createEl('li', 'cmdk-option');
      li.setAttribute('role', 'option');
      const isSelected = idx === state.cmdkSelectedIndex;
      li.setAttribute('aria-selected', isSelected ? 'true' : 'false');
      li.append(
        createEl('span', 'cmdk-option-title', item.title),
        createEl('span', 'cmdk-option-kind', item.kind)
      );
      li.addEventListener('mouseenter', () => {
        if (state.cmdkSelectedIndex !== idx) {
          state.cmdkSelectedIndex = idx;
          els.cmdkResults.querySelectorAll('.cmdk-option').forEach((opt, optIdx) => {
            opt.setAttribute('aria-selected', optIdx === idx ? 'true' : 'false');
          });
        }
      });
      li.addEventListener('click', () => {
        closeCommandPalette();
        item.run();
      });

      if (isSelected) selectedEl = li;
      fragment.append(li);
    });

    els.cmdkResults.replaceChildren(fragment);
    if (selectedEl && typeof selectedEl.scrollIntoView === 'function') {
      selectedEl.scrollIntoView({ block: 'nearest' });
    }
  }

  function openCommandPalette() {
    state.lastFocusedElement = document.activeElement;
    els.cmdkBackdrop.hidden = false;
    els.cmdkInput.value = '';
    state.cmdkSelectedIndex = 0;
    renderCmdkResults();
    requestAnimationFrame(() => {
      els.cmdkInput.focus();
    });
  }

  function closeCommandPalette() {
    if (els.cmdkBackdrop.hidden) return;
    els.cmdkBackdrop.hidden = true;
    if (state.lastFocusedElement && typeof state.lastFocusedElement.focus === 'function') {
      state.lastFocusedElement.focus();
    }
  }

  function setupCommandPalette() {
    if (els.cmdkTrigger) {
      els.cmdkTrigger.addEventListener('click', openCommandPalette);
    }
    if (els.cmdkClose) {
      els.cmdkClose.addEventListener('click', closeCommandPalette);
    }
    if (els.cmdkBackdrop) {
      els.cmdkBackdrop.addEventListener('click', e => {
        if (e.target === els.cmdkBackdrop) closeCommandPalette();
      });
    }
    if (els.cmdkInput) {
      els.cmdkInput.addEventListener('input', () => {
        state.cmdkSelectedIndex = 0;
        renderCmdkResults();
      });

      els.cmdkInput.addEventListener('keydown', e => {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          if (state.cmdkFiltered.length > 0) {
            state.cmdkSelectedIndex = (state.cmdkSelectedIndex + 1) % state.cmdkFiltered.length;
            renderCmdkResults();
          }
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          if (state.cmdkFiltered.length > 0) {
            state.cmdkSelectedIndex =
              (state.cmdkSelectedIndex - 1 + state.cmdkFiltered.length) % state.cmdkFiltered.length;
            renderCmdkResults();
          }
        } else if (e.key === 'Enter') {
          e.preventDefault();
          const chosen = state.cmdkFiltered[state.cmdkSelectedIndex];
          if (chosen) {
            closeCommandPalette();
            chosen.run();
          }
        } else if (e.key === 'Escape') {
          e.preventDefault();
          closeCommandPalette();
        }
      });
    }

    document.addEventListener('keydown', e => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (els.cmdkBackdrop.hidden) {
          openCommandPalette();
        } else {
          closeCommandPalette();
        }
      } else if (e.key === 'Escape' && !els.cmdkBackdrop.hidden) {
        closeCommandPalette();
      } else if (e.key === 'Tab' && !els.cmdkBackdrop.hidden) {
        // Keep focus cycling cleanly inside modal controls
        const focusables = [els.cmdkInput, els.cmdkClose].filter(Boolean);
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
    });
  }

  /* ------------------------------------------------------------------------
     Bootstrap
     ------------------------------------------------------------------------ */
  async function init() {
    setupTabs();
    setupCommandPalette();

    if (els.copyEmailBtn) {
      els.copyEmailBtn.addEventListener('click', copyEmailToClipboard);
    }

    if (typeof window.createAttractorCanvas === 'function') {
      state.phaseController = window.createAttractorCanvas({
        canvas: els.phaseCanvas,
        readoutEl: els.phaseReadout,
        regimeButtons: els.regimeButtons,
        toggleBtn: els.phaseToggle,
        prefersReducedMotion,
      });
      if (state.phaseController) {
        state.phaseController.setTabVisibility(state.activeTab === 'overview');
      }
    }

    try {
      const response = await fetch('./content.json', { cache: 'no-cache' });
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`);
      }
      const data = await response.json();
      state.data = data;

      renderProfile(data.profile);
      renderOverview(data.overview);
      renderResearchFilters(data.research);
      renderResearch(data.research);
      renderProjects(data.projects);
      renderBackground(data.background);
      buildCommandItems(data);

      const activeTabEl = els.tabs.find(t => t.dataset.tab === state.activeTab);
      updateTabIndicator(activeTabEl, true);
    } catch (err) {
      els.loadError.hidden = false;
      els.loadError.textContent =
        'Unable to load content.json. Please serve this site over HTTP (for example, python3 -m http.server) or reload the page.';
      els.profileStatus.textContent = 'Content unavailable';
      console.error('Failed to load content.json:', err);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
