// worker-daily.js — drop-in route for the cabbagetracker Cloudflare worker.
// Adds /daily: the Cabbage QoL mod POSTs chat-detected daily completions here,
// and the tracker site GETs them to auto-mark dailies and start their timers.
//
// ONE-TIME SETUP (Caleb's PC, in the worker project folder):
//   1. npx wrangler kv namespace create DAILIES
//      -> add the printed id to wrangler.toml:
//         [[kv_namespaces]]
//         binding = "DAILIES"
//         id = "<the printed id>"
//   2. npx wrangler secret put DAILY_TOKEN
//      -> paste the sync token (shared with the mod build separately).
//   3. Paste this file's function into the worker, and in its fetch handler,
//      before the other routes, add:
//         if (url.pathname === '/daily') return handleDaily(request, typeof env !== 'undefined' ? env : undefined);
//      (modules format: handleDaily(request, env). service-worker format: handleDaily(request) —
//      DAILIES and DAILY_TOKEN are globals there, the function picks them up itself.)
//   4. npx wrangler deploy
//
// API:
//   POST /daily   Authorization: Bearer <DAILY_TOKEN>   Content-Type: application/json
//     body: {"id": "puz", "ts": 1733788800000}   (ts optional, ms epoch; defaults to now)
//     -> 204 on success. 401 bad token, 400 unknown id / bad json.
//     Known ids: puz, exp, fetch, rose, pearls, kuudra, fac, grind, comm, fossil, kiara, sanger
//     (puz = The Puzzler, exp = Experimentation Table; the site starts the row's own
//     24h timer from ts for those two. pearls needs 3 posts per 8 PM ET window, rose is
//     per UTC day, the rest are per US Eastern day.)
//   GET /daily    (no auth; the site is public and needs to read it)
//     -> JSON map { id: [ts, ...] }, newest last, up to 20 per id, entries older than
//     35 days dropped on the next write. Only completion timestamps, nothing private.

const DAILY_IDS = new Set(['puz', 'exp', 'fetch', 'rose', 'pearls', 'kuudra', 'fac', 'grind', 'comm', 'fossil', 'kiara', 'sanger']);
const DAILY_CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization',
};

async function handleDaily(request, env) {
    // Service-worker format has no env argument; bindings and secrets are globals.
    env = env || (typeof DAILIES !== 'undefined' ? { DAILIES, DAILY_TOKEN } : {});
    const KEY = 'd1';
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: DAILY_CORS });
    if (request.method === 'GET') {
        const v = (await env.DAILIES.get(KEY, 'json')) || {};
        return new Response(JSON.stringify(v), { headers: { ...DAILY_CORS, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
    }
    if (request.method !== 'POST') return new Response('method not allowed', { status: 405, headers: DAILY_CORS });
    if (!env.DAILY_TOKEN || request.headers.get('Authorization') !== 'Bearer ' + env.DAILY_TOKEN) {
        return new Response('bad token', { status: 401, headers: DAILY_CORS });
    }
    let b;
    try { b = await request.json(); } catch { return new Response('bad json', { status: 400, headers: DAILY_CORS }); }
    const id = String(b.id || '');
    if (!DAILY_IDS.has(id)) return new Response('unknown id', { status: 400, headers: DAILY_CORS });
    let ts = Number(b.ts) || Date.now();
    if (ts > Date.now() + 6e4) ts = Date.now(); // clamp clock skew from the mod
    const v = (await env.DAILIES.get(KEY, 'json')) || {};
    const arr = (v[id] || []).filter((t) => Date.now() - t < 35 * 864e5);
    if (!arr.some((t) => Math.abs(t - ts) < 3e4)) arr.push(ts); // dedupe double-posts within 30s
    v[id] = arr.slice(-20);
    await env.DAILIES.put(KEY, JSON.stringify(v));
    return new Response(null, { status: 204, headers: DAILY_CORS });
}
