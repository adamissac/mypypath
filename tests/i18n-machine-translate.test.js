// @vitest-environment jsdom
import { describe, it, expect, beforeEach, vi } from 'vitest';

/* The on-device fallback for text PyPath has not translated yet. The browser
 * flow (real page, real picker, a stub Translator) is exercised by hand in
 * Playwright; these pin the rules that matter if anyone touches the module. */

function page() {
  document.documentElement.lang = 'es';
  document.body.innerHTML = `
    <header><a href="/">Home</a></header>
    <main lang="en">
      <p id="prose">Variables hold values for later.</p>
      <p id="shipped" lang="es">Ya traducido por PyPath.</p>
      <pre><code id="code">print("Hello, world")</code></pre>
      <p>Call <code id="inline">len(items)</code> to count them.</p>
      <span id="ident">my_list.append(x)</span>
    </main>`;
}

function fakeApi(locale) {
  let current = locale;
  const listeners = [];
  return {
    ready: Promise.resolve(),
    getLocale: () => current,
    t: (k) => k,
    setLocale: vi.fn(async (tag) => {
      current = tag;
      window.dispatchEvent(new CustomEvent('pypath:localechange', { detail: { locale: tag } }));
      return true;
    }),
    listeners,
  };
}

const settle = () => new Promise((r) => setTimeout(r, 30));

describe('machine translation fallback', () => {
  beforeEach(() => {
    vi.resetModules();
    localStorage.clear();
    page();
    window.Translator = {
      availability: vi.fn(async () => 'available'),
      create: vi.fn(async ({ targetLanguage }) => ({ translate: async (t) => `[${targetLanguage}] ${t}` })),
    };
  });

  it('translates text PyPath left in English, and nothing else', async () => {
    window.PyPathI18n = fakeApi('es');
    const { startMachineTranslation } = await import('../assets/i18n/machine-translate.js');
    await startMachineTranslation().ready;
    await settle();
    expect(document.getElementById('prose').textContent).toBe('[es] Variables hold values for later.');
    // Shipped translations win; code and identifiers are never sent.
    expect(document.getElementById('shipped').textContent).toBe('Ya traducido por PyPath.');
    expect(document.getElementById('code').textContent).toBe('print("Hello, world")');
    expect(document.getElementById('inline').textContent).toBe('len(items)');
    expect(document.getElementById('ident').textContent).toBe('my_list.append(x)');
  });

  it('puts every original back before PyPath switches language', async () => {
    const api = fakeApi('es');
    window.PyPathI18n = api;
    const { startMachineTranslation } = await import('../assets/i18n/machine-translate.js');
    await startMachineTranslation().ready;
    await settle();
    await api.setLocale('en');
    await settle();
    expect(document.getElementById('prose').textContent).toBe('Variables hold values for later.');
  });

  it('caches what it translated, per language, for the next page', async () => {
    window.PyPathI18n = fakeApi('es');
    const { startMachineTranslation } = await import('../assets/i18n/machine-translate.js');
    await startMachineTranslation().ready;
    await new Promise((r) => setTimeout(r, 900));
    const saved = JSON.parse(localStorage.getItem('pypath.mt.es'));
    expect(saved).toContainEqual(['Variables hold values for later.', '[es] Variables hold values for later.']);
  });

  it('does nothing where the browser has no Translator', async () => {
    delete window.Translator;
    window.PyPathI18n = fakeApi('es');
    const { startMachineTranslation } = await import('../assets/i18n/machine-translate.js');
    const machine = startMachineTranslation();
    await machine.ready;
    await settle();
    expect(machine.supported).toBe(false);
    expect(document.getElementById('prose').textContent).toBe('Variables hold values for later.');
  });
});
