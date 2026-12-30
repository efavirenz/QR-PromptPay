'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const VERSION_SRC = fs.readFileSync(path.join(ROOT, 'js/version.js'), 'utf8');
const APP_SRC = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
const SW_SRC = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');

function createStorage() {
  const map = new Map();
  return {
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(k); }
  };
}

function createElement(id) {
  const listeners = {};
  const attrs = {};
  const classes = new Set();
  const el = {
    id: id || '',
    value: '',
    checked: false,
    hidden: false,
    textContent: '',
    parentNode: null,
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
      if (!ev.preventDefault) ev.preventDefault = function () {};
      (listeners[ev.type] || []).forEach(fn => fn.call(el, ev));
    },
    click() { el.dispatchEvent({ type: 'click' }); },
    focus() {},
    closest() { return null; }
  };
  return el;
}

function createMockWorker(version, initialState) {
  const listeners = {};
  const sent = [];
  const worker = {
    state: initialState || 'installing',
    sent,
    addEventListener(type, fn) {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(fn);
    },
    postMessage(msg, ports) {
      sent.push(msg);
      if (msg && msg.type === 'GET_VERSION' && ports && ports[0]) {
        ports[0].postMessage({ type: 'VERSION', version });
      }
    },
    setState(next) {
      worker.state = next;
      (listeners.statechange || []).slice().forEach(fn => fn.call(worker));
    }
  };
  return worker;
}

function createMessageChannelClass() {
  return function MessageChannel() {
    const port1 = { onmessage: null, close() {} };
    const port2 = {
      postMessage(data) {
        queueMicrotask(() => {
          if (port1.onmessage) port1.onmessage({ data });
        });
      },
      close() {}
    };
    this.port1 = port1;
    this.port2 = port2;
  };
}

function createAppSwHarness(opts) {
  const localStorage = createStorage();
  const sessionStorage = createStorage();
  const elements = {};
  const byId = id => {
    if (!elements[id]) elements[id] = createElement(id);
    return elements[id];
  };
  [
    'topbar', 'main', 'input', 'textRemember', 'error',
    'ppTarget', 'ppTargetInfo', 'ppTargetWarn', 'ppAmount',
    'generateBtn', 'clearBtn', 'result', 'qrBtn', 'qrImg',
    'popover', 'popDownload', 'ppInfoType', 'ppInfoTo', 'ppInfoAmount',
    'ppWarn', 'qrHint', 'status', 'toast', 'menuBtn', 'closeMenu',
    'versionBtn', 'drawer', 'scrim', 'sheet', 'sheetTitle',
    'sheetDownload', 'sheetShare', 'sheetCancel', 'metaAppleStatus'
  ].forEach(byId);
  elements.popover.hidden = true;
  elements.result.hidden = true;
  elements.error.hidden = true;
  elements.popover.parentNode = createElement('qrWrap');

  const swListeners = {};
  let reloads = 0;
  let nextTimerId = 1;
  const timers = new Map();

  // Fast fake timers for update timeout/poll so tests run immediately
  const fakeSetTimeout = (fn, ms) => {
    const id = nextTimerId++;
    const actual = ms >= 8000 ? 180 : ms === 3500 ? 5000 : Math.min(ms || 0, 15);
    const t = setTimeout(() => { timers.delete(id); fn(); }, actual);
    timers.set(id, { kind: 'timeout', handle: t });
    return id;
  };
  const fakeClearTimeout = id => {
    const e = timers.get(id);
    if (e) { clearTimeout(e.handle); timers.delete(id); }
  };
  const fakeSetInterval = (fn, ms) => {
    const id = nextTimerId++;
    const t = setInterval(fn, Math.min(ms || 10, 10));
    timers.set(id, { kind: 'interval', handle: t });
    return id;
  };
  const fakeClearInterval = id => {
    const e = timers.get(id);
    if (e) { clearInterval(e.handle); timers.delete(id); }
  };

  const sw = {
    controller: opts.controller !== undefined ? opts.controller : null,
    getRegistration: opts.getRegistration || (() => Promise.resolve(opts.reg || null)),
    register: () => Promise.resolve(opts.reg || null),
    addEventListener(type, fn) {
      if (!swListeners[type]) swListeners[type] = [];
      swListeners[type].push(fn);
    },
    removeEventListener(type, fn) {
      if (!swListeners[type]) return;
      swListeners[type] = swListeners[type].filter(f => f !== fn);
    },
    emit(type, ev) {
      (swListeners[type] || []).slice().forEach(fn => fn(ev));
    }
  };

  const docEl = createElement('html');
  docEl.setAttribute('data-theme', 'blue');
  const document = {
    documentElement: docEl,
    body: createElement('body'),
    title: '',
    getElementById: id => elements[id] || null,
    createElement: tag => createElement('', tag),
    querySelector: () => createElement('meta'),
    querySelectorAll: () => [],
    addEventListener() {}
  };

  const windowObj = {
    localStorage,
    sessionStorage,
    document,
    innerWidth: 1024,
    scrollY: 0,
    scrollTo() {},
    MessageChannel: createMessageChannelClass(),
    AbortController: function AbortController() {
      this.signal = { aborted: false };
      this.abort = () => { this.signal.aborted = true; };
    },
    fetch: opts.fetch,
    location: {
      protocol: 'https:',
      reload() { reloads++; }
    },
    navigator: {
      languages: ['en-US'],
      language: 'en-US',
      onLine: true,
      serviceWorker: sw
    },
    getComputedStyle() { return { getPropertyValue() { return '#eaf2ff'; } }; },
    matchMedia() { return { matches: false, addEventListener() {} }; },
    addEventListener() {},
    setTimeout: fakeSetTimeout,
    clearTimeout: fakeClearTimeout,
    setInterval: fakeSetInterval,
    clearInterval: fakeClearInterval,
    console
  };
  windowObj.window = windowObj;
  windowObj.self = windowObj;

  const ctx = vm.createContext(windowObj);
  vm.runInContext(VERSION_SRC, ctx, { filename: 'js/version.js' });
  vm.runInContext(APP_SRC, ctx, { filename: 'js/app.js' });

  return {
    elements,
    sw,
    sessionStorage,
    getReloads: () => reloads,
    cleanup() {
      for (const [, e] of timers) {
        if (e.kind === 'interval') clearInterval(e.handle);
        else clearTimeout(e.handle);
      }
      timers.clear();
    }
  };
}

function flush(ms) {
  return new Promise(resolve => setTimeout(resolve, ms || 30));
}

function loadSwScript(scopeUrl) {
  const listeners = {};
  const cacheMatches = [];
  const cache = {
    match(req, opts) {
      cacheMatches.push({ req, opts });
      return Promise.resolve({ ok: true, cached: true, url: typeof req === 'string' ? req : req.url });
    },
    addAll() { return Promise.resolve(); }
  };
  const selfObj = {
    registration: { scope: scopeUrl },
    location: { origin: new URL(scopeUrl).origin },
    skipWaiting() {},
    clients: { claim() { return Promise.resolve(); }, matchAll() { return Promise.resolve([]); } },
    addEventListener(type, fn) {
      if (!listeners[type]) listeners[type] = [];
      listeners[type].push(fn);
    }
  };
  const ctx = vm.createContext({
    self: selfObj,
    URL,
    Request: function Request(url, init) { this.url = url; this.init = init; },
    caches: {
      open() { return Promise.resolve(cache); },
      keys() { return Promise.resolve([]); },
      delete() { return Promise.resolve(true); }
    },
    fetch: url => Promise.resolve({ ok: true, cached: false, url }),
    importScripts() {
      vm.runInContext(VERSION_SRC, ctx, { filename: 'js/version.js' });
    },
    console
  });
  vm.runInContext(SW_SRC, ctx, { filename: 'sw.js' });
  return { listeners, cacheMatches };
}

async function runTests() {
  let passed = 0;
  async function test(name, fn) {
    await fn();
    passed++;
    console.log('PASS  ' + name);
  }

  // F-14: APP_SHELL omits duplicate './' and excludes test/, _NoGit/, reports/
  await test('F-14: APP_SHELL omits "./", includes "./index.html", excludes test/_NoGit/reports', () => {
    const m = /const APP_SHELL\s*=\s*(\[[\s\S]*?\]);/.exec(SW_SRC);
    assert.ok(m, 'APP_SHELL array must exist');
    const shell = vm.runInNewContext(m[1]);
    assert.strictEqual(shell.includes('./'), false, 'APP_SHELL must not contain duplicate "./"');
    assert.strictEqual(shell.includes('./index.html'), true, 'APP_SHELL must include "./index.html"');
    for (const entry of shell) {
      assert.strictEqual(/(^|\/)(_NoGit|reports|test)(\/|$)/.test(entry.replace(/^\.\//, '')), false, `Forbidden entry: ${entry}`);
    }
  });

  // F-04: SW navigate Cache-First scoped to scope root & index.html only
  await test('F-04: SW navigate intercepts scope root and index.html only (root & subpath)', async () => {
    for (const scope of ['https://example.com/', 'https://user.github.io/QR-PromptPay/']) {
      const swEnv = loadSwScript(scope);
      const base = new URL(scope).pathname;
      const shouldIntercept = [
        scope,
        scope + '?v=2.4',
        scope + 'index.html'
      ];
      const shouldPassthrough = [
        new URL(base + 'foo/bar', scope).href,
        new URL(base + 'sub/index.html', scope).href
      ];

      for (const reqUrl of shouldIntercept) {
        let responded = false;
        let promise = null;
        const ev = {
          request: { method: 'GET', url: reqUrl, mode: 'navigate' },
          respondWith(p) { responded = true; promise = p; }
        };
        swEnv.listeners.fetch.forEach(fn => fn(ev));
        assert.strictEqual(responded, true, `Expected SW to intercept ${reqUrl} under scope ${scope}`);
        const res = await promise;
        assert.strictEqual(res.cached, true);
      }

      for (const reqUrl of shouldPassthrough) {
        let responded = false;
        const ev = {
          request: { method: 'GET', url: reqUrl, mode: 'navigate' },
          respondWith() { responded = true; }
        };
        swEnv.listeners.fetch.forEach(fn => fn(ev));
        assert.strictEqual(responded, false, `Expected SW to pass through ${reqUrl} under scope ${scope}`);
      }
    }
  });

  // F-03 Repro A: uncontrolled/hard-reloaded tab where reg.active already runs remote
  await test('F-03 Repro A: uncontrolled tab with reg.active === remote reloads immediately', async () => {
    const active = createMockWorker('2.5', 'activated');
    const reg = {
      active,
      waiting: null,
      installing: null,
      update() { return Promise.resolve(); }
    };
    const h = createAppSwHarness({
      controller: null,
      reg,
      fetch: () => Promise.resolve({ ok: true, text: () => Promise.resolve("self.APP_VERSION = '2.5';") })
    });
    try {
      h.elements.versionBtn.click();
      await flush(120);
      assert.strictEqual(h.getReloads(), 1, 'Should reload immediately when reg.active already matches remote');
      assert.strictEqual(h.sessionStorage.getItem('qr-generator-updated'), '2.5');
    } finally {
      h.cleanup();
    }
  });

  // F-03 Repro B: stale waiting v2.5 while remote is v2.6
  await test('F-03 Repro B: stale reg.waiting (v2.5) is NOT activated when remote is v2.6', async () => {
    const staleWaiting = createMockWorker('2.5', 'installed');
    const freshInstalling = createMockWorker('2.6', 'installing');
    const reg = {
      active: createMockWorker('2.4', 'activated'),
      waiting: staleWaiting,
      installing: null,
      update() {
        reg.installing = freshInstalling;
        return Promise.resolve();
      }
    };
    const h = createAppSwHarness({
      controller: reg.active,
      reg,
      fetch: () => Promise.resolve({ ok: true, text: () => Promise.resolve("self.APP_VERSION = '2.6';") })
    });
    try {
      h.elements.versionBtn.click();
      await flush(25);
      assert.strictEqual(
        staleWaiting.sent.some(m => m && m.type === 'SKIP_WAITING'),
        false,
        'SKIP_WAITING must never be sent to stale v2.5 worker'
      );
      reg.installing = null;
      reg.waiting = freshInstalling;
      freshInstalling.setState('installed');
      await flush(25);
      assert.strictEqual(
        freshInstalling.sent.some(m => m && m.type === 'SKIP_WAITING'),
        true,
        'SKIP_WAITING must be sent to matching v2.6 worker'
      );
      h.sw.emit('controllerchange', {});
      await flush(20);
      assert.strictEqual(h.getReloads(), 1);
    } finally {
      h.cleanup();
    }
  });

  // F-03 Repro B2: stale waiting v2.5 only after reg.update() settles -> never skipped
  await test('F-03 Repro B2: stale reg.waiting (v2.5) alone after update() does not trigger SKIP_WAITING', async () => {
    const staleWaiting = createMockWorker('2.5', 'installed');
    const reg = {
      active: createMockWorker('2.4', 'activated'),
      waiting: staleWaiting,
      installing: null,
      update() { return Promise.resolve(); }
    };
    const h = createAppSwHarness({
      controller: reg.active,
      reg,
      fetch: () => Promise.resolve({ ok: true, text: () => Promise.resolve("self.APP_VERSION = '2.6';") })
    });
    try {
      h.elements.versionBtn.click();
      await flush(120);
      assert.strictEqual(
        staleWaiting.sent.some(m => m && m.type === 'SKIP_WAITING'),
        false,
        'SKIP_WAITING must never be sent to stale v2.5 worker even after update() settles'
      );
      await flush(120);
      assert.strictEqual(h.getReloads(), 0);
      assert.strictEqual(h.elements.toast.textContent, 'The update did not finish. Please try again.');
    } finally {
      h.cleanup();
    }
  });

  // F-03 Repro C: superseded installing worker becoming redundant does not abort early
  await test('F-03 Repro C: superseded installing -> redundant keeps waiting for replacement worker', async () => {
    const oldInstalling = createMockWorker('2.5', 'installing');
    const newInstalling = createMockWorker('2.6', 'installing');
    const reg = {
      active: createMockWorker('2.4', 'activated'),
      waiting: null,
      installing: oldInstalling,
      update() {
        return new Promise(resolve => {
          setTimeout(() => {
            reg.installing = newInstalling;
            oldInstalling.setState('redundant');
            resolve();
          }, 15);
        });
      }
    };
    const h = createAppSwHarness({
      controller: reg.active,
      reg,
      fetch: () => Promise.resolve({ ok: true, text: () => Promise.resolve("self.APP_VERSION = '2.6';") })
    });
    try {
      h.elements.versionBtn.click();
      await flush(35);
      assert.strictEqual(h.getReloads(), 0);
      assert.notStrictEqual(h.elements.toast.textContent, 'The update did not finish. Please try again.');
      reg.installing = null;
      reg.waiting = newInstalling;
      newInstalling.setState('installed');
      await flush(25);
      assert.strictEqual(newInstalling.sent.some(m => m && m.type === 'SKIP_WAITING'), true);
      h.sw.emit('controllerchange', {});
      await flush(20);
      assert.strictEqual(h.getReloads(), 1);
    } finally {
      h.cleanup();
    }
  });

  // F-03: INSTALL_FAILED aborts cleanly
  await test('F-03: INSTALL_FAILED message aborts update with updateFailed toast', async () => {
    const installing = createMockWorker('2.6', 'installing');
    const reg = {
      active: createMockWorker('2.4', 'activated'),
      waiting: null,
      installing,
      update() { return Promise.resolve(); }
    };
    const h = createAppSwHarness({
      controller: reg.active,
      reg,
      fetch: () => Promise.resolve({ ok: true, text: () => Promise.resolve("self.APP_VERSION = '2.6';") })
    });
    try {
      h.elements.versionBtn.click();
      await flush(20);
      h.sw.emit('message', { data: { type: 'INSTALL_FAILED' } });
      await flush(20);
      assert.strictEqual(h.getReloads(), 0);
      assert.strictEqual(h.elements.toast.textContent, 'The update did not finish. Please try again.');
    } finally {
      h.cleanup();
    }
  });

  // F-13: AbortError timeout reports ver.failed, NOT ver.offline
  await test('F-13: AbortError timeout reports ver.failed while TypeError reports ver.offline', async () => {
    const hTimeout = createAppSwHarness({
      fetch: () => {
        const err = new Error('The operation was aborted.');
        err.name = 'AbortError';
        return Promise.reject(err);
      }
    });
    try {
      hTimeout.elements.versionBtn.click();
      await flush(30);
      assert.strictEqual(hTimeout.elements.toast.textContent, 'Couldn’t check for updates. Please try again.');
    } finally {
      hTimeout.cleanup();
    }

    const hNet = createAppSwHarness({
      fetch: () => Promise.reject(new TypeError('Failed to fetch'))
    });
    try {
      hNet.elements.versionBtn.click();
      await flush(30);
      assert.strictEqual(hNet.elements.toast.textContent, 'Can’t check for updates while offline.');
    } finally {
      hNet.cleanup();
    }
  });

  console.log(`ALL ${passed} SW & UPDATE TESTS PASSED`);
}

runTests().catch(err => {
  console.error(err);
  process.exit(1);
});
