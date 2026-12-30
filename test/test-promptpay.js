'use strict';
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.resolve(__dirname, '..');
const QR_CODE_SRC = fs.readFileSync(path.join(ROOT, 'js/vendor/qrcode.js'), 'utf8');
const VERSION_SRC = fs.readFileSync(path.join(ROOT, 'js/version.js'), 'utf8');
const APP_SRC = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
const README_SRC = fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8');

function createStorage() {
  const map = new Map();
  return {
    _map: map,
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { map.set(String(k), String(v)); },
    removeItem(k) { map.delete(k); },
    clear() { map.clear(); }
  };
}

function createElement(id, tag) {
  const listeners = {};
  const attrs = {};
  const classes = new Set();
  const el = {
    id: id || '',
    tagName: (tag || 'DIV').toUpperCase(),
    value: '',
    checked: false,
    hidden: false,
    textContent: '',
    selectionStart: 0,
    parentNode: null,
    children: [],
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
      const list = listeners[ev.type] || [];
      list.forEach(fn => fn.call(el, ev));
    },
    click() { el.dispatchEvent({ type: 'click' }); },
    focus() {},
    setSelectionRange(s) { el.selectionStart = s; },
    scrollIntoView() {},
    closest() { return null; },
    remove() {}
  };
  return el;
}

function createAppHarness() {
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
  elements.ppTargetWarn.hidden = true;
  elements.ppWarn.hidden = true;
  elements.popover.parentNode = createElement('qrWrap');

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

  const fakeCanvas = {
    width: 0,
    height: 0,
    getContext() {
      return {
        fillStyle: '',
        fillRect() {}
      };
    },
    toDataURL() { return 'data:image/png;base64,AA=='; },
    toBlob(cb) { cb(null); }
  };

  const docListeners = {};
  const document = {
    documentElement: docEl,
    body,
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
    addEventListener(type, fn) {
      if (!docListeners[type]) docListeners[type] = [];
      docListeners[type].push(fn);
    }
  };

  const capturedPayloads = [];
  const windowObj = {
    localStorage,
    sessionStorage,
    document,
    innerWidth: 1024,
    scrollY: 0,
    pageYOffset: 0,
    scrollTo() {},
    location: { protocol: 'file:', reload() {} },
    navigator: { languages: ['en-US'], language: 'en-US', onLine: true },
    getComputedStyle() { return { getPropertyValue() { return '#eaf2ff'; } }; },
    matchMedia() { return { matches: false, addEventListener() {} }; },
    addEventListener() {},
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
    console
  };
  windowObj.window = windowObj;
  windowObj.self = windowObj;

  const ctx = vm.createContext(windowObj);
  vm.runInContext(QR_CODE_SRC, ctx, { filename: 'js/vendor/qrcode.js' });
  const origQrcode = windowObj.qrcode;
  function wrappedQrcode(typeNumber, ecLevel) {
    const q = origQrcode(typeNumber, ecLevel);
    const origAddData = q.addData;
    q.addData = function (data, mode) {
      capturedPayloads.push(data);
      return origAddData.call(q, data, mode);
    };
    return q;
  }
  Object.assign(wrappedQrcode, origQrcode);
  windowObj.qrcode = wrappedQrcode;

  vm.runInContext(VERSION_SRC, ctx, { filename: 'js/version.js' });
  vm.runInContext(APP_SRC, ctx, { filename: 'js/app.js' });

  // Switch to PromptPay mode
  radioGroups.mode.find(r => r.value === 'promptpay').click();

  return {
    elements,
    radioGroups,
    localStorage,
    sessionStorage,
    capturedPayloads,
    generatePromptPay(target, amount) {
      capturedPayloads.length = 0;
      elements.ppTarget.value = target;
      elements.ppTarget.dispatchEvent({ type: 'input', inputType: 'insertFromPaste' });
      elements.ppAmount.value = amount;
      elements.ppAmount.dispatchEvent({ type: 'input', inputType: 'insertFromPaste' });
      elements.generateBtn.click();
      return {
        ok: !elements.result.hidden && elements.error.hidden,
        error: elements.error.textContent,
        payload: capturedPayloads[capturedPayloads.length - 1] || null,
        infoType: elements.ppInfoType.textContent,
        infoTo: elements.ppInfoTo.textContent,
        infoAmount: elements.ppInfoAmount.textContent,
        warn: elements.ppWarn.hidden ? '' : elements.ppWarn.textContent
      };
    }
  };
}

function parseTlv(payload) {
  const tags = [];
  let i = 0;
  while (i < payload.length) {
    const id = payload.slice(i, i + 2);
    const len = parseInt(payload.slice(i + 2, i + 4), 10);
    const val = payload.slice(i + 4, i + 4 + len);
    tags.push({ id, len, val });
    i += 4 + len;
  }
  return tags;
}

function crc16Ref(str) {
  let crc = 0xFFFF;
  for (let i = 0; i < str.length; i++) {
    crc ^= str.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) {
      crc = (crc & 0x8000) ? (((crc << 1) ^ 0x1021) & 0xFFFF) : ((crc << 1) & 0xFFFF);
    }
  }
  return ('0000' + crc.toString(16).toUpperCase()).slice(-4);
}

let passed = 0;
function test(name, fn) {
  fn();
  passed++;
  console.log('PASS  ' + name);
}

// Sanity check reference CRC-16 vector
test('CRC-16/CCITT-FALSE standard vector "123456789" === "29B1"', () => {
  assert.strictEqual(crc16Ref('123456789'), '29B1');
});

// F-01: parseAmount() must reject leading-zero thousands groups
test('F-01: rejects leading-zero thousands-grouped amounts', () => {
  const h = createAppHarness();
  const bad = [
    '0,500',
    '0,001',
    '0,250',
    '00,500',
    '0,500.00',
    '0.500,50',
    '000,000.50',
    '0,000'
  ];
  for (const amt of bad) {
    const res = h.generatePromptPay('0812345678', amt);
    assert.strictEqual(res.ok, false, `Expected amount "${amt}" to be rejected, got payload=${res.payload}`);
    assert.strictEqual(h.elements.result.hidden, true, `Result should be hidden for "${amt}"`);
    assert.ok(res.error.includes('valid amount'), `Unexpected error for "${amt}": ${res.error}`);
  }
});

test('F-01: accepts valid grouped, comma, zero, trailing-dot, and collapsed-zero amounts', () => {
  const h = createAppHarness();
  const valid = [
    ['1,000', '1000.00'],
    ['12,500.50', '12500.50'],
    ['1.234,50', '1234.50'],
    ['1,000,000.00', '1000000.00'],
    ['9,999,999.99', '9999999.99'],
    ['0,50', '0.50'],
    ['0,00', null],
    ['5.', '5.00'],
    ['00000005', '5.00']
  ];
  for (const [inputAmt, expectedTag54] of valid) {
    const res = h.generatePromptPay('0812345678', inputAmt);
    assert.strictEqual(res.ok, true, `Expected "${inputAmt}" to be accepted, got error=${res.error}`);
    const tags = parseTlv(res.payload);
    assert.strictEqual(tags[0].id, '00', 'Tag 00 must be first');
    assert.strictEqual(tags[tags.length - 1].id, '63', 'Tag 63 must be last');
    const tag54 = tags.find(t => t.id === '54');
    if (expectedTag54 === null) {
      assert.strictEqual(tag54, undefined, `Expected no Tag 54 for "${inputAmt}"`);
      assert.strictEqual(tags.find(t => t.id === '01').val, '11', 'Static QR must use 01=11');
    } else {
      assert.ok(tag54, `Expected Tag 54 for "${inputAmt}"`);
      assert.strictEqual(tag54.val, expectedTag54, `Tag 54 mismatch for "${inputAmt}"`);
      assert.strictEqual(tags.find(t => t.id === '01').val, '12', 'Dynamic QR must use 01=12');
    }
    const body = res.payload.slice(0, -4);
    assert.strictEqual(res.payload.slice(-4), crc16Ref(body), `CRC mismatch for "${inputAmt}"`);
  }
  const over = h.generatePromptPay('0812345678', '10,000,000');
  assert.strictEqual(over.ok, false, 'Expected 10,000,000 to be rejected');
});

test('EMVCo TLV Tag 29 lengths, masking, and National ID privacy invariant', () => {
  const h = createAppHarness();

  // Phone (10 digits) -> Tag 29 len 37
  const phone = h.generatePromptPay('0891234567', '100');
  assert.strictEqual(phone.ok, true);
  let tags = parseTlv(phone.payload);
  assert.strictEqual(tags.find(t => t.id === '29').len, 37);
  assert.strictEqual(tags.find(t => t.id === '53').val, '764');
  assert.strictEqual(tags.find(t => t.id === '58').val, 'TH');
  assert.strictEqual(phone.infoTo, '089-xxx-4567');
  assert.strictEqual(h.localStorage.getItem('qr-generator-pp-target'), '0891234567');

  // e-Wallet (15 digits) -> Tag 29 len 39
  const ew = h.generatePromptPay('123456789012345', '');
  assert.strictEqual(ew.ok, true);
  tags = parseTlv(ew.payload);
  assert.strictEqual(tags.find(t => t.id === '29').len, 39);
  assert.strictEqual(ew.infoTo, 'xxx-xxxx-xxxx-2345');
  assert.strictEqual(h.localStorage.getItem('qr-generator-pp-target'), '123456789012345');

  // 13-digit National ID -> Tag 29 len 37, NEVER persisted
  const nid = h.generatePromptPay('1101700203451', '25.50');
  assert.strictEqual(nid.ok, true);
  tags = parseTlv(nid.payload);
  assert.strictEqual(tags.find(t => t.id === '29').len, 37);
  assert.strictEqual(nid.infoTo, 'x-xxxx-xxxx3-45-1');
  assert.strictEqual(h.localStorage.getItem('qr-generator-pp-target'), null);
  assert.strictEqual(h.sessionStorage.getItem('qr-generator-pp-target'), null);
  for (const [, v] of h.localStorage._map) assert.ok(!v.includes('1101700203451'), 'NID leaked in localStorage');
});

// F-09 (D-01 = B): Digits-only keystroke filter; paste/Generate normalize +66
test('F-09 (D-01=B): keystroke filter strips +; Generate/paste normalize +66; 66... NID untouched', () => {
  const h = createAppHarness();
  const target = h.elements.ppTarget;

  // Type '+66812345678' one char at a time
  target.value = '';
  for (const ch of '+66812345678') {
    target.value += ch;
    target.selectionStart = target.value.length;
    target.dispatchEvent({ type: 'input', inputType: 'insertText' });
  }
  assert.strictEqual(target.value, '66812345678', 'Keystroke typing should remain digits-only before Generate');
  h.elements.generateBtn.click();
  assert.strictEqual(target.value, '0812345678', 'Generate should normalize 66812345678 to 0812345678');

  // Typing 13-digit National ID starting with 66 must NOT mutate at key 11
  target.value = '';
  for (const ch of '6612345678901') {
    target.value += ch;
    target.selectionStart = target.value.length;
    target.dispatchEvent({ type: 'input', inputType: 'insertText' });
  }
  assert.strictEqual(target.value, '6612345678901', '13-digit 66... NID must not mutate while typing');

  // Pasting '+66 81 234 5678' normalizes immediately
  target.value = '+66 81 234 5678';
  target.dispatchEvent({ type: 'input', inputType: 'insertFromPaste' });
  assert.strictEqual(target.value, '0812345678', 'Pasting +66 should normalize immediately');
});

// F-10: 9-digit Thai landlines rejected; README no longer claims landline support
test('F-10: rejects 9-digit landline "021234567" and "+6621234567"; README omits "mobile/landline"', () => {
  const h = createAppHarness();
  const r1 = h.generatePromptPay('021234567', '');
  assert.strictEqual(r1.ok, false, '9-digit landline must be rejected');
  const r2 = h.generatePromptPay('+6621234567', '');
  assert.strictEqual(r2.ok, false, '10-digit +66 landline must be rejected');
  assert.strictEqual(README_SRC.includes('mobile/landline'), false, 'README.md must not claim mobile/landline support');
});

console.log(`ALL ${passed} PROMPTPAY TESTS PASSED`);
