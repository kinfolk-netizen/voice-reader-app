/**
 * Book One loader: passcode check and session tokens (server only).
 *
 * Token = base64url(payload) + '.' + base64url(HMAC-SHA256(payload, WR_SESSION_SECRET))
 * payload = { v: 1, exp: <ms epoch, now + 30 days> }
 * The browser keeps the token, never the passcode. Changing WR_SESSION_SECRET in
 * Netlify kills every token at once (lost phone).
 */
const crypto = require('crypto');

const TOKEN_DAYS = 30;
const REQUIRED_ENV = ['GOOGLE_SA_EMAIL', 'GOOGLE_SA_KEY', 'WR_BOOK_PASSCODE', 'WR_SESSION_SECRET'];

function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_');
}
function fromB64url(s) {
  return Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64');
}

/** True when every Book One env var is present. Never says which one is missing. */
function configured(env = process.env) {
  return REQUIRED_ENV.every(k => typeof env[k] === 'string' && env[k].trim() !== '');
}

function sha256(s) { return crypto.createHash('sha256').update(String(s), 'utf8').digest(); }

/** Constant-time passcode comparison on equal-length SHA-256 digests. */
function passcodeMatches(given, env = process.env) {
  if (typeof given !== 'string' || !given) return false;
  return crypto.timingSafeEqual(sha256(given), sha256(env.WR_BOOK_PASSCODE || ''));
}

function hmac(payloadPart, env) {
  return crypto.createHmac('sha256', env.WR_SESSION_SECRET).update(payloadPart).digest();
}

function signToken(env = process.env, now = Date.now()) {
  const payload = b64url(JSON.stringify({ v: 1, exp: now + TOKEN_DAYS * 24 * 60 * 60 * 1000 }));
  return payload + '.' + b64url(hmac(payload, env));
}

/** Returns the payload for a good, unexpired token, else null. */
function verifyToken(token, env = process.env, now = Date.now()) {
  if (typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2 || !parts[0] || !parts[1]) return null;
  const want = hmac(parts[0], env);
  const got = fromB64url(parts[1]);
  if (got.length !== want.length || !crypto.timingSafeEqual(got, want)) return null;
  let p;
  try { p = JSON.parse(fromB64url(parts[0]).toString('utf8')); } catch (e) { return null; }
  if (!p || p.v !== 1 || typeof p.exp !== 'number' || p.exp <= now) return null;
  return p;
}

/** Pulls the bearer token from a Netlify event (header names may arrive lower-cased). */
function bearer(event) {
  const h = (event && event.headers) || {};
  const v = h.authorization || h.Authorization || '';
  const m = /^Bearer\s+(.+)$/i.exec(v);
  return m ? m[1].trim() : null;
}

/** Same-origin JSON response: no CORS header, never cached. */
function json(statusCode, obj) {
  return {
    statusCode,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    body: JSON.stringify(obj)
  };
}

const NOT_SET_UP = () => json(503, { error: 'Book loader not set up' });

module.exports = { configured, passcodeMatches, signToken, verifyToken, bearer, json, NOT_SET_UP, b64url, REQUIRED_ENV, TOKEN_DAYS };
