/**
 * Book One loader: read-only Google Drive access through a service account.
 *
 * Node crypto only (no googleapis dependency): sign an RS256 JWT, swap it at
 * oauth2.googleapis.com/token for an access token, cache that in memory.
 * The service account sees only what Jonathan shares with it as Viewer. Per his
 * choice (plan v1.0, option B) that is the twelve chapter folders, found through
 * sharedWithMe by name ("Ch03 — The Measure of Faith"). No WR_BOOK_FOLDER_ID.
 *
 * Never log Drive ids, key material or chapter text.
 */
const crypto = require('crypto');
const { b64url } = require('./session');

const SCOPE = 'https://www.googleapis.com/auth/drive.readonly';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DRIVE = 'https://www.googleapis.com/drive/v3';
const FOLDER_MIME = 'application/vnd.google-apps.folder';
const FOLDER_RE = /^Ch(\d{2})\s*[—–-]\s*(.+?)\s*$/;            // "Ch03 — The Measure of Faith"
const LISTEN_RE = /^(\d{4}-\d{2}-\d{2})_CH(\d{2})_Listening_v(\d+)\.(\d+)\.txt$/;
const FOLDER_TTL_MS = 10 * 60 * 1000;   // folder ids are stable; files are always re-listed

let tokenCache = null;    // { token, exp }
let folderCache = null;   // { at, folders }

class DriveError extends Error {
  constructor(msg, status) { super(msg); this.status = status; }
}

/** GOOGLE_SA_KEY holds the private_key field with "\n" escapes. Also tolerates
 *  surrounding quotes, real newlines, or a base64 of the whole PEM. */
function privateKey(env = process.env) {
  let k = String(env.GOOGLE_SA_KEY || '').trim();
  if (/^".*"$/s.test(k)) k = k.slice(1, -1);
  k = k.replace(/\\n/g, '\n');
  if (!/BEGIN [A-Z ]*PRIVATE KEY/.test(k)) {
    try { const d = Buffer.from(k, 'base64').toString('utf8'); if (/BEGIN [A-Z ]*PRIVATE KEY/.test(d)) k = d; } catch (e) {}
  }
  return k;
}

function makeJwt(env = process.env, nowSec = Math.floor(Date.now() / 1000)) {
  const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = b64url(JSON.stringify({
    iss: String(env.GOOGLE_SA_EMAIL || '').trim(),
    scope: SCOPE,
    aud: TOKEN_URL,
    iat: nowSec,
    exp: nowSec + 3600
  }));
  const input = header + '.' + claims;
  const sig = crypto.createSign('RSA-SHA256').update(input).end().sign(privateKey(env));
  return input + '.' + b64url(sig);
}

async function accessToken(env = process.env) {
  const now = Date.now();
  if (tokenCache && tokenCache.exp - 60000 > now) return tokenCache.token;
  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion: makeJwt(env)
  }).toString();
  const r = await fetch(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  if (!r.ok) throw new DriveError('token exchange failed (' + r.status + ')', 502);
  const j = await r.json();
  if (!j || !j.access_token) throw new DriveError('token exchange returned no token', 502);
  tokenCache = { token: j.access_token, exp: now + (Number(j.expires_in) || 3600) * 1000 };
  return tokenCache.token;
}

async function driveGet(path, params, env) {
  const tok = await accessToken(env);
  const qs = params ? '?' + new URLSearchParams(params).toString() : '';
  const r = await fetch(DRIVE + path + qs, { headers: { Authorization: 'Bearer ' + tok } });
  if (r.status === 401) tokenCache = null;
  if (!r.ok) throw new DriveError('drive request failed (' + r.status + ')', 502);
  return r;
}

async function listAll(q, env) {
  const out = [];
  let pageToken;
  do {
    const params = {
      q, pageSize: '1000',
      fields: 'nextPageToken,files(id,name,mimeType,modifiedTime,size,trashed)',
      supportsAllDrives: 'true', includeItemsFromAllDrives: 'true'
    };
    if (pageToken) params.pageToken = pageToken;
    const j = await (await driveGet('/files', params, env)).json();
    (j.files || []).forEach(f => out.push(f));
    pageToken = j.nextPageToken;
  } while (pageToken);
  return out;
}

/** Direct children only (so _ARCHIVE contents never appear), not trashed. */
function listChildren(folderId, env = process.env) {
  if (!/^[A-Za-z0-9_-]+$/.test(folderId)) throw new DriveError('bad folder id', 500);
  return listAll("'" + folderId + "' in parents and trashed = false", env);
}

/** Pure: from a list of Drive folders, keep "ChNN — Title" ones, one per chapter
 *  (latest modifiedTime wins if two share a number). */
function pickChapterFolders(files) {
  const by = {};
  (files || []).forEach(f => {
    if (!f || f.trashed || f.mimeType !== FOLDER_MIME) return;
    const m = FOLDER_RE.exec(f.name || '');
    if (!m) return;
    const key = 'ch' + m[1];
    const cur = by[key];
    if (!cur || String(f.modifiedTime || '') > String(cur.modifiedTime || '')) {
      by[key] = { key, num: m[1], title: f.name.trim(), id: f.id, modifiedTime: f.modifiedTime };
    }
  });
  return Object.keys(by).sort().map(k => by[k]);
}

/** The chapter folders shared with the service account. Cached for 10 minutes. */
async function chapterFolders(env = process.env) {
  if (folderCache && Date.now() - folderCache.at < FOLDER_TTL_MS) return folderCache.folders;
  const base = "mimeType = '" + FOLDER_MIME + "' and trashed = false";
  let folders = pickChapterFolders(await listAll('sharedWithMe = true and ' + base, env));
  // Some service accounts don't report sharedWithMe; everything they can see was
  // shared with them anyway, so fall back to all visible folders by name.
  if (!folders.length) folders = pickChapterFolders(await listAll(base, env));
  folderCache = { at: Date.now(), folders };
  return folders;
}

/** Pure newest-pick. Returns { file, version, date } or null. */
function pickNewest(files, chapterNum) {
  const c = [];
  (files || []).forEach(f => {
    if (!f || f.trashed) return;
    const name = f.name || '';
    if (/^Copy of/i.test(name)) return;
    if (f.mimeType !== 'text/plain') return;
    const m = LISTEN_RE.exec(name);
    if (!m) return;
    if (chapterNum != null && m[2] !== chapterNum) return;
    c.push({ file: f, date: m[1], major: parseInt(m[3], 10), minor: parseInt(m[4], 10) });
  });
  c.sort((a, b) =>
    (b.major - a.major) || (b.minor - a.minor) ||
    (a.date < b.date ? 1 : a.date > b.date ? -1 : 0) ||
    (String(a.file.modifiedTime || '') < String(b.file.modifiedTime || '') ? 1 : String(a.file.modifiedTime || '') > String(b.file.modifiedTime || '') ? -1 : 0));
  if (!c.length) return null;
  const t = c[0];
  return { file: t.file, version: t.major + '.' + t.minor, date: t.date };
}

async function downloadText(fileId, env = process.env) {
  if (!/^[A-Za-z0-9_-]+$/.test(fileId)) throw new DriveError('bad file id', 500);
  const r = await driveGet('/files/' + fileId, { alt: 'media', supportsAllDrives: 'true' }, env);
  return (await r.text()).replace(/^﻿/, '');
}

/** Newest listening copy for one chapter folder: { key, title, version, date, file } or a row with version null. */
async function newestForFolder(folder, env = process.env) {
  const pick = pickNewest(await listChildren(folder.id, env), folder.num);
  return pick
    ? { key: folder.key, title: folder.title, version: pick.version, date: pick.date, file: pick.file }
    : { key: folder.key, title: folder.title, version: null, date: null, file: null };
}

function _reset() { tokenCache = null; folderCache = null; }

module.exports = {
  SCOPE, TOKEN_URL, LISTEN_RE, FOLDER_RE, DriveError,
  privateKey, makeJwt, accessToken, listChildren, chapterFolders, pickChapterFolders,
  pickNewest, downloadText, newestForFolder, _reset
};

/* ======================================================================
 * Music loader (Job 6): the six mood folders "01_Wonder" .. "06_Reflective_Epilogue"
 * shared with the service account as Viewer. Only their direct children are read,
 * so _EXTRAS, _EXCLUDED, _ARCHIVE_FLAC and the zip packs (kept private) never show.
 * No Drive ids go to the browser: tracks are named by file name, and the server
 * looks the name up again on every download.
 * ==================================================================== */
const MOOD_RE = /^0([1-6])_[A-Za-z][A-Za-z_]*$/;                 // "04_Tension_Accord"
const TRACK_RE = /^(0[1-6])-\d{2}_[^/\\]+\.(mp3|m4a|aac|wav|ogg)$/i; // "04-12_Coker_OriWotW_23_Title.mp3"
const MUSIC_TTL_MS = 5 * 60 * 1000;
const MUSIC_CHUNK = 3.5 * 1024 * 1024;   // raw bytes per download part (base64 stays under 6 MB)
let moodCache = null;    // { at, folders }
let trackCache = null;   // { at, tracks }

/** Pure: keep the six mood folders, one per bucket (latest modifiedTime wins). */
function pickMoodFolders(files) {
  const by = {};
  (files || []).forEach(f => {
    if (!f || f.trashed || f.mimeType !== FOLDER_MIME) return;
    const m = MOOD_RE.exec((f.name || '').trim());
    if (!m) return;
    const bucket = '0' + m[1];
    const cur = by[bucket];
    if (!cur || String(f.modifiedTime || '') > String(cur.modifiedTime || '')) {
      by[bucket] = { bucket, name: f.name.trim(), id: f.id, modifiedTime: f.modifiedTime };
    }
  });
  return Object.keys(by).sort().map(k => by[k]);
}

/** Pure: audio tracks in one mood folder. Skips XX- (held back), "Copy of",
 *  folders, Google Docs, and any file whose prefix doesn't match its folder. */
function pickTracks(files, bucket) {
  const out = [];
  (files || []).forEach(f => {
    if (!f || f.trashed || f.mimeType === FOLDER_MIME) return;
    const name = (f.name || '').trim();
    if (/^XX-/i.test(name) || /^Copy of/i.test(name)) return;
    if (/^application\/vnd\.google-apps\./.test(f.mimeType || '')) return;
    const m = TRACK_RE.exec(name);
    if (!m || (bucket && m[1] !== bucket)) return;
    const size = Number(f.size) || 0;
    if (!size) return;
    out.push({ name, bucket: m[1], size, modifiedTime: f.modifiedTime || '', id: f.id, mimeType: f.mimeType || '' });
  });
  return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

/** Change tag the browser can compare without seeing the Drive id. */
function trackTag(t) {
  return crypto.createHash('sha256').update(t.id + '|' + t.modifiedTime + '|' + t.size).digest('hex').slice(0, 16);
}

async function moodFolders(env = process.env) {
  if (moodCache && Date.now() - moodCache.at < FOLDER_TTL_MS) return moodCache.folders;
  const base = "mimeType = '" + FOLDER_MIME + "' and trashed = false";
  let folders = pickMoodFolders(await listAll('sharedWithMe = true and ' + base, env));
  if (!folders.length) folders = pickMoodFolders(await listAll(base, env));
  moodCache = { at: Date.now(), folders };
  return folders;
}

/** Every track across the six mood folders (cached 5 min; pass fresh=true to re-list). */
async function musicTracks(env = process.env, fresh = false) {
  if (!fresh && trackCache && Date.now() - trackCache.at < MUSIC_TTL_MS) return trackCache.tracks;
  const folders = await moodFolders(env);
  const lists = await Promise.all(folders.map(f => listChildren(f.id, env).then(c => pickTracks(c, f.bucket))));
  const tracks = [].concat.apply([], lists).sort((a, b) => (a.name < b.name ? -1 : 1));
  trackCache = { at: Date.now(), tracks };
  return tracks;
}

/** Bytes [start, end] of one Drive file, as a Buffer. */
async function downloadRange(fileId, start, end, env = process.env) {
  if (!/^[A-Za-z0-9_-]+$/.test(fileId)) throw new DriveError('bad file id', 500);
  const tok = await accessToken(env);
  const r = await fetch(DRIVE + '/files/' + fileId + '?alt=media&supportsAllDrives=true', {
    headers: { Authorization: 'Bearer ' + tok, Range: 'bytes=' + start + '-' + end }
  });
  if (r.status === 401) tokenCache = null;
  if (r.status !== 206 && r.status !== 200) throw new DriveError('drive download failed (' + r.status + ')', 502);
  let buf = Buffer.from(await r.arrayBuffer());
  if (r.status === 200) buf = buf.subarray(start, end + 1);   // server ignored Range
  return buf;
}

function _resetMusic() { moodCache = null; trackCache = null; }

Object.assign(module.exports, {
  MOOD_RE, TRACK_RE, MUSIC_CHUNK, pickMoodFolders, pickTracks, trackTag,
  moodFolders, musicTracks, downloadRange, _resetMusic
});
