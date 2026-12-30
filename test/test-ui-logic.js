'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const QR_CODE_SRC = fs.readFileSync(path.join(ROOT, 'js/vendor/qrcode.js'), 'utf8');
const VERSION_SRC = fs.readFileSync(path.join(ROOT, 'js/version.js'), 'utf8');
const APP_SRC = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
const CSS_SRC = fs.readFileSync(path.join(ROOT, 'css/style.css'), 'utf8');

function createStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(k); }
  };
}

function createFakeTimers() {
  let now = 0;
  let nextId = 1;
  const tasks = new Map();
  return {
    setTimeout(fn, ms) {
      const id = nextId++;
      tasks.set(id, { id, fn, runAt: now + (ms || 0), interval: null });
      return id;
    },
    clearTimeout(id) { tasks.delete(id); },
    setInterval(fn, ms) {
      const id = nextId++;
      tasks.set(id, { id, fn, runAt: now + (ms || 0), interval: ms || 0 });
      return id;
    },
    clearInterval(id) { tasks.delete(id); },
    advance(ms) {
      const target = now + ms;
      let guard = 0;
      while (guard++ < 500) {
        let next = null;
        for (const t of tasks.values()) {
          if (t.runAt <= target && (!next || t.runAt < next.runAt)) next = t;
        }
        if (!next) break;
        now = next.runAt;
        if (next.interval !== null) {
          next.runAt = now + next.interval;
        } else {
          tasks.delete(next.id);
        }
        next.fn();
      }
      now = target;
    }
  };
}

function createElement(id, tag, opts) {
  opts = opts || {};
  const listeners = {};
  const attrs = {};
  const classes = new Set();
  const focusCalls = [];
  const el = {
    id: id || '',
    tagName: (tag || 'DIV').toUpperCase(),
    value: '',
    checked: false,
    hidden: false,
    textContent: '',
    parentNode: null,
    focusCalls,
    classList: {
      add(c) { classes.add(c); },
      remove(c) { classes.delete(c); },
      contains(c) { return classes.has(c); }
    },
    setAttribute(k, v) { attrs[k] = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null; },
    removeAttribute(k) { delete attrs[k]; },
    toggleAttribute(k, force) {
      const on = force === undefined ? !Object.prototype.hasOwnProperty.call(attrs, k) : !!force;
      if (on) attrs[k] = ''; else delete attrs[k];
      return on;
    },
    addEventListener(type, fn) {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(fn);
    },
    dispatchEvent(ev) {
      ev.target = ev.target || el;
      ev.currentTarget = el;
      if (!ev.preventDefault) ev.preventDefault = function () { ev.defaultPrevented = true; };
      (listeners[ev.type] || []).slice().forEach(fn => fn.call(el, ev));
    },
    click() { el.dispatchEvent({ type: 'click' }); },
    focus(arg) {
      focusCalls.push(arg);
      if (opts.throwOnFocusOpts && arg !== undefined) throw new TypeError('Options not supported');
    },
    scrollIntoView() {},
    closest(sel) {
      if (sel === '.qr-wrap' && (classes.has('qr-wrap') || el._inQrWrap)) return el._qrWrap || el;
      return null;
    },
    remove() {}
  };
  return el;
}

function createUiHarness(opts) {
  opts = opts || {};
  const timers = createFakeTimers();
  const localStorage = createStorage();
  const sessionStorage = createStorage();
  const elements = {};
  const byId = (id, tag, elOpts) => {
    if (!elements[id]) elements[id] = createElement(id, tag, elOpts);
    return elements[id];
  };
  [
    'topbar', 'main', 'input', 'textRemember', 'error',
    'ppTarget', 'ppTargetInfo', 'ppTargetWarn', 'ppAmount',
    'generateBtn', 'clearBtn', 'result', 'qrBtn', 'qrImg',
    'popover', 'popDownload', 'ppInfoType', 'ppInfoTo', 'ppInfoAmount',
    'ppWarn', 'qrHint', 'status', 'toast', 'closeMenu',
    'versionBtn', 'drawer', 'scrim', 'sheet', 'sheetTitle',
    'sheetDownload', 'sheetShare', 'sheetCancel', 'metaAppleStatus'
  ].forEach(id => byId(id));

  byId('menuBtn', 'BUTTON', { throwOnFocusOpts: !!opts.throwOnFocusOpts });

  const qrWrap = createElement('qrWrap');
  qrWrap.classList.add('qr-wrap');
  elements.popover.parentNode = qrWrap;
  elements.popover._inQrWrap = true;
  elements.popover._qrWrap = qrWrap;
  elements.qrBtn._inQrWrap = true;
  elements.qrBtn._qrWrap = qrWrap;
  elements.popDownload._inQrWrap = true;
  elements.popDownload._qrWrap = qrWrap;

  elements.popover.hidden = true;
  elements.result.hidden = true;
  elements.error.hidden = true;
  elements.ppTargetWarn.hidden = true;
  elements.ppWarn.hidden = true;

  const radioGroups = {
    lang: ['en', 'th'].map(v => { const r = createElement('lang-' + v, 'INPUT'); r.value = v; return r; }),
    mode: ['text', 'promptpay'].map(v => { const r = createElement('mode-' + v, 'INPUT'); r.value = v; return r; }),
    theme: ['blue', 'green', 'purple', 'orange', 'pink', 'midnight', 'forest', 'plum', 'ember', 'charcoal']
      .map(v => { const r = createElement('theme-' + v, 'INPUT'); r.value = v; return r; })
  };

  const docEl = createElement('html', 'HTML');
  docEl.setAttribute('data-theme', 'blue');
  docEl.setAttribute('data-mode', 'text');
  const body = createElement('body', 'BODY');
  const metaTheme = createElement('meta-theme', 'META');
  const metaDesc = createElement('meta-desc', 'META');

  const scrollCalls = [];
  const fakeCanvas = {
    width: 0,
    height: 0,
    getContext() {
      if (opts.nullCanvasCtx) return null;
      return { fillStyle: '', fillRect() {} };
    },
    toDataURL() {
      if (opts.throwToDataURL) throw new Error('toDataURL failed');
      return 'data:image/png;base64,AA==';
    },
    toBlob(cb) { cb({ size: 1 }); }
  };

  const document = {
    documentElement: docEl,
    body: Object.assign(body, { appendChild() {} }),
    title: '',
    getElementById: id => elements[id] || null,
    createElement: tag => tag.toLowerCase() === 'canvas' ? fakeCanvas : createElement('', tag),
    querySelector(sel) {
      if (sel === 'meta[name="theme-color"]') return metaTheme;
      if (sel === 'meta[name="description"]') return metaDesc;
      return null;
    },
    querySelectorAll(sel) {
      const m = /^input\[name="([^"]+)"\]$/.exec(sel);
      if (m && radioGroups[m[1]]) return radioGroups[m[1]];
      return [];
    },
    addEventListener() {}
  };

  const windowObj = {
    localStorage,
    sessionStorage,
    document,
    innerWidth: 1024,
    scrollY: 0,
    pageYOffset: 0,
    scrollCalls,
    scrollTo(x, y) { scrollCalls.push([x, y]); windowObj.scrollY = y; },
    URL: { createObjectURL: () => 'blob:mock', revokeObjectURL() {} },
    Blob: function Blob() {},
    atob: s => Buffer.from(s, 'base64').toString('binary'),
    fetch: opts.fetch || (() => Promise.resolve({ ok: true, text: () => Promise.resolve(VERSION_SRC) })),
    location: { protocol: 'https:', reload() {} },
    navigator: { languages: ['en-US'], language: 'en-US', onLine: true },
    getComputedStyle() { return { getPropertyValue() { return '#eaf2ff'; } }; },
    matchMedia() { return { matches: false, addEventListener() {} }; },
    addEventListener() {},
    setTimeout: timers.setTimeout,
    clearTimeout: timers.clearTimeout,
    setInterval: timers.setInterval,
    clearInterval: timers.clearInterval,
    console
  };
  windowObj.window = windowObj;
  windowObj.self = windowObj;

  const ctx = vm.createContext(windowObj);
  vm.runInContext(QR_CODE_SRC, ctx, { filename: 'js/vendor/qrcode.js' });
  vm.runInContext(VERSION_SRC, ctx, { filename: 'js/version.js' });
  vm.runInContext(APP_SRC, ctx, { filename: 'js/app.js' });

  return {
    window: windowObj,
    document,
    elements,
    qrWrap,
    radioGroups,
    timers,
    scrollCalls,
    sessionStorage
  };
}

function getCssRule(css, selector) {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(escaped + '\\s*\\{([^}]*)\\}');
  const m = re.exec(css);
  return m ? m[1] : null;
}

async function runTests() {
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log('PASS  ' + name);
  }

  // F-02: Radio keyboard navigation across Firefox/Safari and Chromium
  await test('F-02: drawer radios handle change-only, arrow keydown+click, pointer click, and Enter', () => {
    const h = createUiHarness();
    const drawer = h.elements.drawer;
    const blue = h.radioGroups.theme.find(r => r.value === 'blue');
    const green = h.radioGroups.theme.find(r => r.value === 'green');
    const purple = h.radioGroups.theme.find(r => r.value === 'purple');
    const th = h.radioGroups.lang.find(r => r.value === 'th');

    // (a) Firefox/Safari: change-only event updates state and keeps drawer open
    h.elements.menuBtn.click();
    assert.strictEqual(drawer.classList.contains('open'), true);
    green.checked = true;
    green.dispatchEvent({ type: 'change' });
    assert.strictEqual(h.document.documentElement.getAttribute('data-theme'), 'green');
    assert.strictEqual(drawer.classList.contains('open'), true, 'Arrow change must keep drawer open');

    // Lang change-only
    th.checked = true;
    th.dispatchEvent({ type: 'change' });
    assert.strictEqual(h.document.documentElement.getAttribute('lang'), 'th');
    assert.strictEqual(drawer.classList.contains('open'), true);

    // (b) Chromium: arrow keydown on green followed by synthesized click+change on purple keeps drawer open
    green.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
    purple.checked = true;
    purple.dispatchEvent({ type: 'click' });
    purple.dispatchEvent({ type: 'change' });
    assert.strictEqual(h.document.documentElement.getAttribute('data-theme'), 'purple');
    assert.strictEqual(drawer.classList.contains('open'), true, 'Chromium arrow keydown+click must keep drawer open');

    h.timers.advance(5);

    // (c) Pointer/Space click on already-selected option closes drawer
    purple.dispatchEvent({ type: 'click' });
    assert.strictEqual(drawer.classList.contains('open'), false, 'Click on selected theme must close drawer');

    // (d) Enter keydown confirms and closes drawer
    h.elements.menuBtn.click();
    assert.strictEqual(drawer.classList.contains('open'), true);
    const ev = { type: 'keydown', key: 'Enter' };
    blue.dispatchEvent(ev);
    assert.strictEqual(ev.defaultPrevented, true);
    assert.strictEqual(h.document.documentElement.getAttribute('data-theme'), 'blue');
    assert.strictEqual(drawer.classList.contains('open'), false, 'Enter on theme radio must close drawer');
  });

  // F-05: Desktop #popover focusout attached to .qr-wrap
  await test('F-05: popover stays open on focus within .qr-wrap and closes when leaving .qr-wrap', () => {
    const h = createUiHarness();
    h.elements.input.value = 'hello';
    h.elements.generateBtn.click();
    h.elements.qrBtn.click();
    assert.strictEqual(h.elements.popover.hidden, false);
    assert.strictEqual(h.elements.qrBtn.getAttribute('aria-expanded'), 'true');

    // Focus moves from #popDownload to #qrBtn (still inside .qr-wrap)
    h.qrWrap.dispatchEvent({ type: 'focusout', relatedTarget: h.elements.qrBtn });
    assert.strictEqual(h.elements.popover.hidden, false, 'Popover must remain open when focus moves to #qrBtn');

    // Focus moves from #qrBtn to #clearBtn (outside .qr-wrap)
    h.qrWrap.dispatchEvent({ type: 'focusout', relatedTarget: h.elements.clearBtn });
    assert.strictEqual(h.elements.popover.hidden, true, 'Popover must close when focus leaves .qr-wrap to #clearBtn');
    assert.strictEqual(h.elements.qrBtn.getAttribute('aria-expanded'), 'false');

    // Focus leaves document (relatedTarget === null)
    h.elements.qrBtn.click();
    assert.strictEqual(h.elements.popover.hidden, false);
    h.qrWrap.dispatchEvent({ type: 'focusout', relatedTarget: null });
    assert.strictEqual(h.elements.popover.hidden, true, 'Popover must close when relatedTarget is null');
  });

  // F-06: .toast mobile width max-content
  await test('F-06: .toast CSS declares width: max-content alongside max-width: min(92vw, 420px)', () => {
    const rule = getCssRule(CSS_SRC, '.toast');
    assert.ok(rule, '.toast rule must exist');
    assert.ok(/width\s*:\s*max-content/.test(rule), '.toast must declare width: max-content');
    assert.ok(/max-width\s*:\s*min\(92vw,\s*420px\)/.test(rule), '.toast must keep max-width: min(92vw, 420px)');
  });

  // F-07: .toast omits visibility: hidden; clears textContent after hide; resets on duplicate toast
  await test('F-07: toast omits visibility: hidden, clears textContent after hide, and resets duplicate message', async () => {
    const toastRule = getCssRule(CSS_SRC, '.toast');
    const toastShowRule = getCssRule(CSS_SRC, '.toast.show');
    assert.strictEqual(/visibility/i.test(toastRule), false, '.toast must not use visibility property');
    assert.strictEqual(/visibility/i.test(toastShowRule), false, '.toast.show must not use visibility property');

    const flushMicrotasks = () => new Promise(r => setImmediate(r));
    const h = createUiHarness();
    h.elements.versionBtn.click();
    await flushMicrotasks();
    assert.strictEqual(h.elements.toast.classList.contains('show'), true);
    assert.strictEqual(h.elements.toast.textContent, 'You are on the latest version.');

    // Trigger exact same toast while visible (offline check skips 'Checking for updates…')
    h.window.navigator.onLine = false;
    h.elements.versionBtn.click();
    assert.strictEqual(h.elements.toast.textContent, 'Can’t check for updates while offline.');
    h.elements.versionBtn.click();
    assert.strictEqual(h.elements.toast.textContent, '', 'Duplicate toast must clear synchronously for SR re-announce');
    h.timers.advance(30);
    assert.strictEqual(h.elements.toast.textContent, 'Can’t check for updates while offline.');

    // Advance past TOAST_MS (3500) + hide clear delay (250)
    h.timers.advance(3500);
    assert.strictEqual(h.elements.toast.classList.contains('show'), false);
    h.timers.advance(300);
    assert.strictEqual(h.elements.toast.textContent, '', 'Toast textContent must be cleared after hide transition');
  });

  // F-08: Toast (normal & sticky) and download status re-translate on language switch
  await test('F-08: active toast (including sticky) and #status re-translate on language switch', async () => {
    const flushMicrotasks = () => new Promise(r => setImmediate(r));
    const h = createUiHarness({
      fetch: () => new Promise(() => {}) // keep sticky ver.checking open
    });
    const th = h.radioGroups.lang.find(r => r.value === 'th');
    const en = h.radioGroups.lang.find(r => r.value === 'en');

    // Sticky toast
    h.elements.versionBtn.click();
    assert.strictEqual(h.elements.toast.textContent, 'Checking for updates…');
    th.checked = true;
    th.dispatchEvent({ type: 'change' });
    assert.strictEqual(h.elements.toast.textContent, 'กำลังตรวจสอบเวอร์ชันใหม่…');
    assert.strictEqual(h.elements.toast.classList.contains('show'), true);

    // Download status
    en.checked = true;
    en.dispatchEvent({ type: 'change' });
    h.elements.input.value = 'https://example.com';
    h.elements.generateBtn.click();
    h.elements.popDownload.click();
    await flushMicrotasks();
    assert.strictEqual(h.elements.status.textContent, 'QR code downloaded.');
    th.checked = true;
    th.dispatchEvent({ type: 'change' });
    assert.strictEqual(h.elements.status.textContent, 'ดาวน์โหลด QR Code แล้ว');

    // Clearing status via timer prevents resurrecting on later language switch
    h.timers.advance(3100);
    assert.strictEqual(h.elements.status.textContent, '');
    en.checked = true;
    en.dispatchEvent({ type: 'change' });
    assert.strictEqual(h.elements.status.textContent, '');

    // Normal toast re-translation
    const h2 = createUiHarness();
    h2.elements.versionBtn.click();
    await flushMicrotasks();
    assert.strictEqual(h2.elements.toast.textContent, 'You are on the latest version.');
    const th2 = h2.radioGroups.lang.find(r => r.value === 'th');
    th2.checked = true;
    th2.dispatchEvent({ type: 'change' });
    assert.strictEqual(h2.elements.toast.textContent, 'ใช้เวอร์ชันล่าสุดแล้ว');
  });

  // F-11 (D-03 = A): Save and restore scrollY on layer open/close without inline styles
  await test('F-11 (D-03=A): openLayer/closeLayer saves & restores scrollY with preventScroll fallback', () => {
    const h = createUiHarness();
    h.window.scrollY = 320;
    h.elements.menuBtn.click();
    h.window.scrollY = 0; // simulate iOS drift
    h.elements.closeMenu.click();
    assert.deepStrictEqual(h.scrollCalls[h.scrollCalls.length - 1], [0, 320]);
    const lastFocusArg = h.elements.menuBtn.focusCalls[h.elements.menuBtn.focusCalls.length - 1];
    assert.strictEqual(lastFocusArg && lastFocusArg.preventScroll, true);

    // Fallback when focus({ preventScroll }) throws
    const h2 = createUiHarness({ throwOnFocusOpts: true });
    h2.window.scrollY = 140;
    h2.elements.menuBtn.click();
    h2.elements.closeMenu.click();
    assert.deepStrictEqual(h2.scrollCalls[h2.scrollCalls.length - 1], [0, 140]);
    assert.strictEqual(h2.elements.menuBtn.focusCalls[h2.elements.menuBtn.focusCalls.length - 1], undefined);
  });

  // F-12: drawQr() !ctx guard & showQr() wraps drawQr + toDataURL
  await test('F-12: null 2D context and throwing toDataURL fail gracefully without throwing', () => {
    const hNull = createUiHarness({ nullCanvasCtx: true });
    hNull.elements.input.value = 'test';
    assert.doesNotThrow(() => hNull.elements.generateBtn.click());
    assert.strictEqual(hNull.elements.result.hidden, true);
    assert.strictEqual(hNull.elements.error.hidden, false);

    const hThrow = createUiHarness({ throwToDataURL: true });
    hThrow.elements.input.value = 'test';
    assert.doesNotThrow(() => hThrow.elements.generateBtn.click());
    assert.strictEqual(hThrow.elements.result.hidden, true);
    assert.strictEqual(hThrow.elements.error.hidden, false);
  });

  console.log(`ALL ${passed} UI LOGIC TESTS PASSED`);
}

runTests().catch(err => {
  console.error(err);
  process.exit(1);
});
