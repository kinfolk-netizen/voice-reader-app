// Book One Drive loader (Job 5) — offline tests.
// Stubbed fetch stands in for Google (oauth2 + Drive v3); the RSA key is generated
// at runtime and never written to disk. Run: node devtest/test_book_loader.mjs
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);

let fail = 0, pass = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('FAIL: ' + m); } else { pass++; console.log('ok: ' + m); } };

// ---------- env + key ----------
const { privateKey: PEM, publicKey: PUB } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' }
});
const ENV = {
  GOOGLE_SA_EMAIL: 'wr-reader@test-project.iam.gserviceaccount.com',
  GOOGLE_SA_KEY: PEM.trim().replace(/\n/g, '\\n'),   // as pasted into Netlify
  WR_BOOK_PASSCODE: 'quiet harbour under the ninth bell',
  WR_SESSION_SECRET: crypto.randomBytes(32).toString('hex')
};
const setEnv = (over = {}) => {
  for (const k of ['GOOGLE_SA_EMAIL', 'GOOGLE_SA_KEY', 'WR_BOOK_PASSCODE', 'WR_SESSION_SECRET', 'WR_BOOK_FOLDER_ID']) delete process.env[k];
  Object.assign(process.env, ENV, over);
  for (const k of Object.keys(over)) if (over[k] === undefined) delete process.env[k];
};
setEnv();

const session = require('../api/_lib/session.js');
const drive = require('../api/_lib/drive.js');
const bookAuth = require('../api/book-auth.js');
const bookChapters = require('../api/book-chapters.js');
const bookChapter = require('../api/book-chapter.js');
bookAuth._setFailDelay(20);

// ---------- fake Drive ----------
const FOLDER = 'application/vnd.google-apps.folder';
const CH_TEXT = {
  F01v4: 'CHAPTER ONE FIXTURE. Ka’el watched the tide come in over the stones of the old harbour wall.',
  F01v3: 'OLD v3 TEXT that must never be served.'
};
const sharedFolders = [
  { id: 'F00', name: 'Ch00 — Front Matter', mimeType: FOLDER, modifiedTime: '2026-11-01T00:00:00Z' },
  { id: 'F01', name: 'Ch01 — The Gate of Morning', mimeType: FOLDER, modifiedTime: '2026-11-01T00:00:00Z' },
  { id: 'F03', name: 'Ch03 — The Measure of Faith', mimeType: FOLDER, modifiedTime: '2026-11-01T00:00:00Z' },
  { id: 'FX', name: '_ARCHIVE', mimeType: FOLDER },
  { id: 'FN', name: 'Session notes', mimeType: FOLDER }
];
const children = {
  F00: [{ id: 'f00', name: '2026-11-04_CH00_Listening_v3.0.txt', mimeType: 'text/plain', modifiedTime: '2026-11-04T10:00:00Z' }],
  F01: [
    { id: 'F01v3', name: '2026-11-04_CH01_Listening_v3.0.txt', mimeType: 'text/plain', modifiedTime: '2026-11-04T10:00:00Z' },
    { id: 'F01v4', name: '2026-11-04_CH01_Listening_v4.0.txt', mimeType: 'text/plain', modifiedTime: '2026-11-04T11:00:00Z' },
    { id: 'F01copy', name: 'Copy of 2026-11-04_CH01_Listening_v4.0.txt', mimeType: 'text/plain', modifiedTime: '2026-11-05T11:00:00Z' },
    { id: 'F01dram', name: '2026-11-06_CH01_Dramatized_Cast_v5.0.txt', mimeType: 'text/plain' },
    { id: 'F01doc', name: '2026-11-07_CH01_Listening_v9.0.txt', mimeType: 'application/vnd.google-apps.document' },
    { id: 'F01arch', name: '_ARCHIVE', mimeType: FOLDER }
  ],
  F03: [{ id: 'F03doc', name: 'Ch03 script', mimeType: 'application/vnd.google-apps.document' }]
};
let calls = [];
let assertions = [];
global.fetch = async (url, opts = {}) => {
  const u = new URL(url);
  calls.push(u.origin + u.pathname + (u.search ? '?' + u.searchParams.get('q') : ''));
  const res = (status, body, isText) => ({
    ok: status < 300, status,
    json: async () => (isText ? JSON.parse(body) : body),
    text: async () => (isText ? body : JSON.stringify(body))
  });
  if (u.href === drive.TOKEN_URL) {
    const p = new URLSearchParams(opts.body);
    assertions.push(p.get('assertion'));
    return res(200, { access_token: 'ya29.test', expires_in: 3600 });
  }
  if (u.origin === 'https://www.googleapis.com' && u.pathname === '/drive/v3/files') {
    const q = u.searchParams.get('q') || '';
    if (/sharedWithMe = true/.test(q)) return res(200, { files: sharedFolders });
    const m = /^'([^']+)' in parents and trashed = false$/.exec(q);
    if (m) return res(200, { files: children[m[1]] || [] });
    return res(400, { error: 'unexpected query' });
  }
  const dm = /^\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname);
  if (dm && u.searchParams.get('alt') === 'media') return res(200, '﻿' + (CH_TEXT[dm[1]] || 'TEXT ' + dm[1]), true);
  return res(404, {});
};

const ev = (method, { body, token, qs } = {}) => ({
  httpMethod: method, body: body ? JSON.stringify(body) : null,
  headers: token ? { authorization: 'Bearer ' + token } : {},
  queryStringParameters: qs || {}
});
const hdrOK = (r, label) => {
  ok(r.headers && r.headers['Cache-Control'] === 'no-store', label + ': Cache-Control no-store');
  ok(!Object.keys(r.headers || {}).some(h => /^access-control-/i.test(h)), label + ': no CORS header');
  ok(/^application\/json/.test(r.headers['Content-Type']), label + ': JSON');
};

// ---------- 1. newest pick ----------
const tf = (name, extra = {}) => ({ id: name, name, mimeType: 'text/plain', modifiedTime: '2026-11-04T00:00:00Z', ...extra });
let p = drive.pickNewest([tf('2026-11-04_CH01_Listening_v3.0.txt'), tf('2026-11-04_CH01_Listening_v4.0.txt')], '01');
ok(p && p.version === '4.0', '1. v4.0 beats v3.0');
p = drive.pickNewest([tf('2026-11-04_CH02_Listening_v10.0.txt'), tf('2026-12-01_CH02_Listening_v9.0.txt')], '02');
ok(p && p.version === '10.0', '1. v10.0 beats v9.0 (numeric, not string)');
p = drive.pickNewest([tf('2026-11-04_CH02_Listening_v3.2.txt'), tf('2026-11-04_CH02_Listening_v3.10.txt')], '02');
ok(p && p.version === '3.10', '1. v3.10 beats v3.2 (minor numeric)');
p = drive.pickNewest([tf('2026-11-04_CH02_Listening_v3.0.txt'), tf('2026-12-01_CH02_Listening_v3.0.txt')], '02');
ok(p && p.date === '2026-12-01', '1. same version, later date wins');
p = drive.pickNewest([tf('2026-11-04_CH02_Listening_v3.0.txt', { id: 'a', modifiedTime: '2026-11-04T01:00:00Z' }),
                      tf('2026-11-04_CH02_Listening_v3.0.txt', { id: 'b', modifiedTime: '2026-11-04T09:00:00Z' })], '02');
ok(p && p.file.id === 'b', '1. same version + date, later modifiedTime wins');

// ---------- 2. ignores strays ----------
p = drive.pickNewest(children.F01, '01');
ok(p && p.file.id === 'F01v4', '2. Ch01 picks v4.0, not the "Copy of", the Google Doc or the dramatized copy');
ok(drive.pickNewest(children.F03, '03') === null, '2. folder with only a Doc -> no listening copy');
ok(drive.pickNewest([tf('Copy of 2026-11-04_CH01_Listening_v4.0.txt')], '01') === null, '2. "Copy of" ignored');
ok(drive.pickNewest([tf('2026-11-04_CH01_Listening_v4.0.txt', { trashed: true })], '01') === null, '2. trashed ignored');
ok(drive.pickNewest([tf('2026-11-04_CH05_Listening_v4.0.txt')], '01') === null, '2. a CH05 file misfiled in Ch01 is ignored');
ok(drive.pickNewest([tf('2026-11-04_CH01_Listening_v4.0.md')], '01') === null, '2. non-.txt name ignored');
const folders = drive.pickChapterFolders(sharedFolders.concat([{ id: 'Fh', name: 'Ch02 - Hyphen Title', mimeType: FOLDER }]));
ok(folders.map(f => f.key).join() === 'ch00,ch01,ch02,ch03', '2. chapter folders by name (em dash or hyphen); _ARCHIVE + notes skipped');

// ---------- 3. direct children only ----------
drive._reset(); calls = [];
await drive.listChildren('F01');
ok(calls.length === 2 && /'F01' in parents and trashed = false$/.test(calls[1]) && !/ancestors/.test(calls[1]), '3. lists direct children only (in parents, never ancestors)');
let threw = false; try { drive.listChildren("x' or name contains '"); } catch (e) { threw = true; }
ok(threw, '3. folder id is validated before it goes into a query');

// ---------- 7. JWT ----------
const jwt = assertions[0] || '';
const [h64, c64, s64] = jwt.split('.');
const dec = s => JSON.parse(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());
ok(jwt.split('.').length === 3, '7. JWT has three parts');
ok(dec(h64).alg === 'RS256' && dec(h64).typ === 'JWT', '7. header RS256/JWT');
const cl = dec(c64);
ok(cl.scope === 'https://www.googleapis.com/auth/drive.readonly', '7. scope is drive.readonly');
ok(cl.aud === 'https://oauth2.googleapis.com/token' && cl.iss === ENV.GOOGLE_SA_EMAIL && cl.exp - cl.iat === 3600, '7. aud/iss/exp');
ok(crypto.createVerify('RSA-SHA256').update(h64 + '.' + c64).verify(PUB, Buffer.from(s64.replace(/-/g, '+').replace(/_/g, '/'), 'base64')), '7. signature verifies with the public key');
calls = []; await drive.listChildren('F01');
ok(calls.length === 1, '7. access token cached (no second token exchange)');

// ---------- 4. passcode + tokens ----------
drive._reset(); calls = [];
let r = await bookAuth.handler(ev('POST', { body: { passcode: 'wrong guess' } }));
ok(r.statusCode === 401, '4. wrong passcode -> 401'); hdrOK(r, '4. auth 401');
r = await bookAuth.handler(ev('POST', { body: {} }));
ok(r.statusCode === 401, '4. empty passcode -> 401');
ok(calls.length === 0, '4. failed unlock made zero Google/Drive calls');
const t0 = Date.now(); bookAuth._setFailDelay(1500);
await bookAuth.handler(ev('POST', { body: { passcode: 'nope' } }));
ok(Date.now() - t0 >= 1400, '4. failure waits ~1.5 s'); bookAuth._setFailDelay(20);
r = await bookAuth.handler(ev('POST', { body: { passcode: ENV.WR_BOOK_PASSCODE } }));
ok(r.statusCode === 200, '4. right passcode -> 200'); hdrOK(r, '4. auth 200');
const tok = JSON.parse(r.body).token;
ok(!!session.verifyToken(tok), '4. token verifies');
ok(!r.body.includes(ENV.WR_BOOK_PASSCODE) && !r.body.includes(ENV.WR_SESSION_SECRET), '4. response never echoes passcode or secret');
const exp = session.verifyToken(tok).exp;
ok(Math.abs(exp - (Date.now() + 30 * 864e5)) < 60000, '4. token lasts 30 days');
ok(calls.length === 0, '4. unlock itself never touches Drive');
const [pl, sg] = tok.split('.');
const tampered = Buffer.from(JSON.stringify({ v: 1, exp: Date.now() + 365 * 864e5 })).toString('base64url') + '.' + sg;
r = await bookChapters.handler(ev('GET', { token: tampered }));
ok(r.statusCode === 401, '4. tampered payload -> 401');
r = await bookChapters.handler(ev('GET', { token: pl + '.' + sg.slice(0, -2) + 'AA' }));
ok(r.statusCode === 401, '4. tampered signature -> 401');
const expired = session.signToken(process.env, Date.now() - 31 * 864e5);
r = await bookChapters.handler(ev('GET', { token: expired }));
ok(r.statusCode === 401, '4. expired token -> 401'); hdrOK(r, '4. chapters 401');
r = await bookChapter.handler(ev('GET', { qs: { ch: '01' } }));
ok(r.statusCode === 401, '4. no token -> 401');
setEnv({ WR_SESSION_SECRET: 'rotated-' + crypto.randomBytes(16).toString('hex') });
ok(!session.verifyToken(tok), '4. rotating WR_SESSION_SECRET kills old tokens');
setEnv();
ok(calls.length === 0, '4. rejected tokens made zero Drive calls');

// ---------- list + load ----------
drive._reset(); calls = [];
r = await bookChapters.handler(ev('GET', { token: tok }));
ok(r.statusCode === 200, 'list -> 200'); hdrOK(r, 'list');
const list = JSON.parse(r.body).chapters;
ok(list.length === 12 && list[0].key === 'ch00' && list[11].key === 'ch11', 'list always has ch00..ch11');
const c1 = list.find(c => c.key === 'ch01');
ok(c1.version === '4.0' && c1.date === '2026-11-04' && c1.title === 'Ch01 — The Gate of Morning', 'Ch01 row: title from folder, v4.0, date');
ok(list.find(c => c.key === 'ch03').version === null, 'Ch03 (no copy) -> version null ("No listening copy yet")');
ok(list.find(c => c.key === 'ch07').version === null, 'missing folder -> version null');
ok(!/F0\d|f00/.test(r.body), 'list sends no Drive ids to the browser');

// ---------- 8. client file id ignored ----------
calls = [];
r = await bookChapter.handler(ev('GET', { token: tok, qs: { ch: '01', fileId: 'F01v3', id: 'F01v3' } }));
ok(r.statusCode === 200, '8. load ch01 -> 200'); hdrOK(r, '8. chapter');
let j = JSON.parse(r.body);
ok(j.text === CH_TEXT.F01v4 && j.version === '4.0', '8. serves the newest (v4.0) even when the browser sends the v3 file id; BOM stripped');
ok(!calls.some(c => /F01v3/.test(c)), '8. the browser-sent id was never requested');
ok(calls.some(c => /'F01' in parents/.test(c)), '8. chapter folder re-listed server-side');
r = await bookChapter.handler(ev('GET', { token: tok, qs: { ch: '03' } }));
ok(r.statusCode === 404 && JSON.parse(r.body).error === 'No listening copy yet', 'ch03 with no copy -> 404');
for (const bad of ['12', '1', '../x', "01' or '1", '']) {
  r = await bookChapter.handler(ev('GET', { token: tok, qs: { ch: bad } }));
  ok(r.statusCode === 400, 'bad chapter "' + bad + '" -> 400');
}

// ---------- 5. missing env ----------
for (const k of session.REQUIRED_ENV) {
  setEnv({ [k]: undefined }); calls = [];
  for (const [name, fn, e] of [['auth', bookAuth, ev('POST', { body: { passcode: ENV.WR_BOOK_PASSCODE } })],
                              ['chapters', bookChapters, ev('GET', { token: tok })],
                              ['chapter', bookChapter, ev('GET', { token: tok, qs: { ch: '01' } })]]) {
    r = await fn.handler(e);
    const b = r.body;
    ok(r.statusCode === 503 && JSON.parse(b).error === 'Book loader not set up' &&
       !/GOOGLE|WR_|PASSCODE|SECRET|SA_/.test(b), '5. ' + name + ' without ' + k + ' -> 503, no variable names');
    hdrOK(r, '5. ' + name + ' 503');
  }
  ok(calls.length === 0, '5. no Drive calls when ' + k + ' is missing');
}
setEnv();

// ---------- Drive failure ----------
drive._reset();
const realFetch = global.fetch;
const logs = []; const realErr = console.error; console.error = (...a) => logs.push(a.join(' '));
global.fetch = async () => ({ ok: false, status: 403, json: async () => ({}), text: async () => '' });
r = await bookChapter.handler(ev('GET', { token: tok, qs: { ch: '01' } }));
console.error = realErr; global.fetch = realFetch;
ok(r.statusCode === 502, 'Drive down -> 502');
ok(logs.length && !logs.some(l => /F01|BEGIN|PRIVATE|ya29|Ka.el/.test(l)), 'error logs carry no ids, keys or text');

// key tolerance
ok(/BEGIN PRIVATE KEY/.test(drive.privateKey({ GOOGLE_SA_KEY: '"' + ENV.GOOGLE_SA_KEY + '"' })), 'GOOGLE_SA_KEY in quotes still parses');
ok(/BEGIN PRIVATE KEY/.test(drive.privateKey({ GOOGLE_SA_KEY: Buffer.from(PEM).toString('base64') })), 'GOOGLE_SA_KEY as base64 still parses');
ok(drive.privateKey(ENV).split('\n').length > 10, '"\\n" escapes become real line breaks');

// ---------- 6. CORS scope in netlify.toml ----------
const toml = fs.readFileSync('netlify.toml', 'utf8');
const hdrFor = [...toml.matchAll(/\[\[headers\]\][^[]*?for\s*=\s*"([^"]+)"/g)].map(m => m[1]);
const globMatch = (g, p) => new RegExp('^' + g.split('*').map(s => s.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*') + '$').test(p);
for (const fn of ['book-auth', 'book-chapters', 'book-chapter']) {
  ok(!hdrFor.some(g => globMatch(g, '/.netlify/functions/' + fn)), '6. netlify.toml headers do not cover /.netlify/functions/' + fn);
}
const loader = fs.readFileSync('public/book-loader.js', 'utf8');
ok(/API = '\/\.netlify\/functions\/'/.test(loader) && !/['"]\/api\/book/.test(loader), '6. app calls /.netlify/functions/book-* directly, not /api/*');

// ---------- 9. repo scan of public/ ----------
const files = [];
(function walk(d) { for (const f of fs.readdirSync(d)) { const q = path.join(d, f); fs.statSync(q).isDirectory() ? walk(q) : files.push(q); } })('public');
const textual = files.filter(f => /\.(html|js|json|css|txt|md|svg)$/i.test(f));
const hits = textual.filter(f => {
  const s = fs.readFileSync(f, 'utf8');
  return /BEGIN [A-Z ]*PRIVATE KEY/.test(s) || s.includes(ENV.WR_BOOK_PASSCODE) || s.includes(ENV.GOOGLE_SA_EMAIL) ||
         s.includes(CH_TEXT.F01v4.slice(0, 40)) || /GOOGLE_SA_KEY|WR_SESSION_SECRET|WR_BOOK_PASSCODE/.test(s);
});
ok(hits.length === 0, '9. public/ has no private key, env names/values or chapter text ' + hits.join(','));
ok(!files.some(f => /\.txt$/i.test(f)), '9. no .txt files under public/');
ok(!fs.readdirSync('api').some(f => /\.txt$|\.json$/.test(f)) && !fs.existsSync('api/_lib/key.pem'), '9. no key or chapter files under api/');

// ---------- 10. resume re-anchor + notes ----------
const g = {}; global.window = g;
new Function('window', 'document', 'localStorage', loader)(g, undefined, {});
const B = g.__wrBook;
const v1 = 'Intro line here. ' + 'The bells rang over the harbour as Junia counted the boats. '.repeat(1) + 'Then the gate opened and the light poured through the arch. The end came slowly.';
const off = v1.indexOf('the light poured');
const saved = B.packPos(v1, off, '3.0');
let rp = B.resolvePos(saved, v1, '3.0');
ok(rp.offset === off && !rp.fallback, '10. same version -> same offset');
const v2 = 'A brand new opening paragraph was added in this revision of the chapter. ' + v1;
rp = B.resolvePos(saved, v2, '3.1');
ok(rp.offset === v2.indexOf('the light poured') && !rp.fallback, '10. text changed, snippet found -> exact new offset');
const v3 = 'Completely rewritten chapter text with nothing in common at all. '.repeat(6);
rp = B.resolvePos(saved, v3, '4.0');
ok(rp.fallback && Math.abs(rp.offset - Math.round(off / v1.length * v3.length)) <= 1, '10. snippet not found -> proportional fallback');
ok(B.resolvePos(null, v1, '3.0') === null, '10. nothing saved -> null');
ok(B.resolvePos('120', v1, '3.0').offset === 120, '10. old plain-number position still reads');
const notes = [
  { offset: off, pct: 60, passage: 'Then the gate opened and the light poured through the arch.', ver: '3.0', note: 'keep' },
  { offset: 5, pct: 2, passage: 'A sentence that was cut from the new version entirely.', ver: '3.0', note: 'gone' },
  { offset: 0, pct: 0, passage: 'Intro line here.', ver: '3.1', note: 'already current' }
];
const rn = B.reanchorNotes(notes, v2, '3.1');
ok(rn.changed, '10. notes changed');
ok(rn.notes[0].offset === v2.indexOf('Then the gate') && rn.notes[0].ver === '3.1' && !rn.notes[0].stale, '10. note re-anchored by passage text');
ok(rn.notes[1].stale === true, '10. unplaceable note marked stale ("From an earlier version")');
ok(rn.notes[2] === notes[2], '10. note on the current version untouched');
ok(B.prettyDate('2026-11-04').length > 0 && B.prettyDate('bad') === 'bad', 'prettyDate');

// index.html wiring
const html = fs.readFileSync('public/index.html', 'utf8');
ok(html.indexOf('id="book-card"') > 0 && html.indexOf('id="book-card"') < html.indexOf('id="manuscript-card"'), 'Book One card sits above Manuscript');
ok(/<script src="book-loader\.js"><\/script>/.test(html), 'index.html loads book-loader.js');
ok(/if \(this\.bookChapter\) return 'vr-b1-' \+ this\.bookChapter\.key;/.test(html), 'Drive chapters key place + notes by chapter (vr-b1-chNN)');
ok(/use-text-btn'\)\.addEventListener\('click', \(\) => \{ this\.bookChapter = null; this\.loadText\(\); \}\)/.test(html), 'Load Text (pasted) clears the Drive chapter');
ok(/lsSet\(TK, j\.token\)/.test(loader) && !/lsSet\([^)]*pass/i.test(loader), 'only the token is stored, never the passcode');
ok(/'wr-book-session'/.test(loader), 'token key is wr-book-session');

// ---------- 11. music ----------
const mjs = fs.readFileSync('public/music-player.js', 'utf8');
const map = JSON.parse(fs.readFileSync('public/music-map.json', 'utf8'));
const handlers = {};
const mw = { addEventListener: (n, f) => { handlers[n] = f; } };
const mdoc = { readyState: 'loading', addEventListener() {}, getElementById: () => null };
new Function('window', 'document', 'localStorage', mjs)(mw, mdoc, { getItem: () => null, setItem() {} });
ok(typeof handlers['wr:chapter'] === 'function', '11. music-player listens for wr:chapter');
mw.__wrMusic.state.map = map;
handlers['wr:chapter']({ detail: { key: 'ch08' } });
ok(mw.__wrMusic.state.chap === 'ch08' && mw.__wrMusic.state.bucket === '06', '11. wr:chapter ch08 -> bucket 06');
ok(/use-text-btn/.test(mjs) && /detectChapter\(t && t\.value\)/.test(mjs), '11. pasted-text click hook still there');
ok(/dispatchEvent\(new CustomEvent\('wr:chapter', \{ detail: \{ key: j\.key \} \}\)\)/.test(loader), '11. book loader dispatches wr:chapter after load');

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
