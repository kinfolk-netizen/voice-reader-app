/**
 * Music loader (Job 6): GET ?name=<file name>&part=N (Bearer token) -> raw audio bytes
 * for part N (3.5 MB each), base64 on the wire so it stays under the 6 MB function
 * response limit. The server looks the name up in the six mood folders again; a name
 * that isn't a direct child there (e.g. anything in _EXTRAS) is 404. Never cached
 * by the CDN.
 */
const session = require('./_lib/session');
const drive = require('./_lib/drive');

exports.handler = async (event) => {
  if (!session.configured()) return session.NOT_SET_UP();
  if (event.httpMethod !== 'GET') return session.json(405, { error: 'Method not allowed' });
  if (!session.verifyToken(session.bearer(event))) return session.json(401, { error: 'Locked' });
  const q = event.queryStringParameters || {};
  const name = String(q.name || '');
  const part = /^\d{1,4}$/.test(String(q.part || '0')) ? parseInt(q.part || '0', 10) : -1;
  if (!drive.TRACK_RE.test(name) || /^XX-/i.test(name) || part < 0) return session.json(400, { error: 'Unknown track' });
  try {
    let t = (await drive.musicTracks()).find(x => x.name === name);
    if (!t) t = (await drive.musicTracks(process.env, true)).find(x => x.name === name);
    if (!t) return session.json(404, { error: 'Unknown track' });
    const start = part * drive.MUSIC_CHUNK;
    if (start >= t.size) return session.json(416, { error: 'No such part' });
    const end = Math.min(t.size, start + drive.MUSIC_CHUNK) - 1;
    const buf = await drive.downloadRange(t.id, start, end);
    return {
      statusCode: 200,
      headers: {
        'Content-Type': 'application/octet-stream',
        'Cache-Control': 'no-store',
        'X-WR-Total': String(t.size),
        'X-WR-Tag': drive.trackTag(t)
      },
      body: buf.toString('base64'),
      isBase64Encoded: true
    };
  } catch (e) {
    console.error('[music-track] ' + (e && e.message ? e.message : 'failed'));
    return session.json(502, { error: 'Could not reach Drive' });
  }
};
