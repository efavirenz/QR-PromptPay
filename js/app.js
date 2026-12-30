/* ==========================================================================
   QR & PromptPay PWA — app.js
   Depends on js/vendor/qrcode.js (qrcode-generator by Kazuhiko Arase, MIT)
   and js/version.js (APP_VERSION).

   Sections: config · i18n · storage · themes · mode · PromptPay payload ·
             QR generation · download/share · layers · version check · init
   ========================================================================== */
(function () {
  'use strict';

  /* ---------- Config ---------- */
  var APP_VERSION = String(window.APP_VERSION || '?');
  var THEMES = ['blue', 'green', 'purple', 'orange', 'pink',
                'midnight', 'forest', 'plum', 'ember', 'charcoal'];
  var DEFAULT_THEME = 'blue';
  var LANGS = ['en', 'th'];
  var MODES = ['text', 'promptpay'];
  var KEY = {
    theme: 'qr-generator-theme',
    lang: 'qr-generator-lang',
    mode: 'qr-generator-mode',
    text: 'qr-generator-text',
    textOptIn: 'qr-generator-text-optin',
    ppTarget: 'qr-generator-pp-target',
    ppAmount: 'qr-generator-pp-amount',
    updated: 'qr-generator-updated'       // sessionStorage: set just before an update reload
  };
  var QUIET_ZONE = 4;          // modules of white border (QR spec minimum)
  var TARGET_PX = 1024;        // approximate size of the exported PNG
  var MAX_AMOUNT_INT_DIGITS = 7;           // 9,999,999.99 is the largest amount accepted
  var TOAST_MS = 3500;
  var TOAST_CLEAR_MS = 250;    // clears #toast text after fade-out so duplicate messages re-announce
  var UPDATE_TIMEOUT_MS = 12000;   // keep the original 12 s deadline while the update flow polls for a new worker

  /* ---------- Elements ---------- */
  var $ = function (id) { return document.getElementById(id); };
  var root = document.documentElement;
  var el = {
    topbar: $('topbar'), main: $('main'),
    input: $('input'), textRemember: $('textRemember'), error: $('error'),
    ppTarget: $('ppTarget'), ppTargetInfo: $('ppTargetInfo'), ppTargetWarn: $('ppTargetWarn'),
    ppAmount: $('ppAmount'),
    generateBtn: $('generateBtn'), clearBtn: $('clearBtn'),
    result: $('result'), qrBtn: $('qrBtn'), qrImg: $('qrImg'),
    popover: $('popover'), popDownload: $('popDownload'),
    ppInfoType: $('ppInfoType'), ppInfoTo: $('ppInfoTo'), ppInfoAmount: $('ppInfoAmount'), ppWarn: $('ppWarn'),
    hint: $('qrHint'), status: $('status'), toast: $('toast'),
    menuBtn: $('menuBtn'), closeMenu: $('closeMenu'), versionBtn: $('versionBtn'),
    drawer: $('drawer'), scrim: $('scrim'),
    sheet: $('sheet'), sheetTitle: $('sheetTitle'), sheetDownload: $('sheetDownload'),
    sheetShare: $('sheetShare'), sheetCancel: $('sheetCancel'),
    metaAppleStatus: $('metaAppleStatus')
  };
  var radios = function (name) {
    return Array.prototype.slice.call(document.querySelectorAll('input[name="' + name + '"]'));
  };
  var themeRadios = radios('theme'), langRadios = radios('lang'), modeRadios = radios('mode');
  var metaTheme = document.querySelector('meta[name="theme-color"]');
  var metaDesc = document.querySelector('meta[name="description"]');

  var lang = 'en';
  var mode = 'text';
  var result = null;            // the QR code currently on screen (see showQr)
  var errorState = null;        // { key, params } of the visible error, so it can be re-translated
  var toastState = null;        // { key, params } of the active toast, so it can be re-translated
  var statusState = null;       // { key, params } of the active download status, so it can be re-translated
  var openLayerName = null;     // 'drawer' | 'sheet' | null
  var savedScrollY = 0;         // scroll position captured before opening a modal layer
  var statusTimer = null;
  var toastTimer = null;
  var toastClearTimer = null;
  var toastReplayTimer = null;
  var checkingUpdate = false;
  var lastWidth = window.innerWidth;   // used to tell a real rotation from a URL-bar resize
  var appReady = false;                // true once the first full render has run
  var storageFailed = false;           // set when a write to localStorage throws
  var storageWarned = false;           // the warning is shown at most once per session
  var installFailureHandler = null;    // set while an update is waiting for a new worker

  /* ---------- Make the QR library encode UTF-8 (Thai, emoji, …) ---------- */
  if (window.qrcode && qrcode.stringToBytesFuncs && qrcode.stringToBytesFuncs['UTF-8']) {
    qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];
  }

  /* ======================================================================
     i18n — every visible string (and aria-label / placeholder / alt) lives here
     ====================================================================== */
  var I18N = {
    en: {
      'app.title': 'QR & PromptPay',
      'app.desc': 'Free, fast and private QR code generator with PromptPay support. Works offline and can be installed on your phone.',
      'menu.open': 'Open menu',
      'menu.close': 'Close menu',
      'menu.title': 'Settings',
      'menu.language': 'Language',
      'menu.mode': 'Mode',
      'menu.theme': 'Theme',
      'menu.light': 'Light',
      'menu.dark': 'Dark',
      'mode.text': 'Text',
      'theme.blue': 'Blue', 'theme.green': 'Green', 'theme.purple': 'Purple',
      'theme.orange': 'Orange', 'theme.pink': 'Pink',
      'theme.midnight': 'Midnight Blue', 'theme.forest': 'Forest Green', 'theme.plum': 'Plum',
      'theme.ember': 'Ember', 'theme.charcoal': 'Charcoal',

      'lead.text': 'Turn any text or link into a QR code in one tap.',
      'lead.promptpay': 'Create a PromptPay QR code to receive money. Works with phone numbers, national IDs and e-Wallet IDs.',
      'card.label': 'QR code input',
      'text.label': 'Text or URL to encode',
      'text.placeholder': 'Enter text or URL here...',
      'text.remember': 'Remember text on this device',

      'pp.targetLabel': 'Phone number, national ID or e-Wallet ID',
      'pp.targetPlaceholder': '10, 13 or 15 digits',
      'pp.amountLabel': 'Amount (THB), optional',
      'pp.amountHelp': 'Leave empty or enter 0 for no fixed amount. Up to 2 decimals, max 9,999,999.99.',
      'pp.detect.empty': 'Digits only: 10 (phone), 13 (national ID) or 15 (e-Wallet).',
      'pp.detect.partial': '{n} digits so far. Enter exactly 10, 13 or 15.',
      'pp.detect': 'Detected: {type}',
      'type.phone': 'Phone number',
      'type.id': 'National ID',
      'type.ewallet': 'e-Wallet ID',
      'pp.warn.phone0': 'A 10-digit phone number must start with 0.',
      'pp.warn.idcheck': 'This national ID does not pass the check-digit test. Please double-check it.',
      'pp.warn.idcheckResult': 'The national ID does not pass the check-digit test. The QR code was still created, so please double-check the number.',

      'btn.generate': 'Generate QR Code',
      'btn.clear': 'Clear',
      'err.textEmpty': 'Please enter some text or a URL first.',
      'err.textLong': 'That text is too long to fit in a QR code. Please shorten it.',
      'err.generic': 'Could not generate QR code.',
      'err.ppLength': 'Enter exactly 10 digits (phone), 13 digits (national ID) or 15 digits (e-Wallet ID).',
      'err.ppPhone0': 'A 10-digit phone number must start with 0.',
      'err.amountInvalid': 'Enter a valid amount, for example 250 or 250.50.',
      'err.qr': 'Could not create the QR code.',
      'warn.storageFailed': 'Saving on this device is not available (private browsing?).',

      'result.label': 'Generated QR code',
      'qr.btnLabel': 'QR code. Press to open download options',
      'qr.alt': 'Generated QR code',
      'pop.download': 'Download QR Code',
      'hint.touch': 'Tap the QR code to download or share it.',
      'hint.click': 'Click the QR code to download it.',
      'status.downloaded': 'QR code downloaded.',
      'status.downloadFail': 'Could not download the image.',
      'sheet.title': 'QR code',
      'sheet.titlePP': 'PromptPay QR',
      'sheet.download': 'Download',
      'sheet.share': 'Share',
      'sheet.cancel': 'Cancel',
      'share.title': 'QR Code',

      'pp.info.type': 'Account type',
      'pp.info.to': 'Pay to',
      'pp.info.amount': 'Amount',
      'pp.noAmount': 'Any amount',
      'pp.amountFmt': '{amt} THB',

      'ver.aria': 'App version {v}. Tap to check for updates.',
      'ver.checking': 'Checking for updates…',
      'ver.latest': 'You are on the latest version.',
      'ver.updating': 'New version {v} found. Updating…',
      'ver.updated': 'Updated to {v}.',
      'ver.updateFailed': 'The update did not finish. Please try again.',
      'ver.offline': 'Can’t check for updates while offline.',
      'ver.failed': 'Couldn’t check for updates. Please try again.'
    },

    th: {
      'app.title': 'QR & PromptPay',
      'app.desc': 'ตัวสร้าง QR Code ฟรี เร็ว และเป็นส่วนตัว รองรับ PromptPay ใช้งานออฟไลน์และติดตั้งบนมือถือได้',
      'menu.open': 'เปิดเมนู',
      'menu.close': 'ปิดเมนู',
      'menu.title': 'ตั้งค่า',
      'menu.language': 'ภาษา',
      'menu.mode': 'โหมด',
      'menu.theme': 'ธีม',
      'menu.light': 'สว่าง',
      'menu.dark': 'มืด',
      'mode.text': 'ข้อความ',
      'theme.blue': 'น้ำเงิน', 'theme.green': 'เขียว', 'theme.purple': 'ม่วง',
      'theme.orange': 'ส้ม', 'theme.pink': 'ชมพู',
      'theme.midnight': 'น้ำเงินเข้ม', 'theme.forest': 'เขียวป่า', 'theme.plum': 'ม่วงพลัม',
      'theme.ember': 'แดงถ่านไฟ', 'theme.charcoal': 'เทาถ่าน',

      'lead.text': 'เปลี่ยนข้อความหรือลิงก์ให้เป็น QR Code ได้ในแตะเดียว',
      'lead.promptpay': 'สร้าง QR PromptPay สำหรับรับเงิน รองรับเบอร์โทรศัพท์ เลขบัตรประชาชน และ e-Wallet ID',
      'card.label': 'ช่องกรอกข้อมูลสำหรับ QR Code',
      'text.label': 'ข้อความหรือ URL ที่จะแปลงเป็น QR Code',
      'text.placeholder': 'พิมพ์ข้อความหรือ URL ที่นี่...',
      'text.remember': 'จำข้อความบนอุปกรณ์นี้',

      'pp.targetLabel': 'เบอร์โทรศัพท์ เลขบัตรประชาชน หรือ e-Wallet ID',
      'pp.targetPlaceholder': 'ตัวเลข 10, 13 หรือ 15 หลัก',
      'pp.amountLabel': 'จำนวนเงิน (บาท) ไม่บังคับ',
      'pp.amountHelp': 'เว้นว่างหรือใส่ 0 = ไม่ระบุยอด ทศนิยมได้ไม่เกิน 2 ตำแหน่ง สูงสุด 9,999,999.99',
      'pp.detect.empty': 'ตัวเลขเท่านั้น: 10 หลัก (เบอร์โทร), 13 หลัก (บัตรประชาชน) หรือ 15 หลัก (e-Wallet)',
      'pp.detect.partial': 'กรอกแล้ว {n} หลัก ต้องครบ 10, 13 หรือ 15 หลักพอดี',
      'pp.detect': 'ตรวจพบ: {type}',
      'type.phone': 'เบอร์โทรศัพท์',
      'type.id': 'เลขบัตรประชาชน',
      'type.ewallet': 'e-Wallet ID',
      'pp.warn.phone0': 'เบอร์โทร 10 หลักต้องขึ้นต้นด้วย 0',
      'pp.warn.idcheck': 'เลขบัตรประชาชนนี้ไม่ผ่านการตรวจเลขตรวจสอบ (check digit) โปรดตรวจสอบอีกครั้ง',
      'pp.warn.idcheckResult': 'เลขบัตรประชาชนไม่ผ่านการตรวจเลขตรวจสอบ (check digit) แต่สร้าง QR Code ให้แล้ว โปรดตรวจสอบเลขอีกครั้ง',

      'btn.generate': 'สร้าง QR Code',
      'btn.clear': 'ล้าง',
      'err.textEmpty': 'กรุณาใส่ข้อความหรือ URL ก่อน',
      'err.textLong': 'ข้อความยาวเกินกว่าจะใส่ใน QR Code ได้ กรุณาย่อให้สั้นลง',
      'err.generic': 'ไม่สามารถสร้าง QR Code ได้',
      'err.ppLength': 'กรอกตัวเลขให้ครบ 10 หลัก (เบอร์โทร), 13 หลัก (บัตรประชาชน) หรือ 15 หลัก (e-Wallet ID) พอดี',
      'err.ppPhone0': 'เบอร์โทร 10 หลักต้องขึ้นต้นด้วย 0',
      'err.amountInvalid': 'จำนวนเงินไม่ถูกต้อง เช่น 250 หรือ 250.50',
      'err.qr': 'ไม่สามารถสร้าง QR Code ได้',
      'warn.storageFailed': 'บันทึกข้อมูลบนอุปกรณ์นี้ไม่ได้ (อาจอยู่ในโหมดส่วนตัว)',

      'result.label': 'QR Code ที่สร้างแล้ว',
      'qr.btnLabel': 'QR Code กดเพื่อเปิดตัวเลือกดาวน์โหลด',
      'qr.alt': 'QR Code ที่สร้างแล้ว',
      'pop.download': 'ดาวน์โหลด QR Code',
      'hint.touch': 'แตะที่ QR Code เพื่อดาวน์โหลดหรือแชร์',
      'hint.click': 'คลิกที่ QR Code เพื่อดาวน์โหลด',
      'status.downloaded': 'ดาวน์โหลด QR Code แล้ว',
      'status.downloadFail': 'ไม่สามารถดาวน์โหลดรูปภาพได้',
      'sheet.title': 'QR Code',
      'sheet.titlePP': 'QR PromptPay',
      'sheet.download': 'ดาวน์โหลด',
      'sheet.share': 'แชร์',
      'sheet.cancel': 'ยกเลิก',
      'share.title': 'QR Code',

      'pp.info.type': 'ประเภทบัญชี',
      'pp.info.to': 'ปลายทาง',
      'pp.info.amount': 'จำนวนเงิน',
      'pp.noAmount': 'ไม่ระบุยอด',
      'pp.amountFmt': '{amt} บาท',

      'ver.aria': 'เวอร์ชันแอป {v} แตะเพื่อตรวจสอบเวอร์ชันใหม่',
      'ver.checking': 'กำลังตรวจสอบเวอร์ชันใหม่…',
      'ver.latest': 'ใช้เวอร์ชันล่าสุดแล้ว',
      'ver.updating': 'พบเวอร์ชันใหม่ {v} กำลังอัปเดต…',
      'ver.updated': 'อัปเดตเป็น {v} แล้ว',
      'ver.updateFailed': 'อัปเดตไม่สำเร็จ กรุณาลองอีกครั้ง',
      'ver.offline': 'ตรวจสอบเวอร์ชันไม่ได้ เนื่องจากออฟไลน์อยู่',
      'ver.failed': 'ตรวจสอบเวอร์ชันไม่สำเร็จ กรุณาลองอีกครั้ง'
    }
  };

  function t(key, params) {
    var s = (I18N[lang] && I18N[lang][key]) || I18N.en[key] || key;
    if (params) {
      Object.keys(params).forEach(function (k) { s = s.split('{' + k + '}').join(params[k]); });
    }
    return s;
  }

  function detectLang() {
    var nav = (navigator.languages && navigator.languages[0]) || navigator.language || '';
    return /^th(-|_|$)/i.test(nav) ? 'th' : 'en';       // th → TH, everything else → EN
  }

  /* Re-translate everything that is in the HTML (data-i18n / data-i18n-attr) */
  function applyI18n() {
    root.setAttribute('lang', lang);
    document.title = t('app.title');
    if (metaDesc) {
      metaDesc.setAttribute('content', t('app.desc'));
    }
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n]'), function (node) {
      node.textContent = t(node.getAttribute('data-i18n'));
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-i18n-attr]'), function (node) {
      node.getAttribute('data-i18n-attr').split(';').forEach(function (pair) {
        var i = pair.indexOf(':');
        if (i <= 0) return;
        node.setAttribute(pair.slice(0, i), t(pair.slice(i + 1)));
      });
    });
    renderDynamic();
  }

  /* Strings built in JavaScript are redrawn here whenever the language changes */
  function renderDynamic() {
    renderError();
    renderTargetInfo();
    renderResult();
    renderStatus();
    renderToast();
    if (el.versionBtn) {
      el.versionBtn.textContent = 'v' + APP_VERSION;
      el.versionBtn.setAttribute('aria-label', t('ver.aria', { v: 'v' + APP_VERSION }));
    }
  }

  function setLang(next, persist) {
    lang = LANGS.indexOf(next) === -1 ? 'en' : next;
    langRadios.forEach(function (r) { r.checked = (r.value === lang); });
    applyI18n();
    if (persist) lsSet(KEY.lang, lang);
  }

  /* ======================================================================
     Storage (localStorage can throw in private mode, so every call is guarded)
     ====================================================================== */
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function noteStorageFailure() {
    storageFailed = true;
    if (!appReady || storageWarned) return;
    storageWarned = true;
    toast('warn.storageFailed');
  }
  function lsSet(k, v) {
    try {
      localStorage.setItem(k, v);
      return true;
    } catch (e) {
      if (window.console && console.warn) console.warn('[Storage] setItem failed:', k, e);
      noteStorageFailure();
      return false;
    }
  }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) { /* ignore */ } }

  /* The target is remembered only on Generate (and update reload) when it cannot be a
     national ID: a complete 10-digit phone number starting with 0, or a 15-digit e-Wallet
     ID. It is never persisted on keystrokes, and a 13-digit national ID (including special
     registration IDs starting with 0) — or 11–14 digits typed on the way to it — is never
     stored. */
  function isRememberableTarget(d) {
    return (d.length === 10 && d.charAt(0) === '0') || d.length === 15;
  }

  function persistText() {
    var optIn = el.textRemember && el.textRemember.checked;
    if (optIn) lsSet(KEY.textOptIn, '1'); else lsDel(KEY.textOptIn);
    if (optIn && el.input.value) lsSet(KEY.text, el.input.value); else lsDel(KEY.text);
  }
  function persistTarget() {
    var d = el.ppTarget.value;
    if (isRememberableTarget(d)) lsSet(KEY.ppTarget, d); else lsDel(KEY.ppTarget);
  }
  function persistAmount() {
    var raw = el.ppAmount.value;
    if (raw && parseAmount(raw).ok) lsSet(KEY.ppAmount, raw); else lsDel(KEY.ppAmount);
  }
  function persistInputs() { persistText(); persistTarget(); persistAmount(); }

  /* On start-up only the input boxes get their values back — no QR code is generated */
  function restoreInputs() {
    var optIn = lsGet(KEY.textOptIn) === '1';
    if (el.textRemember) el.textRemember.checked = optIn;
    if (optIn) {
      el.input.value = lsGet(KEY.text) || '';
    } else {
      el.input.value = '';
      lsDel(KEY.text);
    }

    var target = filterDigits(lsGet(KEY.ppTarget) || '');
    if (isRememberableTarget(target)) el.ppTarget.value = target; else lsDel(KEY.ppTarget);

    var savedAmt = filterAmount(lsGet(KEY.ppAmount) || '');
    if (savedAmt && parseAmount(savedAmt).ok) {
      el.ppAmount.value = savedAmt;
    } else {
      el.ppAmount.value = '';
      lsDel(KEY.ppAmount);
    }
  }

  /* ======================================================================
     Themes
     ====================================================================== */
  function applyTheme(name, persist) {
    if (THEMES.indexOf(name) === -1) {          // unknown or retired theme (e.g. the old "red")
      name = DEFAULT_THEME;
      lsDel(KEY.theme);
    }
    root.setAttribute('data-theme', name);
    themeRadios.forEach(function (r) { r.checked = (r.value === name); });

    // keep the browser / status-bar colour in step with the page background
    var bg = getComputedStyle(root).getPropertyValue('--bg').trim();
    if (bg && metaTheme) metaTheme.setAttribute('content', bg);

    var isDark = ['midnight', 'forest', 'plum', 'ember', 'charcoal'].indexOf(name) !== -1;
    if (el.metaAppleStatus) el.metaAppleStatus.setAttribute('content', isDark ? 'black-translucent' : 'default');

    if (persist) lsSet(KEY.theme, name);
  }

  /* ======================================================================
     Mode: Text / PromptPay
     ====================================================================== */
  function setMode(next, persist) {
    if (MODES.indexOf(next) === -1) next = 'text';
    var changed = next !== mode;
    mode = next;
    root.setAttribute('data-mode', mode);
    modeRadios.forEach(function (r) { r.checked = (r.value === mode); });
    if (persist) lsSet(KEY.mode, mode);
    if (changed) {            // the QR code on screen belongs to the other mode
      hideError();
      hideResult();
    }
  }

  /* ======================================================================
     Input filters
     ====================================================================== */
  function filterDigits(s) {
    return String(s)
      .replace(/[๐-๙]/g, function (ch) { return String(ch.charCodeAt(0) - 0x0E50); })   // Thai digits → 0-9
      .replace(/\D/g, '')
      .slice(0, 15);
  }

  /* Normalise international Thai phone numbers (+66 / 66 / 0066) only on explicit +,
     bulk paste/drop, or Generate time — never mid-typing bare digits (prevents mutating
     a 13-digit national ID or 15-digit e-Wallet starting with 66). */
  function normaliseTarget(raw, allowBare) {
    var trimmed = String(raw)
      .replace(/[๐-๙]/g, function (ch) { return String(ch.charCodeAt(0) - 0x0E50); })
      .replace(/^\s+|\s+$/g, '');
    var hasPlus = trimmed.charAt(0) === '+';
    var d = trimmed.replace(/\D/g, '');
    if (hasPlus && /^66[2-9]\d{8}$/.test(d)) return '0' + d.slice(2);
    if (allowBare) {
      if (/^66[2-9]\d{8}$/.test(d)) return '0' + d.slice(2);
      if (/^0066[2-9]\d{8}$/.test(d)) return '0' + d.slice(4);
    }
    return d.slice(0, 15);
  }

  /* Non-destructive amount filter: convert Thai digits and strip whitespace only.
     Strict comma disambiguation, dot validation, leading-zero collapsing and bounds
     checking happen on the complete string in parseAmount(). */
  function filterAmount(s) {
    return String(s)
      .replace(/[๐-๙]/g, function (ch) { return String(ch.charCodeAt(0) - 0x0E50); })
      .replace(/\s+/g, '');
  }

  /* Filter while typing / pasting and keep the caret where the user expects it */
  function bindFilter(input, filter, opts) {
    opts = opts || {};
    var prevLen = input.value.length;
    input.addEventListener('focus', function () { prevLen = input.value.length; });
    input.addEventListener('input', function (e) {
      var raw = input.value;
      var pos = input.selectionStart;
      var inputType = e && e.inputType ? e.inputType : '';
      var isBulk = inputType === 'insertFromPaste' ||
                   inputType === 'insertFromDrop' ||
                   inputType === 'insertReplacementText' ||
                   (!inputType && raw.length - prevLen >= 2);
      var clean = (isBulk && opts.onBulk) ? opts.onBulk(raw) : filter(raw);
      if (clean !== raw) {
        var caret = filter(raw.slice(0, pos == null ? raw.length : pos)).length;
        input.value = clean;
        try { input.setSelectionRange(Math.min(caret, clean.length), Math.min(caret, clean.length)); } catch (err) { /* not supported */ }
      }
      prevLen = input.value.length;
      if (errorState) hideError();
      if (opts.after) opts.after();
    });
  }

  /* ======================================================================
     PromptPay payload — same logic as github.com/kittinan/php-promptpay-qr (src/PromptPay.php)
     ====================================================================== */
  function tlv(id, value) {
    var len = String(value.length);
    if (len.length < 2) len = '0' + len;
    return id + len + value;
  }

  function crc16(str) {                       // CRC-16/CCITT-FALSE: poly 0x1021, init 0xFFFF
    var crc = 0xFFFF;
    for (var i = 0; i < str.length; i++) {
      crc ^= str.charCodeAt(i) << 8;
      for (var j = 0; j < 8; j++) {
        crc = (crc & 0x8000) ? (((crc << 1) ^ 0x1021) & 0xFFFF) : ((crc << 1) & 0xFFFF);
      }
    }
    return ('0000' + crc.toString(16).toUpperCase()).slice(-4);
  }

  /* Note on EMVCo MPM Tag order: Tag 58 (TH) preceding Tag 53 (764) conforms to Section 3.2. */
  /* target: digits only (10, 13 or 15 of them). amount: "250.00" or null for a static QR. */
  function promptPayPayload(target, amount) {
    var targetType = target.length >= 15 ? '03' : (target.length >= 13 ? '02' : '01');   // e-Wallet / ID / phone
    var formatted = target.length >= 13
      ? target
      : ('0000000000000' + target.replace(/^0/, '66')).slice(-13);                     // 0891234567 → 0066891234567

    var data = tlv('00', '01') +                                                        // payload format
               tlv('01', amount ? '12' : '11') +                                        // 12 = dynamic (has amount), 11 = static
               tlv('29', tlv('00', 'A000000677010111') + tlv(targetType, formatted)) +  // PromptPay merchant info
               tlv('58', 'TH') +
               tlv('53', '764') +                                                       // THB
               (amount ? tlv('54', amount) : '');
    var withCrcTag = data + '6304';
    return withCrcTag + crc16(withCrcTag);
  }

  function targetKind(d) {
    return d.length === 10 ? 'phone' : d.length === 13 ? 'id' : d.length === 15 ? 'ewallet' : null;
  }

  /* Thai national ID check digit: sum(d[i] * (13 - i)) for i = 0..11, then (11 - sum % 11) % 10 */
  function thaiIdCheckOk(d) {
    var sum = 0;
    for (var i = 0; i < 12; i++) sum += Number(d.charAt(i)) * (13 - i);
    return ((11 - (sum % 11)) % 10) === Number(d.charAt(12));
  }

  function repeat(ch, n) { var s = ''; while (n-- > 0) s += ch; return s; }

  /* Show only part of the destination, e.g. 089-xxx-9999 */
  function maskTarget(d) {
    var m;
    if (d.length === 10) return d.slice(0, 3) + '-xxx-' + d.slice(6);
    if (d.length === 13) {
      m = repeat('x', 9) + d.slice(9);
      return m.charAt(0) + '-' + m.slice(1, 5) + '-' + m.slice(5, 10) + '-' + m.slice(10, 12) + '-' + m.charAt(12);
    }
    m = repeat('x', 11) + d.slice(11);
    return m.slice(0, 3) + '-' + m.slice(3, 7) + '-' + m.slice(7, 11) + '-' + m.slice(11);
  }

  /* "" / "0" / "0.00" → { ok, value: null } (static QR); otherwise value is "250.00" */
  function parseAmount(raw) {
    var s = String(raw)
      .replace(/[๐-๙]/g, function (ch) { return String(ch.charCodeAt(0) - 0x0E50); })
      .replace(/\s+/g, '');
    if (s === '') return { ok: true, value: null };
    if (!/^[0-9.,]+$/.test(s)) return { ok: false };

    var hasComma = s.indexOf(',') !== -1;
    var hasDot = s.indexOf('.') !== -1;
    var norm = s;

    if (hasComma && hasDot) {
      if (s.lastIndexOf(',') < s.lastIndexOf('.')) {
        if (!/^[1-9]\d{0,2}(,\d{3})+(\.\d{0,2})?$/.test(s)) return { ok: false };
        norm = s.replace(/,/g, '');
      } else {
        if (!/^[1-9]\d{0,2}(\.\d{3})+,\d{1,2}$/.test(s)) return { ok: false };
        norm = s.replace(/\./g, '').replace(',', '.');
      }
    } else if (hasComma) {
      if (/^[1-9]\d{0,2}(,\d{3})+$/.test(s)) {
        norm = s.replace(/,/g, '');
      } else if (/^\d+,\d{1,2}$/.test(s) || /^,\d{1,2}$/.test(s)) {
        norm = s.replace(',', '.');
      } else {
        return { ok: false };
      }
    } else if (hasDot) {
      if (!/^\d+\.\d{0,2}$/.test(s) && !/^\.\d{1,2}$/.test(s)) return { ok: false };
      norm = s;
    }

    var parts = norm.split('.');
    var intPart = (parts[0] || '0').replace(/^0+(?=\d)/, '');
    var dec = parts[1] || '';
    if (dec.length > 2) return { ok: false };
    while (dec.length < 2) dec += '0';
    if (intPart.length > MAX_AMOUNT_INT_DIGITS) return { ok: false };
    if (/^0+$/.test(intPart + dec)) return { ok: true, value: null };
    return { ok: true, value: intPart + '.' + dec };
  }

  function formatMoney(value) {                     // "1234.5" style string → "1,234.50"
    var p = value.split('.');
    return p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + p[1];
  }

  /* Live feedback under the first box: detected type, plus non-blocking warnings */
  function renderTargetInfo() {
    var d = el.ppTarget.value;
    var kind = targetKind(d);
    var warn = '';

    if (!d) {
      el.ppTargetInfo.textContent = t('pp.detect.empty');
    } else if (!kind) {
      el.ppTargetInfo.textContent = t('pp.detect.partial', { n: d.length });
    } else {
      el.ppTargetInfo.textContent = t('pp.detect', { type: t('type.' + kind) });
      if (kind === 'phone' && d.charAt(0) !== '0') warn = t('pp.warn.phone0');
      if (kind === 'id' && !thaiIdCheckOk(d)) warn = t('pp.warn.idcheck');
    }
    el.ppTargetWarn.textContent = warn;
    el.ppTargetWarn.hidden = !warn;
  }

  function wireInputListeners() {
    bindFilter(el.ppTarget, function (raw) { return normaliseTarget(raw, false); }, {
      onBulk: function (raw) { return normaliseTarget(raw, true); },
      after: function () {
        hideResult();
        renderTargetInfo();
        var d = el.ppTarget.value;
        if (!d || (d.length >= 11 && d.length <= 14)) lsDel(KEY.ppTarget);
      }
    });
    bindFilter(el.ppAmount, filterAmount, {
      after: function () { hideResult(); persistAmount(); }
    });
    el.input.addEventListener('input', function () { hideResult(); if (errorState) hideError(); persistText(); });
  }

  /* ======================================================================
     QR generation
     ====================================================================== */
  function buildQr(text) {
    var levels = ['M', 'L'];     // fall back to lower error correction for long text
    var lastError;
    for (var i = 0; i < levels.length; i++) {
      try {
        var qr = qrcode(0, levels[i]);   // 0 = pick the smallest version that fits
        qr.addData(text, 'Byte');
        qr.make();
        return qr;
      } catch (err) { lastError = err; }
    }
    throw lastError;
  }

  /* Always black on white with a white border, whatever the theme (so it scans) */
  function drawQr(qr) {
    var n = qr.getModuleCount();
    var total = n + QUIET_ZONE * 2;
    var scale = Math.max(4, Math.floor(TARGET_PX / total));   // whole pixels per module = crisp edges
    var size = total * scale;

    var canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    var ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, size, size);
    ctx.fillStyle = '#000000';
    for (var r = 0; r < n; r++) {
      for (var c = 0; c < n; c++) {
        if (qr.isDark(r, c)) {
          ctx.fillRect((c + QUIET_ZONE) * scale, (r + QUIET_ZONE) * scale, scale, scale);
        }
      }
    }
    return canvas;
  }

  /* ---------- errors ---------- */
  function showError(key, params) {
    errorState = { key: key, params: params };
    renderError();
  }
  function renderError() {
    if (!errorState) { el.error.textContent = ''; el.error.hidden = true; return; }
    el.error.textContent = t(errorState.key, errorState.params);
    el.error.hidden = false;
  }
  function hideError() {
    errorState = null;
    renderError();
  }

  /* ---------- result ---------- */
  function hideResult() {
    closePopover();
    if (openLayerName === 'sheet') closeLayer(false);
    el.result.hidden = true;
    el.qrImg.removeAttribute('src');
    clearTimeout(statusTimer);
    statusState = null;
    renderStatus();
    result = null;
  }

  function renderResult() {
    if (!result) return;
    el.hint.textContent = t(isTouchMode() ? 'hint.touch' : 'hint.click');
    el.sheetTitle.textContent = t(result.mode === 'promptpay' ? 'sheet.titlePP' : 'sheet.title');
    if (result.mode === 'promptpay') {
      var info = result.info;
      el.ppInfoType.textContent = t('type.' + info.kind);
      el.ppInfoTo.textContent = info.masked;
      el.ppInfoAmount.textContent = info.amount ? t('pp.amountFmt', { amt: formatMoney(info.amount) }) : t('pp.noAmount');
      el.ppWarn.textContent = t('pp.warn.idcheckResult');
      el.ppWarn.hidden = !info.idWarn;
    } else {
      el.ppWarn.hidden = true;
    }
  }

  function showQr(text, meta) {
    var qr, canvas, dataUrl;
    try {
      qr = buildQr(text);
      canvas = drawQr(qr);
      dataUrl = canvas.toDataURL('image/png');
    } catch (err) {
      hideResult();
      return false;
    }

    hideError();
    closePopover();

    result = {
      mode: meta.mode,
      text: text,
      fileName: meta.fileName,
      info: meta.info || null,
      blob: null,
      dataUrl: dataUrl
    };
    var mine = result;
    if (canvas.toBlob) canvas.toBlob(function (blob) { mine.blob = blob; }, 'image/png');

    el.qrImg.src = result.dataUrl;
    clearTimeout(statusTimer);
    statusState = null;
    renderStatus();
    renderResult();
    el.result.hidden = false;

    var calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (el.result.scrollIntoView) {
      el.result.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'nearest' });
    }
    return true;
  }

  function generateText() {
    var text = el.input.value.trim();
    if (!text) {
      hideResult();
      showError('err.textEmpty');
      el.input.focus();
      return;
    }
    var byteLen = text.length;
    if (window.qrcode && qrcode.stringToBytes) {
      try { byteLen = qrcode.stringToBytes(text).length; } catch (e) { byteLen = text.length; }
    }
    if (byteLen > 2953) {
      hideResult();
      showError('err.textLong');
      el.input.focus();
      return;
    }
    if (!showQr(text, { mode: 'text', fileName: 'qrcode.png' })) {
      showError('err.generic');
      el.input.focus();
    }
  }

  function generatePromptPay() {
    var target = normaliseTarget(el.ppTarget.value, true);
    if (target !== el.ppTarget.value) {
      el.ppTarget.value = target;
      renderTargetInfo();
    }
    persistTarget();
    persistAmount();

    var kind = targetKind(target);

    if (!kind) {
      hideResult();
      showError('err.ppLength');
      el.ppTarget.focus();
      return;
    }
    if (kind === 'phone' && target.charAt(0) !== '0') {
      hideResult();
      showError('err.ppPhone0');
      el.ppTarget.focus();
      return;
    }
    var amount = parseAmount(el.ppAmount.value);
    if (!amount.ok) {
      hideResult();
      showError('err.amountInvalid');
      el.ppAmount.focus();
      return;
    }

    var payload = promptPayPayload(target, amount.value);
    var ok = showQr(payload, {
      mode: 'promptpay',
      fileName: 'promptpay-qr.png',
      info: {
        kind: kind,
        masked: maskTarget(target),
        amount: amount.value,
        idWarn: kind === 'id' && !thaiIdCheckOk(target)
      }
    });
    if (!ok) showError('err.qr');
  }

  function generate() {
    if (mode === 'promptpay') {
      generatePromptPay();
    } else {
      persistText();
      generateText();
    }
  }

  /* Clear empties the boxes of the current mode AND forgets what was saved for them */
  function clearAll() {
    if (mode === 'promptpay') {
      el.ppTarget.value = '';
      el.ppAmount.value = '';
      lsDel(KEY.ppTarget);
      lsDel(KEY.ppAmount);
      renderTargetInfo();
    } else {
      el.input.value = '';
      lsDel(KEY.text);
    }
    hideError();
    hideResult();
    (mode === 'promptpay' ? el.ppTarget : el.input).focus();
  }

  function wireActionListeners() {
    el.generateBtn.addEventListener('click', generate);
    el.clearBtn.addEventListener('click', clearAll);

    // Ctrl/Cmd + Enter generates in the text box, Enter alone still inserts a new line
    el.input.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        generate();
      }
    });
    // PromptPay boxes: Enter on the first goes to the amount, Enter on the amount generates
    el.ppTarget.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); el.ppAmount.focus(); }
    });
    el.ppAmount.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); generate(); }
    });
  }

  /* ======================================================================
     Download / share
     ====================================================================== */
  function isTouchMode() {
    return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
  }

  function renderStatus() {
    el.status.textContent = statusState ? t(statusState.key, statusState.params) : '';
  }

  function flashStatus(key, params) {
    statusState = { key: key, params: params };
    renderStatus();
    clearTimeout(statusTimer);
    statusTimer = setTimeout(function () { statusState = null; renderStatus(); }, 3000);
  }

  function dataUrlToBlob(dataUrl) {
    var parts = dataUrl.split(',');
    var mime = parts[0].split(':')[1].split(';')[0];
    var byteStr = atob(parts[1]);
    var ab = new ArrayBuffer(byteStr.length);
    var u8 = new Uint8Array(ab);
    for (var i = 0; i < byteStr.length; i++) u8[i] = byteStr.charCodeAt(i);
    return new Blob([ab], { type: mime });
  }

  function getBlob() {
    if (!result) return Promise.reject(new Error('No QR code'));
    if (result.blob) return Promise.resolve(result.blob);
    try {
      result.blob = dataUrlToBlob(result.dataUrl);
      return Promise.resolve(result.blob);
    } catch (e) {
      return Promise.reject(e);
    }
  }

  function download() {
    var fileName = result ? result.fileName : 'qrcode.png';
    return getBlob().then(function (blob) {
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
      flashStatus('status.downloaded');
    }).catch(function () {
      flashStatus('status.downloadFail');
    });
  }

  function share() {
    var shareMode = result ? result.mode : 'text';
    var shareText = result ? result.text : '';
    var fileName = result ? result.fileName : 'qrcode.png';
    return getBlob().then(function (blob) {
      var file = new File([blob], fileName, { type: 'image/png' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        return navigator.share({ files: [file], title: t('share.title') });
      }
      // Without file sharing, text is only worth sharing in Text mode (a PromptPay payload is not readable text)
      if (navigator.share && shareMode === 'text') {
        return navigator.share({ title: t('share.title'), text: shareText });
      }
      return download();
    }).catch(function (err) {
      if (err && err.name === 'AbortError') return;      // user closed the share sheet
      return download();                                  // anything else: fall back to saving
    });
  }

  /* ---------- Desktop pop-over ---------- */
  function openPopover() {
    el.popover.hidden = false;
    el.qrBtn.setAttribute('aria-expanded', 'true');
    el.popDownload.focus();
  }
  function closePopover(restoreFocus) {
    if (el.popover.hidden) return;
    el.popover.hidden = true;
    el.qrBtn.setAttribute('aria-expanded', 'false');
    if (restoreFocus) el.qrBtn.focus();
  }

  function wirePopoverListeners() {
    el.qrBtn.addEventListener('click', function () {
      if (isTouchMode()) {
        openLayer('sheet');
      } else if (el.popover.hidden) {
        openPopover();
      } else {
        closePopover(true);
      }
    });

    // Long-press on touch devices fires "contextmenu": show our sheet instead of the browser's
    el.qrBtn.addEventListener('contextmenu', function (e) {
      if (isTouchMode()) {
        e.preventDefault();
        openLayer('sheet');
      }
    });

    el.popDownload.addEventListener('click', function () {
      closePopover(true);
      download();
    });

    var qrWrap = el.popover.parentNode;
    if (qrWrap) {
      qrWrap.addEventListener('focusout', function (e) {
        if (el.popover.hidden) return;
        var next = e.relatedTarget;
        if (!next || !next.closest || !next.closest('.qr-wrap')) closePopover(false);
      });
    }

    document.addEventListener('click', function (e) {
      if (!el.popover.hidden && !e.target.closest('.qr-wrap')) closePopover();
    });
  }

  /* ======================================================================
     Drawer (left) + action sheet (bottom) — modal layers
     ====================================================================== */
  function setBackgroundInert(on) {
    [el.topbar, el.main].forEach(function (node) { node.toggleAttribute('inert', on); });
  }

  function focusWithoutScroll(node) {
    if (!node || !node.focus) return;
    try { node.focus({ preventScroll: true }); } catch (e) { node.focus(); }
  }

  function openLayer(name) {
    if (openLayerName) closeLayer(false);
    closePopover();
    savedScrollY = window.scrollY || window.pageYOffset || 0;
    lastWidth = window.innerWidth;

    var node = name === 'drawer' ? el.drawer : el.sheet;
    openLayerName = name;
    node.removeAttribute('inert');
    node.classList.add('open');
    el.scrim.classList.add('show');
    document.body.classList.add('no-scroll');
    setBackgroundInert(true);
    el.qrBtn.setAttribute('aria-expanded', name === 'sheet' ? 'true' : 'false');

    if (name === 'drawer') {
      el.menuBtn.setAttribute('aria-expanded', 'true');
      var checked = langRadios.filter(function (r) { return r.checked; })[0];
      (checked || el.closeMenu).focus();
    } else {
      var canShare = false;
      if (navigator.share) {
        if (result && result.mode === 'promptpay') {
          try {
            canShare = !!(navigator.canShare && navigator.canShare({
              files: [new File([''], 'qr.png', { type: 'image/png' })]
            }));
          } catch (e) {
            canShare = false;
          }
        } else {
          canShare = true;
        }
      }
      el.sheetShare.hidden = !canShare;
      el.sheetDownload.focus();
    }
  }

  function closeLayer(restoreFocus) {
    if (!openLayerName) return;
    var name = openLayerName;
    var node = name === 'drawer' ? el.drawer : el.sheet;
    openLayerName = null;

    node.classList.remove('open');
    node.setAttribute('inert', '');
    el.scrim.classList.remove('show');
    document.body.classList.remove('no-scroll');
    setBackgroundInert(false);
    if (window.scrollTo) window.scrollTo(0, savedScrollY);
    el.menuBtn.setAttribute('aria-expanded', 'false');
    el.qrBtn.setAttribute('aria-expanded', 'false');

    if (restoreFocus !== false) {
      if (name === 'drawer') {
        focusWithoutScroll(el.menuBtn);
      } else if (el.result && !el.result.hidden) {
        focusWithoutScroll(el.qrBtn);
      } else {
        focusWithoutScroll(el.generateBtn);
      }
    }
  }

  function wireLayerListeners() {
    el.menuBtn.addEventListener('click', function () { openLayer('drawer'); });
    el.closeMenu.addEventListener('click', function () { closeLayer(); });
    el.scrim.addEventListener('click', function () { closeLayer(); });
    el.sheetCancel.addEventListener('click', function () { closeLayer(); });

    el.sheetDownload.addEventListener('click', function () {
      closeLayer();
      download();
    });
    el.sheetShare.addEventListener('click', function () {
      closeLayer();
      share();
    });

    /* Menu choices. Bind "change" so arrow keys work across Firefox/Safari/Chromium without
       prematurely closing the drawer, and "click" so tapping an already-selected Mode/Theme
       option still closes the drawer.
         Language → menu stays open (the change is visible right away)
         Mode, Theme → menu closes on pointer/Space/Enter, stays open during arrow browsing */
    function bindRadioGroup(group, applyFn, closeOnActivate) {
      var arrowNav = false;
      var arrowTimer = null;
      function clearArrowNav() {
        arrowNav = false;
        clearTimeout(arrowTimer);
      }
      group.forEach(function (r) {
        r.addEventListener('mousedown', clearArrowNav);
        r.addEventListener('keydown', function (e) {
          var key = e && e.key;
          if (key === 'ArrowUp' || key === 'ArrowDown' || key === 'ArrowLeft' || key === 'ArrowRight') {
            arrowNav = true;
            clearTimeout(arrowTimer);
            arrowTimer = setTimeout(function () { arrowNav = false; }, 0);
          } else if (closeOnActivate && key === 'Enter') {
            e.preventDefault();
            clearArrowNav();
            applyFn(r.value, true);
            closeLayer();
          } else {
            clearArrowNav();
          }
        });
        r.addEventListener('change', function () {
          applyFn(r.value, true);
        });
        r.addEventListener('click', function () {
          if (arrowNav) return;
          applyFn(r.value, true);
          if (closeOnActivate) closeLayer();
        });
      });
    }
    bindRadioGroup(langRadios, setLang, false);
    bindRadioGroup(modeRadios, setMode, true);
    bindRadioGroup(themeRadios, applyTheme, true);

    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (openLayerName) closeLayer();
      else closePopover(true);
    });

    window.addEventListener('resize', onViewportChange);
    window.addEventListener('orientationchange', function () {
      lastWidth = window.innerWidth;
      closeLayer(true);
      closePopover(true);
    });

    if (window.matchMedia) {
      var coarseMq = window.matchMedia('(pointer: coarse)');
      if (coarseMq && coarseMq.addEventListener) {
        coarseMq.addEventListener('change', function () { renderResult(); });
      }
    }
  }

  // Rotating the device closes open layers, but a small viewport change (the mobile
  // URL bar hiding while scrolling) must not. Only a cumulative width jump of more
  // than 80 px counts as a rotation / split-view change.
  function onViewportChange() {
    var w = window.innerWidth;
    if (Math.abs(w - lastWidth) > 80) {
      lastWidth = w;
      closeLayer(true);        // restore focus to the button that opened the layer
      closePopover(true);
    }
  }

  /* ======================================================================
     Toast + version check (top-right "vX.Y" button)
     ====================================================================== */
  function renderToast() {
    el.toast.textContent = toastState ? t(toastState.key, toastState.params) : '';
  }

  function toast(key, params, sticky) {
    if (typeof params === 'boolean') { sticky = params; params = undefined; }
    var nextMsg = t(key, params);
    var sameVisible = nextMsg !== '' && el.toast.textContent === nextMsg;
    clearTimeout(toastTimer);
    clearTimeout(toastClearTimer);
    clearTimeout(toastReplayTimer);
    toastState = { key: key, params: params };
    if (sameVisible) {
      el.toast.textContent = '';
      toastReplayTimer = setTimeout(renderToast, 20);
    } else {
      renderToast();
    }
    el.toast.classList.add('show');
    if (!sticky) {
      toastTimer = setTimeout(function () {
        el.toast.classList.remove('show');
        toastClearTimer = setTimeout(function () {
          toastState = null;
          renderToast();
        }, TOAST_CLEAR_MS);
      }, TOAST_MS);
    }
  }

  /* Read the version number that is on the server right now (never from any cache).
     A network failure rejects with a plain TypeError/AbortError; other problems carry .kind. */
  function fetchRemoteVersion() {
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 8000);
    return fetch('js/version.js?_vc=' + Date.now(), { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined })
      .then(function (res) {
        if (!res.ok) { var e = new Error('HTTP ' + res.status); e.kind = 'http'; throw e; }
        return res.text();
      })
      .then(function (text) {
        var m = /^\s*self\.APP_VERSION\s*=\s*['"]([^'"]+)['"]/m.exec(text);
        if (!m) { var e = new Error('version not found'); e.kind = 'parse'; throw e; }
        return m[1];
      })
      .then(
        function (v) { clearTimeout(timer); return v; },
        function (err) { clearTimeout(timer); throw err; }
      );
  }

  /* Ask a Service Worker which APP_VERSION it is running.
     Resolves null if unsupported, missing worker, or pre-v2.3 worker times out. */
  function queryWorkerVersion(worker, timeoutMs) {
    if (!worker || !window.MessageChannel) return Promise.resolve(null);
    return new Promise(function (resolve) {
      var done = false;
      var ch = new MessageChannel();
      var timer = setTimeout(function () { finish(null); }, timeoutMs || 500);
      function finish(v) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        try { ch.port1.close(); } catch (e) { /* ignore */ }
        resolve(v);
      }
      ch.port1.onmessage = function (ev) {
        var v = ev && ev.data && ev.data.type === 'VERSION' ? String(ev.data.version) : null;
        finish(v);
      };
      try {
        worker.postMessage({ type: 'GET_VERSION' }, [ch.port2]);
      } catch (e) {
        finish(null);
      }
    });
  }

  /* Make the new files active. Resolves true when it is safe to reload, false if it did not finish.
     If another tab already activated the target version (or reg.active already runs it on an
     uncontrolled/hard-reloaded tab), reload right away instead of hanging. Otherwise wait for
     reg.update() to settle before activating a matching waiting/installed worker. */
  function activateNewVersion(remote) {
    if (!('serviceWorker' in navigator) || location.protocol === 'file:') return Promise.resolve(true);
    var ctrl = navigator.serviceWorker.controller;
    return queryWorkerVersion(ctrl, 500).then(function (activeVer) {
      if (activeVer && remote && activeVer === remote) return true;
      return navigator.serviceWorker.getRegistration().then(function (reg) {
        if (!reg) return true;                    // no Service Worker: a plain reload is all there is
        var checkActive = (reg.active && reg.active !== ctrl)
          ? queryWorkerVersion(reg.active, 500)
          : Promise.resolve(null);
        return checkActive.then(function (regActiveVer) {
          if (regActiveVer && remote && regActiveVer === remote) return true;
          return new Promise(function (resolve) {
            var settled = false;
            var updateSettled = false;
            var armed = [];
            var timer = setTimeout(function () { done(false); }, UPDATE_TIMEOUT_MS);
            var poll = setInterval(tick, 250);

            function done(ok) {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              clearInterval(poll);
              installFailureHandler = null;
              navigator.serviceWorker.removeEventListener('controllerchange', onChange);
              resolve(ok);
            }
            function onChange() { done(true); }

            function activateWorker(worker) {
              queryWorkerVersion(worker, 500).then(function (wVer) {
                if (settled) return;
                if (wVer && remote && wVer !== remote) return;
                if (worker.state === 'installed') worker.postMessage({ type: 'SKIP_WAITING' });
              });
            }

            function arm(worker) {
              if (!worker || armed.indexOf(worker) !== -1) return;
              armed.push(worker);
              if (worker.state === 'installed') {
                activateWorker(worker);
                return;
              }
              worker.addEventListener('statechange', function () {
                if (this.state === 'installed') activateWorker(this);
                else if (this.state === 'redundant' && updateSettled && !reg.installing && !reg.waiting) done(false);
              });
            }

            function tick() {
              if (settled) return;
              if (reg.installing) arm(reg.installing);
              if (updateSettled && !reg.installing && reg.waiting) arm(reg.waiting);
              if (updateSettled && !reg.active && !reg.waiting && !reg.installing) done(true);   // nothing to activate
            }

            navigator.serviceWorker.addEventListener('controllerchange', onChange);
            installFailureHandler = function () { done(false); };   // the worker says install failed
            tick();
            reg.update().then(function () { updateSettled = true; tick(); }).catch(function () { done(false); });
          });
        });
      });
    });
  }

  function checkForUpdate() {
    if (checkingUpdate) return;
    checkingUpdate = true;
    if (el.versionBtn) {
      el.versionBtn.classList.add('checking');
      el.versionBtn.setAttribute('aria-busy', 'true');
    }
    var finish = function () {
      checkingUpdate = false;
      if (el.versionBtn) {
        el.versionBtn.classList.remove('checking');
        el.versionBtn.removeAttribute('aria-busy');
      }
    };

    if (navigator.onLine === false) {
      toast('ver.offline');
      finish();
      return;
    }
    toast('ver.checking', true);

    fetchRemoteVersion().then(function (remote) {
      if (remote === APP_VERSION) {
        toast('ver.latest');
        finish();
        return;
      }
      toast('ver.updating', { v: 'v' + remote }, true);
      return activateNewVersion(remote).then(function (ok) {
        if (!ok) {
          toast('ver.updateFailed');
          finish();
          return;
        }
        persistInputs();                           // saved boxes survive the reload
        try { sessionStorage.setItem(KEY.updated, remote); } catch (e) { /* ignore */ }
        location.reload();
      });
    }).catch(function (err) {
      var isTimeout = !!(err && err.name === 'AbortError');
      var networkDown = !(err && err.kind) && !isTimeout;   // fetch failed (not HTTP/parse/timeout) → offline
      toast(networkDown && location.protocol !== 'file:' ? 'ver.offline' : 'ver.failed');
      finish();
    });
  }

  /* After an update reload: confirm which version is now running */
  function announceUpdate() {
    var from;
    try {
      from = sessionStorage.getItem(KEY.updated);
      sessionStorage.removeItem(KEY.updated);
    } catch (e) { return; }
    if (!from) return;
    if (from === APP_VERSION) toast('ver.updated', { v: 'v' + APP_VERSION });
    else toast('ver.updateFailed');
  }

  /* ======================================================================
     Init (guarded so a DOM mismatch never blocks Service Worker registration)
     ====================================================================== */
  function initDom() {
    wireInputListeners();
    wireActionListeners();
    wirePopoverListeners();
    wireLayerListeners();
    if (el.versionBtn) el.versionBtn.addEventListener('click', checkForUpdate);

    var savedLang = lsGet(KEY.lang);
    if (savedLang !== 'en' && savedLang !== 'th') {      // first run: follow the browser, then remember it
      savedLang = detectLang();
      lsSet(KEY.lang, savedLang);
    }
    var savedMode = lsGet(KEY.mode);
    var savedTheme = lsGet(KEY.theme);
    if (savedTheme && THEMES.indexOf(savedTheme) === -1) lsDel(KEY.theme);   // drop a retired/hostile value

    restoreInputs();
    if (el.textRemember) el.textRemember.addEventListener('change', persistText);
    applyTheme(root.getAttribute('data-theme') || DEFAULT_THEME, false);
    setMode(savedMode === 'promptpay' ? 'promptpay' : 'text', false);
    setLang(savedLang, false);          // also draws every translated string
    announceUpdate();
    appReady = true;
    if (storageFailed && !storageWarned) {
      storageWarned = true;
      toast('warn.storageFailed');
    }
  }

  try {
    initDom();
  } catch (e) {
    if (window.console && console.error) console.error('[Init]', e);
  }

  /* ---------- Service worker (offline + installable) ---------- */
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    navigator.serviceWorker.addEventListener('message', function (event) {
      if (event.data && event.data.type === 'INSTALL_FAILED' && installFailureHandler) {
        installFailureHandler();
      }
    });
    window.addEventListener('load', function () {
      // updateViaCache:'none' = always look at the server (not the HTTP cache) for sw.js and version.js
      navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' })
        .catch(function () { /* offline support is optional */ });
    });
  }
})();
