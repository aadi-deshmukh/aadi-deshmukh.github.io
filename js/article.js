'use strict';

(() => {
  const els = {
    srAnnouncer: document.getElementById('sr-announcer'),
    progressBar: document.getElementById('reading-progress-bar'),
    errorBox: document.getElementById('article-error'),
    type: document.getElementById('article-type'),
    date: document.getElementById('article-date'),
    readtime: document.getElementById('article-readtime'),
    title: document.getElementById('article-title'),
    subtitle: document.getElementById('article-subtitle'),
    tags: document.getElementById('article-tags'),
    content: document.getElementById('article-content'),
    obfuscatedEmail: document.getElementById('obfuscated-email'),
    copyEmailBtn: document.getElementById('copy-email-btn'),
    copyBtnText: document.querySelector('#copy-email-btn .copy-btn-text'),
    footerLinks: document.getElementById('footer-links'),
    profileLocation: document.getElementById('profile-location'),
  };

  let emailParts = ['aadityak', 'deshmukh', 'googlemail', 'com'];
  let copyTimer = null;

  function createEl(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (typeof text === 'string') el.textContent = text;
    return el;
  }

  function updateReadingProgress() {
    if (!els.progressBar) return;
    const docEl = document.documentElement;
    const max = Math.max(docEl.scrollHeight - window.innerHeight, 1);
    const pct = Math.max(0, Math.min(100, (window.scrollY / max) * 100));
    els.progressBar.style.width = `${pct.toFixed(2)}%`;
  }

  function renderBlocks(blocks) {
    const frag = document.createDocumentFragment();
    (blocks || []).forEach(block => {
      if (block.type === 'paragraph') {
        frag.append(createEl('p', '', block.text || ''));
      } else if (block.type === 'heading') {
        frag.append(createEl('h2', '', block.text || ''));
      } else if (block.type === 'math') {
        const box = createEl('div', 'math-block');
        const head = createEl('div', 'math-header');
        head.append(createEl('span', '', block.label || 'Equation'));
        box.append(head, createEl('div', 'math-expression', block.expression || ''));
        if (block.caption) {
          box.append(createEl('div', 'math-caption', block.caption));
        }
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
      const anchors = profile.links.map(link => {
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

  async function init() {
    window.addEventListener('scroll', updateReadingProgress, { passive: true });
    window.addEventListener('resize', updateReadingProgress, { passive: true });
    if (els.copyEmailBtn) {
      els.copyEmailBtn.addEventListener('click', copyEmailToClipboard);
    }

    try {
      const response = await fetch('./content.json', { cache: 'no-cache' });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();

      renderFooter(data.profile);

      const params = new URLSearchParams(window.location.search);
      const slug = params.get('slug');
      const writing = Array.isArray(data.writing) ? data.writing : [];
      const article =
        writing.find(w => w.slug === slug && w.readable) ||
        writing.find(w => w.readable) ||
        writing[0];

      if (!article) {
        throw new Error('No readable article found in content.json');
      }

      document.title = `${article.title} — Aaditya Deshmukh`;
      if (els.type) els.type.textContent = article.type || 'Note';
      if (els.date) els.date.textContent = article.date || '';
      if (els.readtime) els.readtime.textContent = article.readTime || article.status || '';
      if (els.title) els.title.textContent = article.title || '';
      if (els.subtitle) els.subtitle.textContent = article.subtitle || article.excerpt || '';
      if (els.tags) {
        const tagEls = (article.tags || []).map(tag => createEl('span', 'mono-tag', tag));
        els.tags.replaceChildren(...tagEls);
      }
      if (els.content) {
        els.content.replaceChildren(renderBlocks(article.body));
      }

      updateReadingProgress();
    } catch (err) {
      if (els.errorBox) {
        els.errorBox.hidden = false;
        els.errorBox.textContent =
          'Unable to load article content. Please serve this site over HTTP (for example, python3 -m http.server).';
      }
      console.error('Failed to load article:', err);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
