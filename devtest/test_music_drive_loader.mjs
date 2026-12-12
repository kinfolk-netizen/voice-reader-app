// Music Drive loader (Job 6) — offline tests.
// Stubbed fetch stands in for Google; the RSA key is generated at runtime and
// never written to disk. Run: node devtest/test_music_drive_loader.mjs
import fs from 'fs';
import crypto from 'crypto';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);

let fail = 0, pass = 0;
const ok = (c, m) => { if (!c) { fail++; console.log('FAIL: ' + m); } else { pass++; console.log('ok: ' + m); } };

const { privateKey: PEM } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' }
});
Object.assign(process.env, {
  GOOGLE_SA_EMAIL: 'wr-reader@test-project.iam.gserviceaccount.com',
  GOOGLE_SA_KEY: PEM.trim().replace(/\n/g, '\\n'),
  WR_BOOK_PASSCODE: 'quiet harbour under the ninth bell',
  WR_SESSION_SECRET: crypto.randomBytes(32).toString('hex')
});
const session = require('../api/_lib/session.js');
const drive = require('../api/_lib/drive.js');
const musicList = require('../api/music-list.js');
const musicTrack = require('../api/music-track.js');

// ---------- fake Drive ----------
const FOLDER = 'application/vnd.google-apps.folder';
const CHUNK = drive.MUSIC_CHUNK;
const BIG = crypto.randomBytes(CHUNK * 2 + 1234);      // 3 parts
const SMALL = crypto.randomBytes(5000);
const shared = [
  { id: 'M01', name: '01_Wonder', mimeType: FOLDER, modifiedTime: '2026-11-07T00:00:00Z' },
  { id: 'M04', name: '04_Tension_Accord', mimeType: FOLDER, modifiedTime: '2026-11-07T00:00:00Z' },
  { id: 'M06', name: '06_Reflective_Epilogue', mimeType: FOLDER, modifiedTime: '2026-11-07T00:00:00Z' },
  { id: 'C01', name: 'Ch01 — The Gate of Morning', mimeType: FOLDER },
  { id: 'MX', name: '_EXTRAS', mimeType: FOLDER },          // would only show if it were shared
  { id: 'MP', name: 'MUSIC', mimeType: FOLDER }
];
const mp3 = (id, name, size, extra = {}) => ({ id, name, mimeType: 'audio/mpeg', size: String(size), modifiedTime: '2026-11-07T00:11:16Z', ...extra });
const children = {
  M01: [mp3('t1', '01-01_Coker_Ori_01_Main-Theme.mp3', BIG.length), mp3('t2', '01-02_Martia_PF2_01_Dawn.mp3', SMALL.length),
        mp3('tx', 'XX-01-03_Held-Back.mp3', 10), mp3('tc', 'Copy of 01-01_Coker_Ori_01_Main-Theme.mp3', 10),
        { id: 'tf', name: '_ARCHIVE_FLAC', mimeType: FOLDER }, mp3('tz', 'WitnessReader_Music_PhonePack.zip', 99, { mimeType: 'application/zip' }),
        mp3('tw', '04-09_Misfiled.mp3', 10)],
  M04: [mp3('t4', '04-01_Fiechter_CHC2_16_Who-at-My-Door.mp3', SMALL.length)],
  M06: [],
  MX: [mp3('te', '01-99_Extra.mp3', 10)]
};
const BYTES = { t1: BIG, t2: SMALL, t4: SMALL, te: SMALL };
let ranges = [];
global.fetch = async (url, opts = {}) => {
  const u = new URL(url);
  const res = (status, body) => ({ ok: status < 300, status, json: async () => body, text: async () => JSON.stringify(body),
    arrayBuffer: async () => (Buffer.isBuffer(body) ? body.buffer.slice(body.byteOffset, body.byteOffset + body.length) : new ArrayBuffer(0)) });
  if (u.href === drive.TOKEN_URL) return res(200, { access_token: 'ya29.test', expires_in: 3600 });
  if (u.pathname === '/drive/v3/files') {
    const q = u.searchParams.get('q') || '';
    if (/sharedWithMe = true/.test(q)) return res(200, { files: shared });
    const m = /^'([^']+)' in parents and trashed = false$/.exec(q);
    if (m) return res(200, { files: children[m[1]] || [] });
    return res(400, {});
  }
  const dm = /^\/drive\/v3\/files\/([^/]+)$/.exec(u.pathname);
  if (dm && u.searchParams.get('alt') === 'media') {
    const r = /^bytes=(\d+)-(\d+)$/.exec((opts.headers || {}).Range || '');
    ranges.push((opts.headers || {}).Range);
    const b = BYTES[dm[1]]; if (!b || !r) return res(404, {});
    return res(206, b.subarray(+r[1], +r[2] + 1));
  }
  return res(404, {});
};
const tok = session.signToken();
const ev = (qs, token = tok, method = 'GET') => ({ httpMethod: method, headers: token ? { authorization: 'Bearer ' + token } : {}, queryStringParameters: qs || {} });

// ---------- 1. pure pickers ----------
const mf = drive.pickMoodFolders(shared);
ok(mf.map(f => f.bucket).join() === '01,04,06', '1. mood folders by name; chapter folders, _EXTRAS and MUSIC skipped');
const tr = drive.pickTracks(children.M01, '01');
ok(tr.map(t => t.name).join() === '01-01_Coker_Ori_01_Main-Theme.mp3,01-02_Martia_PF2_01_Dawn.mp3', '1. tracks: XX-, Copy of, folders, zips and misfiled prefixes skipped');
ok(drive.TRACK_RE.test('05-10_Coker_OriWotW_43_Escape-with-the-Memory-of-the-Fo.mp3'), '1. real track name matches');
ok(!drive.TRACK_RE.test('../01-01_x.mp3') && !drive.TRACK_RE.test('01-01_a/b.mp3'), '1. path characters rejected');
const tag1 = drive.trackTag({ id: 'a', modifiedTime: 'm', size: 1 });
ok(/^[0-9a-f]{16}$/.test(tag1) && tag1 !== drive.trackTag({ id: 'a', modifiedTime: 'm2', size: 1 }), '1. tag is a hash and changes with the file');

// ---------- 2. music-list ----------
let r = await musicList.handler(ev({}, null));
ok(r.statusCode === 401, '2. list without token -> 401');
r = await musicList.handler(ev({}, 'x.y'));
ok(r.statusCode === 401, '2. list with forged token -> 401');
r = await musicList.handler(ev({}, tok, 'POST'));
ok(r.statusCode === 405, '2. POST -> 405');
r = await musicList.handler(ev());
const j = JSON.parse(r.body);
ok(r.statusCode === 200 && j.tracks.length === 3, '2. list -> 3 tracks from the shared mood folders');
ok(j.chunk === CHUNK && j.tracks[0].parts === 3 && j.tracks[1].parts === 1, '2. parts counted per track');
ok(!/"id"|t1|t2|t4|M01|M04/.test(r.body), '2. no Drive ids in the response');
ok(r.headers['Cache-Control'] === 'no-store', '2. no-store');

// ---------- 3. music-track ----------
const name = '01-01_Coker_Ori_01_Main-Theme.mp3';
r = await musicTrack.handler(ev({ name, part: '0' }, null));
ok(r.statusCode === 401, '3. track without token -> 401');
const got = [];
for (let p = 0; p < 3; p++) {
  r = await musicTrack.handler(ev({ name, part: String(p) }));
  ok(r.statusCode === 200 && r.isBase64Encoded === true, '3. part ' + p + ' -> 200 base64');
  ok(r.body.length < 6 * 1000 * 1000 - 2000, '3. part ' + p + ' body under the 6 MB function limit (' + r.body.length + ')');
  got.push(Buffer.from(r.body, 'base64'));
}
ok(Buffer.concat(got).equals(BIG), '3. three parts rebuild the exact file');
ok(ranges[0] === 'bytes=0-' + (CHUNK - 1), '3. Drive asked for byte ranges');
r = await musicTrack.handler(ev({ name, part: '3' }));
ok(r.statusCode === 416, '3. part past the end -> 416');
r = await musicTrack.handler(ev({ name: '01-99_Extra.mp3', part: '0' }));
ok(r.statusCode === 404, '3. a file in an unshared folder (_EXTRAS) -> 404');
r = await musicTrack.handler(ev({ name: 'XX-01-03_Held-Back.mp3', part: '0' }));
ok(r.statusCode === 400, '3. XX- track -> 400');
r = await musicTrack.handler(ev({ name: 'WitnessReader_Music_PhonePack.zip', part: '0' }));
ok(r.statusCode === 400, '3. zip pack -> 400');
r = await musicTrack.handler(ev({ name, part: '-1' }));
ok(r.statusCode === 400, '3. bad part -> 400');

// ---------- 4. client sync plan + page wiring ----------
const js = fs.readFileSync('public/music-player.js', 'utf8');
try { new Function(js); ok(true, '4. music-player.js parses'); } catch (e) { ok(false, '4. parses: ' + e.message); }
const g = {}; global.window = g; global.document = { readyState: 'loading', addEventListener() {} };
global.localStorage = { getItem: () => null, setItem() {} };
new Function('window', 'document', js)(g, global.document);
const plan = g.__wrMusic.planSync(
  [{ name: 'a.mp3', src: 'drive', tag: '1' }, { name: 'b.mp3', src: 'drive', tag: '1' }, { name: 'c.mp3', src: 'drive', tag: '1' }, { name: 'mine.mp3' }],
  [{ name: 'a.mp3', tag: '1' }, { name: 'b.mp3', tag: '2' }, { name: 'd.mp3', tag: '1' }]);
ok(plan.get.map(t => t.name).join() === 'b.mp3,d.mp3', '4. only changed and new tracks are downloaded');
ok(plan.drop.join() === 'c.mp3', '4. a track removed from Drive is dropped; device-only files kept');
ok(/music-list/.test(js) && /music-track/.test(js) && /wr-book-session/.test(js), '4. player uses the passcode session and the music proxies');
ok(!/googleapis|drive\.google|AWS_|SECRET|API_KEY/.test(js), '4. no Drive URLs or key names in the page');
ok(/Load music from Drive/.test(js), '4. setup button reads Load music from Drive');

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
