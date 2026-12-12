/**
 * Book One loader: POST { passcode } -> { token }.
 * Called at /.netlify/functions/book-auth (same origin; not behind the /api/* CORS header).
 * A wrong passcode waits ~1.5 s and returns 401. It never touches Drive.
 */
const session = require('./_lib/session');

let FAIL_DELAY_MS = 1500;
const sleep = ms => new Promise(r => setTimeout(r, ms));

exports.handler = async (event) => {
  if (!session.configured()) return session.NOT_SET_UP();
  if (event.httpMethod !== 'POST') return session.json(405, { error: 'Method not allowed' });
  let passcode = '';
  try { passcode = (JSON.parse(event.body || '{}') || {}).passcode; } catch (e) { passcode = ''; }
  if (!session.passcodeMatches(passcode)) {
    await sleep(FAIL_DELAY_MS);
    return session.json(401, { error: 'Wrong passcode' });
  }
  return session.json(200, { token: session.signToken(), days: session.TOKEN_DAYS });
};

// test hook only (devtest/test_book_loader.mjs)
exports._setFailDelay = ms => { FAIL_DELAY_MS = ms; };
