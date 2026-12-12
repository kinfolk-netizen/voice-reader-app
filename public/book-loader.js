/* Witness Reader — Book One loader (Job 5).
 * Passcode -> session token (localStorage 'wr-book-session'; never the passcode).
 * Chapter list and text come from /.netlify/functions/book-* (Google Drive, server side).
 * No chapter text is bundled or hosted here. Keys never reach the browser.
 * Same IIFE pattern as music-player.js; pure helpers exposed on window.__wrBook for devtest.
 */
(function () {
  'use strict';
  var API = '/.netlify/functions/';
  var TK = 'wr-book-session';
  var SNIP = 30;   // chars each side of the saved offset (~60-char snippet)

  function $(id) { return document.getElementById(id); }
  function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  function lsDel(k) { try { localStorage.removeItem(k); } catch (e) {} }

  /* ---------- Pure helpers (tested in devtest/test_book_loader.mjs) ---------- */

  function packPos(text, offset, version) {
    text = text || ''; offset = Math.max(0, Math.min(offset | 0, text.length));
    var sa = Math.max(0, offset - SNIP);
    return JSON.stringify({ o: offset, sa: sa, s: text.slice(sa, offset + SNIP), len: text.length, ver: version || null });
  }

  function escRe(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

  // All places `needle` occurs in `text` (whitespace-tolerant), nearest to `near` first.
  function findNear(text, needle, near) {
    needle = (needle || '').trim();
    if (needle.length < 12) return -1;
    var words = needle.split(/\s+/).map(escRe);
    var re = new RegExp(words.join('\\s+'), 'g'), m, best = -1, bestD = Infinity;
    while ((m = re.exec(text))) {
      var d = Math.abs(m.index - near);
      if (d < bestD) { bestD = d; best = m.index; }
      if (re.lastIndex === m.index) re.lastIndex++;
    }
    return best;
  }

  // -> { offset, fallback } or null. fallback = text changed and the snippet was not found.
  function resolvePos(raw, text, version) {
    if (!raw) return null;
    var p;
    try { p = JSON.parse(raw); } catch (e) { p = null; }
    if (typeof p === 'number') p = { o: p, len: text.length, ver: version };
    if (!p || typeof p.o !== 'number') return null;
    if (p.ver === version && p.len === text.length) return { offset: p.o, fallback: false };
    var guess = Math.round((p.len ? p.o / p.len : 0) * text.length);
    var i = findNear(text, p.s, guess - (p.o - (p.sa || 0)));
    if (i >= 0) {
      // offset inside the snippet: count back from the snippet's end if it was trimmed by findNear
      var lead = (p.s || '').length - (p.s || '').replace(/^\s+/, '').length;
      return { offset: Math.min(text.length, Math.max(0, i - lead + (p.o - (p.sa || 0)))), fallback: false };
    }
    var tail = text && p.s ? p.s.slice(p.o - (p.sa || 0)) : '';
    i = findNear(text, tail, guess);
    if (i >= 0) return { offset: i, fallback: false };
    return { offset: Math.min(text.length, Math.max(0, guess)), fallback: true };
  }

  // Re-anchor notes saved against another version. Unplaced ones get stale:true.
  function reanchorNotes(notes, text, version) {
    var changed = false;
    var out = (notes || []).map(function (n) {
      if (!n || n.ver === version) return n;
      var near = n.pct != null ? Math.round(n.pct / 100 * text.length) : (n.offset || 0);
      var i = findNear(text, n.passage, near);
      var c = Object.assign({}, n);
      if (i >= 0) {
        c.offset = i; c.pct = text.length ? Math.round(i / text.length * 100) : 0; c.ver = version; delete c.stale;
      } else {
        c.stale = true;
      }
      changed = true;
      return c;
    });
    return { notes: out, changed: changed };
  }

  function prettyDate(d) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(d || '');
    if (!m) return d || '';
    try { return new Date(+m[1], +m[2] - 1, +m[3]).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }); }
    catch (e) { return d; }
  }

  /* ---------- Network ---------- */

  function token() { return lsGet(TK); }

  function call(path, opts) {
    opts = opts || {};
    var h = { 'Content-Type': 'application/json' };
    var t = token(); if (t) h.Authorization = 'Bearer ' + t;
    return fetch(API + path, { method: opts.method || 'GET', headers: h, body: opts.body, cache: 'no-store', credentials: 'same-origin' })
      .then(function (r) {
        return r.json().catch(function () { return {}; }).then(function (j) {
          if (r.status === 401 && path !== 'book-auth') { lsDel(TK); showLock('Enter your passcode again.'); }
          if (!r.ok) { var e = new Error(j.error || ('Error ' + r.status)); e.status = r.status; throw e; }
          return j;
        });
      });
  }

  /* ---------- UI ---------- */

  function msg(t, kind) {
    var m = $('book-msg'); if (!m) return;
    m.textContent = t || '';
    m.className = 'status-msg ' + (kind || 'info') + (t ? '' : ' hidden');
  }

  function showLock(note) {
    var l = $('book-lock'), u = $('book-unlocked');
    if (l) l.classList.remove('hidden');
    if (u) u.classList.add('hidden');
    msg(note || '', note ? 'error' : 'info');
  }

  function showUnlocked() {
    var l = $('book-lock'), u = $('book-unlocked');
    if (l) l.classList.add('hidden');
    if (u) u.classList.remove('hidden');
  }

  function renderList(chapters) {
    var list = $('book-list'); if (!list) return;
    list.innerHTML = '';
    (chapters || []).forEach(function (c) {
      var row = document.createElement('div');
      row.className = 'book-row';
      var info = document.createElement('div');
      info.className = 'book-info';
      var t = document.createElement('div'); t.className = 'book-title'; t.textContent = c.title || c.key;
      var v = document.createElement('div'); v.className = 'book-ver';
      v.textContent = c.version ? ('v' + c.version + ' · ' + prettyDate(c.date)) : 'No listening copy yet';
      info.appendChild(t); info.appendChild(v);
      row.appendChild(info);
      if (c.version) {
        var b = document.createElement('button');
        b.className = 'book-load'; b.textContent = 'Load';
        b.addEventListener('click', function () { loadChapter(c.key, b); });
        row.appendChild(b);
      }
      list.appendChild(row);
    });
  }

  var refreshing = false;
  function refresh() {
    if (!token() || refreshing) return Promise.resolve();
    refreshing = true;
    showUnlocked();
    msg('Checking Drive for the newest copies…');
    return call('book-chapters').then(function (j) {
      renderList(j.chapters); msg('');
    }).catch(function (e) {
      if (e.status !== 401) msg(e.status === 503 ? 'Book loader not set up yet.' : 'Could not load the chapter list. ' + e.message, 'error');
    }).then(function () { refreshing = false; });
  }

  function loadChapter(key, btn) {
    var app = window.app; if (!app) return;
    if (btn) btn.disabled = true;
    msg('Loading ' + key.replace('ch', 'Ch') + '…');
    return call('book-chapter?ch=' + key.slice(2)).then(function (j) {
      var verKey = 'vr-b1-' + j.key + '-ver';
      var lastVer = lsGet(verKey);
      if (app.isPlaying && typeof app.stop === 'function') { try { app.stop(); } catch (e) {} }
      app.bookChapter = { key: j.key, version: j.version, date: j.date, title: j.title };
      $('text').value = j.text;
      return Promise.resolve(app.loadText()).then(function () {
        lsSet(verKey, j.version);
        try { window.dispatchEvent(new CustomEvent('wr:chapter', { detail: { key: j.key } })); } catch (e) {}
        var parts = [(j.title || j.key) + ' · v' + j.version + ' loaded.'];
        if (lastVer && lastVer !== j.version) parts.push('New version ' + j.version + ' since you last listened.');
        if (app._bookPosFallback) parts.push('Picked up near where you left off (text changed).');
        var stale = (app.notes || []).filter(function (n) { return n && n.stale; }).length;
        if (stale) parts.push(stale + (stale === 1 ? ' note' : ' notes') + ' from an earlier version.');
        msg(parts.join(' '), 'success');
        if (parts.length > 1 && typeof app.updateStatus === 'function') app.updateStatus(parts.slice(1).join(' '));
      });
    }).catch(function (e) {
      if (e.status !== 401) msg('Could not load that chapter. ' + e.message, 'error');
    }).then(function () { if (btn) btn.disabled = false; });
  }

  function unlock(ev) {
    if (ev) ev.preventDefault();
    var f = $('book-pass'); var pass = f ? f.value : '';
    if (!pass) return;
    var b = $('book-unlock-btn'); if (b) b.disabled = true;
    msg('Checking…');
    call('book-auth', { method: 'POST', body: JSON.stringify({ passcode: pass }) }).then(function (j) {
      lsSet(TK, j.token);
      if (f) f.value = '';
      return refresh();
    }).catch(function (e) {
      msg(e.status === 401 ? 'That passcode didn’t match.' : e.status === 503 ? 'Book loader not set up yet.' : 'Could not unlock. ' + e.message, 'error');
    }).then(function () { if (b) b.disabled = false; });
  }

  function lock(ev) {
    if (ev) ev.preventDefault();
    lsDel(TK);
    var list = $('book-list'); if (list) list.innerHTML = '';
    showLock();
  }

  function init() {
    var card = $('book-card'); if (!card) return;
    var form = $('book-lock'); if (form) form.addEventListener('submit', unlock);
    var lk = $('book-lock-link'); if (lk) lk.addEventListener('click', lock);
    var title = card.querySelector('.card-title');
    // fetch fresh every time the card opens (initCollapsibles toggles first)
    if (title) title.addEventListener('click', function () {
      setTimeout(function () { if (!card.classList.contains('collapsed')) refresh(); }, 0);
    });
    if (token()) { showUnlocked(); if (!card.classList.contains('collapsed')) refresh(); }
    else showLock();
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
  }
  window.__wrBook = { packPos: packPos, resolvePos: resolvePos, reanchorNotes: reanchorNotes, findNear: findNear, prettyDate: prettyDate, loadChapter: loadChapter, refresh: refresh };
})();
