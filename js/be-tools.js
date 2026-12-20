/* Bidder Experts admin helpers, shared by the Invoice Maker and the admin dashboard.
 *
 *  BETools.readFiles(list)            -> Promise<{ images, files, text, skipped }>
 *      Screenshots are shrunk to JPEG, PDFs and Word files are sent as-is,
 *      text files (.txt, .csv, .eml, .md, .vcf, .json, .html) are read as text.
 *  BETools.extract(mode, input)       -> Promise<{ ok, client, invoice, deal } | { error, status }>
 *      Calls /api/admin/client-extract (needs an admin session).
 *  BETools.localParse(text)           -> { email, phone, website }  (instant, no AI)
 *  BETools.payLink({ invoice, amount, currency }) -> https://<site>/payments?invoice=..&amount=..&currency=..
 *  BETools.share(target, { message, link, phone, email, subject })  -> opens WhatsApp, Gmail, Slack...
 *
 * Nothing secret lives here; the AI key stays on the server.
 */
(function () {
  'use strict';

  var MAX_IMG_B64 = 1700000;
  var MAX_FILE_BYTES = 3 * 1024 * 1024;
  var MAX_TEXT = 40000;
  var PDF = 'application/pdf';
  var DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  var TEXT_EXT = /\.(txt|csv|tsv|eml|md|vcf|json|html?|xml|rtf)$/i;

  var CUR_FROM_SYMBOL = { '$': 'USD', '£': 'GBP', '€': 'EUR' };
  var SYMBOL_FROM_CUR = { USD: '$', GBP: '£', EUR: '€' };

  function curCode(c) {
    c = String(c || '').trim();
    if (CUR_FROM_SYMBOL[c]) return CUR_FROM_SYMBOL[c];
    c = c.toUpperCase();
    return /^[A-Z]{3}$/.test(c) ? c : 'USD';
  }
  function curSymbol(code) { return SYMBOL_FROM_CUR[code] || code; }

  function shrinkImage(file) {
    return new Promise(function (resolve, reject) {
      var url = URL.createObjectURL(file);
      var img = new Image();
      img.onload = function () {
        try {
          var w = img.naturalWidth, h = img.naturalHeight;
          var scale = Math.min(1, 1600 / w, 7000 / h);
          var tries = [[scale, 0.85], [scale, 0.72], [scale * 0.8, 0.7], [scale * 0.6, 0.65]];
          var data = '';
          for (var t = 0; t < tries.length; t++) {
            var c = document.createElement('canvas');
            c.width = Math.max(1, Math.round(w * tries[t][0]));
            c.height = Math.max(1, Math.round(h * tries[t][0]));
            var ctx = c.getContext('2d');
            ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height);
            ctx.drawImage(img, 0, 0, c.width, c.height);
            data = c.toDataURL('image/jpeg', tries[t][1]).split(',')[1];
            if (data.length <= MAX_IMG_B64) break;
          }
          URL.revokeObjectURL(url);
          if (data.length > MAX_IMG_B64) return reject(new Error('too big'));
          resolve({ mime: 'image/jpeg', data: data, thumb: 'data:image/jpeg;base64,' + data, name: file.name || 'Screenshot' });
        } catch (e) { URL.revokeObjectURL(url); reject(e); }
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('not an image')); };
      img.src = url;
    });
  }

  function readAs(file, how) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(r.result); };
      r.onerror = function () { reject(r.error || new Error('read failed')); };
      if (how === 'text') r.readAsText(file); else r.readAsDataURL(file);
    });
  }

  function kindOf(f) {
    var n = (f.name || '').toLowerCase();
    if (/^image\//.test(f.type) || /\.(png|jpe?g|webp|gif|bmp|heic)$/i.test(n)) return 'image';
    if (f.type === PDF || /\.pdf$/.test(n)) return 'pdf';
    if (f.type === DOCX || /\.docx$/.test(n)) return 'docx';
    if (/^text\//.test(f.type) || TEXT_EXT.test(n) || f.type === 'message/rfc822') return 'text';
    return '';
  }

  // Returns { images:[{mime,data,thumb,name}], files:[{name,mime,data}], text:'', names:[], skipped:[{name,why}] }
  function readFiles(list) {
    var arr = Array.prototype.slice.call(list || []);
    var out = { images: [], files: [], text: '', names: [], skipped: [] };
    return Promise.all(arr.map(function (f) {
      var k = kindOf(f);
      if (!k) { out.skipped.push({ name: f.name, why: 'type' }); return null; }
      if (k === 'image') {
        return shrinkImage(f).then(function (im) { out.images.push(im); out.names.push(f.name || 'Screenshot'); })
          .catch(function () { out.skipped.push({ name: f.name, why: 'image' }); });
      }
      if (k === 'text') {
        if (f.size > 2 * 1024 * 1024) { out.skipped.push({ name: f.name, why: 'size' }); return null; }
        return readAs(f, 'text').then(function (t) {
          if (/\.html?$/i.test(f.name || '')) t = String(t).replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ').replace(/<[^>]+>/g, ' ');
          out.text += (out.text ? '\n\n' : '') + '--- ' + (f.name || 'file') + ' ---\n' + String(t).slice(0, MAX_TEXT);
          out.names.push(f.name || 'Text file');
        }).catch(function () { out.skipped.push({ name: f.name, why: 'read' }); });
      }
      if (f.size > MAX_FILE_BYTES) { out.skipped.push({ name: f.name, why: 'size' }); return null; }
      return readAs(f, 'data').then(function (url) {
        out.files.push({ name: f.name || (k === 'pdf' ? 'file.pdf' : 'file.docx'), mime: k === 'pdf' ? PDF : DOCX, data: String(url).split(',')[1] || '' });
        out.names.push(f.name || 'File');
      }).catch(function () { out.skipped.push({ name: f.name, why: 'read' }); });
    })).then(function () { out.text = out.text.slice(0, MAX_TEXT); return out; });
  }

  function skippedText(skipped) {
    if (!skipped || !skipped.length) return '';
    var size = skipped.filter(function (s) { return s.why === 'size'; }).map(function (s) { return s.name; });
    var type = skipped.filter(function (s) { return s.why === 'type'; }).map(function (s) { return s.name; });
    var other = skipped.filter(function (s) { return s.why !== 'size' && s.why !== 'type'; }).map(function (s) { return s.name; });
    var parts = [];
    if (size.length) parts.push(size.join(', ') + ' is too big (3 MB max), so try a screenshot of it.');
    if (type.length) parts.push(type.join(', ') + " can't be read. Use a PDF, Word file, text file or screenshot.");
    if (other.length) parts.push(other.join(', ') + " couldn't be opened.");
    return parts.join(' ');
  }

  function extract(mode, input) {
    input = input || {};
    var ctrl = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 45000);
    return fetch('/api/admin/client-extract', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: mode,
        text: input.text || '',
        images: (input.images || []).map(function (s) { return { mime: s.mime, data: s.data }; }),
        files: (input.files || []).map(function (f) { return { name: f.name, mime: f.mime, data: f.data }; })
      }),
      signal: ctrl ? ctrl.signal : undefined
    }).then(function (res) {
      return res.json().catch(function () { return { error: 'The server sent an unexpected reply (' + res.status + ').' }; })
        .then(function (d) { d = d || {}; d.status = res.status; return d; });
    }).catch(function (e) {
      return { error: e && e.name === 'AbortError' ? 'Reading took too long. Please try again.' : 'Could not reach the server.', status: 0 };
    }).then(function (d) { clearTimeout(timer); return d; });
  }

  // Instant read of plain text, used before (and if) the AI answers.
  function localParse(text) {
    text = String(text || '');
    var out = { email: '', phone: '', website: '' };
    var em = text.match(/[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}/g) || [];
    em = em.filter(function (e) { return !/bidderexperts|abdullahsohail63|profistack/i.test(e); });
    if (em.length) out.email = em[0].toLowerCase();
    var ph = text.match(/(?:\+|00)\d[\d\s().\-]{7,}\d/g) || [];
    ph = ph.filter(function (p) { var d = p.replace(/\D/g, ''); return d.length >= 9 && d.length <= 15 && d.indexOf('923214900839') === -1; });
    if (ph.length) out.phone = ph[0].replace(/^00/, '+').replace(/\s+/g, ' ').trim();
    var web = text.match(/\b(?:https?:\/\/)?(?:www\.)?[a-z0-9\-]+\.(?:com|co|io|ai|net|org|ae|uk|ca|us|app|dev|biz|pk)(?:\.[a-z]{2})?\b/ig) || [];
    web = web.filter(function (w) { return !/@/.test(w) && !/(gmail|outlook|hotmail|yahoo|upwork|linkedin|whatsapp|bidderexperts|google|icloud)\./i.test(w); });
    if (web.length) out.website = web[0];
    return out;
  }

  function payLink(o) {
    o = o || {};
    var origin = (window.location && /^https?:/.test(window.location.origin)) ? window.location.origin : 'https://bidderexperts.com';
    var qs = [];
    var inv = String(o.invoice || '').trim();
    if (inv && /^[A-Za-z0-9#._\-\/ ]{1,40}$/.test(inv)) qs.push('invoice=' + encodeURIComponent(inv));
    var amt = Number(o.amount);
    if (isFinite(amt) && amt > 0) qs.push('amount=' + (Math.round(amt * 100) / 100));
    if (amt > 0) qs.push('currency=' + curCode(o.currency));
    return origin + '/payments' + (qs.length ? '?' + qs.join('&') : '');
  }

  // A phone number WhatsApp and SMS can use: digits with country code, or '' when unsure.
  function phoneDigits(p) {
    p = String(p || '').trim();
    if (!p) return '';
    var d = p.replace(/[^\d+]/g, '');
    if (/^00/.test(d)) d = '+' + d.slice(2);
    if (d.charAt(0) !== '+') {
      // Pakistani mobile written locally: 03xx xxxxxxx
      if (/^03\d{9}$/.test(d)) d = '+92' + d.slice(1);
      else if (d.length >= 11) d = '+' + d;   // probably has the country code without +
      else return '';
    }
    d = d.replace(/\D/g, '');
    return d.length >= 8 && d.length <= 15 ? d : '';
  }

  function isPhone() { return /android|iphone|ipad|ipod|mobile/i.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }
  function isIOS() { return /iphone|ipad|ipod/i.test(navigator.userAgent || '') || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1); }

  function copyText(t) {
    if (navigator.clipboard && navigator.clipboard.writeText && window.isSecureContext) {
      return navigator.clipboard.writeText(t).then(function () { return true; }, function () { return fallbackCopy(t); });
    }
    return Promise.resolve(fallbackCopy(t));
  }
  function fallbackCopy(t) {
    try {
      var ta = document.createElement('textarea');
      ta.value = t; ta.setAttribute('readonly', ''); ta.style.position = 'fixed'; ta.style.opacity = '0'; ta.style.top = '0';
      document.body.appendChild(ta); ta.select(); ta.setSelectionRange(0, t.length);
      var ok = document.execCommand('copy'); document.body.removeChild(ta); return !!ok;
    } catch (e) { return false; }
  }

  function open(url) {
    var w = window.open(url, '_blank', 'noopener');
    if (!w && !/^https?:/.test(url)) window.location.href = url;
  }

  var TARGETS = {
    whatsapp: 'WhatsApp', gmail: 'Gmail', email: 'Email app', slack: 'Slack', teams: 'Teams',
    telegram: 'Telegram', sms: 'Text (SMS)', linkedin: 'LinkedIn', copy: 'Copy message', copylink: 'Copy link', more: 'More apps'
  };

  // Opens the app with the message ready. Returns Promise<string> with a short note for a toast.
  function share(target, o) {
    o = o || {};
    var msg = String(o.message || '');
    var link = String(o.link || '');
    var subject = String(o.subject || 'Invoice from Bidder Experts');
    var num = phoneDigits(o.phone);
    var e = encodeURIComponent;
    switch (target) {
      case 'whatsapp':
        open('https://wa.me/' + num + '?text=' + e(msg));
        return Promise.resolve(num ? 'Opening WhatsApp chat with ' + (o.phone || '') : 'Opening WhatsApp. Pick the client there.');
      case 'gmail':
        open('https://mail.google.com/mail/?view=cm&fs=1' + (o.email ? '&to=' + e(o.email) : '') + '&su=' + e(subject) + '&body=' + e(msg));
        return Promise.resolve('Opening Gmail');
      case 'email':
        window.location.href = 'mailto:' + e(o.email || '').replace(/%40/g, '@') + '?subject=' + e(subject) + '&body=' + e(msg);
        return Promise.resolve('Opening your email app');
      case 'sms':
        window.location.href = 'sms:' + (num ? '+' + num : '') + (isIOS() ? '&' : '?') + 'body=' + e(msg);
        return Promise.resolve('Opening Messages');
      case 'telegram':
        open('https://t.me/share/url?url=' + e(link) + '&text=' + e(msg.replace(link, '').trim()));
        return Promise.resolve('Opening Telegram');
      case 'teams':
        return copyText(msg).then(function () {
          open('https://teams.microsoft.com/share?href=' + e(link || payLink({})) + '&msgText=' + e(msg) + '&preview=true');
          return 'Opening Teams. The message is also copied in case you want to paste it.';
        });
      case 'slack':
        return copyText(msg).then(function (ok) {
          if (isPhone()) window.location.href = 'slack://open'; else open('https://app.slack.com/client');
          return ok ? 'Message copied. Paste it in the Slack chat.' : 'Opening Slack. Copy the message from the box first.';
        });
      case 'linkedin':
        return copyText(msg).then(function (ok) {
          open('https://www.linkedin.com/messaging/');
          return ok ? 'Message copied. Paste it in the LinkedIn chat.' : 'Opening LinkedIn. Copy the message from the box first.';
        });
      case 'more':
        if (navigator.share) {
          return navigator.share({ title: subject, text: msg }).then(function () { return ''; }, function () { return ''; });
        }
        return copyText(msg).then(function (ok) { return ok ? 'Message copied' : "Couldn't copy. Select the message and copy it."; });
      case 'copylink':
        return copyText(link).then(function (ok) { return ok ? 'Payment link copied' : "Couldn't copy. Select the link and copy it."; });
      default:
        return copyText(msg).then(function (ok) { return ok ? 'Message copied' : "Couldn't copy. Select the message and copy it."; });
    }
  }

  var ICONS = {
    whatsapp: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.16-.17.2-.35.22-.64.08-.3-.15-1.26-.46-2.39-1.48-.88-.79-1.48-1.76-1.65-2.06-.17-.3-.02-.46.13-.6.13-.14.3-.35.45-.52.15-.18.2-.3.3-.5.1-.2.05-.37-.03-.52-.07-.15-.67-1.61-.92-2.2-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48 0 1.46 1.07 2.88 1.21 3.07.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.7.63.71.22 1.36.2 1.87.12.57-.09 1.76-.72 2-1.41.25-.7.25-1.29.18-1.41-.08-.13-.28-.2-.57-.35M12.05 21.79a9.87 9.87 0 0 1-5.03-1.38l-.36-.21-3.74.98 1-3.65-.24-.37a9.86 9.86 0 0 1-1.51-5.26c0-5.45 4.44-9.88 9.89-9.88a9.88 9.88 0 0 1 9.88 9.89c0 5.45-4.44 9.88-9.89 9.88M20.46 3.49A11.82 11.82 0 0 0 12.05 0C5.5 0 .16 5.34.16 11.89c0 2.1.55 4.14 1.59 5.95L.06 24l6.3-1.65a11.88 11.88 0 0 0 5.68 1.45h.01c6.55 0 11.89-5.34 11.89-11.89 0-3.18-1.24-6.17-3.48-8.42"/></svg>',
    gmail: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="4" width="20" height="16" rx="2"/><path d="m2 6 10 7 10-7"/></svg>',
    email: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M22 6 12 13 2 6"/><path d="M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/></svg>',
    slack: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M9.5 3.5v7M14.5 13.5v7M3.5 14.5h7M13.5 9.5h7"/><path d="M9.5 3.5a2 2 0 1 0-2 2h2M14.5 20.5a2 2 0 1 0 2-2h-2M3.5 14.5a2 2 0 1 0 2 2v-2M20.5 9.5a2 2 0 1 0-2-2v2"/></svg>',
    teams: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="2" y="6" width="12" height="12" rx="2"/><path d="M5.5 9.5h5M8 9.5v6"/><circle cx="18.5" cy="6.5" r="2"/><path d="M16 11h5v4a3 3 0 0 1-5 2"/></svg>',
    telegram: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m22 2-7 20-4-9-9-4z"/><path d="M22 2 11 13"/></svg>',
    sms: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>',
    linkedin: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-4 0v7h-4v-7a6 6 0 0 1 6-6z"/><rect x="2" y="9" width="4" height="12"/><circle cx="4" cy="4" r="2"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
    copylink: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>',
    more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8"/><path d="m16 6-4-4-4 4"/><path d="M12 2v13"/></svg>'
  };

  // Button markup for a share bar. cls is the page's own button class.
  function shareButtons(cls, onclickFn) {
    var order = ['whatsapp', 'gmail', 'email', 'slack', 'teams', 'telegram', 'sms', 'linkedin', 'copylink', 'copy', 'more'];
    return order.filter(function (k) { return k !== 'more' || !!navigator.share; }).map(function (k) {
      return '<button type="button" class="' + cls + ' be-sh-' + k + '" data-share="' + k + '" onclick="' + onclickFn + '(\'' + k + '\')">' + ICONS[k] + '<span>' + TARGETS[k] + '</span></button>';
    }).join('');
  }

  // Default message for a payment link.
  function payMessage(o) {
    o = o || {};
    var first = String(o.client || '').trim().split(/\s+/)[0] || 'there';
    if (/^(mr|mrs|ms|dr)\.?$/i.test(first)) first = String(o.client).trim().split(/\s+/).slice(0, 2).join(' ');
    var amt = Number(o.amount) > 0 ? o.amountText : '';
    var ref = o.invoice ? 'invoice ' + o.invoice : 'your invoice';
    var line = 'Hi ' + first + ', here is ' + ref + (amt ? ' for ' + amt : '') + (o.due ? ', due ' + o.due : '') + '.';
    return line + '\n\nYou can pay here with Payoneer, Wise, bank transfer and more:\n' + o.link +
      '\n\nPlease add the invoice number as the payment note. Thank you!\n' + (o.from || 'Abdullah') + ', Bidder Experts';
  }

  window.BETools = {
    readFiles: readFiles, skippedText: skippedText, extract: extract, localParse: localParse,
    payLink: payLink, payMessage: payMessage, phoneDigits: phoneDigits, share: share, shareButtons: shareButtons,
    copyText: copyText, curCode: curCode, curSymbol: curSymbol, kindOf: kindOf, TARGETS: TARGETS, ICONS: ICONS
  };
})();
