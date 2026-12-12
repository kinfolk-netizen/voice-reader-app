/**
 * Book One loader: GET (Bearer token) -> { chapters: [{ key, title, version, date }] }.
 * Lists the newest listening copy in each shared chapter folder, fresh every call.
 * Ch00..Ch11 are always present; a missing folder or copy has version null
 * ("No listening copy yet"). No Drive ids go to the browser.
 */
const session = require('./_lib/session');
const drive = require('./_lib/drive');

exports.handler = async (event) => {
  if (!session.configured()) return session.NOT_SET_UP();
  if (event.httpMethod !== 'GET') return session.json(405, { error: 'Method not allowed' });
  if (!session.verifyToken(session.bearer(event))) return session.json(401, { error: 'Locked' });
  try {
    const folders = await drive.chapterFolders();
    const rows = await Promise.all(folders.map(f => drive.newestForFolder(f)));
    const byKey = {};
    rows.forEach(r => { byKey[r.key] = { key: r.key, title: r.title, version: r.version, date: r.date }; });
    const chapters = [];
    for (let i = 0; i <= 11; i++) {
      const key = 'ch' + String(i).padStart(2, '0');
      chapters.push(byKey[key] || { key, title: 'Ch' + key.slice(2), version: null, date: null });
    }
    return session.json(200, { chapters });
  } catch (e) {
    console.error('[book-chapters] ' + (e && e.message ? e.message : 'failed'));
    return session.json(502, { error: 'Could not reach Drive' });
  }
};
