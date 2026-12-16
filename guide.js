/* BrandKit Hub — shared kit codec, brand-sheet parser and client-guide renderer.
   Loaded by index.html, app.html and share.html. No dependencies, no network calls. */
(function () {
  "use strict";

  var MAP = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return MAP[c]; }); }
  function uid() { return Math.random().toString(36).slice(2, 9); }
  function uniq(a) {
    var out = [], seen = {};
    (a || []).forEach(function (v) {
      var k = String(v).trim().toLowerCase();
      if (!k || seen[k]) return;
      seen[k] = 1; out.push(String(v).trim());
    });
    return out;
  }

  /* ---------------- colour maths ---------------- */
  function normHex(h) {
    h = String(h == null ? '' : h).trim().replace(/^#/, '');
    if (/^[0-9a-f]{3}$/i.test(h)) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (!/^[0-9a-f]{6}$/i.test(h)) return '';
    return '#' + h.toLowerCase();
  }
  function rgb(hex) {
    var h = normHex(hex); if (!h) return null;
    return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
  }
  function rgbCss(hex) { var c = rgb(hex); return c ? 'rgb(' + c.join(', ') + ')' : ''; }
  function lum(hex) {
    var c = rgb(hex); if (!c) return 0;
    var a = c.map(function (v) { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); });
    return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
  }
  function contrast(a, b) {
    var l1 = lum(a), l2 = lum(b);
    var hi = Math.max(l1, l2), lo = Math.min(l1, l2);
    return (hi + 0.05) / (lo + 0.05);
  }
  function level(r) { return r >= 7 ? 'AAA' : r >= 4.5 ? 'AA' : r >= 3 ? 'AA large' : 'Fail'; }
  function fmtDate(iso) {
    if (!iso) return '';
    var d = new Date(iso); if (isNaN(d)) return '';
    return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' });
  }

  function inferRole(n) {
    n = String(n || '').toLowerCase();
    if (/primary|brand colour|brand color|main/.test(n)) return 'Primary';
    if (/second/.test(n)) return 'Secondary';
    if (/accent|highlight|pop/.test(n)) return 'Accent';
    if (/background|surface|paper|cream|canvas/.test(n)) return 'Background';
    if (/text|ink|body copy/.test(n)) return 'Text';
    if (/neutral|grey|gray|stone/.test(n)) return 'Neutral';
    return '';
  }

  /* ---------------- brand-sheet parser ----------------
     Reads a brand sheet pasted from Notion, Drive, a client brief or a competitor
     PDF: HEX codes (with the label in front of them), the two fonts, tone words,
     banned words, do/don't lines, hashtags and content pillars. Deterministic. */
  function splitList(s) {
    return String(s || '').split(/[,;|·•]+|\s{2,}/).map(function (x) { return x.trim(); }).filter(Boolean);
  }
  function splitHashtags(s) {
    return String(s || '').split(/[\s,]+/).filter(function (t) { return /^#[A-Za-z][A-Za-z0-9_]{1,32}$/.test(t); });
  }
  var HEXRE = /#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g;

  function parseBrandSheet(text) {
    var out = { name: '', colors: [], fonts: { h: '', b: '', hs: '', bs: '' }, tone: [], banned: [], dos: [], donts: [], tags: [], pillars: [] };
    var seen = {}, lines = String(text || '').replace(/\r/g, '').split('\n');
    lines.forEach(function (raw) {
      var line = raw.trim();
      if (!line) return;
      var m;
      if (!out.name && (m = line.match(/^(?:client|brand|company|account)\s*[:\-–]\s*(.+)$/i))) out.name = m[1].trim();
      if ((m = line.match(/^(?:heading|display|headline|title)\s*(?:font)?\s*[:\-–]\s*(.+)$/i))) out.fonts.h = m[1].trim();
      else if ((m = line.match(/^(?:body|text|paragraph)\s*(?:font)?\s*[:\-–]\s*(.+)$/i))) out.fonts.b = m[1].trim();
      else if ((m = line.match(/^(?:fonts|typography|type)\s*[:\-–]\s*(.+)$/i))) {
        var parts = m[1].split(/\s*[\/|·]\s*/).filter(Boolean);
        if (parts[0]) out.fonts.h = parts[0].trim();
        if (parts[1]) out.fonts.b = parts[1].trim();
      }
      if ((m = line.match(/^(?:tone|voice|personality|sound)\s*[:\-–]\s*(.+)$/i))) out.tone = out.tone.concat(splitList(m[1]));
      if ((m = line.match(/^(?:banned|avoid|never use|do not use|don'?t use)\s*[:\-–]?\s*(.+)$/i))) out.banned = out.banned.concat(splitList(m[1]));
      if ((m = line.match(/^do(?:'s|s)?\s*[:\-–]\s*(.+)$/i))) out.dos.push(m[1].trim());
      if ((m = line.match(/^don'?t(?:'s|s)?\s*[:\-–]\s*(.+)$/i))) out.donts.push(m[1].trim());
      if ((m = line.match(/^(?:#?\s*content\s+)?pillars?\s*[:\-–]\s*(.+)$/i))) {
        out.pillars = out.pillars.concat(splitList(m[1]).map(function (n) { return { name: n, share: '', note: '' }; }));
      }
      if ((m = line.match(/^(?:hashtags?|tags?)\s*[:\-–]\s*(.+)$/i))) out.tags = out.tags.concat(splitHashtags(m[1]));

      var hexes = line.match(HEXRE);
      if (hexes) {
        var label = line.replace(HEXRE, ' ').replace(/[|,;:–—-]+/g, ' ').replace(/\s+/g, ' ').trim();
        if (label.length > 30) label = '';
        hexes.forEach(function (hx, i) {
          var hex = normHex(hx);
          if (!hex || seen[hex]) return;
          seen[hex] = 1;
          var nm = label ? (hexes.length > 1 ? label + ' ' + (i + 1) : label) : 'Colour ' + (out.colors.length + 1);
          out.colors.push({ name: nm, hex: hex, role: inferRole(nm) });
        });
      }
      if (!/^(?:hashtags?|tags?)/i.test(line)) {
        var tags = line.match(/#[A-Za-z][A-Za-z0-9_]{1,32}/g);
        if (tags) out.tags = out.tags.concat(tags);
      }
    });
    out.colors = out.colors.slice(0, 12);
    out.tags = uniq(out.tags).filter(function (t) { return !/^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(t); });
    out.tone = uniq(out.tone).slice(0, 12);
    out.banned = uniq(out.banned).slice(0, 12);
    out.dos = uniq(out.dos).slice(0, 8);
    out.donts = uniq(out.donts).slice(0, 8);
    out.pillars = out.pillars.slice(0, 8);
    if (!out.fonts.hs && out.fonts.h) out.fonts.hs = '"' + out.fonts.h + '", Georgia, serif';
    if (!out.fonts.bs && out.fonts.b) out.fonts.bs = '"' + out.fonts.b + '", -apple-system, Segoe UI, sans-serif';
    return out;
  }

  /* ---------------- share-link codec ----------------
     The kit travels inside the link fragment: no server, no account.
     'z' + base64url(deflate-raw(JSON)) when CompressionStream exists,
     'p' + base64url(JSON) otherwise. Both are read by share.html. */
  function b64urlEncode(bytes) {
    var s = '', CH = 0x8000;
    for (var i = 0; i < bytes.length; i += CH) s += String.fromCharCode.apply(null, bytes.subarray(i, i + CH));
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function b64urlDecode(str) {
    var s = String(str || '').replace(/-/g, '+').replace(/_/g, '/');
    while (s.length % 4) s += '=';
    var bin = atob(s), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }
  function encode(obj) {
    var bytes = new TextEncoder().encode(JSON.stringify(obj));
    if (typeof CompressionStream === 'function') {
      return new Response(new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw')))
        .arrayBuffer()
        .then(function (buf) { return 'z' + b64urlEncode(new Uint8Array(buf)); })
        .catch(function () { return 'p' + b64urlEncode(bytes); });
    }
    return Promise.resolve('p' + b64urlEncode(bytes));
  }
  function decode(payload) {
    payload = String(payload || '');
    if (payload.length < 3) return Promise.reject(new Error('empty payload'));
    var tag = payload[0], bytes = b64urlDecode(payload.slice(1));
    if (tag === 'z') {
      if (typeof DecompressionStream !== 'function') return Promise.reject(new Error('no DecompressionStream'));
      return new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw')))
        .arrayBuffer()
        .then(function (buf) { return JSON.parse(new TextDecoder().decode(buf)); });
    }
    if (tag !== 'p') return Promise.reject(new Error('unknown payload'));
    return Promise.resolve(JSON.parse(new TextDecoder().decode(bytes)));
  }

  /* ---------------- client guide renderer ---------------- */
  function renderGuide(k) {
    k = k || {};
    var sec = { v: 1, g: 1, p: 1, l: 1 };
    if (k.sec) { ['v', 'g', 'p', 'l'].forEach(function (x) { if (k.sec[x] === 0) sec[x] = 0; }); }
    var fonts = k.f || ['', '', '', ''];
    var h = '';
    var meta = [k.i, k.w, k.contact].filter(Boolean).map(esc).join('<span class="dot">·</span>');

    h += '<header class="g-head">';
    h += '<div class="g-eyebrow">Brand guide</div>';
    h += '<h1 class="g-title">' + esc(k.n || 'Untitled client') + '</h1>';
    if (meta) h += '<div class="g-meta">' + meta + '</div>';
    if (k.u) h += '<div class="g-upd">Updated ' + esc(fmtDate(k.u)) + '</div>';
    h += '</header>';

    if ((k.c || []).length) {
      h += '<section class="g-sec"><h2>Colours <span class="g-n">' + k.c.length + '</span></h2><div class="g-swatches">';
      k.c.forEach(function (c) {
        var hex = normHex(c[1]) || '#000000';
        var rw = contrast(hex, '#ffffff'), rb = contrast(hex, '#000000');
        h += '<div class="g-sw">' +
          '<button class="g-chip" type="button" data-copy="' + esc(hex) + '" style="background:' + esc(hex) + '" aria-label="Copy ' + esc(hex) + '"></button>' +
          '<div class="g-swmeta"><b>' + esc(c[0] || 'Colour') + '</b>' +
          '<code class="g-code">' + esc(hex.toUpperCase()) + '</code>' +
          (c[2] ? '<span class="g-role">' + esc(c[2]) + '</span>' : '') +
          '<span class="g-ratio">on white ' + rw.toFixed(1) + ' · on black ' + rb.toFixed(1) + '</span>' +
          '</div></div>';
      });
      h += '</div></section>';
    }

    if (fonts[0] || fonts[1]) {
      h += '<section class="g-sec"><h2>Typography</h2><div class="g-type">';
      if (fonts[0]) {
        h += '<div class="g-typeRow"><div class="g-tlabel">Headings</div>' +
          '<div class="g-spec" style="font-family:' + esc(fonts[2] || fonts[0]) + '">Aa Northwind mornings</div>' +
          '<div class="g-stack"><code>' + esc(fonts[0]) + '</code>' +
          (fonts[2] ? '<span class="g-fallback">' + esc(fonts[2]) + '</span>' : '') +
          '<button class="g-cbtn" type="button" data-copy="' + esc(fonts[2] || ('"' + fonts[0] + '", sans-serif')) + '">Copy stack</button></div></div>';
      }
      if (fonts[1]) {
        h += '<div class="g-typeRow"><div class="g-tlabel">Body</div>' +
          '<div class="g-spec body" style="font-family:' + esc(fonts[3] || fonts[1]) + '">Send a message that sounds like a person, not a press release.</div>' +
          '<div class="g-stack"><code>' + esc(fonts[1]) + '</code>' +
          (fonts[3] ? '<span class="g-fallback">' + esc(fonts[3]) + '</span>' : '') +
          '<button class="g-cbtn" type="button" data-copy="' + esc(fonts[3] || ('"' + fonts[1] + '", sans-serif')) + '">Copy stack</button></div></div>';
      }
      h += '</div><p class="g-note">Fonts are named, not supplied — install or licence them separately.</p></section>';
    }

    if (sec.l && (k.l || []).length) {
      h += '<section class="g-sec"><h2>Logos</h2><div class="g-logos">';
      k.l.forEach(function (l) {
        var url = l[1] || '';
        h += '<a class="g-logo" href="' + esc(url) + '" target="_blank" rel="noopener">' +
          '<span class="g-logoimg"><img src="' + esc(url) + '" alt="' + esc(l[0] || 'Logo') + '" loading="lazy"></span>' +
          '<span class="g-logonm">' + esc(l[0] || 'Logo') + '<i>Open file</i></span></a>';
      });
      h += '</div></section>';
    }

    if (sec.v) {
      var tone = (k.t || [])[0] || [], banned = (k.t || [])[1] || [], dos = (k.t || [])[2] || [], donts = (k.t || [])[3] || [];
      if (tone.length || banned.length || dos.length || donts.length) {
        h += '<section class="g-sec"><h2>Voice</h2>';
        if (tone.length) h += '<div class="g-chips">' + tone.map(function (t) { return '<span class="g-pill">' + esc(t) + '</span>'; }).join('') + '</div>';
        h += '<div class="g-voice">';
        if (dos.length) h += '<div class="g-vcol"><h3 class="ok">Do</h3><ul>' + dos.map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('') + '</ul></div>';
        if (donts.length) h += '<div class="g-vcol"><h3 class="no">Don\'t</h3><ul>' + donts.map(function (d) { return '<li>' + esc(d) + '</li>'; }).join('') + '</ul></div>';
        h += '</div>';
        if (banned.length) h += '<div class="g-banned"><span class="g-blabel">Never use</span>' + banned.map(function (b) { return '<span class="g-bad">' + esc(b) + '</span>'; }).join('') + '</div>';
        h += '</section>';
      }
    }

    if (sec.g && (k.g || []).length) {
      h += '<section class="g-sec"><h2>Hashtag sets</h2><div class="g-tags">';
      k.g.forEach(function (t) {
        var set = t[1] || '';
        var n = set.split(/\s+/).filter(Boolean).length;
        h += '<div class="g-tagset"><div class="g-taghd"><b>' + esc(t[0] || 'Hashtags') + '</b><span>' + n + ' tags</span>' +
          '<button class="g-cbtn" type="button" data-copy="' + esc(set) + '">Copy</button></div>' +
          '<p class="g-tagtext">' + esc(set) + '</p></div>';
      });
      h += '</div></section>';
    }

    if (sec.p && (k.p || []).length) {
      h += '<section class="g-sec"><h2>Content pillars</h2><div class="g-pillars">';
      k.p.forEach(function (p) {
        var share = parseInt(p[1], 10) || 0;
        h += '<div class="g-pillar"><div class="g-pname">' + esc(p[0]) + (share ? '<span class="g-pshare">' + share + '%</span>' : '') + '</div>' +
          (share ? '<div class="g-pbar"><i style="width:' + Math.min(share, 100) + '%"></i></div>' : '') +
          (p[2] ? '<div class="g-pnote">' + esc(p[2]) + '</div>' : '') + '</div>';
      });
      h += '</div></section>';
    }

    h += '<footer class="g-foot"><span>' + (k.by ? 'Prepared by ' + esc(k.by) : '') + '</span>' +
      '<span>' + (k.bf ? 'Made with BrandKit Hub · free plan' : 'BrandKit Hub') + '</span></footer>';
    if (k.bf) h += '<div class="g-wm" aria-hidden="true">BRANDKIT HUB · FREE PREVIEW</div>';
    return h;
  }

  window.BK = {
    esc: esc, uid: uid, uniq: uniq,
    normHex: normHex, rgb: rgb, rgbCss: rgbCss, contrast: contrast, level: level,
    fmtDate: fmtDate, inferRole: inferRole, parseBrandSheet: parseBrandSheet,
    encode: encode, decode: decode, renderGuide: renderGuide
  };
})();
