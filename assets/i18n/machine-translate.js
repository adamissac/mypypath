/* Machine translation of whatever PyPath has not translated yet, on the
 * student's own device, with the browser's built-in Translator API.
 *
 * PyPath ships its own translations (assets/i18n/pages/<locale>/), but only
 * the site's shell is covered so far: lessons and unit pages were 50-90%
 * English in every language. Finishing them through the Azure pipeline
 * (scripts/translate-i18n.mjs) is a budget decision; this makes every page
 * readable meanwhile, at no cost.
 *
 * Rules:
 *   - Shipped translations always win. Anything PyPath translated carries
 *     lang="<locale>" and is left alone; only text still marked English
 *     (runtime.js marks <main> lang="en") is sent to the translator.
 *   - Code is never translated: the same exclusions as the page translator,
 *     plus anything that looks like an identifier or a call.
 *   - Nothing leaves the device. The Translator API runs on-device; there is
 *     no network call and no key.
 *   - Before PyPath switches language, every machine-translated text node gets
 *     its original back, so the page translator finds the text it expects.
 *   - Where the API is missing (Safari, Firefox, older Chrome) nothing
 *     changes, and the runtime's "shown in English" notice stays.
 *
 * Visible text goes first, then the rest in idle time, and results are kept
 * per language in localStorage so the next page reuses them.
 */

const SKIP = [
  'script', 'style', 'pre', 'code', 'kbd', 'samp', 'textarea', 'svg', 'noscript', 'select', 'option',
  '[contenteditable]:not([contenteditable="false"])', '[data-no-translate]', '[translate="no"]', '.notranslate',
  '[data-account-username]', '[data-account-photo]', '.cm-editor', '.CodeMirror', '.language-dialog',
  '.translation-notice', '[aria-hidden="true"]', '[hidden]',
].join(',');

// Chrome's language codes where they differ from PyPath's.
const CODES = { 'fa-AF': ['fa'], 'zh-CN': ['zh', 'zh-Hans'], fil: ['fil', 'tl'] };
const NOTICE = 'Parts of this page were translated automatically on this device, so some wording may be off.';
const CACHE_LIMIT = 4000;
const LOOKS_LIKE_CODE = /^[^\s]*[()[\]{}=_<>][^\s]*$/;

export function startMachineTranslation() {
  const api = typeof window !== 'undefined' && window.PyPathI18n;
  if (!api) return null;
  const supported = !!window.Translator && typeof window.Translator.create === 'function';

  const changed = new Map(); // Text node -> { source, translated }
  let translator = null;
  let translatorTag = null;
  let run = 0;
  let observer = null;
  let queued = new Set();
  let queueTimer = 0;
  let cache = new Map();
  let cacheTag = null;
  let saveTimer = 0;

  function storageKey(tag) { return 'pypath.mt.' + tag; }

  function loadCache(tag) {
    if (cacheTag === tag) return;
    cacheTag = tag;
    cache = new Map();
    try {
      const saved = JSON.parse(window.localStorage.getItem(storageKey(tag)) || '[]');
      if (Array.isArray(saved)) saved.forEach((pair) => { if (Array.isArray(pair) && pair.length === 2) cache.set(pair[0], pair[1]); });
    } catch (_) { /* a broken entry just means translating again */ }
  }

  function saveCache() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const entries = Array.from(cache.entries()).slice(-CACHE_LIMIT);
      try { window.localStorage.setItem(storageKey(cacheTag), JSON.stringify(entries)); } catch (_) { /* storage full: keep the in-memory copy */ }
    }, 800);
  }

  async function pickCode(tag) {
    for (const code of CODES[tag] || [tag]) {
      try {
        const availability = await window.Translator.availability({ sourceLanguage: 'en', targetLanguage: code });
        if (availability && availability !== 'unavailable') return { code, availability };
      } catch (_) { /* try the next spelling */ }
    }
    return null;
  }

  /* 'unsupported', 'needs-click' (the language model must be downloaded, and
     Chrome only allows that straight after a click), or a translator. */
  async function getTranslator(tag, clicked) {
    if (translator && translatorTag === tag) return translator;
    const pick = await pickCode(tag);
    if (!pick) return 'unsupported';
    const activated = clicked || (navigator.userActivation && navigator.userActivation.isActive);
    if (pick.availability !== 'available' && !activated) return 'needs-click';
    try {
      translator = await window.Translator.create({ sourceLanguage: 'en', targetLanguage: pick.code });
      translatorTag = tag;
      return translator;
    } catch (_) {
      return pick.availability === 'available' ? 'unsupported' : 'needs-click';
    }
  }

  function wanted(node, tag) {
    const text = node.nodeValue;
    if (!text) return false;
    const core = text.trim();
    if (core.length < 2 || !/[A-Za-z]/.test(core) || LOOKS_LIKE_CODE.test(core)) return false;
    const element = node.parentElement;
    if (!element || element.closest(SKIP)) return false;
    const owner = element.closest('[lang]');
    if (owner && String(owner.lang).toLowerCase() === tag.toLowerCase()) return false; // PyPath translated it
    const record = changed.get(node);
    return !(record && node.nodeValue === record.translated);
  }

  function collect(root, tag) {
    const nodes = [];
    if (!root) return nodes;
    if (root.nodeType === 3) { if (wanted(root, tag)) nodes.push(root); return nodes; }
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) if (wanted(walker.currentNode, tag)) nodes.push(walker.currentNode);
    return nodes;
  }

  // What the reader can see first; the rest follows in idle time.
  function byDistanceFromView(nodes) {
    const height = window.innerHeight || 800;
    return nodes.map((node) => {
      const box = node.parentElement.getBoundingClientRect();
      const distance = box.bottom < 0 ? -box.bottom + height : Math.max(0, box.top - height);
      return { node, distance };
    }).sort((a, b) => a.distance - b.distance).map((item) => item.node);
  }

  const idle = () => new Promise((resolve) => (window.requestIdleCallback || setTimeout)(resolve));

  async function translateNodes(nodes, tag, mine) {
    for (let i = 0; i < nodes.length; i++) {
      if (mine !== run) return;
      const node = nodes[i];
      if (!node.isConnected || !wanted(node, tag)) continue;
      const source = node.nodeValue;
      const core = source.trim();
      let out = cache.get(core);
      if (out === undefined) {
        try { out = await translator.translate(core); } catch (_) { continue; }
        if (mine !== run) return;
        if (typeof out !== 'string' || !out.trim()) continue;
        cache.set(core, out);
        saveCache();
      }
      if (!node.isConnected || node.nodeValue !== source) continue;
      const translated = source.match(/^\s*/)[0] + out + source.match(/\s*$/)[0];
      node.nodeValue = translated;
      changed.set(node, { source, translated });
      ignoreOwnChanges();
      if (i % 30 === 29) await idle();
    }
  }

  function revertAll() {
    changed.forEach((record, node) => {
      if (node.isConnected && node.nodeValue === record.translated) node.nodeValue = record.source;
    });
    changed.clear();
    ignoreOwnChanges();
  }

  /* Our own writes and reverts are mutations too. Left in the queue, a revert
     before a language switch was read as new English text and translated
     straight back. */
  function ignoreOwnChanges() {
    if (observer) observer.takeRecords();
  }

  function notice() { return document.getElementById('pypath-translation-notice'); }

  function offerClick(tag) {
    const box = notice();
    if (!box || box.querySelector('.translation-notice__action')) return;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'translation-notice__action';
    button.textContent = '文A ' + api.t('status.translateRest');
    button.addEventListener('click', () => {
      button.disabled = true;
      start(tag, true).then(() => button.remove());
    });
    box.appendChild(button);
  }

  async function start(tag, clicked) {
    const mine = ++run;
    loadCache(tag);
    const result = await getTranslator(tag, clicked);
    if (mine !== run) return;
    if (result === 'needs-click') { offerClick(tag); return; }
    if (result === 'unsupported') return;
    const box = notice();
    if (box) {
      try {
        const line = cache.get(NOTICE) || await translator.translate(NOTICE);
        cache.set(NOTICE, line);
        if (mine === run) { box.textContent = line; box.dataset.machineTranslated = 'true'; }
      } catch (_) { /* keep the runtime's own notice */ }
    }
    await translateNodes(byDistanceFromView(collect(document.querySelector('main') || document.body, tag)), tag, mine);
    if (mine !== run) return;
    // Header, footer and anything else outside <main> PyPath left in English.
    await translateNodes(collect(document.body, tag), tag, mine);
    watch(tag);
  }

  // Lessons, dashboards and checks render text after load; translate it as it lands.
  function watch(tag) {
    if (observer || !window.MutationObserver) return;
    observer = new MutationObserver((records) => {
      const active = api.getLocale();
      const mine = run;
      if (active === 'en' || !translator || translatorTag !== active) return;
      records.forEach((record) => {
        if (record.type === 'characterData') queued.add(record.target);
        record.addedNodes.forEach((node) => queued.add(node));
      });
      clearTimeout(queueTimer);
      queueTimer = setTimeout(() => {
        const roots = Array.from(queued);
        queued = new Set();
        if (mine !== run || api.getLocale() !== active) return;
        const nodes = roots.flatMap((root) => (root.isConnected ? collect(root, active) : []));
        if (nodes.length) translateNodes(nodes, active, mine);
      }, 250);
    });
    observer.observe(document.body, { childList: true, subtree: true, characterData: true });
  }

  /* Put every original back before PyPath changes language: the page
     translator only re-applies an element whose text is what it left there. */
  const setLocale = api.setLocale;
  api.setLocale = function (tag) {
    run++;
    revertAll();
    return setLocale.call(api, tag);
  };

  window.addEventListener('pypath:localechange', (event) => {
    const tag = event.detail && event.detail.locale;
    if (!supported || !tag || tag === 'en') { run++; revertAll(); return; }
    start(tag, navigator.userActivation ? navigator.userActivation.isActive : false);
  });

  const machine = { supported, revertAll, ready: api.ready };
  machine.ready = api.ready.then(() => {
    const tag = api.getLocale();
    if (supported && tag && tag !== 'en') return start(tag, false);
    return undefined;
  });
  window.PyPathMachineTranslation = machine;
  return machine;
}
