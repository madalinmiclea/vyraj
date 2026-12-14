const ORIGINS = ['https://vyraj.pages.dev', 'http://localhost:5173', 'http://127.0.0.1:5173'];
const NAME = /^[a-z][a-z0-9-]{0,23}$/;
const HOST = /^[a-z0-9.-]{1,100}$/;
const MAX_MS = 3 * 60 * 60 * 1000;
const RATE_WINDOW_MS = 10 * 60 * 1000;
const RATE_MAX = 600;
const hits = new Map();

function busy(ip) {
  const now = Date.now();
  let hit = hits.get(ip);
  if (!hit || now - hit.at >= RATE_WINDOW_MS) {
    if (hits.size > 5000) hits.clear();
    hit = { at: now, n: 0 };
    hits.set(ip, hit);
  }
  return ++hit.n > RATE_MAX;
}

function cors(request) {
  const origin = request.headers.get('origin');
  return ORIGINS.includes(origin) ? {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'authorization, content-type',
    'access-control-max-age': '86400',
    vary: 'origin',
  } : null;
}

async function hash(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf).slice(0, 8)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function same(a, b) {
  const [x, y] = await Promise.all([hash(`k:${a}`), hash(`k:${b}`)]);
  return x === y;
}

async function ping(request, env) {
  const ip = request.headers.get('cf-connecting-ip') || '';
  if (busy(ip)) return;
  let body;
  try { body = JSON.parse(await request.text()); } catch { return; }
  const e = body.e;
  if (!['v', 't', 'a'].includes(e) || !NAME.test(body.n)) return;
  const ms = e === 't' ? Math.round(Number(body.ms)) : null;
  if (e === 't' && !(ms > 0 && ms <= MAX_MS)) return;
  const now = new Date();
  const day = now.toISOString().slice(0, 10);
  const u = await hash(`${day}|${ip}|${request.headers.get('user-agent') || ''}|${env.ADMIN_KEY}`);
  const c = String(request.cf?.country || '').slice(0, 2);
  const l = body.l === 'ro' ? 'ro' : 'en';
  const d = body.d === 'm' ? 'm' : 'd';
  const r = e === 'v' && HOST.test(body.r || '') ? body.r : '';
  const g = body.g ? 1 : 0;
  await env.DB.prepare('INSERT INTO ev (ts, day, e, n, u, c, l, d, r, g, ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .bind(now.getTime(), day, e, body.n, u, c, l, d, r, g, ms).run();
}

async function stats(url, env) {
  const days = Math.min(365, Math.max(1, Number(url.searchParams.get('days')) || 30));
  const from = new Date(Date.now() - (days - 1) * 86400000).toISOString().slice(0, 10);
  const q = (sql) => env.DB.prepare(sql).bind(from).all().then((r) => r.results);
  const dim = (col, extra = '') => q(`SELECT ${col} AS k, COUNT(DISTINCT day || u) AS users FROM ev WHERE day >= ? AND e = 'v' ${extra} GROUP BY ${col} ORDER BY users DESC LIMIT 25`);
  const [daily, pages, actions, countries, langs, devices, refs, logged] = await Promise.all([
    q(`SELECT day, SUM(e = 'v') AS views, COUNT(DISTINCT CASE WHEN e = 'v' THEN u END) AS users FROM ev WHERE day >= ? GROUP BY day ORDER BY day`),
    q(`SELECT n, SUM(e = 'v') AS views, COUNT(DISTINCT CASE WHEN e = 'v' THEN day || u END) AS users, AVG(CASE WHEN e = 't' THEN ms END) AS avg FROM ev WHERE day >= ? AND e IN ('v', 't') GROUP BY n ORDER BY views DESC`),
    q(`SELECT n, COUNT(*) AS count, COUNT(DISTINCT day || u) AS users FROM ev WHERE day >= ? AND e = 'a' GROUP BY n ORDER BY count DESC`),
    dim('c'),
    dim('l'),
    dim('d'),
    dim('r', "AND r != ''"),
    dim('g'),
  ]);
  return { days, from, daily, pages, actions, countries, langs, devices, refs, logged };
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const headers = cors(request);
    if (!headers) return new Response('forbidden', { status: 403 });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (url.pathname === '/p' && request.method === 'POST') {
      ctx.waitUntil(ping(request, env).catch(() => {}));
      return new Response(null, { status: 204, headers });
    }
    if (url.pathname === '/s' && request.method === 'GET') {
      const key = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
      if (!env.ADMIN_KEY || !key || !(await same(key, env.ADMIN_KEY))) return new Response('unauthorized', { status: 401, headers });
      return Response.json(await stats(url, env), { headers: { ...headers, 'cache-control': 'no-store' } });
    }
    return new Response('not found', { status: 404, headers });
  },
};
