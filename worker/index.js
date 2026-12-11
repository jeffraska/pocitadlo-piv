// Počítadlo piv — storage for "Stůl s přáteli" (Cloudflare Worker + D1).
//
// Stores the latest encrypted summary of every person at a table. The server never sees anything
// readable: the body is the same "v1.<iv>.<ciphertext>" text the app sends to ntfy.sh, encrypted
// in the phone with a key derived from the table password (which never leaves the invite link).
//
//   GET    /t/<table>             → [{ uid, data, upd }]   everyone's latest summary
//   PUT    /t/<table>/<uid>       body = encrypted text      save my summary
//   DELETE /t/<table>/<uid>                                   I left the table
//
// PUT and DELETE need the header X-Key: a random secret of that phone. The first PUT for a uid
// claims it (only a hash is stored); later writes must bring the same secret, so nobody else who
// knows the table id can overwrite or delete someone's row.
//
// Abuse limits (the address is public, anyone could call it):
//   - requests per IP: LIMITER binding (wrangler.toml), 120 / minute
//   - new rows per IP: 40 / day (one row = one person at one table)
//   - at most 60 people per table, at most ~6 kB per row
//   - rows not updated for 30 days are deleted by the daily cron
//   - browsers may call it only from the app's own sites (ORIGINS); scripts can fake that, the rest can't
// On the free plan, running out of a daily limit only makes requests fail until the next day.

const TABLE = /^[a-z0-9]{6,32}$/, UID = /^[a-z0-9]{6,32}$/, KEY = /^[A-Za-z0-9]{16,64}$/;
const BODY = /^v1\.[A-Za-z0-9+/=]{16}\.[A-Za-z0-9+/=]{20,6000}$/;
const MAX_PEOPLE = 60, NEW_PER_IP_DAY = 40, KEEP_DAYS = 30;
const DAY = 86400000;

function cors(req, env) {
  const origin = req.headers.get('Origin') || '';
  const allowed = (env.ORIGINS || '').split(',').map(s => s.trim()).filter(Boolean);
  const ok = !origin || allowed.includes(origin);
  return { ok, headers: ok && origin ? {
    'Access-Control-Allow-Origin': origin, 'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'GET, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-Key',
    'Access-Control-Max-Age': '86400' } : { 'Vary': 'Origin' } };
}

async function sha256(text) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(d)].map(b => b.toString(16).padStart(2, '0')).join('');
}

async function handle(req, env, H) {
  const json = (obj, status = 200) => new Response(JSON.stringify(obj), {
    status, headers: { ...H, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  const fail = (status, error) => json({ error }, status);

  const ip = req.headers.get('CF-Connecting-IP') || 'local';
  if (env.LIMITER) {
    const { success } = await env.LIMITER.limit({ key: ip });
    if (!success) return fail(429, 'too many requests');
  }

  const parts = new URL(req.url).pathname.split('/').filter(Boolean);
  if (parts[0] !== 't' || !TABLE.test(parts[1] || '') || parts.length > 3) return fail(404, 'not found');
  const table = parts[1], uid = parts[2];

  if (req.method === 'GET' && !uid) {
    const { results } = await env.DB.prepare('SELECT uid, data, upd FROM shares WHERE tbl = ? ORDER BY upd DESC LIMIT ?')
      .bind(table, MAX_PEOPLE).all();
    return json(results);
  }
  if (!UID.test(uid || '')) return fail(404, 'not found');
  const key = req.headers.get('X-Key') || '';
  if (!KEY.test(key)) return fail(401, 'missing key');
  const khash = await sha256(table + '/' + uid + '/' + key);

  if (req.method === 'PUT') {
    if (Number(req.headers.get('Content-Length') || 0) > 7000) return fail(413, 'too big');
    const body = await req.text();
    if (!BODY.test(body)) return fail(400, 'bad body');
    const now = Date.now();
    const row = await env.DB.prepare('SELECT khash FROM shares WHERE tbl = ? AND uid = ?').bind(table, uid).first();
    if (row) {
      if (row.khash !== khash) return fail(403, 'not yours');
      await env.DB.prepare('UPDATE shares SET data = ?, upd = ? WHERE tbl = ? AND uid = ?').bind(body, now, table, uid).run();
      return json({ ok: true, upd: now });
    }
    // A new person at a table: check the table size and how many rows this IP made today
    const iph = (await sha256('ip/' + ip)).slice(0, 16);           // the IP itself is not stored
    const [people, mine] = await env.DB.batch([
      env.DB.prepare('SELECT COUNT(*) AS n FROM shares WHERE tbl = ?').bind(table),
      env.DB.prepare('SELECT COUNT(*) AS n FROM shares WHERE iph = ? AND created > ?').bind(iph, now - DAY),
    ]);
    if (people.results[0].n >= MAX_PEOPLE) return fail(403, 'table full');
    if (mine.results[0].n >= NEW_PER_IP_DAY) return fail(429, 'too many new tables today');
    await env.DB.prepare('INSERT OR IGNORE INTO shares (tbl, uid, khash, data, upd, created, iph) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(table, uid, khash, body, now, now, iph).run();
    return json({ ok: true, upd: now });
  }
  if (req.method === 'DELETE') {
    await env.DB.prepare('DELETE FROM shares WHERE tbl = ? AND uid = ? AND khash = ?').bind(table, uid, khash).run();
    return json({ ok: true });
  }
  return fail(405, 'method not allowed');
}

export default {
  async fetch(req, env) {
    const c = cors(req, env);
    if (!c.ok) return new Response('forbidden origin', { status: 403, headers: c.headers });
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: c.headers });
    try { return await handle(req, env, c.headers); }
    catch (e) { return new Response(JSON.stringify({ error: 'server error' }), { status: 500, headers: c.headers }); }
  },
  // Daily cleanup: a table is one evening, nobody needs it after a month
  async scheduled(event, env) {
    await env.DB.prepare('DELETE FROM shares WHERE upd < ?').bind(Date.now() - KEEP_DAYS * DAY).run();
  },
};
