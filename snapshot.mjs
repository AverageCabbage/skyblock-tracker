// Hourly snapshot of the SkyCofl community task tracker (public API, one request per run) plus the Hypixel items resource timestamp.
// Writes history.json (last 168 snapshots) and summary.json (small file the tracker site reads). Zero dependencies.
import fs from 'node:fs';
const COFL = 'https://sky.coflnet.com/api/tasks';
const ITEMS = 'https://api.hypixel.net/v2/resources/skyblock/items';
const KEEP = 168;
const now = Date.now();
const rd = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const hist = rd('history.json', { snaps: [] });
const prevSum = rd('summary.json', {});
const get = async (u) => { const r = await fetch(u, { headers: { 'User-Agent': 'cabbage-tracker-snapshot (github.com/AverageCabbage/skyblock-tracker)' } }); if (!r.ok) throw new Error(u + ' HTTP ' + r.status); return r.json(); };
let err = null, tasks = null, items = null;
try { tasks = await get(COFL); if (!Array.isArray(tasks) || tasks.length < 20) throw new Error('unexpected tasks payload'); } catch (e) { err = 'cofl: ' + e.message; }
try { const j = await get(ITEMS); items = { lu: j.lastUpdated, n: (j.items || []).length }; } catch (e) { err = (err ? err + '; ' : '') + 'items: ' + e.message; }
if (tasks) {
    const m = {};
    for (const t of tasks) m[t.slug] = [Math.round(t.coinsPerHour || 0), t.contributors || 0, +(t.communityTrackedHours || 0).toFixed(1), t.source === 'formula' ? 1 : 0, t.available === false ? 1 : 0];
    hist.snaps.push({ t: now, items, m });
    hist.snaps = hist.snaps.slice(-KEEP);
}
const snaps = hist.snaps, last = snaps[snaps.length - 1];
const med = (a) => { const s = [...a].sort((x, y) => x - y); const k = s.length >> 1; return s.length % 2 ? s[k] : (s[k - 1] + s[k]) / 2; };
const out = { updated: last?.t || null, lastRun: now, lastError: err, snapshots: snaps.length, spanHours: snaps.length > 1 ? +((last.t - snaps[0].t) / 36e5).toFixed(1) : 0, items: last?.items || null, itemsChangedAt: null, methods: {} };
// game-update signal: last time the items resource timestamp changed between consecutive snapshots
for (let i = snaps.length - 1; i > 0; i--) if (snaps[i].items?.lu && snaps[i - 1].items?.lu && snaps[i].items.lu !== snaps[i - 1].items.lu) { out.itemsChangedAt = snaps[i].t; break; }
if (!out.itemsChangedAt && prevSum.itemsChangedAt) out.itemsChangedAt = prevSum.itemsChangedAt;
if (last) for (const slug of Object.keys(last.m)) {
    const series = snaps.map((s) => s.m[slug]).filter(Boolean).map((x) => x[0]);
    const cur = last.m[slug][0];
    const dayAgo = snaps.filter((s) => s.m[slug] && now - s.t >= 20 * 36e5).pop();
    out.methods[slug] = { n: series.length, med: Math.round(med(series)), min: Math.min(...series), max: Math.max(...series), cur, chg24: dayAgo && dayAgo.m[slug][0] ? +((cur / dayAgo.m[slug][0] - 1) * 100).toFixed(1) : null, contrib: last.m[slug][1], hours: last.m[slug][2] };
}
if (last) out.gone = snaps.length > 1 ? Object.keys(snaps[snaps.length - 2].m).filter((k) => !(k in last.m)) : [];
fs.writeFileSync('history.json', JSON.stringify(hist));
fs.writeFileSync('summary.json', JSON.stringify(out));
console.log('ok', err || '', 'snaps', snaps.length, 'methods', Object.keys(out.methods).length);
if (err && !tasks) process.exitCode = 1;
