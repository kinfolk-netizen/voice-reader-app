/**
 * Book One loader: GET ?ch=NN (Bearer token) -> { key, title, version, date, text }.
 * Re-lists that chapter folder and picks the newest listening copy server-side.
 * Any file id sent by the browser is ignored.
 */
const session = require('./_lib/session');
const drive = require('./_lib/drive');

exports.handler = async (event) => {
  if (!session.configured()) return session.NOT_SET_UP();
  if (event.httpMethod !== 'GET') return session.json(405, { error: 'Method not allowed' });
  if (!session.verifyToken(session.bearer(event))) return session.json(401, { error: 'Locked' });
  const q = (event.queryStringParameters || {});
  const m = /^(?:ch)?(\d{2})$/i.exec(String(q.ch || '').trim());
  if (!m || parseInt(m[1], 10) > 11) return session.json(400, { error: 'Unknown chapter' });
  const key = 'ch' + m[1];
  try {
    const folder = (await drive.chapterFolders()).find(f => f.key === key);
    if (!folder) return session.json(404, { error: 'No listening copy yet' });
    const row = await drive.newestForFolder(folder);
    if (!row.file) return session.json(404, { error: 'No listening copy yet' });
    const text = await drive.downloadText(row.file.id);
    return session.json(200, { key, title: row.title, version: row.version, date: row.date, text });
  } catch (e) {
    console.error('[book-chapter] ' + (e && e.message ? e.message : 'failed'));
    return session.json(502, { error: 'Could not reach Drive' });
  }
};
