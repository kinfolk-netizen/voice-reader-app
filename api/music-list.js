/**
 * Music loader (Job 6): GET (Bearer token) -> { chunk, tracks: [{ name, bucket, size, tag, parts }] }.
 * Lists the tracks in the six shared mood folders, fresh every call, so the phone
 * can fetch only what is new or changed. Same passcode session as Book One.
 * No Drive ids go to the browser; `tag` is a one-way hash that changes when a file does.
 */
const session = require('./_lib/session');
const drive = require('./_lib/drive');

exports.handler = async (event) => {
  if (!session.configured()) return session.NOT_SET_UP();
  if (event.httpMethod !== 'GET') return session.json(405, { error: 'Method not allowed' });
  if (!session.verifyToken(session.bearer(event))) return session.json(401, { error: 'Locked' });
  try {
    const tracks = (await drive.musicTracks(process.env, true)).map(t => ({
      name: t.name, bucket: t.bucket, size: t.size, tag: drive.trackTag(t),
      parts: Math.ceil(t.size / drive.MUSIC_CHUNK)
    }));
    return session.json(200, { chunk: drive.MUSIC_CHUNK, tracks });
  } catch (e) {
    console.error('[music-list] ' + (e && e.message ? e.message : 'failed'));
    return session.json(502, { error: 'Could not reach Drive' });
  }
};
