// Cabbage Tracker - fully client-side. Prices: Hypixel bazaar (keyless) + SkyCofl.
// Profile: api.hypixel.net with the user's key, stored only in this browser.

const $ = (s) => document.querySelector(s);
const content = $('#content');

// Key-free profile lookups go through the tracker's own Cloudflare Worker (it holds the Hypixel key as a secret). A key saved in this browser is used directly instead.
const WORKER = 'https://cabbagetracker.averagecabbage5555.workers.dev';
function getKey() { return localStorage.getItem('hypixel_key') || ''; }
function setKey(k) { k ? localStorage.setItem('hypixel_key', k) : localStorage.removeItem('hypixel_key'); }

async function j(url, key) {
    const r = await fetch(url, key ? { headers: { 'API-Key': key } } : {});
    const data = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(data.cause || `${r.status} on ${url}`);
    return data;
}

function fmt(n) {
    if (n == null || isNaN(n)) return '-';
    if (n >= 1e9) return (n / 1e9).toFixed(2) + 'B';
    if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(1) + 'K';
    return Math.round(n).toString();
}
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));


const PACKDIR = 'packs/refraction/textures/';
const COVER = new Set();
const coverP = fetch('packs/refraction/manifest.json').then((r) => r.json()).then((l) => l.forEach((x) => COVER.add(x))).catch(() => {});
const texUrl = (p) => (COVER.has(p + '.png') || COVER.has(p) ? PACKDIR + p + '.png' : TEX + p + '.png');
const TEX = 'https://raw.githubusercontent.com/InventivetalentDev/minecraft-assets/1.21.4/assets/minecraft/textures/';
const ICON = {
    farming:'item/diamond_hoe', mining:'item/diamond_pickaxe', combat:'item/stone_sword', foraging:'block/jungle_log',
    fishing:'item/fishing_rod', enchanting:'block/enchanting_table_top', alchemy:'item/brewing_stand', carpentry:'block/crafting_table_front',
    runecrafting:'item/magma_cream', social:'item/cake', taming:'item/bone', hunting:'item/bow',
    zombie:'item/rotten_flesh', spider:'item/spider_eye', wolf:'item/bone', enderman:'item/ender_pearl', blaze:'item/blaze_rod', vampire:'item/redstone',
    Skills:'item/diamond_pickaxe', Slayers:'item/iron_sword', Dungeons:'block/mossy_stone_bricks', Bazaar:'item/gold_ingot',
    Catacombs:'block/mossy_stone_bricks', Secrets:'item/ender_eye',
};
const icon = (k) => ICON[k] ? '<img class="ico" src="' + texUrl(ICON[k]) + '" alt="" loading="lazy">' : '';


// IGN -> uuid. Mojang blocks browser calls (no CORS), so use CORS-open mirrors, verified Dec 5 2026.
async function resolveIgn(ign) {
    if (/^[0-9a-f]{32}$/i.test(ign.replace(/-/g, ''))) return { uuid: ign.replace(/-/g, '').toLowerCase(), name: ign };
    const cache = JSON.parse(localStorage.getItem('uuid_cache') || '{}');
    const ck = ign.toLowerCase();
    if (cache[ck]) return cache[ck];
    const tries = [
        async () => { const d = await (await fetch('https://playerdb.co/api/player/minecraft/' + encodeURIComponent(ign))).json(); if (d.success) return { uuid: d.data.player.raw_id, name: d.data.player.username }; if (d.code === 'minecraft.invalid_username') return 'none'; },
        async () => { const d = await (await fetch('https://api.minetools.eu/uuid/' + encodeURIComponent(ign))).json(); if (d.id) return { uuid: d.id, name: d.name }; if (d.status === 'ERR') return 'none'; },
        async () => { const d = await (await fetch('https://api.ashcon.app/mojang/v2/user/' + encodeURIComponent(ign))).json(); if (d.uuid) return { uuid: d.uuid.replace(/-/g, ''), name: d.username }; },
    ];
    for (const t of tries) {
        try { const r = await t(); if (r === 'none') throw new Error('No Minecraft player named "' + ign + '"'); if (r) { cache[ck] = r; localStorage.setItem('uuid_cache', JSON.stringify(cache)); return r; } }
        catch (e) { if (String(e.message).startsWith('No Minecraft')) throw e; }
    }
    throw new Error('Username lookup services are all unavailable right now. Try again, or paste the 32-character uuid.');
}

const SKILL_NAMES = ['farming','mining','combat','foraging','fishing','enchanting','alchemy','carpentry','runecrafting','social','taming','hunting'];
const showErr = (e) => { console.error(e); const loc = String(e.stack || '').split('\n').slice(1, 4).map((x) => x.trim().replace(/https?:\/\/[^ )]*\//g, '')).join(' | '); content.innerHTML = '<p class="err">' + esc(e.message) + '</p>' + (loc ? '<p class="hint">Where: ' + esc(loc) + '</p>' : ''); };

// ---- static resources (Hypixel public endpoints, keyless) ----
let RES = null;
async function resources() {
    if (RES) return RES;
    const [sk, it, col] = await Promise.all([
        j('https://api.hypixel.net/v2/resources/skyblock/skills'),
        j('https://api.hypixel.net/v2/resources/skyblock/items'),
        j('https://api.hypixel.net/v2/resources/skyblock/collections'),
    ]);
    await coverP; await vtexP; await legP;
    const items = {}; for (const x of it.items) items[x.id] = x;
    RES = { skills: sk.skills, items, collections: col.collections };
    return RES;
}
function levelFrom(xp, totals, maxLevel) { // totals[i] = total xp for level i+1
    let lvl = 0; for (let i = 0; i < totals.length && i < maxLevel; i++) { if (xp >= totals[i]) lvl = i + 1; else break; }
    if (lvl >= maxLevel) return { lvl, frac: 0, max: true };
    const lo = lvl ? totals[lvl - 1] : 0, hi = totals[lvl];
    return { lvl, frac: (xp - lo) / (hi - lo), max: false };
}
const lvlStr = (r) => (r.max ? r.lvl : (r.lvl + r.frac).toFixed(2));
// Catacombs/class XP table (increments, levels 1-50; total 569,809,640 verified by sum). Past 50: +200M per level.
const CATA_INC = [50,75,110,160,230,330,470,670,950,1340,1890,2665,3760,5260,7380,10300,14400,20000,27600,38000,52500,71500,97000,132000,180000,243000,328000,445000,600000,800000,1065000,1410000,1900000,2500000,3300000,4300000,5600000,7200000,9200000,12000000,15000000,19000000,24000000,30000000,38000000,48000000,60000000,75000000,93000000,116250000];
const CATA_TOT = (() => { let s = 0; return CATA_INC.map((x) => (s += x)); })();
function cataLevel(xp) {
    if (xp >= CATA_TOT[49]) { const extra = Math.floor((xp - CATA_TOT[49]) / 2e8); return { lvl: 50 + extra, frac: ((xp - CATA_TOT[49]) % 2e8) / 2e8, max: false }; }
    return levelFrom(xp, CATA_TOT, 50);
}
// Slayer XP thresholds. Sources: NEU-REPO constants/leveling.json (all types) and the wiki Slayer page (wolf L1-4 = 10/30/250/1500 matches NEU).
// CONFLICT: wiki shows spider L2 = 25, NEU says 15; 25 is used. Enderman/blaze come from NEU only (wiki cells are blank).
const SLAYER_BOSS_XP = { default: [5,25,100,500,1500], vampire: [10,25,60,120,150] }; // XP granted per boss kill, tiers I-V
const TIER_R = ['I','II','III','IV','V'];
function slayerTip(k, b) {
    const T = SLAYER_TABLE[k], xp = b?.xp || 0, lvl = slayerLevel(k, xp), per = SLAYER_BOSS_XP[k] || SLAYER_BOSS_XP.default;
    let h = '<div style="color:#fa0;font-weight:700">' + esc(k[0].toUpperCase() + k.slice(1)) + ' Slayer ' + lvl + (lvl >= T.length ? ' (max)' : '') + '</div>';
    if (lvl < T.length) {
        const lo = lvl ? T[lvl - 1] : 0, hi = T[lvl], need = hi - xp;
        h += '<div style="color:#aaa">Level <span style="color:#fff">' + lvl + '</span> &rarr; <span style="color:#fff">' + (lvl + 1) + '</span></div>' +
            '<div style="color:#aaa">Progress: <span style="color:#ff5">' + num(xp - lo) + '</span>/<span style="color:#5f5">' + num(hi - lo) + '</span> XP <span style="color:#55f">(' + (((xp - lo) / (hi - lo)) * 100).toFixed(1) + '%)</span></div>' +
            '<div style="color:#aaa">' + num(need) + ' XP to go. Bosses needed:</div>' + per.map((p, i) => '<div style="color:#fff">Tier ' + TIER_R[i] + ' (+' + p + ' XP): ' + Math.ceil(need / p).toLocaleString() + '</div>').join('');
    }
    h += '<div style="color:#aaa">Total XP: <span style="color:#fff">' + num(xp) + '</span></div>';
    const kills = []; for (let t = 0; t < 5; t++) { const kk = b?.['boss_kills_tier_' + t]; if (kk !== undefined) kills.push('T' + TIER_R[t] + ' ' + kk); }
    if (kills.length) h += '<div style="color:#aaa">Boss kills: <span style="color:#fff">' + kills.join(' / ') + '</span></div>';
    return h;
}
const SLAYER_TABLE = {
    zombie: [5,15,200,1000,5000,20000,100000,400000,1000000],
    spider: [5,25,200,1000,5000,20000,100000,400000,1000000],
    wolf: [10,30,250,1500,5000,20000,100000,400000,1000000],
    enderman: [10,30,250,1500,5000,20000,100000,400000,1000000],
    blaze: [10,30,250,1500,5000,20000,100000,400000,1000000],
    vampire: [20,75,240,840,2400],
};
const slayerLevel = (k, xp) => SLAYER_TABLE[k].filter((t) => xp >= t).length;
const SLAYER_KEYS = ['zombie','spider','wolf','enderman','blaze','vampire'];
const CLASS_ICON = { healer:'item/potion', mage:'item/blaze_rod', berserk:'item/iron_sword', archer:'item/bow', tank:'item/iron_chestplate' };

// ---- items: lore, icons, tooltip ----
const COLORS = {0:'#000',1:'#00a',2:'#0a0',3:'#0aa',4:'#a00',5:'#a0a',6:'#fa0',7:'#aaa',8:'#555',9:'#55f',a:'#5f5',b:'#5ff',c:'#f55',d:'#f5f',e:'#ff5',f:'#fff'};
let ENCH = {}; fetch('enchmax.json').then((r) => r.json()).then((d) => { for (const [k, v] of Object.entries(d)) ENCH[k.toLowerCase()] = v; }).catch(() => {});
const RN = { I: 1, II: 2, III: 3, IV: 4, V: 5, VI: 6, VII: 7, VIII: 8, IX: 9, X: 10 };
// Enchant colouring: max levels from the wiki Enchantments page (per-enchant level tables); ultimates are assumed max V (One For All I), unverified.
// Colour rule confirmed by the user (2:21 AM): max level = rainbow, one below max = gold (only when max >= 5), anything else keeps the game colour. Ultimate max levels are still assumed V.
function enchLore(l) {
    return l.replace(/(\u00a7[9d])((?:\u00a7l)*)([A-Z][A-Za-z'\-]*(?: [A-Z]?[A-Za-z'\-]+){0,3}) (VIII|VII|VI|IV|IX|III|II|V|X|I)(?=\u00a7|,|$|\s)/g, (m, c, b, name, rn) => {
        const lv = RN[rn]; const ult = c === '\u00a7d' && b.includes('\u00a7l'); const key = name.replace(/^Ultimate /, '').toLowerCase();
        const max = ult ? (key === 'one for all' ? 1 : 5) : ENCH[key]; if (!max) return m;
        const txt = name + ' ' + rn;
        if (lv >= max) return '\u00a7z' + txt + '\u00a7r' + c; if (lv === max - 1 && max >= 5) return '\u00a76' + b + txt + '\u00a7r' + c; return m;
    });
}
function mc(s) { // section-sign formatting to html
    let out = '', open = false, style = '';
    const parts = String(s ?? '').split('\u00a7');
    out += esc(parts[0]);
    for (let i = 1; i < parts.length; i++) {
        const c = parts[i][0] || '', rest = parts[i].slice(1);
        if (COLORS[c]) { style = 'color:' + COLORS[c]; }
        else if (c === 'l') style += ';font-weight:700'; else if (c === 'o') style += ';font-style:italic';
        else if (c === 'n') style += ';text-decoration:underline'; else if (c === 'm') style += ';text-decoration:line-through';
        else if (c === 'r') style = '';
        else if (c === 'z') style = 'background:linear-gradient(90deg,#f55,#fa0,#ff5,#5f5,#5ff,#55f,#f5f);-webkit-background-clip:text;background-clip:text;color:transparent;font-weight:700';
        out += (rest ? '<span style="' + style + '">' + esc(rest) + '</span>' : '');
    }
    return out;
}
const REG = new Map(); let regN = 0;
const skinUrl = (b64) => { try { const u = JSON.parse(atob(b64)).textures.SKIN.url; return u.replace('http://', 'https://'); } catch { return null; } };
const MATFIX = { SULPHUR:'GUNPOWDER', EXP_BOTTLE:'EXPERIENCE_BOTTLE', RAW_FISH:'COD', RAW_CHICKEN:'CHICKEN', RAW_BEEF:'BEEF', MUSHROOM_SOUP:'MUSHROOM_STEW', WATCH:'CLOCK', FIREBALL:'FIRE_CHARGE', SPECKLED_MELON:'GLISTERING_MELON_SLICE', EYE_OF_ENDER:'ENDER_EYE', NETHER_STALK:'NETHER_WART', LEATHER_CHESTPLATE:'LEATHER_CHESTPLATE' };
const VTEX = new Set(); // every vanilla 1.21.4 texture path, so we know which legacy material names do not resolve
const vtexP = fetch('mctex.json').then((r) => r.json()).then((l) => l.forEach((x) => VTEX.add(x))).catch(() => {});
const resolvable = (mat) => { const f = matFile(mat); return ['item/' + f, 'block/' + f, 'block/' + f + '_front', 'block/' + f + '_side', 'block/' + f + '_top'].some((c) => VTEX.has(c) || COVER.has(c + '.png')); };
// Blocks with no flat item texture (stairs, fences, chests...) fall back to their base block texture. These are approximations of the in-game 3D model.
const BLOCK_ALT = { chest: 'barrel_side', trapped_chest: 'barrel_side', ender_chest: 'obsidian', redstone_lamp: 'redstone_lamp', redstone_lamp_off: 'redstone_lamp', empty_map: 'filled_map', piston_base: 'piston_side', iron_plate: 'heavy_weighted_pressure_plate', sticky_piston: 'piston_top_sticky' };
function altNames(f) {
    const out = []; if (BLOCK_ALT[f]) out.push('block/' + BLOCK_ALT[f], 'item/' + BLOCK_ALT[f]);
    const base = f.replace(/_(stairs|fence_gate|fence|wall|slab|button|pressure_plate|trapdoor|door|sign|step|carpet|banner)$/, '');
    if (/_carpet$|_banner$/.test(f)) out.push('block/' + base + '_wool'); if (f === 'light_weighted_pressure_plate') out.push('block/gold_block'); if (f === 'heavy_weighted_pressure_plate') out.push('block/iron_block'); if (/_spawn_egg$/.test(f)) out.push('item/spawn_egg'); if (f === 'spawn_egg') out.push('item/spawn_egg');
    for (const b of [f, base, base + '_planks', base + '_block', base + 's', f.replace(/^cobblestone$/, 'cobblestone')]) out.push('block/' + b, 'item/' + b, 'block/' + b + '_top', 'block/' + b + '_side');
    return out;
}
const LEGACY = {}; const legP = fetch('legacy.json').then((r) => r.json()).then((o) => Object.assign(LEGACY, o)).catch(() => {});
function matFile(m) { let x = LEGACY[m] || m; x = x.replace(/^GOLD_(SWORD|PICKAXE|AXE|HOE|HELMET|CHESTPLATE|LEGGINGS|BOOTS)$/, 'GOLDEN_$1').replace(/^WOOD_(SWORD|PICKAXE|AXE|HOE)$/, 'WOODEN_$1'); for (const [a, b] of Object.entries(MATFIX)) if (x.startsWith(a) || x === a) x = x.replace(a, b); return x.toLowerCase(); }
function initials(it) {
    const nm = String(it.tag?.display?.Name || it.tag?.ExtraAttributes?.id || '?').replace(/\u00a7./g, '').replace(/[^A-Za-z0-9 _]/g, '').trim();
    const w = nm.split(/[ _]+/).filter(Boolean); return (w.length > 1 ? w[0][0] + w[1][0] : nm.slice(0, 2)).toUpperCase();
}
// Texture sources. HPACK = Hypixel's official SkyBlock resource pack as hosted in SkyCrypt's public repo.
// CUSTOM_PACK: set to a folder (e.g. 'packs/custom/assets/minecraft/textures/') after baking a resource pack into the site; tried before vanilla.
const HPACK = 'https://raw.githubusercontent.com/SkyCryptWebsite/SkyCrypt-Backend/HEAD/assets/resourcepacks/Hypixel_Pack/assets/hypixel_skyblock/textures/';
const CUSTOM_PACK = null;
const COFL_ICON = 'https://sky.coflnet.com/static/icon/';
const NEU_SKINNAME = {}; // skin item id -> display name from NEU
const NEU_SKIN = {}; // item id -> skull texture value from the NEU repo
const NEU_MODEL = {}; // item id -> ItemModel from the NEU item repo, for items whose NBT carries no model component
const NEU = 'https://raw.githubusercontent.com/NotEnoughUpdates/NotEnoughUpdates-REPO/master/items/';
async function neuModels(lists) {
    const need = new Set();
    for (const l of lists) for (const it of l) { if (!it || it.components?.['minecraft:item_model'] || it.tag?.SkullOwner) continue; const id = it.tag?.ExtraAttributes?.id; const meta = RES.items[id]; if (id && !(id in NEU_MODEL) && (!meta || meta.material === 'PAPER' || meta.category === 'DRILL' || (meta.material !== 'SKULL_ITEM' && !resolvable(meta.material)) || (meta.material === 'SKULL_ITEM' && !meta.skin))) need.add(id); }
    await Promise.all([...need].map(async (id) => { NEU_MODEL[id] = ''; try { const r = await fetch(NEU + id.replace(':', '-') + '.json'); if (!r.ok) return; const nj = await r.json(); const m = nj.nbttag?.match(/ItemModel:"([^"]+)"/); if (m) NEU_MODEL[id] = m[1]; const sk = nj.nbttag?.match(/textures:\[0:\{[^}]*?Value:\"([^"]+)\"/); if (sk) NEU_SKIN[id] = sk[1]; } catch {} }));
}
// Cosmetic skin on an item or pet (petInfo.skin -> PET_SKIN_<x>, other items store the skin item id in ExtraAttributes.skin)
function itemSkin(it) {
    const ea = it?.tag?.ExtraAttributes; if (!ea) return null;
    let raw = ''; let pet = false;
    if (ea.id === 'PET' && ea.petInfo) { try { const pi = typeof ea.petInfo === 'string' ? JSON.parse(ea.petInfo) : ea.petInfo; if (pi.skin) { raw = pi.skin; pet = true; } } catch { } }
    else if (typeof ea.skin === 'string' && ea.skin) raw = ea.skin;
    if (!raw) return null;
    const id = pet ? 'PET_SKIN_' + raw : raw;
    const nm = NEU_SKINNAME[id] ? strip(NEU_SKINNAME[id]).replace(/ (Pet )?Skin$/, '') : prettyKey(raw.toLowerCase());
    return { id, name: nm };
}
const LEATHER_DEFAULT = 0xA06540;
function imgTag(cands, extra) { return '<img src="' + cands[0] + '" data-c="' + cands.slice(1).join('|') + '" data-ini="' + esc(extra.ini) + '" data-col="' + esc(extra.col) + '" data-id="' + esc(extra.id || '') + '" onerror="imgFb(this)" alt="">'; }
const isGlint = (it) => { const ea = it.tag?.ExtraAttributes || {}; const id = ea.id || ''; return !!(Object.keys(ea.enchantments || {}).length || it.tag?.ench || it.tag?.Enchantments || RES.items[id]?.glowing || /^ENCHANTED_/.test(id) || id === 'ENCHANTMENT_BOOK'); };
const visual = (it) => { const h = visual0(it); return isGlint(it) ? '<span class="gl">' + h + '</span>' : h; };
function visual0(it) {
    const ea = it.tag?.ExtraAttributes || {}; const meta = RES.items[ea.id];
    let skin = null;
    const tex = it.tag?.SkullOwner?.Properties?.textures?.[0]?.Value; if (tex) skin = skinUrl(tex);
    const sk = itemSkin(it); if (!skin && sk) { if (NEU_SKIN[sk.id]) skin = skinUrl(NEU_SKIN[sk.id]); else if (!(sk.id in NEU_SKIN)) petSkinQ(sk.id); }
    if (!skin && ea.id === 'PET') { try { const pi = JSON.parse(ea.petInfo); const k = pi.type + ';' + NW_TIERS.indexOf(pi.tier); if (NEU_SKIN[k]) skin = skinUrl(NEU_SKIN[k]); else petSkinQ(k); } catch {} }
    if (!skin && meta?.skin?.value) skin = skinUrl(meta.skin.value);
    if (!skin && NEU_SKIN[ea.id]) skin = skinUrl(NEU_SKIN[ea.id]);
    if (skin) return '<div class="skull" style="background-image:url(' + skin + ')"><i class="hat" style="background-image:url(' + skin + ')"></i></div>';
    const itemId = ea.id || '?'; const nm = String(it.tag?.display?.Name || ''); const c = nm.match(/\u00a7([0-9a-f])/); const col = COLORS[c ? c[1] : '7']; const ini = initials(it);
    const model = it.components?.['minecraft:item_model'] || NEU_MODEL[ea.id] || '';
    const bm = meta?.material && meta.material !== 'SKULL_ITEM' && meta.material !== 'PAPER' ? matFile(meta.material) : null;
    const userPackWins = bm && meta.category !== 'DRILL' && (COVER.has('item/' + bm + '.png') || COVER.has('block/' + bm + '.png')); // his PvP pack beats the SkyBlock pack wherever it has the base item
    if (meta?.category === 'DRILL' && model.startsWith('hypixel_skyblock:')) { // drills are two-layer composite models in the SkyBlock pack: head (static frame) under handle
        const base = HPACK + model.slice(17); const fb = bm ? texUrl('item/' + bm) : '';
        return '<div class="cmp" data-id="' + esc(itemId) + '"><img class="cmp-h" src="' + base + '_head.png" alt="" onerror="this.remove()"><img src="' + base + '_handle.png" alt="" onerror="this.remove()"></div>';
    }
    if (model.startsWith('hypixel_skyblock:') && !userPackWins) { // Hypixel pack first, then the base vanilla texture if the pack file is missing
        const bf = bm ? bm : null; const vc = bf ? ['item/' + bf, 'block/' + bf, 'block/' + bf + '_front', 'block/' + bf + '_side', 'block/' + bf + '_top', ...altNames(bf)].map(texUrl) : [];
        return imgTag([HPACK + model.slice(17) + '.png', ...vc], { ini, col, id: itemId });
    }
    const HEADS = { 'minecraft:skeleton_skull': ['skeleton/skeleton', 1], 'minecraft:wither_skeleton_skull': ['skeleton/wither_skeleton', 1], 'minecraft:creeper_head': ['creeper/creeper', 1], 'minecraft:zombie_head': ['zombie/zombie', 0] };
    if (HEADS[model]) return '<div class="skull" style="background-image:url(' + TEX + 'entity/' + HEADS[model][0] + '.png);' + (HEADS[model][1] ? 'background-size:256px 128px;background-position:-32px -32px' : '') + '"></div>';
    let mat = userPackWins ? meta.material : model.startsWith('minecraft:') && !/player_head|skull/.test(model) ? model.slice(10).toUpperCase() : null;
    if (!mat && meta?.material && meta.material !== 'SKULL_ITEM' && meta.material !== 'PAPER') mat = meta.material;
    if (!mat && meta?.material === 'PAPER' && itemId !== '?') return imgTag([COFL_ICON + encodeURIComponent(itemId), texUrl('item/paper')], { ini, col, id: itemId }); // items.paper is Hypixel's placeholder material, not the real look
    if (!mat && meta?.material === 'PAPER') mat = 'PAPER'; // genuine paper items with no custom model
    if (!mat && itemId !== '?') return imgTag([COFL_ICON + encodeURIComponent(itemId)], { ini, col, id: itemId }); // last resort: SkyCofl's icon for the item id (third party)
    if (!mat) return '<span class="ph" data-id="' + esc(itemId) + '" style="color:' + col + ';font-weight:700">' + esc(ini) + '</span>';
    const f = matFile(mat);
    const cands = ['item/' + f, 'block/' + f, 'block/' + f + '_front', 'block/' + f + '_side', 'block/' + f + '_top', ...altNames(f)].map(texUrl);
    const img = imgTag(cands, { ini, col, id: itemId });
    if (/^leather_(helmet|chestplate|leggings|boots)$/.test(f)) { // dyed armor: tint base layer, overlay stays untinted
        const dye = it.tag?.display?.color ?? (meta?.color ? meta.color.split(',').reduce((a2, v) => a2 * 256 + (+v), 0) : LEATHER_DEFAULT);
        const hex = '#' + (dye & 0xffffff).toString(16).padStart(6, '0');
        const u = texUrl('item/' + f), o = texUrl('item/' + f + '_overlay');
        return '<div class="dye" title="' + hex + '"><img src="' + u + '" alt=""><div class="tint" style="background:' + hex + ';-webkit-mask-image:url(' + u + ');mask-image:url(' + u + ')"></div><img class="ov" src="' + o + '" alt=""></div>';
    }
    return img;
}
window.imgFb = (im) => {
    const rest = (im.dataset.c || '').split('|').filter(Boolean);
    if (rest.length) { im.dataset.c = rest.slice(1).join('|'); im.src = rest[0]; return; }
    im.replaceWith(Object.assign(document.createElement('span'), { className: 'ph', textContent: im.dataset.ini || '?', title: im.dataset.id || '', style: 'color:' + (im.dataset.col || '#aaa') + ';font-weight:700' }));
};
function slotHtml(it) {
    if (!it) return '<div class="slot"></div>';
    const id = ++regN; REG.set(id, it);
    const c = it.Count > 1 ? '<span class="cnt">' + it.Count + '</span>' : '';
    return '<div class="slot has" data-r="' + id + '">' + visual(it) + c + '</div>';
}
const gridHtml = (arr, wide) => '<div class="grid' + (wide ? ' wide' : '') + '">' + arr.map(slotHtml).join('') + '</div>';
const NEUC = {}; // NEU-REPO item json cache: id -> item or null
const neuIdOf = (bz) => { const m = /^ENCHANTMENT_(.+)_(\d+)$/.exec(bz); return m ? m[1] + ';' + m[2] : bz; };
function neuGet(bz) { const k = neuIdOf(bz); if (k in NEUC) return NEUC[k]; if (!NEUC['?' + k]) { NEUC['?' + k] = 1; fetch('https://raw.githubusercontent.com/NotEnoughUpdates/NotEnoughUpdates-REPO/master/items/' + encodeURIComponent(k.replace(/:/g, '-')) + '.json').then((r) => r.ok ? r.json() : null).catch(() => null).then((d) => { NEUC[k] = d; const el = document.getElementById('bzlore'); if (el && STATE?.bz?.path?.[2] === bz) el.innerHTML = nidTip(bz, true); if (HOVER_NID === bz) showNid(bz); }); } return undefined; }
let HOVER_NID = null, LAST_ME = null;
function nidTip(bz, lorOnly) {
    const d = neuGet(bz); const p = STATE?.bazaar?.products?.[bz];
    const price = p ? '<div style="margin-top:6px;color:#aaa">Buy instantly: <span style="color:#fa0">' + bzPrice(p.buy_summary?.[0]?.pricePerUnit) + '</span> &middot; Sell instantly: <span style="color:#fa0">' + bzPrice(p.sell_summary?.[0]?.pricePerUnit) + '</span></div>' : '';
    if (d === undefined) return '<div>' + esc(prettyName(bz)) + '</div><div style="color:#aaa">Loading lore...</div>' + (lorOnly ? '' : price);
    if (!d) return '<div>' + esc(prettyName(bz)) + '</div><div style="color:#aaa">No lore in the NEU item repo for this product.</div>' + (lorOnly ? '' : price);
    return '<div>' + mc(d.displayname || '') + '</div>' + (d.lore || []).map((l) => '<div>' + mc(enchLore(l)) + '</div>').join('') + (lorOnly ? '' : price);
}
function showNid(bz) { if (!LAST_ME) return; tt.innerHTML = nidTip(bz); tt.style.display = 'block'; posTt(LAST_ME); }
function posTt(e) { const w = tt.offsetWidth, h = tt.offsetHeight; tt.style.left = Math.min(e.clientX + 14, innerWidth - w - 8) + 'px'; tt.style.top = Math.max(8, Math.min(e.clientY + 14, innerHeight - h - 8)) + 'px'; }
const tt = document.createElement('div'); tt.className = 'tt'; tt.style.display = 'none'; document.body.appendChild(tt);
const hoverAt = (e) => {
    LAST_ME = e; const nd = e.target.closest?.('[data-nid]:not(#bzlore *)');
    if (nd && !e.target.closest('[data-tip],[data-r]')) { HOVER_NID = nd.dataset.nid; showNid(HOVER_NID); return; } HOVER_NID = null;
    const tp = e.target.closest?.('[data-tip]');
    const s = tp ? null : e.target.closest?.('[data-r]');
    if (!s && !tp) { tt.style.display = 'none'; return; }
    const it = s ? REG.get(Number(s.dataset.r)) : null; if (!it && !tp) return;
    HOVER_AH = !!it?.__foot; const d = it?.tag?.display || {};
    if (tp) tt.innerHTML = tp.dataset.tip; else tt.innerHTML = '<div>' + mc(d.Name || '?') + '</div>' + (d.Lore || []).map((l) => '<div>' + mc(enchLore(l)) + '</div>').join('') + skinLine(it) + (it.__foot ? it.__foot().map((l) => '<div>' + mc(l) + '</div>').join('') : '') + (d.color !== undefined ? '<div style="color:#aaa">Color: #' + (d.color & 0xffffff).toString(16).padStart(6, '0').toUpperCase() + '</div>' : '');
    tt.style.display = 'block';
    const w = tt.offsetWidth, h = tt.offsetHeight;
    tt.style.left = Math.min(e.clientX + 14, innerWidth - w - 8) + 'px';
    tt.style.top = Math.max(8, Math.min(e.clientY + 14, innerHeight - h - 8)) + 'px';
};
function skinLine(it) { const sk = itemSkin(it); if (!sk) return ''; if ((it.tag.display?.Lore || []).some((l) => /Skin:/.test(l))) return ''; if (!(sk.id in NEU_SKIN)) petSkinQ(sk.id); return '<div>' + mc('\u00a77Skin: \u00a7d' + sk.name) + '</div>'; }
document.addEventListener('mousemove', hoverAt);
// touch: tap shows the same tooltip, tapping elsewhere or scrolling hides it
document.addEventListener('click', (e) => { if (matchMedia('(hover: none)').matches) hoverAt(e); });
document.addEventListener('scroll', () => { if (matchMedia('(hover: none)').matches) tt.style.display = 'none'; }, { passive: true });


const strip = (t) => String(t ?? '').replace(/\u00a7./g, '');
const num = (n) => Math.round(n).toLocaleString();
function progressTip(title, xp, totals, maxLevel, r, unlocks, extra) {
    let h = '<div style="color:#fa0;font-weight:700">' + esc(title) + '</div>';
    if (r.max) h += '<div style="color:#5f5">Level ' + r.lvl + ' (max)</div>';
    else {
        const lo = r.lvl ? totals[r.lvl - 1] : 0, hi = totals[r.lvl];
        h += '<div style="color:#aaa">Level <span style="color:#fff">' + r.lvl + '</span> &rarr; <span style="color:#fff">' + (r.lvl + 1) + '</span></div>' +
            '<div style="color:#aaa">Progress: <span style="color:#ff5">' + num(xp - lo) + '</span>/<span style="color:#5f5">' + num(hi - lo) + '</span> XP <span style="color:#55f">(' + (r.frac * 100).toFixed(1) + '%)</span></div>' +
            '<div style="color:#aaa">Total XP to level ' + (r.lvl + 1) + ': <span style="color:#fff">' + num(hi) + '</span> (' + num(hi - xp) + ' to go)</div>';
    }
    h += '<div style="color:#aaa">Total XP: <span style="color:#fff">' + num(xp) + '</span></div>' + (extra || '');
    if (unlocks && unlocks.length && !r.max) h += '<div style="color:#aaa;margin-top:4px">Level ' + (r.lvl + 1) + ' rewards:</div>' + unlocks.map((u) => '<div style="color:#fff">' + esc(strip(u)) + '</div>').join('');
    return h;
}

function cataTip(name, xp) {
    const r = cataLevel(xp);
    const totals = r.lvl >= 50 ? CATA_TOT.concat(Array.from({ length: Math.max(0, r.lvl - 49) + 1 }, (_, i) => CATA_TOT[49] + 2e8 * (i + 1))) : CATA_TOT;
    return progressTip(name + ' ' + lvlStr(r), xp, totals, 9999, r.lvl >= 50 ? { ...r, max: false } : r, null);
}
let STATE = null; // current player's decoded data for tabs
const TABS = [
    ['overview', 'Overview', 'item/diamond_sword'], ['daily', 'Dailies', 'item/clock_00'], ['cmp', 'Compare', 'item/compass'], ['armor', 'Armor & Equipment', 'item/diamond_chestplate'], ['inv', 'Inventory', 'block/barrel_side'],
    ['ender', 'Ender Chest', 'item/ender_pearl'], ['bp', 'Backpacks', 'item/leather'], ['acc', 'Accessories', 'item/nether_star'], ['col', 'Collections', 'item/painting'], ['bz', 'Bazaar', 'item/gold_ingot'], ['min', 'Minions', 'item/iron_pickaxe'], ['ah', 'Auction House', 'item/gold_ingot'], ['mk', 'Market (SkyCofl)', 'item/emerald'], ['money', 'Money Methods', 'item/gold_nugget'], ['bits', 'Bits Shop', 'item/cookie'], ['pets', 'Pets', 'item/bone'], ['mus', 'Museum', 'item/item_frame'], ['nw', 'Networth', 'item/gold_nugget'], ['hunt', 'Shards & Powers', 'item/prismarine_shard'], ['rift', 'Rift', 'item/ender_eye'], ['misc', 'Miscellaneous', 'item/book'],
];
const tabIcon = (p) => '<img class="ico" src="' + texUrl(p) + '" alt="" loading="lazy">';

async function dec(blob) { try { return await decodeInventory(blob); } catch (e) { console.warn(e); return []; } }

const INIT_VIEW = (() => { const u = new URLSearchParams(location.search); let sv = {}; try { sv = JSON.parse(localStorage.getItem('last_view')) || {}; } catch {} const fromUrl = !!u.get('player'); let ui = null, ly = 0; try { const lu = JSON.parse(localStorage.getItem('last_ui')) || null; const hm = /[#&]u=([^&]*)/.exec(location.hash); if (hm) { ui = JSON.parse(decodeURIComponent(hm[1])); } if (lu && (!fromUrl || (lu.player || '').toLowerCase() === (u.get('player') || '').toLowerCase() && lu.profile === u.get('profile'))) { if (!ui && !fromUrl) ui = lu.ui; ly = lu.y || 0; } } catch {} return { player: u.get('player') || sv.player || '', profile: fromUrl ? u.get('profile') : sv.profile, tab: fromUrl ? u.get('tab') : sv.tab, ui, y: ly }; })();
async function loadPlayer(ign, wantProfile, silent, cmp) {
    const key = getKey();
    if (!silent) content.innerHTML = '<p class="empty">Loading ' + esc(ign) + '...</p>';
    const { uuid, name: realName } = await resolveIgn(ign);
    ign = realName;
    const [res, bazaar, profiles] = await Promise.all([
        resources(),
        j('https://api.hypixel.net/v2/skyblock/bazaar'),
        key ? j('https://api.hypixel.net/v2/skyblock/profiles?uuid=' + uuid, key) : j(WORKER + '/profiles?uuid=' + uuid),
    ]);
    if (!profiles.profiles && cmp) throw new Error('No SkyBlock profiles found for ' + ign + ' (or the profile API is unavailable)');
    if (!profiles.profiles) { content.innerHTML = '<p class="empty">This player has no SkyBlock profiles, or their profile data could not be loaded.</p>'; return; }
    const p = profiles.profiles.find((x) => x.cute_name === wantProfile) || profiles.profiles.find((x) => x.selected) || profiles.profiles[0];
    const me = p.members[uuid]; if (!me) throw new Error('Member not found in profile');
    const inv = me.inventory || {};
    const [armor, equip, main, ender, talis, potion, quiver, vault] = await Promise.all([
        dec(inv.inv_armor), dec(inv.equipment_contents), dec(inv.inv_contents), dec(inv.ender_chest_contents),
        dec(inv.bag_contents?.talisman_bag), dec(inv.bag_contents?.potion_bag), dec(inv.bag_contents?.quiver), dec(inv.personal_vault_contents),
    ]);
    const bpKeys = Object.keys(inv.backpack_contents || {});
    const bps = await Promise.all(bpKeys.map(async (k) => ({ k, items: await dec(inv.backpack_contents[k]), icon: (await dec(inv.backpack_icons?.[k]))[0] })));
    const lo = me.loadout || {}, ward = {}, eqs = {};
    await Promise.all(Object.entries(lo.armor || {}).filter(([k]) => /^\d+$/.test(k)).map(async ([k, v]) => { ward[k] = await Promise.all(['HELMET', 'CHESTPLATE', 'LEGGINGS', 'BOOTS'].map(async (pc) => v[pc] ? (await dec(v[pc]))[0] || null : null)); }));
    await Promise.all(Object.entries(lo.equipment || {}).filter(([k]) => /^\d+$/.test(k)).map(async ([k, v]) => { eqs[k] = await Promise.all([1, 2, 3, 4].map(async (n) => v['EQUIPMENT_SLOT_' + n] ? (await dec(v['EQUIPMENT_SLOT_' + n]))[0] || null : null)); }));
    const shardData = await attrShards(); await Promise.all([recP, lbP]);
    const [sbag, fbag] = await Promise.all([dec(inv.bag_contents?.sacks_bag), dec(inv.bag_contents?.fishing_bag)]);
    // Museum (skyhelper-networth parseItems.js): decode every non-borrowed donated item plus the special items
    let museum = [], museumErr = null, museumKeys = null, museumVal = null;
    try { const mj = await (key ? j('https://api.hypixel.net/v2/skyblock/museum?profile=' + p.profile_id, key) : j(WORKER + '/museum?profile=' + p.profile_id)); const mm = mj?.members?.[uuid]; if (mm) { museumKeys = Object.keys(mm.items || {}); museumVal = mm.value; const blobs = [...Object.values(mm.items || {}).filter((x) => !x.borrowing).map((x) => x.items), ...(mm.special || []).map((x) => x.items)]; museum = (await Promise.all(blobs.map((b) => dec(b)))).flat().filter(Boolean); } else museumErr = 'no museum data for this profile member (museum API off or empty)'; } catch (e) { museumErr = String(e.message || e); }
    // New Year cake bags hold their cakes in an inner NBT blob: decode it into the list of cake years (as skyhelper-networth parseItems.js does)
    for (const list of [armor, equip, main, ender, talis, potion, quiver, vault, fbag, ...bps.map((b) => b.items), ...Object.values(ward), ...Object.values(eqs)]) for (const it of (list || [])) { const cb = it?.tag?.ExtraAttributes?.new_year_cake_bag_data; if (!Array.isArray(cb)) continue; try { let b = ''; for (const x of cb) b += String.fromCharCode(x & 255); const inner = await decodeInventory({ data: btoa(b) }); it.tag.ExtraAttributes.new_year_cake_bag_years = inner.filter((c) => c?.id && c.tag?.ExtraAttributes?.new_years_cake).map((c) => c.tag.ExtraAttributes.new_years_cake); } catch (e) { console.warn(e); } }
    const rinv = me.rift?.inventory || {}; const [rArmor, rEquip, rMain, rEnder] = await Promise.all([dec(rinv.inv_armor), dec(rinv.equipment_contents), dec(rinv.inv_contents), dec(rinv.ender_chest_contents)]);
    await neuModels([rArmor, rEquip, rMain, rEnder, ...Object.values(ward), ...Object.values(eqs), armor, equip, main, ender, talis, potion, quiver, vault, ...bps.map((b) => b.items)]);
    const oldState = STATE;
    // Farming and hunting toolkits (skyhelper-networth helper/toolkits.js): stored items not currently in use, each entry is the item's ExtraAttributes
    const kits = { fkit: [], hkit: [] };
    for (const [key, tk] of [['fkit', me.garden_player_data?.farming_toolkit], ['hkit', me.foraging?.hunting_toolkit]]) {
        if (!tk || typeof tk !== 'object' || !tk.IS_UNLOCKED) continue;
        const inUse = tk.IN_USE && typeof tk.IN_USE === 'object' ? tk.IN_USE : {};
        for (const [cat, list] of Object.entries(tk)) {
            if (cat === 'IN_USE' || cat === 'IS_UNLOCKED' || !list || typeof list !== 'object') continue;
            for (const [idx, ent] of Object.entries(list)) {
                if (inUse[cat]?.[idx] === true || !ent || typeof ent.data !== 'string' || !ent.data) continue;
                try { const ea = await decodeRawNbt(ent.data); if (ea && typeof ea.id === 'string' && ea.id) kits[key].push({ Count: 1, tag: { ExtraAttributes: ea, display: { Name: RES.items[ea.id]?.name || prettyKey(ea.id.toLowerCase()), Lore: [] } } }); } catch (e) { console.warn(e); }
            }
        }
    }
    const NEWS = { rArmor, rEquip, rMain, rEnder, museum, museumErr, fkit: kits.fkit, hkit: kits.hkit, museumKeys, museumVal, sbag, fbag, ward, eqs, shardData, ign, uuid, p, me, bazaar, armor, equip, main, ender, talis, potion, quiver, vault, bps, profiles: profiles.profiles, tab: STATE?.ign === ign ? STATE.tab : 'overview', enderPage: 0, bpSel: 0 };
    if (cmp) return NEWS; // compare view: hand back the loaded player without touching the page
    STATE = NEWS;
    if (silent && oldState) { for (const k of Object.keys(oldState)) if (!(k in STATE) && !['nw', '_ownAcc', 'musC'].includes(k)) STATE[k] = oldState[k]; STATE.tab = oldState.tab; }
    { const tq = INIT_VIEW.tab; INIT_VIEW.tab = null; if (tq && TABS.some((t) => t[0] === tq)) STATE.tab = tq; }
    if (!silent && !cmp && oldState && oldState.ign === STATE.ign) { STATE.tab = oldState.tab; for (const k of UI_KEYS) if (oldState[k] !== undefined && k !== 'route') STATE[k] = oldState[k]; }
    if (!silent && !cmp && (INIT_VIEW.ui || INIT_VIEW.y)) { applyUI(INIT_VIEW.ui, INIT_VIEW.y); INIT_VIEW.ui = null; INIT_VIEW.y = 0; }
    render();
    if (new URLSearchParams(location.search).get('auditall')) { // test hook: one fake item per distinct vanilla material in the whole item repo
        const seenM = new Set(), fake = [];
        for (const [id, m] of Object.entries(RES.items)) { if (!m.material || m.material === 'SKULL_ITEM' || m.material === 'PAPER' || seenM.has(m.material)) continue; seenM.add(m.material); fake.push({ id: 1, Count: 1, tag: { ExtraAttributes: { id }, display: { Name: '\u00a7f' + m.material } } }); }
        const dv = document.createElement('div'); dv.id = 'audit'; dv.style.cssText = 'display:flex;flex-wrap:wrap;gap:2px;padding:10px'; dv.innerHTML = fake.map(slotHtml).join(''); document.body.appendChild(dv); window.__n = fake.length;
    }
    if (new URLSearchParams(location.search).get('audit')) { // test hook: render every item on the profile once
        const all = [...Object.values(ward).flat(), ...Object.values(eqs).flat(), ...armor, ...equip, ...main, ...ender, ...talis, ...potion, ...quiver, ...vault, ...bps.flatMap((b) => b.items), ...bps.map((b) => b.icon)].filter(Boolean);
        const seen = new Set(), uniq = all.filter((it) => { const k = (it.tag?.ExtraAttributes?.id || '?') + '|' + it.id + '|' + (it.Damage || 0); if (seen.has(k)) return false; seen.add(k); return true; });
        const dv = document.createElement('div'); dv.id = 'audit'; dv.style.cssText = 'display:flex;flex-wrap:wrap;gap:2px;padding:10px'; dv.innerHTML = uniq.map(slotHtml).join(''); document.body.appendChild(dv);
    }
    $('#stamp').textContent = 'Updated ' + new Date().toLocaleString();
}

// Re-render without replacing the text box being typed in, so phone keyboards keep focus and text (replacing the node closes the keyboard).
function morphKeep(root, html, keepEl) {
    const tmp = document.createElement('div'); tmp.innerHTML = html;
    const nk = tmp.querySelector('#' + keepEl.id); if (!nk) return false;
    const pathOf = (el, top) => { const path = []; for (let n = el; n !== top; n = n.parentNode) { if (!n || !n.parentNode) return null; path.push([...n.parentNode.childNodes].indexOf(n)); } return path.reverse(); };
    const po = pathOf(keepEl, root), pn = pathOf(nk, tmp); if (!po || !pn || po.length !== pn.length) return false;
    let o = root, n = tmp;
    for (let d = 0; d < po.length; d++) {
        const oc = [...o.childNodes], nc = [...n.childNodes]; const io = po[d], inn = pn[d];
        if (!oc[io] || !nc[inn]) return false;
        const before = nc.slice(0, inn), after = nc.slice(inn + 1);
        oc.forEach((c, i) => { if (i !== io) c.remove(); });
        const mid = oc[io];
        before.forEach((c) => o.insertBefore(c, mid)); after.forEach((c) => o.appendChild(c));
        o = mid; n = nc[inn];
    }
    return true;
}
function syncView() { saveUI(); }
function render() {
    const s = STATE; const { p, me } = s; REG.clear(); regN = 0; syncView(s);
    const opts = s.profiles.map((x) => '<option' + (x.cute_name === p.cute_name ? ' selected' : '') + '>' + esc(x.cute_name) + '</option>').join('');
    let html = '<div class="profile-head"><h2><img class="ico" style="width:32px;height:32px" src="https://mc-heads.net/avatar/' + s.uuid + '/32" alt="">' + esc(s.ign) + '</h2>' + profSel(s) + '<div class="sub">Profile "' + esc(p.cute_name) + '" &middot; purse ' + fmt(me.currencies?.coin_purse) + ' &middot; bank ' + (p.banking ? fmt(p.banking.balance) : 'n/a') + '</div></div>';
    html += '<div class="tabs">' + TABS.map(([id, label, ic]) => '<button class="tab' + (s.tab === id ? ' on' : '') + '" data-tab="' + id + '">' + tabIcon(ic) + esc(label) + '</button>').join('') + '</div>';
    html += ({ overview: (x) => { const o = tabOverview(x), w = tabWeight(x), i = o.indexOf('<section><h3>Foraging</h3>'), e = i < 0 ? -1 : o.indexOf('</section>', i); return e < 0 ? o + w : o.slice(0, e + 10) + w + o.slice(e + 10); }, armor: tabArmor, inv: tabInv, ender: tabEnder, bp: tabBp, acc: tabAcc, col: tabCol, bz: tabBz, hunt: tabHunt, min: tabMin, ah: tabAh, cmp: tabCmp, mk: tabMk, money: tabMoney, nw: tabNw, pets: tabPets, mus: tabMus, rift: tabRift, misc: tabMisc, daily: tabDaily, bits: tabBits }[s.tab] || tabOverview)(s);
    const ae = document.activeElement; const keep = ae && ae.id && content.contains(ae) && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA') ? { id: ae.id, a: ae.selectionStart, b: ae.selectionEnd } : null;
    if (keep && morphKeep(content, html, ae)) return;
    // Same-tab re-renders (data refreshes, toggles) keep the user's place: vertical scroll and the horizontal position of any scrollable table wrapper. Without this, every auto-refresh snaps a scrolled table back to the left and kills a mobile scroll gesture.
    const sameTab = render.tab === s.tab; const hs = {}; let wy = 0;
    if (sameTab) { wy = window.scrollY; content.querySelectorAll('[data-hscroll]').forEach((el) => { if (el.scrollLeft) hs[el.dataset.hscroll] = el.scrollLeft; }); }
    content.innerHTML = html;
    if (sameTab) { content.querySelectorAll('[data-hscroll]').forEach((el) => { if (hs[el.dataset.hscroll]) el.scrollLeft = hs[el.dataset.hscroll]; }); if (wy && document.documentElement.scrollHeight > wy + 100) window.scrollTo(0, wy); }
    render.tab = s.tab;
    if (keep) { const el = document.getElementById(keep.id); if (el) { el.focus({ preventScroll: true }); try { el.setSelectionRange(keep.a, keep.b); } catch (e) { } } }
}
let RDT = null; function renderSoon() { clearTimeout(RDT); RDT = setTimeout(render, 200); }
// Refresh-triggered re-renders (auto-refresh, price updates) must not rebuild the DOM while the user is touching or scrolling: a mid-gesture rebuild cancels the gesture, which read as "the page won't let me scroll". Wait for a quiet moment instead.
let LAST_ACT = 0;
['pointerdown', 'touchmove'].forEach((ev) => document.addEventListener(ev, () => { LAST_ACT = Date.now(); }, { passive: true, capture: true }));
document.addEventListener('scroll', () => { LAST_ACT = Date.now(); }, { passive: true, capture: true });
function refreshRender() { if (Date.now() - LAST_ACT < 8000) { clearTimeout(refreshRender.t); refreshRender.t = setTimeout(refreshRender, 5000); return; } render(); }

function tabOverview({ me }) {
    let h = '';
    const exp = me.player_data?.experience || {};
    h += '<section><h3>' + icon('Skills') + 'Skills</h3><div class="statgrid">';
    for (const k of SKILL_NAMES) {
        const def = RES.skills[k.toUpperCase()]; const xp = exp['SKILL_' + k.toUpperCase()] || 0;
        const r = def ? levelFrom(xp, def.levels.map((l) => l.totalExpRequired), def.maxLevel) : { lvl: '?', frac: 0, max: false };
        const totals = def ? def.levels.map((l) => l.totalExpRequired) : [];
        const tip = def ? progressTip(def.name + ' ' + lvlStr(r), xp, totals, def.maxLevel, r, def.levels[r.lvl]?.unlocks) : '';
        h += '<div class="stat' + (r.max ? ' maxed' : '') + '" data-tip="' + esc(tip + (r.max ? '<div style="color:#fd5;margin-top:4px">Maxed at the current cap (' + def.maxLevel + ').' + CAP_NOTE[k] + '</div>' : '')) + '"><div class="k">' + icon(k) + k + '</div><div class="v">' + lvlStr(r) + '</div></div>';
    }
    h += '</div><p class="hint">Hover a skill for progress to the next level. Levels use Hypixel\'s live skill tables (max level per skill as the API reports it; bonus levels from skill upgrades, if any, are not included).</p>';
    // "Closest level-ups" table: removed at Caleb's request (2026-12-06). Code kept so it can be re-enabled; set SHOW_LEVEL_UPS back to true to restore it.
    const SHOW_LEVEL_UPS = false;
    if (SHOW_LEVEL_UPS) { const gapRows = [];
    for (const k of SKILL_NAMES) {
        const def = RES.skills[k.toUpperCase()]; if (!def) continue;
        const xp = exp['SKILL_' + k.toUpperCase()] || 0;
        const r = levelFrom(xp, def.levels.map((l) => l.totalExpRequired), def.maxLevel);
        gapRows.push({ k, r, gap: r.max ? Infinity : def.levels[r.lvl].totalExpRequired - xp, unl: r.max ? [] : (def.levels[r.lvl]?.unlocks || []) });
    }
    gapRows.sort((a, b) => a.gap - b.gap);
    h += '<div class="tblwrap"><table class="floors lt"><thead><tr><th style="text-align:left">Closest level-ups</th><th>Level</th><th>XP to next</th><th style="text-align:left">Rewards at the next level</th></tr></thead><tbody>' + gapRows.map((g) => '<tr><td style="text-align:left">' + icon(g.k) + prettyKey(g.k) + '</td><td>' + lvlStr(g.r) + (g.r.max ? ' \u2605' : '') + '</td><td>' + (g.r.max ? '<span style="color:var(--dim)">maxed</span>' : num(g.gap)) + '</td><td style="text-align:left;white-space:normal">' + (g.unl.length ? g.unl.map((u) => esc(strip(u))).join('<br>') : '<span style="color:var(--dim)">-</span>') + '</td></tr>').join('') + '</tbody></table></div><p class="hint">Sorted by XP left to the next level, so the top rows are the cheapest level-ups. Levels and rewards are Hypixel\'s own skill tables from the public API (resources/skyblock/skills), the same data behind the hover tips.</p>'; }
    h += '</section>';
    const bosses = me.slayer?.slayer_bosses || {};
    h += '<section><h3>' + icon('Slayers') + 'Slayers</h3><div class="tblwrap"><table class="floors lt slayt"><thead><tr><th style="text-align:left">Boss</th><th>Lvl</th><th>XP</th><th>T1</th><th>T2</th><th>T3</th><th>T4</th><th>T5</th><th>Total kills</th></tr></thead><tbody>';
    const slT = [0, 0, 0, 0, 0];
    for (const k of SLAYER_KEYS) {
        const b = bosses[k], nm = k[0].toUpperCase() + k.slice(1), lv = b ? slayerLevel(k, b.xp || 0) : 0, mx = lv >= SLAYER_TABLE[k].length;
        if (!b) { h += '<tr data-tip="' + esc(slayerTip(k, null)) + '"><td style="text-align:left">' + icon(k) + nm + '</td><td>0</td><td colspan="7" style="color:var(--dim);text-align:left">not started</td></tr>'; continue; }
        const ks = [0, 1, 2, 3, 4].map((t) => b['boss_kills_tier_' + t]); const extra = b.boss_kills_tier_5;
        ks.forEach((v, t) => { slT[t] += v || 0; });
        const tot = ks.reduce((x, v) => x + (v || 0), 0) + (extra || 0);
        h += '<tr' + (mx ? ' class="maxed"' : '') + ' data-tip="' + esc(slayerTip(k, b)) + '"><td style="text-align:left">' + icon(k) + nm + '</td><td>' + lv + (mx ? ' \u2605' : '') + '</td><td>' + fmt(b.xp || 0) + '</td>' + ks.map((v) => '<td' + (v ? '' : ' style="color:var(--dim)"') + '>' + (v === undefined ? '-' : num(v)) + '</td>').join('') + '<td><b>' + num(tot) + '</b>' + (extra ? ' <span style="color:var(--dim)">(+' + num(extra) + ' T6)</span>' : '') + '</td></tr>';
    }
    h += '</tbody><tfoot><tr><td style="text-align:left"><b>All bosses</b></td><td></td><td></td>' + slT.map((v) => '<td><b>' + num(v) + '</b></td>').join('') + '<td><b>' + num(slT.reduce((x, v) => x + v, 0)) + '</b></td></tr></tfoot></table></div><p class="hint">Kills per tier from the API (boss_kills_tier_N). A dash means the API has no entry for that tier. Hover a row for level progress.</p></section>';
    const dg = me.dungeons || {}; const ct = dg.dungeon_types?.catacombs || {}; const mc2 = dg.dungeon_types?.master_catacombs || {};
    h += '<section><h3>' + icon('Dungeons') + 'Dungeons</h3><div class="statgrid">' +
        '<div class="stat' + (cataLevel(ct.experience || 0).lvl >= 50 ? ' maxed' : '') + '" data-tip="' + esc(cataTip('Catacombs', ct.experience || 0)) + '"><div class="k">' + icon('Catacombs') + 'Catacombs</div><div class="v">' + lvlStr(cataLevel(ct.experience || 0)) + '</div></div>' +
        '<div class="stat"><div class="k">' + icon('Secrets') + 'Secrets</div><div class="v">' + fmt(dg.secrets) + '</div></div></div>';
    h += '<div class="subgrp">Classes' + (dg.selected_dungeon_class ? ' (selected: ' + esc(dg.selected_dungeon_class) + ')' : '') + '</div><div class="rows">';
    for (const c of ['healer', 'mage', 'berserk', 'archer', 'tank']) {
        const xp = dg.player_classes?.[c]?.experience || 0;
        h += '<div class="row' + (cataLevel(xp).lvl >= 50 ? ' maxed' : '') + '" data-tip="' + esc(cataTip(c[0].toUpperCase() + c.slice(1), xp)) + '"><span class="name">' + tabIcon(CLASS_ICON[c]) + c + '</span><span class="val">' + lvlStr(cataLevel(xp)) + '</span><span class="detail">' + Math.round(xp).toLocaleString() + ' XP</span></div>';
    }
    h += '</div><div class="subgrp">Floor completions</div>';
    const floors = (o, pre, n) => { const tc = o?.tier_completions || {}; return Array.from({ length: n }, (_, f) => tc[String(f + (pre === 'M' ? 1 : 0))]); };
    const frow = (label, o, pre, n) => '<tr><th>' + label + '</th>' + floors(o, pre, n).map((v) => '<td class="' + (v ? '' : 'z') + '">' + (v ? v.toLocaleString() : '-') + '</td>').join('') + '<td class="tot">' + ((o?.tier_completions?.total) ?? '-') + '</td></tr>';
    h += '<table class="floors"><thead><tr><th></th>' + Array.from({ length: 8 }, (_, f) => '<th>F' + f + '</th>').join('') + '<th>Total</th></tr></thead><tbody>' + frow('Normal', ct, 'F', 8) +
        '</tbody></table><table class="floors"><thead><tr><th></th>' + Array.from({ length: 7 }, (_, f) => '<th>M' + (f + 1) + '</th>').join('') + '<th>Total</th></tr></thead><tbody>' + frow('Master', mc2, 'M', 7) + '</tbody></table></section>';
    h += ovCrimson(me) + ovMiningForaging(me);
    return h;
}
function tabArmor(s) {
    // API order: armor boots->helmet; show helmet first
    const a = [...s.armor].reverse();
    const lo = s.me.loadout || {}, lds = lo.loadouts || {};
    const petOf = (u) => { const pt = (s.me.pets_data?.pets || []).find((x) => x.uuid === u); return pt ? pt.tier + ' ' + pt.type : '-'; };
    let h = '<section><h3>Armor</h3>' + gridHtml(a.length ? a : [null, null, null, null]) + '</section><section><h3>Equipment</h3>' + gridHtml(s.equip.length ? s.equip : [null, null, null, null]) + '<p class="hint">Hover any item for full lore.</p></section>';
    const wk = Object.keys(s.ward).filter((k) => s.ward[k].some(Boolean)).sort((x, y) => x - y);
    h += '<section><h3>Wardrobe</h3><p class="hint">Each column is one wardrobe slot (top to bottom: helmet, chestplate, leggings, boots); a tick marks the equipped one (the slot you are wearing is empty in the API while worn, so it is not shown). Empty slots are hidden.</p>' + '<div class="wcols">' + wk.map((k) => { const eq = String(lo.armor?.equipped_set ?? '') === k; return '<div class="wcol' + (eq ? ' eq' : '') + '"><div class="wl">' + k + (eq ? ' ✓' : '') + '</div>' + s.ward[k].map(slotHtml).join('') + '</div>'; }).join('') + '</div>' + '</section>';
    const ek = Object.keys(s.eqs).filter((k) => s.eqs[k].some(Boolean)).sort((x, y) => x - y);
    h += '<section><h3>Equipment sets</h3><p class="hint">Each column is one equipment set, top to bottom in API slots 1 to 4; a tick marks the equipped set. Which slot is which equipment type is not labelled by the API.</p>' + '<div class="wcols">' + ek.map((k) => { const eq = String(lo.equipment?.equipped_set ?? '') === k; return '<div class="wcol' + (eq ? ' eq' : '') + '"><div class="wl">' + k + (eq ? ' ✓' : '') + '</div>' + s.eqs[k].map(slotHtml).join('') + '</div>'; }).join('') + '</div>' + '</section>';
    const ld = Object.values(lds).filter((l) => l.armor_set_id || l.equipment_set_id).sort((x, y) => x.id - y.id);
    if (ld.length) h += '<section><h3>Loadouts</h3><table class="floors lt"><thead><tr><th>Name</th><th>Wardrobe slot</th><th>Equipment set</th><th>Power</th><th>Pet</th></tr></thead><tbody>' + ld.map((l) => '<tr><td style="text-align:left">' + esc(l.name || 'Loadout ' + l.id) + '</td><td>' + (l.armor_set_id ?? '-') + '</td><td>' + (l.equipment_set_id ?? '-') + '</td><td>' + esc(l.power_stone || '-') + '</td><td>' + esc(l.pet ? petOf(l.pet) : '-') + '</td></tr>').join('') + '</tbody></table></section>';
    return h;
}
function tabInv(s) {
    const m = s.main; const hot = m.slice(0, 9), body = m.slice(9, 36);
    return '<section><h3>Inventory</h3>' + gridHtml(body) + '<div class="subgrp">Hotbar</div>' + gridHtml(hot) + '</section>' +
        (s.vault.length ? '<section><h3>Personal vault</h3>' + gridHtml(s.vault, true) + '</section>' : '') + (s.quiver.length ? '<section><h3>Quiver</h3>' + gridHtml(s.quiver) + '</section>' : '') +
        (s.potion.length ? '<section><h3>Potion bag</h3>' + gridHtml(s.potion) + '</section>' : '');
}
function tabEnder(s) {
    const pages = Math.max(1, Math.ceil(s.ender.length / 45)); const pg = Math.min(s.enderPage, pages - 1);
    let h = '<section><h3>Ender Chest</h3><div class="picker">';
    for (let i = 0; i < pages; i++) h += '<button class="tab' + (i === pg ? ' on' : '') + '" data-ep="' + i + '">Page ' + (i + 1) + '</button>';
    return h + '</div>' + gridHtml(s.ender.slice(pg * 45, pg * 45 + 45)) + '</section>';
}
function tabBp(s) {
    if (!s.bps.length) return '<p class="empty">No backpacks.</p>';
    const sel = Math.min(s.bpSel, s.bps.length - 1);
    let h = '<section><h3>Backpacks</h3><div class="picker">';
    s.bps.forEach((b, i) => { h += '<div class="slot has' + (i === sel ? '' : '') + '" data-bp="' + i + '" style="cursor:pointer;' + (i === sel ? 'border-color:var(--accent)' : '') + '">' + (b.icon ? visual(b.icon) : '<span class="ph">' + (i + 1) + '</span>') + '</div>'; });
    return h + '</div>' + gridHtml(s.bps[sel].items) + '<p class="hint">Click a backpack above to open it; hover items for lore.</p></section>';
}

// ---- pricing helpers: bazaar instant-buy, lowest BIN (lb.tricked.pro, third party), recipes from NEU-REPO (build-time recipes.json)
const bzBuy = (s, id) => { const b = s.bazaar?.products?.[id]; const v = b?.buy_summary?.[0]?.pricePerUnit; return v == null ? null : v; };
const bzIdOf = (id) => { const m = /^([A-Z_]+);(\d+)$/.exec(id); return m ? 'ENCHANTMENT_' + m[1] + '_' + m[2] : id; };
const coins = (n) => n == null ? '-' : n >= 1e9 ? (n / 1e9).toFixed(2) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(2) + 'M' : n >= 1e3 ? (n / 1e3).toFixed(1) + 'K' : Math.round(n).toLocaleString();
function craftCost(s, id, free) { // cheapest of bazaar buy, lowest BIN, craft. free = set of ids counted as 0 (items he already owns, for the one upgrade step)
    const memo = s._cc || (s._cc = new Map());
    const go = (x, d) => {
        if (free && free.has(x)) return { c: 0, ok: true };
        const key = x + (free ? '|' + [...free].join(',') : ''); if (memo.has(key)) return memo.get(key);
        let best = null, ok = true; const bz = bzBuy(s, bzIdOf(x)); if (bz != null) best = bz;
        const bin = LB?.[x]; if (bin != null && (best == null || bin < best)) best = bin;
        const r = REC?.recipes?.[x];
        if (r && d < 9 && !(bz != null)) { let t = 0, all = true; for (const [a, n] of Object.entries(r.ing)) { const q = go(a, d + 1); if (q.c == null) all = false; else t += q.c * n; if (!q.ok) ok = false; } t /= (r.n || 1); if (all && (best == null || t < best)) best = t; if (!all && best == null) ok = false; }
        const out = { c: best, ok: best != null && ok }; memo.set(key, out); return out;
    };
    return go(id, 0);
}
const ACC_MP = { COMMON: 3, UNCOMMON: 5, RARE: 8, EPIC: 12, LEGENDARY: 16, MYTHIC: 22, DIVINE: 28, SPECIAL: 3, VERY_SPECIAL: 5, ULTIMATE: 1 }; // wiki: hypixelskyblock.minecraft.wiki/w/Accessories
const ACC_UP = { COMMON: 'UNCOMMON', UNCOMMON: 'RARE', RARE: 'EPIC', EPIC: 'LEGENDARY', LEGENDARY: 'MYTHIC' }; // MYTHIC, SPECIAL, VERY_SPECIAL: not recombobulated here
const ENRICH_IDS = ['CRITICAL_CHANCE', 'CRITICAL_DAMAGE', 'DEFENSE', 'HEALTH', 'INTELLIGENCE', 'MAGIC_FIND', 'WALK_SPEED', 'STRENGTH', 'ATTACK_SPEED', 'FEROCITY', 'SEA_CREATURE_CHANCE'].map((x) => 'TALISMAN_ENRICHMENT_' + x);
const unitPx = (s, id) => { const a = bzBuy(s, id), b = LB?.[id]; return a == null ? (b ?? null) : b == null ? a : Math.min(a, b); };
const uniqueAcc = (s) => { const own = new Set(); for (const it of [...(s.talis || []), ...(s.main || []), ...(s.ender || [])]) { const id = it?.tag?.ExtraAttributes?.id; if (id && RES.items[id]?.category === 'ACCESSORY') own.add(id); } return own; };
function ownedAccInfo(s) { const m = {}; for (const it of [...(s.talis || []), ...(s.main || []), ...(s.ender || [])]) { const ea = it?.tag?.ExtraAttributes, id = ea?.id; if (id && RES.items[id]?.category === 'ACCESSORY') { const t = RES.items[id].tier, r = ea.rarity_upgrades > 0 && ACC_UP[t] ? ACC_UP[t] : t; const mp = ACC_MP[r] ?? 0; if (!m[id] || mp > m[id].mp) m[id] = { mp, rar: r }; } } return m; }
function accLists(s) {
    const accs = Object.values(RES.items).filter((i) => i.category === 'ACCESSORY' && i.tier !== 'ADMIN'); const accSet = new Set(accs.map((a) => a.id));
    const own = uniqueAcc(s); const pred = {}, succ = {};
    for (const a of accs) { const r = REC?.recipes?.[a.id]; if (!r) continue; for (const ing of Object.keys(r.ing)) if (accSet.has(ing)) { (pred[a.id] ||= []).push(ing); (succ[ing] ||= []).push(a.id); } }
    const ownedDesc = (id, seen = new Set()) => { for (const n of succ[id] || []) { if (seen.has(n)) continue; seen.add(n); if (own.has(n) || ownedDesc(n, seen)) return true; } return false; };
    const rows = [];
    for (const a of accs) {
        if (own.has(a.id) || ownedDesc(a.id)) continue;
        const ps = pred[a.id] || []; const ownedPred = ps.filter((p) => own.has(p));
        if (ps.length && !ownedPred.length) continue; // only the next step of a family (or its base) is listed
        const free = ownedPred.length ? new Set(ownedPred) : null; const cc = REC?.recipes?.[a.id] ? craftCost(s, a.id, free) : { c: null };
        const ownInfo = s._ownAcc || (s._ownAcc = ownedAccInfo(s)); const rcPx = unitPx(s, 'RECOMBOBULATOR_3000'), enPx = Math.min(...ENRICH_IDS.map((x) => unitPx(s, x) ?? Infinity));
        const up = ACC_UP[a.tier], finalR = up || a.tier, prevMp = ownedPred.length ? Math.max(...ownedPred.map((p) => ownInfo[p]?.mp ?? ACC_MP[RES.items[p]?.tier] ?? 0)) : 0;
        const mpPlain = (ACC_MP[a.tier] ?? 0) - prevMp, mpRecomb = (ACC_MP[finalR] ?? 0) - prevMp, canEnrich = ['LEGENDARY', 'MYTHIC'].includes(finalR);
        const extra = { enrichPlain: ['LEGENDARY', 'MYTHIC'].includes(a.tier) && enPx !== Infinity ? enPx : 0, recombPx: up && rcPx != null ? rcPx : null, enrichPx: canEnrich && enPx !== Infinity ? enPx : null, mpPlain, mpRecomb };
        rows.push({ ...extra, id: a.id, name: strip(a.name), tier: a.tier, kind: ownedPred.length ? 'Upgrade' : 'New', from: ownedPred.map((p) => strip(RES.items[p]?.name || p)).join(', '), craft: cc.c, craftOk: cc.ok, bin: LB?.[a.id] ?? null, req: REC?.recipes?.[a.id]?.req || '' });
    }
    return { rows, ownN: own.size, succ };
}
const tbl = (head, body) => '<table class="floors lt"><thead><tr>' + head.map((x) => '<th>' + x + '</th>').join('') + '</tr></thead><tbody>' + body + '</tbody></table>';
// ---- live AH listings per accessory (SkyCofl active BIN listings: carry tier + rarity_upgrades, so recombed listings are visible; lb.tricked.pro lowest BIN does not say)
const AHL = {}, AHL_T = {}; let ahBusy = false, ahT = 0;
async function accAhLoad(tags) { // refetches tags older than 2 minutes, so the cheapest-auction copy links track price changes (auto-refresh re-renders the tab every 2 min)
    if (ahBusy) return; const now = Date.now(); const todo = tags.filter((t) => !(t in AHL) || now - (AHL_T[t] || 0) > 120000); if (!todo.length) return; ahBusy = true;
    let i = 0; const one = async () => { while (i < todo.length) { const t = todo[i++]; try { const r = await fetch(COFL + '/auctions/tag/' + encodeURIComponent(t) + '/active/bin'); if (!r.ok) throw 0; AHL[t] = (await r.json()).filter((a) => a.bin !== false && !a.highestBidAmount).map((a) => ({ price: a.startingBid, tier: a.tier, rc: Number(a.flatNbt?.rarity_upgrades || 0) > 0, en: !!a.flatNbt?.talisman_enrichment, uuid: a.uuid })); AHL_T[t] = Date.now(); } catch { if (!(t in AHL)) AHL[t] = null; AHL_T[t] = Date.now() - 90000; } if (Date.now() - ahT > 1500 && STATE?.tab === 'acc') { ahT = Date.now(); render(); } } };
    await Promise.all([one(), one(), one(), one(), one(), one()]); ahBusy = false; if (STATE?.tab === 'acc') render();
}
function tabAcc(s) {
    const list = s.talis.filter(Boolean);
    const ST = s.accSort = s.accSort || { k: 'default', d: 1 };
    const accInfo = (it) => { const ea = it.tag?.ExtraAttributes || {}, m = RES.items[ea.id] || {}; const t = m.tier || 'COMMON'; const r = ea.rarity_upgrades > 0 && ACC_UP[t] ? ACC_UP[t] : t; return { name: strip(it.tag?.display?.Name || m.name || ea.id || ''), rar: ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC', 'DIVINE', 'SPECIAL', 'VERY_SPECIAL', 'ULTIMATE'].indexOf(r), mp: ACC_MP[r] ?? 0, price: unitPx(s, ea.id) ?? -1, reforge: String(ea.modifier || ''), recomb: ea.rarity_upgrades > 0 ? 1 : 0, enrich: String(ea.talisman_enrichment || ''), id: ea.id }; };
    const SORTS = [['default', 'Bag order'], ['rarity', 'Rarity'], ['mp', 'Power'], ['price', 'Price'], ['recomb', 'Recombed'], ['enrich', 'Enrichment']];
    if (!SORTS.some(([k]) => k === ST.k)) { ST.k = 'default'; ST.d = 1; } // a saved 'name' or 'reforge' sort no longer exists
    let shown = s.talis;
    if (ST.k !== 'default') { const arr = list.map((it) => ({ it, i: accInfo(it) })); const cmp = { rarity: (p, q) => p.i.rar - q.i.rar, mp: (p, q) => p.i.mp - q.i.mp, price: (p, q) => p.i.price - q.i.price, name: (p, q) => p.i.name.localeCompare(q.i.name), reforge: (p, q) => (p.i.reforge || '~').localeCompare(q.i.reforge || '~'), recomb: (p, q) => p.i.recomb - q.i.recomb, enrich: (p, q) => (p.i.enrich || '~').localeCompare(q.i.enrich || '~') }[ST.k]; arr.sort((p, q) => (cmp(p, q) || p.i.name.localeCompare(q.i.name)) * ST.d); shown = arr.map((x) => x.it); }
    const sortBar = '<div class="bzbar" style="margin:4px 0">' + SORTS.map(([k, n]) => '<button class="tab' + (ST.k === k ? ' on' : '') + '" data-accsort="' + k + '">' + n + (ST.k === k && k !== 'default' ? (ST.d > 0 ? ' \u25b2' : ' \u25bc') : '') + '</button>').join('') + '</div><p class="hint" style="margin:0 0 4px">Sort the bag (click the active one again to reverse). Rarity counts a recombobulator. Price is the cheaper of Bazaar and lowest BIN for the base accessory (no recomb or reforge value), -1 when unpriced. Power is Accessory Power from rarity (wiki table).</p>';
    let h = '<section><h3>Accessory bag</h3><p class="hint">' + list.length + ' accessories. Hover for lore (reforge, recomb, enrichment show in lore).</p>' + sortBar + gridHtml(shown, true) + '</section>';
    if (!REC) return h + '<p class="empty">Recipe data not loaded.</p>';
    const { rows, ownN, succ } = accLists(s);
    const rc = (r) => esc(r.tier ? r.tier[0] + r.tier.slice(1).toLowerCase().replace('_', ' ') : '');
    const fin = (r, base) => { const tot = base + (r.recombPx || 0) + (r.enrichPx || 0), mp = r.recombPx != null ? r.mpRecomb : r.mpPlain; return { base, tot, mp, per: mp > 0 ? tot / mp : null, perPlain: r.mpPlain > 0 ? (base + (r.enrichPlain || 0)) / r.mpPlain : null }; };
    // Cheapest by craft: the same better-plan logic as the recomb-aware ranking above, craft plans only (craft as is vs craft + a Recombobulator), ranked by coins per power.
    const byCraft = rows.filter((r) => r.craft != null).map((r) => {
        const opts = [];
        if (r.mpPlain > 0) opts.push({ plan: 'Craft as is', tot: r.craft, mp: r.mpPlain });
        if (r.recombPx != null && r.mpRecomb > 0) opts.push({ plan: 'Craft + recomb', tot: r.craft + r.recombPx, mp: r.mpRecomb });
        for (const o of opts) o.per = o.mp > 0 ? o.tot / o.mp : null;
        const best = opts.filter((o) => o.per != null).sort((a, b) => a.per - b.per || a.tot - b.tot)[0];
        return best ? { r, best } : null;
    }).filter(Boolean).sort((a, b) => a.best.per - b.best.per || a.best.tot - b.best.tot);
    const noRecipe = rows.filter((r) => r.craft == null);
    const rcPxA = unitPx(s, 'RECOMBOBULATOR_3000'); const ahTags = rows.filter((r) => r.bin != null).map((r) => r.id); accAhLoad(ahTags); const ahDone = ahTags.filter((t) => t in AHL).length;
    const ahBest = (r) => { // all options per accessory: each listing as-is, or an unrecombed listing + a bought recomb
        const L = AHL[r.id]; const opts = [];
        const prev = r.mpPlain - (ACC_MP[r.tier] ?? 0); // negative of prevMp
        const mpOf = (rar) => (ACC_MP[rar] ?? 0) + prev;
        if (L) for (const a of L) {
            if (a.rc) opts.push({ kind: 'Already recombed', px: a.price, rcx: 0, mp: mpOf(a.tier), en: a.en, uuid: a.uuid });
            else { opts.push({ kind: 'Unrecombed', px: a.price, rcx: 0, mp: mpOf(a.tier), en: a.en, uuid: a.uuid }); if (ACC_UP[a.tier] && rcPxA != null) opts.push({ kind: 'Unrecombed + buy recomb', px: a.price, rcx: rcPxA, mp: mpOf(ACC_UP[a.tier]), en: a.en, uuid: a.uuid }); }
        } else if (r.bin != null) opts.push({ kind: 'Lowest BIN (listing detail unavailable)', px: r.bin, rcx: 0, mp: r.mpPlain, en: false }, ...(r.recombPx != null ? [{ kind: 'Lowest BIN + buy recomb (assumes unrecombed)', px: r.bin, rcx: r.recombPx, mp: r.mpRecomb, en: false }] : []));
        for (const o of opts) { o.tot = o.px + o.rcx; o.per = o.mp > 0 ? o.tot / o.mp : null; }
        const ok = opts.filter((o) => o.per != null).sort((a, b) => a.per - b.per || a.tot - b.tot);
        return ok.length ? { best: ok[0], alt: ok.find((o) => o.kind !== ok[0].kind), n: L ? L.length : 0, pend: !L } : null;
    };
    const byAh = rows.filter((r) => r.bin != null).map((r) => ({ ...r, h: ahBest(r) })).filter((r) => r.h).sort((a, b) => a.h.best.per - b.h.best.per);
    h += '<section><h3>Missing accessories and upgrades</h3><p class="hint">Counted as owned: ' + ownN + ' accessories found in your bag, inventory and ender chest (first page data only; items in backpacks or other containers are not counted). Only the next step per family is listed: an <b>Upgrade</b> is the next tier of one you own (its cost excludes the tier you already have), <b>New</b> is a family you have none of (starting at its lowest tier). Craft cost is the cheapest of Bazaar instant-buy, lowest BIN or crafting each ingredient (recipes: NEU-REPO). Items with an unpriced ingredient are marked ~ and understate the cost. AH prices are lowest BIN from lb.tricked.pro (a third-party site), not an official Hypixel source. This list does not check slayer, collection or other requirements, and does not know about uniquely obtained accessories with no recipe or BIN, which appear in neither list.</p>';
    const accRow = (r, key, ok) => '<tr><td style="text-align:left">' + esc(r.name) + (topOf(r.id).length > 1 ? ' <span title="This accessory upgrades further; see Upgrade lines" style="color:#5f5">&rarr; ' + esc(strip(RES.items[topOf(r.id).slice(-1)[0]]?.name || '')) + '</span>' : '') + '</td><td style="text-align:left">' + r.kind + (r.from ? ' (from ' + esc(r.from) + ')' : '') + '</td><td style="text-align:left">' + rc(r) + '</td><td>' + coins(r.f.base) + (ok ? '' : ' ~') + '</td><td>' + (r.recombPx != null ? coins(r.recombPx) : '-') + '</td><td>' + (r.enrichPx != null ? coins(r.enrichPx) : '-') + '</td><td><b>' + coins(r.f.tot) + '</b></td><td>' + (r.f.mp > 0 ? '+' + r.f.mp : String(r.f.mp)) + '</td><td style="color:#fa0">' + (r.f.per != null ? coins(r.f.per) : '-') + '</td><td style="color:#aaa">' + (r.f.perPlain != null ? coins(r.f.perPlain) : '-') + '</td><td style="text-align:left">' + esc((r.req || '').replace(/^Requires: /, '')) + '</td></tr>';
    // Upgrade lines: for every listed accessory that can itself be upgraded further (recipe chain), price the whole path to the top tier
    const topOf = (id) => { const path = [id]; let cur = id; for (let g = 0; g < 8; g++) { const nx = (succ[cur] || []).slice().sort((a, b) => (ACC_MP[RES.items[b]?.tier] ?? 0) - (ACC_MP[RES.items[a]?.tier] ?? 0))[0]; if (!nx) break; path.push(nx); cur = nx; } return path; };
    const lines = rows.map((r) => { const path = topOf(r.id); if (path.length < 2) return null; let tot = r.craft, ok = r.craftOk && r.craft != null; if (tot == null) return null; for (let i = 1; i < path.length; i++) { const c = craftCost(s, path[i], new Set([path[i - 1]])); if (c.c == null) { ok = false; tot = null; break; } tot += c.c; ok = ok && c.ok; } if (tot == null) return null; const top = RES.items[path[path.length - 1]]; const prevMp = r.mpPlain - (ACC_MP[r.tier] ?? 0); const upT = ACC_UP[top.tier], fr = upT || top.tier; const rcx = upT && r.recombPx != null ? r.recombPx : 0; const mpTop = (ACC_MP[fr] ?? 0) - prevMp; const totTop = tot + rcx; const f = fin(r, r.craft); return { r, path, tot: totTop, ok, mp: mpTop, per: mpTop > 0 ? totTop / mpTop : null, stepPer: f.per, stepTot: f.tot, stepMp: f.mp }; }).filter(Boolean).sort((a, b) => (a.per ?? Infinity) - (b.per ?? Infinity));
    // ---- Unified deals ranking (mirrors the QoL mod 0.9.0): every option on one coins-per-power scale.
    // Missing accessories: best of craft as-is, craft + recomb, and the best AH option (as-is or + recomb). Owned unrecombed accessories: a "Recomb" row (recomb price / power gain).
    const dealRows = []; const ownIdsAll = uniqueAcc(s);
    for (const r of rows) {
        const opts = [];
        if (r.craft != null && r.mpPlain > 0) opts.push({ plan: 'Craft as is', src: 'Craft', tot: r.craft, mp: r.mpPlain, ok: r.craftOk });
        if (r.craft != null && r.recombPx != null && r.mpRecomb > 0) opts.push({ plan: 'Craft + recomb', src: 'Craft', tot: r.craft + r.recombPx, mp: r.mpRecomb, ok: r.craftOk });
        const ah = byAh.find((x) => x.id === r.id); if (ah) opts.push({ plan: ah.h.best.kind, src: 'AH', tot: ah.h.best.tot, mp: ah.h.best.mp, ok: true, uuid: ah.h.best.uuid });
        for (const o of opts) o.per = o.mp > 0 ? o.tot / o.mp : null;
        const best = opts.filter((o) => o.per != null).sort((a, b) => a.per - b.per || a.tot - b.tot)[0]; if (!best) continue;
        dealRows.push({ name: r.name, deal: (r.kind === 'Upgrade' ? 'Upgrade' : 'New') + (r.from ? ' (from ' + r.from + ')' : ''), best, req: r.req });
    }
    if (rcPxA != null) { const seen = {}; for (const it of [...(s.talis || []), ...(s.main || []), ...(s.ender || [])]) { const ea = it?.tag?.ExtraAttributes, id = ea?.id; if (!id || RES.items[id]?.category !== 'ACCESSORY') continue; const m = seen[id] || (seen[id] = { rc: false, n: 0 }); m.n++; if (ea.rarity_upgrades > 0) m.rc = true; }
        for (const [id, m] of Object.entries(seen)) { const t = RES.items[id]?.tier, up = ACC_UP[t]; if (m.rc || !up) continue; if ((succ[id] || []).some((n) => ownIdsAll.has(n))) continue; const gain = (ACC_MP[up] ?? 0) - (ACC_MP[t] ?? 0); if (gain <= 0) continue; dealRows.push({ name: strip(RES.items[id].name), deal: 'Recomb (you own it, not recombed)', best: { plan: 'Buy a Recombobulator 3000 and apply it', src: 'Recomb', tot: rcPxA, mp: gain, per: rcPxA / gain, ok: true }, req: '' }); } }
    dealRows.sort((a, b) => a.best.per - b.best.per || a.best.tot - b.best.tot);
    if (dealRows.length) h += '<h4 style="margin:12px 0 4px">Best deals per power, recomb-aware (' + dealRows.length + ')</h4><p class="hint">One ranking, cheapest coins per Accessory Power first. Missing accessories use their <b>better plan</b>: craft as is, craft + a Recombobulator 3000, or the cheapest auction option (an unrecombed listing, one already recombed, or one plus a bought recomb). <b>Recomb</b> rows are accessories you already own that have no recombed copy: the cost is one Recombobulator 3000 (' + coins(rcPxA) + ', lower of Bazaar and lowest BIN) for the power from the rarity step, so they show up exactly where they beat the other deals. Not listed for recomb: accessories whose family you own a higher tier of, Mythic/Special rarities, and any with no rarity in the Hypixel item table. Enrichment is not counted here. Only items found in your bag, inventory and ender chest count as owned (backpacks are not scanned). Power per rarity from the wiki table. Sources: Bazaar and lowest BIN prices, NEU-REPO recipes, SkyCofl BIN listings (' + ahDone + ' of ' + ahTags.length + ' loaded). Ported from the QoL mod 0.9.0 logic by reading the mod agent\'s description; the mod\'s code was not compared line by line.</p>' + tbl(['#', 'Accessory', 'Deal', 'Plan', 'Source', 'Total', 'Power gain', 'Coins per power', 'Link / needs'], dealRows.slice(0, 150).map((d, i) => '<tr' + (d.best.src === 'Recomb' ? ' style="background:rgba(255,170,0,.08)"' : '') + '><td>' + (i + 1) + '</td><td style="text-align:left">' + esc(d.name) + '</td><td style="text-align:left">' + esc(d.deal) + '</td><td style="text-align:left">' + esc(d.best.plan) + '</td><td style="text-align:left">' + d.best.src + '</td><td><b>' + coins(d.best.tot) + '</b>' + (d.best.ok ? '' : ' ~') + '</td><td>+' + d.best.mp + '</td><td style="color:#fa0">' + coins(d.best.per) + '</td><td style="text-align:left">' + (d.best.uuid ? '<button class="tab" data-viewauction="' + esc(d.best.uuid) + '" title="Copy the in-game command that opens this auction">Copy link</button>' : esc((d.req || '').replace(/^Requires: /, ''))) + '</td></tr>').join('')) + (dealRows.length > 150 ? '<p class="hint">Showing the best 150 of ' + dealRows.length + '.</p>' : '');
    if (lines.length) h += '<h4 style="margin:12px 0 4px">Upgrade lines: buy the top tier directly? (' + lines.length + ')</h4><p class="hint">These listed accessories are not the end of their line. Each row prices the whole recipe path to the <b>top tier</b> (every step crafted from Bazaar and lowest BIN, plus one Recombobulator 3000 at the top when possible) and compares coins per Accessory Power against just taking the next step. <b>Top tier wins</b> means the full path is cheaper per power, so skip the lower tier as a standalone buy. Craft path only (no AH listings), no enrichment, requirements not checked. Power from the wiki table, not verified in game.</p>' + tbl(['Line (next step to top)', 'Owned/new', 'Cost to top tier', 'Power gain at top', 'Coins per power (top)', 'Cost of next step only', 'Power (next step)', 'Coins per power (next step)', 'Verdict'], lines.map((l) => '<tr><td style="text-align:left">' + l.path.map((p, i) => '<span' + (i === l.path.length - 1 ? ' style="color:#5f5;font-weight:700"' : '') + '>' + esc(strip(RES.items[p]?.name || p)) + '</span>').join(' &rarr; ') + '</td><td style="text-align:left">' + l.r.kind + '</td><td><b>' + coins(l.tot) + '</b>' + (l.ok ? '' : ' ~') + '</td><td>+' + l.mp + '</td><td style="color:#fa0">' + (l.per != null ? coins(l.per) : '-') + '</td><td>' + coins(l.stepTot) + '</td><td>+' + l.stepMp + '</td><td>' + (l.stepPer != null ? coins(l.stepPer) : '-') + '</td><td style="text-align:left;color:' + (l.per != null && (l.stepPer == null || l.stepMp <= 0 || l.per < l.stepPer) ? '#5f5' : '#aaa') + '">' + (l.per == null ? '-' : l.stepPer == null || l.stepMp <= 0 ? 'Next step adds no power; only the top tier does' : (l.per < l.stepPer ? 'Top tier wins' : 'Next step is cheaper per power') + (l.mp > l.stepMp ? '; going on to the top costs ' + coins(l.tot - l.stepTot) + ' more for +' + (l.mp - l.stepMp) + ' more power (' + coins((l.tot - l.stepTot) / (l.mp - l.stepMp)) + ' per extra power)' : '')) + '</td></tr>').join(''));
    h += '<h4 style="margin:12px 0 4px">Cheapest by craft, per power (' + byCraft.length + ')</h4><p class="hint">Craft-only view of the ranking above: each accessory shows its <b>better craft plan</b> (craft as is, or craft + a Recombobulator 3000 at ' + coins(rcPxA) + ' when that improves the power), cheapest coins per Accessory Power first. Costs are the cheapest of Bazaar instant-buy, lowest BIN or crafting each ingredient (recipes: NEU-REPO); ~ marks an unpriced ingredient, which understates the cost. Power per rarity from the wiki table; power gain excludes the tier you own. Requirements are not checked.</p>' + tbl(['Accessory', 'Deal', 'Plan', 'Total', 'Power gain', 'Coins per power', 'Needs'], byCraft.map(({ r, best }) => '<tr><td style="text-align:left">' + esc(r.name) + (topOf(r.id).length > 1 ? ' <span title="This accessory upgrades further; see Upgrade lines" style="color:#5f5">&rarr; ' + esc(strip(RES.items[topOf(r.id).slice(-1)[0]]?.name || '')) + '</span>' : '') + '</td><td style="text-align:left">' + r.kind + (r.from ? ' (from ' + esc(r.from) + ')' : '') + '</td><td style="text-align:left">' + best.plan + '</td><td><b>' + coins(best.tot) + '</b>' + (r.craftOk ? '' : ' ~') + '</td><td>+' + best.mp + '</td><td style="color:#fa0">' + coins(best.per) + '</td><td style="text-align:left">' + esc((r.req || '').replace(/^Requires: /, '')) + '</td></tr>').join(''));
    // Removed at his request (Dec 9): the old per-accessory "Cheapest by craft" table with separate recomb/enrichment columns and the whole "Cheapest by auction" table. The auction data still feeds the recomb-aware ranking above (AH options and Copy link). ACC_AH_TABLE restores the old tables.
    const ACC_AH_TABLE = false;
    if (ACC_AH_TABLE) {
        const AH = ['Accessory', 'Type', 'Rarity', '@@', 'Recomb', 'Enrichment', 'Total', 'Power gain', 'Coins per power (with recomb)', 'Coins per power (no recomb)', 'Needs'];
        h += '<p class="hint">Ranked by <b>total cost per Accessory Power gained</b> (cheapest first). Total = base cost + a Recombobulator 3000 (when the accessory can still be recombobulated, which also raises its rarity by one and so its power) + the cheapest enrichment (only LEGENDARY and MYTHIC accessories can be enriched, so only counted when the final rarity is one of those). Power per rarity is from the wiki (Common 3, Uncommon 5, Rare 8, Epic 12, Legendary 16, Mythic 22, Special 3, Very Special 5). For an Upgrade, power gain is the new power minus the power of the tier you own. Recombobulator and enrichment prices are the lower of Bazaar instant-buy and lowest BIN, whichever is cheaper right now. Enrichments give a tuning point, not power, so they raise the cost without raising the power. Special and Very Special accessories are not recombobulated here. The last two columns show cost per power with and without the recombobulator, so you can see when it is worth it (the list is ranked by the with-recomb figure). Not modelled: accessories that give extra power by other rules, an owned accessory whose recomb is lost on upgrade, and AH listings that may already be recombobulated or enriched (the lowest BIN is treated as a plain one).</p>';
        h += '<h4 style="margin:12px 0 4px">Cheapest by craft, per power (old, with recomb and enrichment columns)</h4>' + tbl(AH.map((x) => x === '@@' ? 'Craft cost' : x), rows.filter((r) => r.craft != null).map((r) => ({ ...r, f: fin(r, r.craft) })).sort((a, b) => (a.f.per ?? Infinity) - (b.f.per ?? Infinity) || a.f.tot - b.f.tot).map((r) => accRow(r, 'craft', r.craftOk)).join(''));
        const ahRow = (r) => { const b = r.h.best, al = r.h.alt; return '<tr><td style="text-align:left">' + esc(r.name) + (topOf(r.id).length > 1 ? ' <span title="This accessory upgrades further; see Upgrade lines" style="color:#5f5">&rarr; ' + esc(strip(RES.items[topOf(r.id).slice(-1)[0]]?.name || '')) + '</span>' : '') + '</td><td style="text-align:left">' + r.kind + (r.from ? ' (from ' + esc(r.from) + ')' : '') + '</td><td style="text-align:left">' + rc(r) + '</td><td style="text-align:left">' + esc(b.kind) + (b.en ? ' (listing is enriched)' : '') + '</td><td>' + coins(b.px) + '</td><td>' + (b.rcx ? coins(b.rcx) : '-') + '</td><td><b>' + coins(b.tot) + '</b></td><td>' + (b.mp > 0 ? '+' + b.mp : b.mp) + '</td><td style="color:#fa0">' + coins(b.per) + '</td><td style="color:#aaa;text-align:left">' + (al ? esc(al.kind) + ': ' + coins(al.per) : '-') + '</td><td>' + (b.uuid ? '<button class="tab" data-viewauction="' + esc(b.uuid) + '" title="Copy the in-game command that opens this auction">Copy link</button>' : '-') + '</td><td style="text-align:left">' + esc((r.req || '').replace(/^Requires: /, '')) + '</td></tr>'; };
        h += '<h4 style="margin:12px 0 4px">Cheapest by auction, per power (' + byAh.length + ')</h4><p class="hint">Live BIN listings from SkyCofl (third party): ' + ahDone + ' of ' + ahTags.length + ' accessories loaded' + (ahDone < ahTags.length ? ' (loading...)' : '') + '. Each accessory compares every listed BIN, already-recombed ones at their listed price (rarity and power from the listing), and unrecombed ones as price + a Recombobulator 3000 (' + coins(rcPxA) + ', lower of Bazaar and lowest BIN). Enrichments are not added. Listings that are not BIN or already have bids are ignored. Power gain excludes the tier you own. <b>Copy link</b> copies the in-game command /viewauction plus the id of that listing; paste it in game chat to open the exact auction. Listings reload at most every 2 minutes (with the auto-refresh), so the button always points at the cheapest listing found on the last refresh.</p>' + tbl(['Accessory', 'Type', 'Rarity', 'Best option', 'Listing price', 'Recomb', 'Total', 'Power gain', 'Coins per power', 'Next best option', 'Link', 'Needs'], byAh.map(ahRow).join(''));
    }
    h += '<p class="hint">' + noRecipe.length + ' listed accessories have no recipe (drops, shops, events); they only appear in the ranking when a BIN exists.</p></section>';
    return h;
}
// ---- Market tab: SkyCofl-style auction search + Bazaar. Data: SkyCofl public API (sky.coflnet.com/api, third party, CORS open, no key).
// Endpoints used (checked live): /filter/options?itemTag= (filter list), /auctions/active/filter (search, paged, filters as query params),
// /auction/{uuid} (full auction), /auctions/tag/{tag}/recent/overview (recent sales, filters honoured, max 12), /item/price/{tag}/bin (lowest BIN, filters honoured),
// /item/price/{tag}/history/{day|week|month|year} (AH price history, filters honoured), /item/search/{q}, /items/bazaar/tags, /bazaar/{tag}/snapshot, /bazaar/{tag}/history[/day|/week].
// Not available: filtered sale history older than the 12 most recent (/auctions/tag/{tag}/sold ignores filters; /archive needs SkyCofl premium plus), per-trade Bazaar sale history.
const MK = { mode: 'ah', q: '', tag: '', name: '', opts: null, optsFor: null, f: {}, order: 'LOWEST_PRICE', page: 0, res: null, sold: null, binp: null, hist: null, range: 'week', det: {}, sug: [], bq: '', bTag: '', bSnap: null, bHist: null, bRange: 'week', bTags: null, err: '' };
const MK_PER = 20;
const mkQs = (o) => Object.entries(o).filter(([, v]) => v !== '' && v != null).map(([k, v]) => encodeURIComponent(k) + '=' + encodeURIComponent(v)).join('&');
async function mkGet(p) { const r = await fetch(COFL + p); if (!r.ok) throw new Error('SkyCofl ' + r.status + ' on ' + p.split('?')[0]); return r.json(); }
const mkP = (n) => n == null ? '-' : n >= 1e6 ? coins(n) : n.toLocaleString(undefined, { maximumFractionDigits: 1 });
const mkT = (t) => Date.parse(/Z$|[+-]\d\d:\d\d$/.test(t) ? t : t + 'Z');
const mkRel = (t) => { const d = mkT(t) - Date.now(), a = Math.abs(d); const s = a < 36e5 ? Math.round(a / 6e4) + 'm' : a < 864e5 ? Math.floor(a / 36e5) + 'h ' + Math.round((a % 36e5) / 6e4) + 'm' : Math.floor(a / 864e5) + 'd ' + Math.round((a % 864e5) / 36e5) + 'h'; return d < 0 ? s + ' ago' : 'in ' + s; };
const MK_ATTR = new Set(['breeze', 'mana_steal', 'blazing_fortune', 'ignition', 'lifeline', 'double_hook', 'ender', 'arachno', 'experience', 'combo', 'attack_speed', 'warrior', 'magic_find', 'fishing_speed', 'midas_touch', 'undead', 'hunter', 'speed', 'blazing', 'life_recovery', 'infection', 'mending', 'elite', 'ender_resistance', 'trophy_hunter', 'deadeye', 'dominance', 'mana_regeneration', 'arachno_resistance', 'life_regeneration', 'fishing_experience', 'undead_resistance', 'fortitude', 'blazing_resistance', 'fisherman', 'veteran', 'mana_pool', 'vitality']);
const MK_SKIP = new Set(['Everything', 'UId', 'HasCreationTime', 'unknown', 'drainRenamed']);
function mkGroup(n) {
    if (/Gem(Type)?$/.test(n) || /^(Perfect|Flawless)GemsCount$/.test(n)) return 'Gemstones';
    if (/^Pet|^Candy$|^CostPerExpPlusBase$/.test(n)) return 'Pets';
    if (/Skin$|Color$|Rune$|^Dye|^Model$|^Edition$|PartyHat|CrabHat|^IsShiny$|^Cake|^Raffle/.test(n)) return 'Cosmetics, skins and runes';
    if (MK_ATTR.has(n)) return 'Attributes (Kuudra gear)';
    if (/^[a-z][a-z_]*$/.test(n) || /Enchant$/.test(n)) return 'Enchantments';
    if (/^(Bin|Sold|StartingBid|HighestBid|PricePerUnit|PricePerLevel|WinningBid|Count|Seller|EndBefore|EndAfter|ItemNameContains|ItemCreated|ItemId|NoOtherValuableEnchants)/.test(n)) return 'Auction';
    if (/^(Stars|Reforge|Rarity|Recombobulated|HotPotatoCount|UnlockedSlots|Ethermerge|TunedTransmission|BaseStatBoost|ArtOf|AbilityScroll|PowerAbilityScroll|JalapenoBook|FarmingForDummies|WoodSingularity|ManaDisintegrator|TalismanEnrichment|DrillPart|Rod|AxeBoosters|PlarvoidBook|ItemTier|PowderCoating|ThunderCharge|Potion|StatsBook|DungeonSkillReq|Clean)/.test(n)) return 'Upgrades and reforge';
    return 'Other stats';
}
const MK_ORDER = ['Upgrades and reforge', 'Enchantments', 'Gemstones', 'Cosmetics, skins and runes', 'Pets', 'Attributes (Kuudra gear)', 'Auction', 'Other stats'];
const mkLabel = (n) => n.replace(/_/g, ' ').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/\b[a-z]/g, (c) => c.toUpperCase()).replace(/^Ultimate /, 'Ultimate: ');
function mkCtl(o) {
    const n = o.name, v = MK.f[n] ?? '', opts = (o.options || []).filter((x) => x !== 'Any' && x !== 'None' || x === 'None'), t = o.type;
    const attr = 'data-mkf="' + esc(n) + '" id="mkf-' + esc(n) + '"';
    let ctl;
    if (opts.length === 1 && opts[0] === '') ctl = '<input ' + attr + ' type="text" value="' + esc(v) + '" placeholder="text">';
    else if ((t & 256) || (opts.length && opts.every((x) => ['true', 'false', 'yes', 'no'].includes(x)))) ctl = '<select ' + attr + '><option value="">Any</option>' + opts.map((x) => '<option' + (v === x ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select>';
    else if ((t & 32) || (t & 16)) ctl = '<input ' + attr + ' type="text" value="' + esc(v) + '" placeholder="' + (opts.length >= 2 ? esc(opts[0] + ' to ' + opts[opts.length - 1]) : 'number or min-max') + '" title="number, or a range like 3-5">';
    else if (t & 8 || /Before$|After$/.test(n)) ctl = '<input ' + attr + ' type="text" value="' + esc(v) + '" placeholder="' + esc(opts[0] || 'MM/DD/YYYY') + '">';
    else ctl = '<select ' + attr + '><option value="">Any</option>' + opts.map((x) => '<option' + (v === x ? ' selected' : '') + '>' + esc(x) + '</option>').join('') + '</select>';
    return '<label class="mkf" title="' + esc(o.description || n) + '"><span>' + esc(mkLabel(n)) + '</span>' + ctl + '</label>';
}
async function mkLoadOpts() {
    const key = MK.tag || '*'; if (MK.optsFor === key) return;
    try { MK.opts = await mkGet('/filter/options' + (MK.tag ? '?itemTag=' + encodeURIComponent(MK.tag) : '')); MK.optsFor = key; } catch (e) { MK.err = String(e.message || e); MK.opts = []; MK.optsFor = key; }
}
const mkFilters = () => { const o = {}; for (const [k, v] of Object.entries(MK.f)) if (v !== '' && v != null) o[k] = v; return o; };
async function mkSearch(keepPage) {
    if (!keepPage) MK.page = 0; MK.err = ''; MK.res = 'loading'; mkPaint(); const seq = MK.seq = (MK.seq || 0) + 1;
    const F = mkFilters();
    try {
        const q = { pageSize: MK_PER, page: MK.page, orderBy: MK.order, ...F }; if (MK.tag) q.tags = MK.tag; else if (MK.q) q.q = MK.q;
        const r = await mkGet('/auctions/active/filter?' + mkQs(q)); if (seq !== MK.seq) return; MK.res = r;
        if (MK.tag) await neuModels([[{ tag: { ExtraAttributes: { id: MK.tag } } }]]);
    } catch (e) { if (seq !== MK.seq) return; MK.res = null; MK.err = String(e.message || e); }
    mkPaint();
    if (!MK.tag || keepPage) return;
    const fq = mkQs(F); const enc = encodeURIComponent(MK.tag);
    MK.sold = 'loading'; MK.binp = 'loading';
    mkGet('/auctions/tag/' + enc + '/recent/overview' + (fq ? '?' + fq : '')).then((d) => { if (seq === MK.seq) MK.sold = d; }).catch(() => { MK.sold = null; }).then(mkPaint);
    mkGet('/item/price/' + enc + '/bin' + (fq ? '?' + fq : '')).then((d) => { if (seq === MK.seq) MK.binp = d; }).catch(() => { MK.binp = null; }).then(mkPaint);
    mkHist();
}
function mkHist() {
    if (!MK.tag) return; const fq = mkQs(mkFilters()); MK.hist = 'loading'; mkPaint(); const hs = MK.hseq = (MK.hseq || 0) + 1;
    mkGet('/item/price/' + encodeURIComponent(MK.tag) + '/history/' + MK.range + (fq ? '?' + fq : '')).then((d) => { if (hs === MK.hseq) MK.hist = d; }).catch(() => { if (hs === MK.hseq) MK.hist = null; }).then(mkPaint);
}
async function mkPick(tag, name) {
    MK.tag = tag; MK.name = name; MK.q = ''; MK.f = {}; MK.sug = []; MK.res = null; MK.sold = null; MK.binp = null; MK.hist = null; MK.optsFor = null; mkPaint();
    await mkLoadOpts(); mkPaint(); mkSearch();
}
function mkIcon(tag) { const it = { tag: { ExtraAttributes: { id: tag } } }; return '<span class="slot" style="display:inline-block;width:36px;height:36px;vertical-align:middle">' + visual0(it) + '</span>'; }
const mkTier = (t) => ({ COMMON: '#fff', UNCOMMON: '#5f5', RARE: '#55f', EPIC: '#a0a', LEGENDARY: '#fa0', MYTHIC: '#f5f', DIVINE: '#5ff', SPECIAL: '#f55', VERY_SPECIAL: '#f55', ULTIMATE: '#a00' }[t] || '#ccc');
function mkAhHtml() {
    let h = '<div class="mkbar"><div style="position:relative;flex:1;min-width:240px"><input id="mkq" type="text" autocomplete="off" placeholder="Search an item (e.g. Hyperion, Terminator, Divan\'s Drill)" value="' + esc(MK.tag ? MK.name || MK.tag : MK.q) + '" style="width:100%">' + (MK.sug.length ? '<div class="mksug">' + MK.sug.map((s) => '<a data-mkpick="' + esc(s.id) + '~' + esc(s.name) + '">' + esc(s.name) + ' <span class="hint">' + esc(s.id) + (s.tier ? ' ' + esc(s.tier) : '') + '</span></a>').join('') + '</div>' : '') + '</div>';
    h += '<select id="mkorder">' + [['LOWEST_PRICE', 'Lowest price'], ['HIGHEST_PRICE', 'Highest price'], ['ENDING_SOON', 'Ending soon'], ['NEWEST', 'Newest']].map(([k, n]) => '<option value="' + k + '"' + (MK.order === k ? ' selected' : '') + '>' + n + '</option>').join('') + '</select>';
    h += '<button class="tab on" data-mkgo="1">Search</button><button class="tab" data-mkclear="1">Clear filters</button></div>';
    if (MK.tag) h += '<p class="hint" style="margin:4px 0">Item: <b>' + esc(MK.name || MK.tag) + '</b> (' + esc(MK.tag) + '). Filters below are the ones SkyCofl offers for this item.</p>';
    else h += '<p class="hint" style="margin:4px 0">Pick an item from the dropdown to get its filters, sold history, lowest BIN and price graph. Without a pick, the text is searched as an item name across all active auctions (generic filters only).</p>';
    if (MK.opts === null) h += '<p class="hint">Loading filters...</p>';
    else {
        const groups = {}; for (const o of MK.opts) { if (MK_SKIP.has(o.name) || !o.name) continue; (groups[mkGroup(o.name)] ||= []).push(o); }
        const n = Object.keys(mkFilters()).length;
        h += '<div class="mkfilters">';
        for (const g of MK_ORDER) { const L = groups[g]; if (!L) continue; const act = L.filter((o) => MK.f[o.name]).length; h += '<details' + (act || g === 'Upgrades and reforge' ? ' open' : '') + '><summary>' + esc(g) + ' <span class="hint">(' + L.length + (act ? ', ' + act + ' set' : '') + ')</span></summary><div class="mkgrid">' + (g === 'Enchantments' ? '<input class="mkenchq" type="text" placeholder="filter enchant names...">' : '') + L.map(mkCtl).join('') + '</div></details>'; }
        h += '</div><p class="hint">' + n + ' filter' + (n === 1 ? '' : 's') + ' set. Numbers accept a single value or a range like 3-5. Level 0 means not present.</p>';
    }
    if (MK.err) h += '<p class="empty" style="color:#f77">' + esc(MK.err) + '</p>';
    return h;
}
function mkResHtml() {
    const r = MK.res; if (!r) return ''; if (r === 'loading') return '<p class="hint">Searching SkyCofl...</p>';
    let h = '<h4 style="margin:14px 0 4px">Active auctions: ' + (r.totalCount ?? r.items.length).toLocaleString() + ' match' + (r.fromStore === false ? '' : '') + '</h4>';
    if (MK.tag && MK.binp && MK.binp !== 'loading' && MK.binp.lowest) h += '<p class="hint" style="margin:2px 0">Lowest BIN for these filters: <b style="color:#fa0">' + coins(MK.binp.lowest) + '</b> (' + MK.binp.lowest.toLocaleString() + ')' + (MK.binp.secondLowest ? ', second lowest ' + coins(MK.binp.secondLowest) : '') + '</p>';
    if (!r.items.length) return h + '<p class="empty">No active auctions match. Loosen a filter.</p>' + mkSoldHtml();
    const rows = r.items.map((x) => { const bin = x.bin, price = bin ? x.startingBid : Math.max(x.highestBidAmount || 0, x.startingBid); const d = MK.det[x.uuid];
        let row = '<tr><td style="text-align:left">' + mkIcon(x.tag) + '</td><td style="text-align:left;color:' + mkTier(x.tier) + '">' + esc(x.itemName) + (x.count > 1 ? ' x' + x.count : '') + '</td><td><b title="' + price.toLocaleString() + '">' + coins(price) + '</b></td><td>' + (bin ? 'BIN' : 'Bid') + '</td><td>' + esc(mkRel(x.end)) + '</td><td style="text-align:left">' + esc(x.playerName || (x.auctioneerId || '').slice(0, 8)) + '</td><td><a data-mkdet="' + esc(x.uuid) + '" class="mkbtn">Details</a> <a data-mkcopy="' + esc(x.uuid) + '" class="mkbtn" title="copy /viewauction command">/viewauction</a></td></tr>';
        if (d) row += '<tr><td colspan="7" style="text-align:left;background:#15171c">' + mkDetHtml(d) + '</td></tr>';
        return row; }).join('');
    h += tbl(['', 'Item', 'Price', 'Type', 'Ends', 'Seller', ''], rows);
    const pages = Math.ceil((r.totalCount || 0) / MK_PER); h += '<div style="display:flex;gap:6px;align-items:center;margin:6px 0"><button class="tab" data-mkpage="-1"' + (MK.page <= 0 ? ' disabled' : '') + '>Prev</button><span class="hint">Page ' + (MK.page + 1) + ' of ' + Math.max(pages, 1) + '</span><button class="tab" data-mkpage="1"' + (MK.page + 1 >= pages ? ' disabled' : '') + '>Next</button></div>';
    return h + mkSoldHtml();
}
function mkDetHtml(d) {
    if (d === 'loading') return '<span class="hint">Loading auction...</span>'; if (d === 'err') return '<span class="empty">Could not load this auction.</span>';
    let h = '<div style="display:flex;flex-wrap:wrap;gap:18px"><div><b>Item</b><br>Tier ' + esc(d.tier || '?') + '<br>Reforge ' + esc(d.reforge || 'None') + (d.anvilUses ? '<br>Anvil uses ' + d.anvilUses : '') + (d.itemCreatedAt ? '<br>Created ' + esc(new Date(mkT(d.itemCreatedAt)).toLocaleDateString()) : '') + '<br>Starting bid ' + (d.startingBid || 0).toLocaleString() + (d.bids && d.bids.length ? '<br>Bids ' + d.bids.length + ', highest ' + (d.highestBidAmount || 0).toLocaleString() : '') + '</div>';
    if (d.enchantments?.length) h += '<div><b>Enchantments</b><br>' + d.enchantments.map((e) => '<span style="color:' + (COLORS[(e.color || '\u00a79').slice(1)] || '#aaf') + '">' + esc(mkLabel(e.type)) + ' ' + e.level + '</span>').join('<br>') + '</div>';
    const nb = Object.entries(d.flatNbt || {}).filter(([k]) => !['uid', 'uuid'].includes(k)); if (nb.length) h += '<div><b>Other data</b><br>' + nb.map(([k, v]) => '<span class="hint">' + esc(k) + '</span> ' + esc(String(v).length > 60 ? String(v).slice(0, 60) + '...' : v)).join('<br>') + '</div>';
    return h + '</div>';
}
function mkSoldHtml() {
    if (!MK.tag) return ''; let h = '<h4 style="margin:16px 0 4px">Recently sold with these filters</h4>'; const s = MK.sold;
    if (s === 'loading' || s === undefined || s === null && false) return h + '<p class="hint">Loading...</p>'; if (s === null) return h + '<p class="empty">Could not load sold data.</p>';
    if (!s.length) return h + '<p class="empty">No recent sales match these filters.</p>';
    h += tbl(['Price', 'Sold', 'Seller', ''], s.map((x) => '<tr><td><b title="' + x.price.toLocaleString() + '">' + coins(x.price) + '</b></td><td>' + esc(mkRel(x.end)) + '</td><td style="text-align:left">' + esc(x.playerName || (x.seller || '').slice(0, 8)) + '</td><td><a data-mkdet="' + esc(x.uuid) + '" class="mkbtn">Details</a></td></tr>' + (MK.det[x.uuid] ? '<tr><td colspan="4" style="text-align:left;background:#15171c">' + mkDetHtml(MK.det[x.uuid]) + '</td></tr>' : '')).join(''));
    return h + '<p class="hint">SkyCofl returns at most the 12 most recent sales per query. Older filtered history is not offered (their archive endpoint needs a SkyCofl premium plus account; the plain sold list ignores filters).</p>';
}
function mkChartAh() {
    if (!MK.tag) return ''; const h = MK.hist; let body;
    if (h === 'loading' || h == null && MK.hist === undefined) body = '<p class="hint">Loading price history...</p>'; else if (h === null) body = '<p class="empty">No price history.</p>'; else if (!h.length) body = '<p class="empty">No sales in this range for these filters.</p>';
    else { const T = (p) => Date.parse(p.time + 'Z'); body = chartSvg([{ label: 'Max', color: '#f55', pts: h.map((p) => [T(p), p.max]) }, { label: 'Avg', color: '#fa0', pts: h.map((p) => [T(p), p.avg]) }, { label: 'Min', color: '#5f5', pts: h.map((p) => [T(p), p.min]) }], 720, 300); const vol = h.reduce((a, p) => a + (p.volume || 0), 0); if (vol) body += '<div class="hint">' + vol.toLocaleString() + ' sales in range (SkyCofl volume).</div>'; }
    return '<h4 style="margin:16px 0 4px">Sale price history (filters applied)</h4><div style="display:flex;gap:6px;margin-bottom:6px">' + [['day', '24h'], ['week', '7d'], ['month', '30d'], ['year', '1y']].map(([k, n]) => '<button class="tab' + (MK.range === k ? ' on' : '') + '" data-mkrange="' + k + '">' + n + '</button>').join('') + '</div>' + body;
}
// ---- Bazaar mode
const mkBzName = (t) => RES?.items?.[t]?.name ? strip(RES.items[t].name) : prettyName(t);
async function mkBzTags() { if (MK.bTags) return; try { MK.bTags = await mkGet('/items/bazaar/tags'); } catch { MK.bTags = []; } mkPaint(); }
async function mkBzPick(tag) {
    MK.bTag = tag; MK.bSnap = 'loading'; MK.bHist = 'loading'; mkPaint();
    mkGet('/bazaar/' + encodeURIComponent(tag) + '/snapshot').then((d) => { MK.bSnap = d; }).catch(() => { MK.bSnap = null; }).then(mkPaint); mkBzHist();
}
function mkBzHist() {
    const t = encodeURIComponent(MK.bTag), r = MK.bRange; MK.bHist = 'loading'; mkPaint();
    const iso = (ms) => new Date(ms).toISOString().slice(0, 19);
    const p = r === 'day' ? '/bazaar/' + t + '/history/day' : r === 'week' ? '/bazaar/' + t + '/history/week' : '/bazaar/' + t + '/history?' + mkQs({ start: iso(Date.now() - (r === 'month' ? 30 : 90) * 864e5), end: iso(Date.now()) });
    mkGet(p).then((d) => { MK.bHist = d.slice().sort((a, b) => mkT(a.timestamp) - mkT(b.timestamp)); }).catch(() => { MK.bHist = null; }).then(mkPaint);
}
function mkBzHtml() {
    let h = '<div class="mkbar"><div style="position:relative;flex:1;min-width:240px"><input id="mkbq" type="text" autocomplete="off" placeholder="Search a Bazaar item (e.g. Enchanted Diamond, Booster Cookie)" value="' + esc(MK.bq) + '" style="width:100%">';
    const q = MK.bq.trim().toLowerCase(); const hits = q && MK.bTags && !(MK.bTag && mkBzName(MK.bTag).toLowerCase() === q) ? MK.bTags.filter((t) => t.toLowerCase().includes(q.replace(/ /g, '_')) || mkBzName(t).toLowerCase().includes(q)).slice(0, 10) : [];
    if (hits.length) h += '<div class="mksug">' + hits.map((t) => '<a data-mkbz="' + esc(t) + '">' + esc(mkBzName(t)) + ' <span class="hint">' + esc(t) + '</span></a>').join('') + '</div>';
    h += '</div></div>';
    if (!MK.bTags) return h + '<p class="hint">Loading Bazaar item list...</p>';
    if (!MK.bTag) return h + '<p class="hint">' + MK.bTags.length + ' Bazaar items. Type a name and pick one.</p>';
    const s = MK.bSnap; h += '<h3 style="margin:12px 0 4px">' + mkIcon(MK.bTag) + ' ' + esc(mkBzName(MK.bTag)) + ' <span class="hint">' + esc(MK.bTag) + '</span></h3>';
    if (s === 'loading') h += '<p class="hint">Loading...</p>'; else if (!s) h += '<p class="empty">No Bazaar data for this item.</p>';
    else {
        const spread = s.buyPrice - s.sellPrice; h += '<div class="mkstats">' + [['Instant buy price', mkP(s.buyPrice), '#fa0'], ['Instant sell price', mkP(s.sellPrice), '#5cf'], ['Spread', mkP(spread) + ' (' + (s.sellPrice ? (spread / s.sellPrice * 100).toFixed(1) : '-') + '%)'], ['Buy orders', (s.buyOrdersCount ?? 0).toLocaleString() + ' (' + (s.buyVolume ?? 0).toLocaleString() + ' items)'], ['Sell orders', (s.sellOrdersCount ?? 0).toLocaleString() + ' (' + (s.sellVolume ?? 0).toLocaleString() + ' items)'], ['Insta-bought, last 7 days', (s.buyMovingWeek ?? 0).toLocaleString()], ['Insta-sold, last 7 days', (s.sellMovingWeek ?? 0).toLocaleString()]].map(([k, v, c]) => '<div><span class="hint">' + k + '</span><br><b' + (c ? ' style="color:' + c + '"' : '') + '>' + v + '</b></div>').join('') + '</div>';
        const ord = (L, t) => '<div><b>' + t + '</b><table class="floors lt"><thead><tr><th>Price</th><th>Amount</th><th>Orders</th></tr></thead><tbody>' + (L || []).slice(0, 8).map((o) => '<tr><td>' + o.pricePerUnit.toLocaleString() + '</td><td>' + o.amount.toLocaleString() + '</td><td>' + o.orders + '</td></tr>').join('') + '</tbody></table></div>';
        h += '<div style="display:flex;gap:16px;flex-wrap:wrap;margin-top:8px">' + ord(s.buyOrders, 'Cheapest sell offers (what instant buy pays)') + ord(s.sellOrders, 'Highest buy orders (what instant sell gets)') + '</div>';
        h += '<p class="hint">Order book from SkyCofl snapshot, ' + esc(mkRel(s.timeStamp)) + '. Field mapping is SkyCofl\'s (buyPrice = instant buy). Which side holds which list was not independently verified.</p>';
    }
    const H = MK.bHist; h += '<h4 style="margin:16px 0 4px">Price history</h4><div style="display:flex;gap:6px;margin-bottom:6px">' + [['day', '24h'], ['week', '7d'], ['month', '30d'], ['quarter', '90d']].map(([k, n]) => '<button class="tab' + (MK.bRange === k ? ' on' : '') + '" data-mkbrange="' + k + '">' + n + '</button>').join('') + '</div>';
    if (H === 'loading') h += '<p class="hint">Loading history...</p>'; else if (!H || !H.length) h += '<p class="empty">No history.</p>';
    else {
        const T = (p) => mkT(p.timestamp); h += chartSvg([{ label: 'Instant buy', color: '#fa0', pts: H.map((p) => [T(p), p.buy]) }, { label: 'Instant sell', color: '#5cf', pts: H.map((p) => [T(p), p.sell]) }], 720, 300, mkP);
        h += chartSvg([{ label: 'Insta-bought, moving week', color: '#5f5', pts: H.map((p) => [T(p), p.buyMovingWeek]) }, { label: 'Insta-sold, moving week', color: '#f77', pts: H.map((p) => [T(p), p.sellMovingWeek]) }], 720, 220);
        const lo = (k) => Math.min(...H.map((p) => p[k])), hi = (k) => Math.max(...H.map((p) => p[k])); h += '<p class="hint">Range: buy ' + mkP(lo('buy')) + ' to ' + mkP(hi('buy')) + ', sell ' + mkP(lo('sell')) + ' to ' + mkP(hi('sell')) + '.</p>';
        const day = {}; for (const p of H) { const k = new Date(T(p)).toISOString().slice(0, 10); (day[k] ||= []).push(p); }
        const rows = Object.entries(day).slice(-14).reverse().map(([k, a]) => { const l = a[a.length - 1]; return '<tr><td>' + k + '</td><td>' + coins(Math.min(...a.map((p) => p.sell))) + '</td><td>' + coins(Math.max(...a.map((p) => p.buy))) + '</td><td>' + coins(l.buy) + '</td><td>' + coins(l.sell) + '</td><td>' + Math.round(l.buyMovingWeek).toLocaleString() + '</td><td>' + Math.round(l.sellMovingWeek).toLocaleString() + '</td></tr>'; }).join('');
        h += '<h4 style="margin:12px 0 4px">By day (last 14 in range)</h4>' + tbl(['Day (UTC)', 'Low sell', 'High buy', 'Close buy', 'Close sell', 'Insta-bought 7d', 'Insta-sold 7d'], rows) + '<p class="hint">The Bazaar has no per-trade sold history anywhere (not in Hypixel\'s API, not in SkyCofl\'s). The closest available data is the price history plus the 7-day insta-buy and insta-sell volumes above.</p>';
    }
    return h;
}
function mkPaint() {
    const el = document.getElementById('mk'); if (!el) return;
    const keep = document.activeElement; const fid = keep && el.contains(keep) ? { id: keep.id, a: keep.selectionStart, b: keep.selectionEnd } : null; const sy = window.scrollY;
    el.innerHTML = '<div class="mkmode"><button class="tab' + (MK.mode === 'ah' ? ' on' : '') + '" data-mkmode="ah">' + icon('Auction House') + 'Auctions</button><button class="tab' + (MK.mode === 'bz' ? ' on' : '') + '" data-mkmode="bz">' + icon('Bazaar') + 'Bazaar</button></div>' + (MK.mode === 'ah' ? mkAhHtml() + mkResHtml() + (MK.res && MK.res !== 'loading' ? mkChartAh() : '') : mkBzHtml()) + '<p class="hint" style="color:#9aa0aa;margin-top:14px">Source: SkyCofl public API (sky.coflnet.com), third party. Auction data is their live tracking, not read from Hypixel by this site.</p>';
    if (fid && fid.id) { const n = document.getElementById(fid.id); if (n) { n.focus(); try { n.setSelectionRange(fid.a, fid.b); } catch {} } }
    window.scrollTo(0, sy);
}
function tabMk(s) { if (MK.mode === 'ah' && MK.opts === null) mkLoadOpts().then(mkPaint); if (MK.mode === 'bz') mkBzTags(); setTimeout(mkPaint, 0); return '<section><h3>' + icon('Auction House') + 'Market (SkyCofl)</h3><div id="mk"><p class="hint">Loading...</p></div></section>'; }
let mkSugT = 0;
document.addEventListener('input', (e) => {
    const t = e.target; if (t.dataset?.mkf) { MK.f[t.dataset.mkf] = t.value.trim(); return; }
    if (t.id === 'mkq') { MK.q = t.value; if (MK.tag) { MK.tag = ''; MK.name = ''; MK.optsFor = null; MK.f = {}; MK.opts = null; mkLoadOpts().then(mkPaint); } clearTimeout(mkSugT); const v = t.value.trim(); mkSugT = setTimeout(async () => { if (v.length < 2) { MK.sug = []; mkPaint(); return; } try { MK.sug = (await mkGet('/item/search/' + encodeURIComponent(v) + '?expectedResults=8')).filter((x) => x.type === 'item'); } catch { MK.sug = []; } mkPaint(); }, 250); }
    if (t.id === 'mkbq') { MK.bq = t.value; mkPaint(); }
    if (t.classList?.contains('mkenchq')) { const q = t.value.toLowerCase(); t.parentElement.querySelectorAll('.mkf').forEach((l) => { l.style.display = l.textContent.toLowerCase().includes(q) ? '' : 'none'; }); }
});
document.addEventListener('change', (e) => { const t = e.target; if (t.dataset?.mkf) MK.f[t.dataset.mkf] = t.value; if (t.id === 'mkorder') { MK.order = t.value; mkSearch(); } });
document.addEventListener('keydown', (e) => { if (e.key !== 'Enter') return; const t = e.target; if (t.id === 'mkq') { if (!MK.tag && MK.sug[0]) mkPick(MK.sug[0].id, MK.sug[0].name); else mkSearch(); } else if (t.dataset?.mkf) { MK.f[t.dataset.mkf] = t.value.trim(); mkSearch(); } else if (t.id === 'mkbq') { const q = MK.bq.trim().toLowerCase().replace(/ /g, '_'); const m = MK.bTags?.find((x) => x.toLowerCase() === q) || MK.bTags?.find((x) => x.toLowerCase().includes(q)); if (m) mkBzPick(m); } });
document.addEventListener('click', (e) => {
    const z = e.target.closest?.('[data-mkmode],[data-mkpick],[data-mkgo],[data-mkclear],[data-mkdet],[data-mkcopy],[data-mkpage],[data-mkrange],[data-mkbz],[data-mkbrange]'); if (!z) return; const d = z.dataset;
    if (d.mkmode) { MK.mode = d.mkmode; if (MK.mode === 'bz') mkBzTags(); else if (MK.opts === null) mkLoadOpts().then(mkPaint); mkPaint(); }
    else if (d.mkpick) { const [id, ...n] = d.mkpick.split('~'); mkPick(id, n.join('~')); }
    else if (d.mkgo) mkSearch();
    else if (d.mkclear) { MK.f = {}; mkPaint(); mkSearch(); }
    else if (d.mkdet) { const u = d.mkdet; if (MK.det[u]) { delete MK.det[u]; mkPaint(); } else { MK.det[u] = 'loading'; mkPaint(); mkGet('/auction/' + u).then((a) => { MK.det[u] = a; }).catch(() => { MK.det[u] = 'err'; }).then(mkPaint); } }
    else if (d.mkcopy) { copyText('/viewauction ' + d.mkcopy).then((ok) => toast(ok ? 'Copied /viewauction command' : 'Copy failed')); }
    else if (d.mkpage) { MK.page = Math.max(0, MK.page + Number(d.mkpage)); mkSearch(true); }
    else if (d.mkrange) { MK.range = d.mkrange; mkHist(); }
    else if (d.mkbz) { MK.bq = mkBzName(d.mkbz); mkBzPick(d.mkbz); }
    else if (d.mkbrange) { MK.bRange = d.mkbrange; mkBzHist(); }
});


// ---- Pets tab. Pet heads: NEU-REPO item "TYPE;tier" skull texture (third party repo). Level/price: same nwPet used by the Networth tab (SkyHelper price list).
const PET_SQ = new Set(); let petST = 0;
function petSkinQ(k) { if (k in NEU_SKIN || PET_SQ.has(k)) return; PET_SQ.add(k); clearTimeout(petST); petST = setTimeout(async () => { const ks = [...PET_SQ]; await Promise.all(ks.map(async (kk) => { NEU_SKIN[kk] = ''; try { const r = await fetch(NEU + encodeURIComponent(kk) + '.json'); if (!r.ok) return; const nj = await r.json(); if (nj.displayname) NEU_SKINNAME[kk] = nj.displayname; const m = nj.nbttag?.match(/textures:\[0:\{[^}]*?Value:"([^"]+)"/); if (m) NEU_SKIN[kk] = m[1]; } catch {} })); for (const kk of ks) PET_SQ.delete(kk); render(); }, 120); }
const PET_SORTS = [['rarity', 'Rarity'], ['price', 'Price'], ['level', 'Level'], ['name', 'Name'], ['xp', 'Pet XP'], ['held', 'Held item']];
function petRows(s) {
    nwLoad(); if (!NWP) return null;
    return (s.me.pets_data?.pets || []).map((pd) => { const r = nwPet(pd, NWP); if (!r) return null; const t0 = NW_TIERS.indexOf(pd.tier), boosted = pd.heldItem === 'PET_ITEM_TIER_BOOST' && pd.type !== 'PHOENIX'; const eff = boosted ? t0 + 1 : t0; const lvl = +/\[Lvl (\d+)\]/.exec(r.name)[1]; const base = pd.tier + '_' + pd.type; const nm = r.name.replace(/^\[Lvl \d+\] /, '').replace(/ \u2726$/, ''); return { pd, r, eff, lvl, nm, price: r.price, held: pd.heldItem ? prettyKey(pd.heldItem.replace(/^PET_ITEM_/, '').toLowerCase()) : '', l1: NWP['LVL_1_' + base] ?? null, l100: NWP['LVL_100_' + base] ?? null, l200: NWP['LVL_200_' + base] ?? null }; }).filter(Boolean);
}
function tabPets(s) {
    const ST = s.petSort = s.petSort || { k: 'rarity', d: -1 };
    let h = '<section><h3>' + icon('Pets') + 'Pets</h3>';
    if (NWP_ERR) return h + '<p class="empty">Could not load the price list: ' + esc(NWP_ERR) + '</p></section>';
    const L = petRows(s); if (!L) return h + '<p class="hint">Loading the price list...</p></section>';
    if (!L.length) return h + '<p class="empty">No pets found (Pets API may be disabled).</p></section>';
    const cmp = { rarity: (a, b) => a.eff - b.eff || a.lvl - b.lvl, price: (a, b) => a.price - b.price, level: (a, b) => a.lvl - b.lvl, name: (a, b) => a.nm.localeCompare(b.nm), xp: (a, b) => a.pd.exp - b.pd.exp, held: (a, b) => (a.held || '~').localeCompare(b.held || '~') }[ST.k];
    L.sort((a, b) => (cmp(a, b) || a.nm.localeCompare(b.nm)) * ST.d);
    const total = L.reduce((t, x) => t + x.price, 0);
    h += '<p class="hint">' + L.length + ' pets, estimated value ' + coins(total) + ' (same method as the Networth tab). <b>Price</b> = the SkyHelper price list (derived from lowest BINs, third party, loaded ' + esc(NWP_AT.toLocaleTimeString()) + '): the base pet price at this level (interpolated between the level 1 and level 100 listing by XP) plus held item and soulbound skin value, minus pet candy. It is an estimate, not a listing for your exact pet; for real listings use the Market tab (pick the PET item and filter by level, held item and skin). Rarity shown includes a Tier Boost held item. Pet heads come from the NEU repo; skinned pets show the default head.</p>';
    h += '<div class="bzbar" style="margin:4px 0">' + PET_SORTS.map(([k, n]) => '<button class="tab' + (ST.k === k ? ' on' : '') + '" data-petsort="' + k + '">' + n + (ST.k === k ? (ST.d > 0 ? ' \u25b2' : ' \u25bc') : '') + '</button>').join('') + '</div>';
    h += '<div class="grid wide">' + L.map((x) => { const pd = x.pd, it = JSON.parse(JSON.stringify(x.r.it)); const col = ['7', 'a', '9', '5', '6', 'd', 'b'][x.eff] || 'f'; it.tag.display.Name = '\u00a7' + col + '[Lvl ' + x.lvl + '] ' + x.nm; it.tag.display.Lore = ['\u00a77Rarity: \u00a7' + col + NW_TIERS[x.eff].replace('_', ' '), '\u00a77Level: \u00a7f' + x.lvl, '\u00a77Pet XP: \u00a7f' + num(pd.exp), pd.heldItem ? '\u00a77Held item: \u00a7f' + prettyKey(pd.heldItem.replace(/^PET_ITEM_/, '').toLowerCase()) : '\u00a78No held item', pd.skin ? '\u00a77Skin: \u00a7f' + prettyKey(pd.skin.toLowerCase()) : '', pd.candyUsed ? '\u00a77Pet candy used: \u00a7f' + pd.candyUsed : '', pd.active ? '\u00a7aACTIVE' : '', '', '\u00a77Price estimate: \u00a76' + num(Math.round(x.price)) + ' coins']; return slotHtml(it); }).join('') + '</div>';
    h += tbl(['Pet', 'Rarity', 'Level', 'Pet XP', 'Held item', 'Skin', 'Candy', 'Lvl 1 price', 'Lvl 100 price', 'Price (estimate)'], L.map((x) => { const pd = x.pd, col = ['#aaa', '#5f5', '#55f', '#a0a', '#fa0', '#f5f', '#5ff'][x.eff] || '#fff'; return '<tr><td style="text-align:left;color:' + col + '">' + esc(x.nm) + (pd.active ? ' <span style="color:#5f5" title="Active pet">&#9733;</span>' : '') + '</td><td style="text-align:left;color:' + col + '">' + esc(NW_TIERS[x.eff].replace('_', ' ')) + '</td><td>' + x.lvl + '</td><td>' + num(pd.exp) + '</td><td style="text-align:left">' + esc(x.held || '-') + '</td><td style="text-align:left">' + esc(pd.skin ? prettyKey(pd.skin.toLowerCase()) : '-') + '</td><td>' + (pd.candyUsed || 0) + '</td><td>' + coins(x.l1) + '</td><td>' + coins(x.l100) + '</td><td style="color:#fa0"><b>' + coins(x.price) + '</b></td></tr>'; }).join(''));
    return h + '</section>' + katHtml(s, L);
}
// ---- Kat pet upgrade calculator (Pets tab). Data: katcosts.json, copied from the community wiki page Kat/Costs (coins are for a level 1 pet; each pet level removes 0.3% of the coin cost, per the wiki Kat page; upgrade time is real time and does not depend on level). Material costs are priced at the lowest of Bazaar instant-buy and lowest BIN, like the rest of the site. A pet holding a Tier Boost is rejected by Kat (wiki history, 0.19.3), and some pets (Bingo, Grandma Wolf, Kuudra, Montezuma, Wisp) are upgraded another way, so they are listed without a plan. Flowers: wiki says a Kat Flower skips 1 day and a Kat Bouquet 5 days of the wait; I have not tested in-game how a flower interacts with waits shorter than that, so the flower columns assume each flower removes up to its skip time.
const KAT = { data: null, err: null, p: null, names: null };
function katLoad() { if (KAT.data || KAT.err || KAT.p) return; KAT.p = fetch('katcosts.json?v=' + Math.floor(Date.now() / 60000)).then((r) => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))).then((d) => { KAT.data = d; }).catch((e) => { KAT.err = String(e); }).then(() => { if (STATE?.tab === 'pets') render(); }); }
const katDur = (sec) => { if (sec == null) return '-'; if (sec < 60) return sec + 's'; if (sec < 3600) return Math.round(sec / 60) + 'm'; if (sec < 86400) return +(sec / 3600).toFixed(1) + 'h'; const d = Math.floor(sec / 86400), h = Math.round((sec % 86400) / 3600); return d + 'd' + (h ? ' ' + h + 'h' : ''); };
function katItemId(name) { if (!KAT.names) { KAT.names = {}; for (const [id, it] of Object.entries(RES?.items || {})) if (it?.name) { const k = strip(it.name).toLowerCase(); if (!(k in KAT.names)) KAT.names[k] = id; } } return KAT.names[name.toLowerCase()] || null; }
function katLvl(exp, tierIdx, type) { const maxL = { GOLDEN_DRAGON: 200, JADE_DRAGON: 200, ROSE_DRAGON: 200 }[type] || 100, off = NW_ROFF[NW_TIERS[tierIdx]], pl = NW_PLEVELS.slice(off, off + maxL - 1); let level = 1, tot = 0; for (let i = 0; i < maxL; i++) { tot += pl[i]; if (tot > exp) break; level++; } return Math.min(level, maxL); }
function katPlan(s, x, target) {
    const nm = x.pd.type.toLowerCase().split('_').map((w) => w[0].toUpperCase() + w.slice(1)).join(' ');
    const key = Object.keys(KAT.data.pets).find((k) => k.toLowerCase() === nm.toLowerCase()); const out = { nm, key, steps: [], reason: '' };
    if (!key) { out.reason = 'not in the wiki Kat table (or upgraded another way)'; return out; }
    if (x.pd.heldItem === 'PET_ITEM_TIER_BOOST') { out.reason = 'holds a Tier Boost (Kat rejects it)'; return out; }
    const t0 = NW_TIERS.indexOf(x.pd.tier); const tab = KAT.data.pets[key];
    for (let i = t0; i < Math.min(target, 5); i++) {
        const st = tab[i]; if (!st) { if (!out.steps.length) out.reason = 'no further Kat upgrade from ' + NW_TIERS[i].toLowerCase(); else out.capped = NW_TIERS[i]; break; }
        const lvl = katLvl(x.pd.exp, i, x.pd.type); const coin = Math.round(st[1] * (1 - 0.003 * lvl));
        let iv = 0, un = 0; for (const [q, n] of st[2]) { const id = katItemId(n); const px = id && q ? unitPx(s, id) : null; if (px == null) un++; else iv += q * px; }
        out.steps.push({ from: NW_TIERS[i], to: NW_TIERS[i + 1], secs: st[0], base: st[1], coin, lvl, items: st[2], iv, un });
    }
    return out;
}
function katHtml(s, L) {
    katLoad(); const K = s.kat = s.kat || { target: 5, fl: 'flower' };
    let h = '<section><h3>' + tabIcon('item/name_tag') + 'Kat upgrade calculator</h3>';
    if (KAT.err) return h + '<p class="empty">Could not load katcosts.json: ' + esc(KAT.err) + '</p></section>';
    if (!KAT.data) return h + '<p class="hint">Loading Kat cost table...</p></section>';
    const skip = K.fl === 'bouquet' ? 5 * 86400 : K.fl === 'flower' ? 86400 : 0; const fid = K.fl === 'bouquet' ? 'KAT_BOUQUET' : 'KAT_FLOWER'; const fpx = unitPx(s, fid);
    h += '<div class="bzbar" style="margin:4px 0">Target rarity: <select data-kat="target">' + [1, 2, 3, 4, 5].map((i) => '<option value="' + i + '"' + (+K.target === i ? ' selected' : '') + '>' + NW_TIERS[i] + '</option>').join('') + '</select> Flowers: <select data-kat="fl"><option value="none"' + (K.fl === 'none' ? ' selected' : '') + '>no flowers</option><option value="flower"' + (K.fl === 'flower' ? ' selected' : '') + '>Kat Flower (skips 1 day)</option><option value="bouquet"' + (K.fl === 'bouquet' ? ' selected' : '') + '>Kat Bouquet (skips 5 days)</option></select></div>';
    h += '<p class="hint">Source: community wiki Kat/Costs (katcosts.json in the site). Coins are shown at each pet\'s own level (0.3% off per level); the level is recomputed from the pet XP after each upgrade because the XP stays the same but the rarity changes. Material value uses the cheapest of Bazaar instant-buy and lowest BIN ' + (fpx != null ? '; ' + (K.fl === 'bouquet' ? 'Kat Bouquet' : 'Kat Flower') + ' lowest BIN ' + coins(fpx) : '') + '. Pets already at or above the target are not listed.</p>';
    const rows = []; const skipped = [];
    for (const x of L) { const t0 = NW_TIERS.indexOf(x.pd.tier); if (t0 < 0 || t0 >= +K.target) continue; const pl = katPlan(s, x, +K.target); if (!pl.steps.length) { skipped.push(pl.nm + ' (' + NW_TIERS[t0].toLowerCase() + '): ' + pl.reason); continue; } rows.push({ x, pl }); }
    if (!rows.length) return h + '<p class="hint">No pets to upgrade to ' + NW_TIERS[+K.target] + '.' + (skipped.length ? ' Skipped: ' + esc(skipped.join('; ')) : '') + '</p></section>';
    const col = ['#aaa', '#5f5', '#55f', '#a0a', '#fa0', '#f5f', '#5ff'];
    const body = rows.map(({ x, pl }) => {
        const secs = pl.steps.reduce((a, b) => a + b.secs, 0), coin = pl.steps.reduce((a, b) => a + b.coin, 0), iv = pl.steps.reduce((a, b) => a + b.iv, 0), un = pl.steps.reduce((a, b) => a + b.un, 0);
        const nf = skip ? pl.steps.reduce((a, b) => a + Math.ceil(b.secs / skip), 0) : 0; const fc = fpx != null ? nf * fpx : null;
        const tip = '<div style="color:#fa0;font-weight:700">' + esc(pl.nm) + ' (Lvl ' + x.lvl + ')</div>' + pl.steps.map((st) => '<div style="color:#fff;margin-top:4px">' + st.from.toLowerCase() + ' \u2192 ' + st.to.toLowerCase() + ' at Lvl ' + st.lvl + ': ' + katDur(st.secs) + ', ' + num(st.coin) + ' coins <span style="color:#888">(' + num(st.base) + ' at Lvl 1)</span></div>' + (st.items.length ? '<div style="color:#aaa">' + st.items.map(([q, n]) => (q || '? (qty not on wiki)') + ' ' + esc(n)).join(', ') + '</div>' : '')).join('') + (pl.capped ? '<div style="color:#aaa;margin-top:4px">Kat has no step above ' + pl.capped.toLowerCase() + ' for this pet.</div>' : '');
        const last = pl.steps[pl.steps.length - 1].to; const c = col[NW_TIERS.indexOf(x.pd.tier)] || '#fff', c2 = col[NW_TIERS.indexOf(last)] || '#fff';
        return '<tr data-tip="' + esc(tip) + '"><td style="text-align:left;color:' + c + '">' + esc(pl.nm) + '</td><td>' + x.lvl + '</td><td style="text-align:left"><span style="color:' + c + '">' + x.pd.tier.toLowerCase() + '</span> \u2192 <span style="color:' + c2 + '">' + last.toLowerCase() + '</span></td><td>' + katDur(secs) + '</td><td>' + num(coin) + '</td><td>' + (iv ? coins(iv) + (un ? ' <small>+' + un + ' unpriced</small>' : '') : un ? '<small>' + un + ' unpriced</small>' : '-') + '</td><td>' + (skip ? nf + (fc != null ? ' <small>(' + coins(fc) + ')</small>' : '') : '-') + '</td></tr>';
    }).join('');
    h += tbl(['Pet', 'Level', 'Upgrade', 'Wait', 'Coins (at your level)', 'Material value', 'Flowers to skip all waits'], body);
    if (skipped.length) h += '<p class="hint">Not listed: ' + esc(skipped.join('; ')) + '</p>';
    return h + '</section>';
}
document.addEventListener('change', (e) => { const t = e.target.closest?.('[data-kat]'); if (!t || !STATE) return; STATE.kat = STATE.kat || { target: 5, fl: 'flower' }; STATE.kat[t.dataset.kat] = t.dataset.kat === 'target' ? +t.value : t.value; render(); });

document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-petsort]'); if (!b || !STATE) return; const ST = STATE.petSort = STATE.petSort || { k: 'rarity', d: -1 }; const k = b.dataset.petsort; if (ST.k === k) ST.d = -ST.d; else { ST.k = k; ST.d = k === 'name' || k === 'held' ? 1 : -1; } render(); });


// ---- Museum tab. Data: NEU-REPO constants/museum.json (itemToXp, children, sets_to_items, armor_to_id, set_exceptions; the same file skyhelper-networth/SkyCrypt use).
// Cross-check done: its XP matches the Hypixel items resource museum_data (donation_xp / armor_set_donation_xp) for all 496 non-set entries it has, and each set piece lists the same set XP.
// Milestones: every 100 museum SkyBlock XP = one Museum Milestone (wiki: hypixelskyblock.minecraft.wiki/w/Museum/Milestones, +1% bits multiplier and +2% bank interest each).
const MUS = { data: null, err: null, p: null }; const MUS_CATS = ['combat', 'farming', 'mining', 'fishing', 'foraging', 'dungeoneering', 'hunting'];
const MUS_REW = { 3: 'Deluxe Bank Upgrade + Museum Appraisal Service', 5: 'Travel Scroll to Museum', 6: 'Super Deluxe Bank Upgrade', 8: 'The Hex', 10: 'Dust the Fish, Premier Bank Upgrades, Shen\'s Auction (wiki list is cut off, see wiki)', 12: 'Collecting Top Hat Emblem', 14: 'Luxurious Bank Upgrade', 18: 'Palatial Bank Upgrade', 20: 'Eon the Fish, Shen\'s Special', 24: 'Golden Collecting Top Hat Emblem' };
function musLoad() { if (MUS.data || MUS.err || MUS.p) return; MUS.p = fetch('https://raw.githubusercontent.com/NotEnoughUpdates/NotEnoughUpdates-REPO/master/constants/museum.json').then((r) => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))).then((d) => { MUS.data = d; }).catch((e) => { MUS.err = String(e); }).then(() => { if (STATE?.tab === 'mus') render(); }); }
function musCompute(s) {
    const D = MUS.data, X = D.itemToXp, CH = D.children, rev = {}; for (const [a, b] of Object.entries(D.set_exceptions)) rev[b] = a;
    const norm = (k) => k in X ? k : (rev[k] || k);
    const donated = new Set((s.museumKeys || []).map(norm)); const unknownKeys = [...donated].filter((k) => !(k in X));
    const cov = new Set(); for (const k of donated) { let c = k; while (c && !cov.has(c)) { cov.add(c); c = CH[c]; } }
    let xp = 0; for (const k of cov) xp += X[k] || 0;
    // everything the player holds (for the "you already own it, donate it" case)
    const have = new Set(); for (const it of [...s.main, ...s.ender, ...s.talis, ...s.armor, ...s.equip, ...Object.values(s.ward || {}).flat(), ...Object.values(s.eqs || {}).flat(), ...s.bps.flatMap((b) => b.items)]) { const id = it?.tag?.ExtraAttributes?.id; if (id) have.add(D.mapped_ids[id] || id); }
    const pieces = (k) => D.sets_to_items[k] || null;
    const priceOf = (id) => { const u = unitPx(s, id); const cc = REC?.recipes?.[id] ? craftCost(s, id, null) : { c: null }; const c = cc.c != null && cc.ok !== false ? cc.c : null; const opts = [u != null ? { p: u, how: 'BIN / Bazaar' } : null, c != null ? { p: c, how: 'Craft' } : null].filter(Boolean).sort((a, b) => a.p - b.p); return opts[0] || null; };
    const rows = [];
    for (const k of Object.keys(X)) {
        if (cov.has(k)) continue;
        let gain = 0; const covers = []; let c = k; while (c && !cov.has(c)) { gain += X[c] || 0; if (c !== k) covers.push(c); c = CH[c]; }
        const ps = pieces(k); let price = 0, how = '', owned = false, missing = 0;
        if (ps) { owned = ps.every((p) => have.has(p)); if (!owned) for (const p of ps) { if (have.has(p)) continue; const r = priceOf(p); if (!r) { missing++; continue; } price += r.p; how = how || r.how; } }
        else { owned = have.has(k); if (!owned) { const r = priceOf(k); if (r) { price = r.p; how = r.how; } else missing = 1; } }
        const cat = (RES.items[k]?.museum_data?.category || RES.items[ps?.[0]]?.museum_data?.category || '').toLowerCase();
        rows.push({ k, ps, gain, covers, price: owned ? 0 : price, how: owned ? 'Already owned: donate it' : how, owned, missing, priced: owned || missing === 0 && (price > 0), per: owned ? 0 : (missing === 0 && price > 0 ? price / gain : null), cat });
    }
    return { norm, donated, cov, xp, unknownKeys, rows, X, D };
}
const musName = (D, k) => { const ps = D.sets_to_items[k]; const nm = RES.items[k]?.name; return nm ? strip(nm) : prettyName(k) + (ps ? ' (set)' : ''); };
function tabMus(s) {
    let h = '<section><h3>' + tabIcon('item/item_frame') + 'Museum</h3>'; musLoad(); nwLoad();
    if (s.museumKeys == null) return h + '<p class="empty">No museum data (Museum API setting off, or the profile has no museum).</p></section>';
    if (MUS.err) return h + '<p class="empty">Could not load museum data: ' + esc(MUS.err) + '</p></section>';
    if (!MUS.data) return h + '<p class="hint">Loading museum data...</p></section>';
    const m = musCompute(s); const D = m.D, ST = s.musSt = s.musSt || { cat: 'combat', show: 60 };
    const ms = Math.floor(m.xp / 100), next = (ms + 1) * 100, need = next - m.xp;
    h += '<div class="rows">' + mrow('Museum SkyBlock XP', '<span style="color:#fa0;font-size:20px">' + num(m.xp) + '</span>', 'of ' + num(D.max_values.total - D.max_values.special) + ' possible from the items in the data (the Special Items category gives no XP)') + mrow('Museum Milestone', '<b>' + ms + '</b>', '+' + ms + '% bits multiplier, +' + (ms * 2) + '% bank interest (wiki: +1% and +2% per milestone)') + mrow('Next milestone ' + (ms + 1), num(need) + ' XP to go', MUS_REW[ms + 1] ? 'Reward: ' + MUS_REW[ms + 1] : '+1% bits, +2% bank interest') + '</div>';
    h += '<p class="hint">XP per item from NEU-REPO constants/museum.json (checked against the Hypixel items resource: identical for all 496 non-set items and the same set XP per piece). Donating an upgraded item also counts the lower items it replaces (the data\'s "children" links), so those are counted once. This total is <b>computed here, not read from the game</b>: I could not compare it to the in-game number. ' + (m.unknownKeys.length ? 'Donated keys not in the XP data (counted as 0): ' + esc(m.unknownKeys.join(', ')) + '. ' : '') + (D.max_values.total < 4000 ? 'Note: the wiki lists milestones up to 40 (4000 XP), but the items in the data total ' + num(D.max_values.total) + ' XP including the Special category, so the top milestones look unreachable with the current item list (unverified). ' : '') + 'Borrowed items still count as donated.</p>';
    // GUI
    h += '<div class="picker">' + MUS_CATS.map((c) => { const ks = Object.keys(m.X).filter((k) => (m.rows.find((r) => r.k === k)?.cat || (RES.items[k]?.museum_data?.category || RES.items[D.sets_to_items[k]?.[0]]?.museum_data?.category || '')).toLowerCase() === c || (!m.rows.find((r) => r.k === k) && (RES.items[k]?.museum_data?.category || RES.items[D.sets_to_items[k]?.[0]]?.museum_data?.category || '').toLowerCase() === c)); const got = ks.filter((k) => m.cov.has(k)).length; return '<button class="tab' + (ST.cat === c ? ' on' : '') + '" data-muscat="' + c + '">' + prettyKey(c) + ' <b style="color:var(--accent)">' + got + '/' + ks.length + '</b></button>'; }).join('') + '</div>';
    const catOf = (k) => (RES.items[k]?.museum_data?.category || RES.items[D.sets_to_items[k]?.[0]]?.museum_data?.category || '').toLowerCase();
    const ks = Object.keys(m.X).filter((k) => catOf(k) === ST.cat).sort((a, b) => (m.cov.has(b) ? 1 : 0) - (m.cov.has(a) ? 1 : 0) || (m.X[b] - m.X[a]) || a.localeCompare(b));
    h += '<div class="grid wide" style="grid-template-columns:repeat(9,48px)">' + ks.map((k) => { const got = m.cov.has(k), direct = m.donated.has(k), r = m.rows.find((x) => x.k === k); const icon0 = D.armor_to_id[k] || k; const tip = '<div style="color:#fa0;font-weight:700">' + esc(musName(D, k)) + '</div><div style="color:#aaa">Museum XP: <span style="color:#fff">' + m.X[k] + '</span></div><div style="color:' + (direct ? '#5f5' : got ? '#8c8' : '#f55') + '">' + (direct ? 'Donated' : got ? 'Counted via a donated upgrade' : 'Not donated') + '</div>' + (r ? (r.owned ? '<div style="color:#5f5">You own it: donate it</div>' : r.per != null ? '<div style="color:#aaa">Price: <span style="color:#fff">' + coins(r.price) + '</span> (' + esc(r.how) + '), ' + coins(r.per) + ' per XP</div>' : '<div style="color:#aaa">No price found (' + (r.missing ? 'some piece unpriced' : 'unobtainable or no data') + ')</div>') : ''); return '<div class="slot has' + (got ? ' maxed' : '') + '" style="' + (got ? '' : 'opacity:.4') + '" data-tip="' + esc(tip) + '">' + productVisual(icon0) + '</div>'; }).join('') + '</div>';
    // cheapest XP list
    const ok = m.rows.filter((r) => r.owned || r.per != null).sort((a, b) => (a.owned ? 0 : 1) - (b.owned ? 0 : 1) || (a.per ?? 0) - (b.per ?? 0));
    const noP = m.rows.length - ok.length;
    h += '<h4 style="margin:12px 0 4px">Cheapest museum XP (' + ok.length + ' priced, ' + noP + ' without a price)</h4><p class="hint">Not-yet-donated items ranked by coins per SkyBlock XP. Items you already hold come first (free XP). Price = cheaper of Bazaar/lowest BIN (lb.tricked.pro, third party) and craft cost (NEU recipes); sets add up their missing pieces. XP gain includes lower items an upgrade also counts. Unobtainable items and ones with no BIN or recipe have no price and are excluded. Requirements are not checked.</p>';
    h += tbl(['Item', 'Category', 'XP gained', 'Also counts', 'Price', 'Coins per XP', 'Source'], ok.slice(0, ST.show).map((r) => '<tr><td style="text-align:left">' + esc(musName(D, r.k)) + '</td><td style="text-align:left">' + esc(prettyKey(r.cat)) + '</td><td>+' + r.gain + '</td><td style="text-align:left;color:#aaa">' + esc(r.covers.map((c) => musName(D, c)).join(', ')) + '</td><td>' + (r.owned ? '0' : coins(r.price)) + '</td><td style="color:#fa0">' + (r.owned ? 'free' : coins(r.per)) + '</td><td style="text-align:left">' + esc(r.how) + '</td></tr>').join(''));
    if (ok.length > ST.show) h += '<button class="tab" data-musmore="1">Show more</button>';
    // next milestone plan
    const pr = ok.filter((r) => !r.owned); const free = ok.filter((r) => r.owned);
    const freeXp = free.reduce((t, r) => t + r.gain, 0);
    let plan = '', acc = freeXp; const pick = [...free]; for (const r of pr) { if (acc >= need) break; pick.push(r); acc += r.gain; }
    const single = pr.filter((r) => r.gain >= need).sort((a, b) => a.price - b.price)[0];
    h += '<h4 style="margin:12px 0 4px">Next milestone (' + (ms + 1) + ' at ' + next + ' XP): ' + num(need) + ' XP to go</h4><p class="hint">Two ways, both estimates. <b>Cheapest single item</b> that covers the gap by itself: ' + (single ? esc(musName(D, single.k)) + ' for ' + coins(single.price) + ' (+' + single.gain + ' XP)' : 'none priced') + '. <b>Cheapest-per-XP bundle</b> (greedy, not a proven optimum): ' + (acc >= need ? pick.map((r) => esc(musName(D, r.k)) + ' (+' + r.gain + (r.owned ? ', owned' : ', ' + coins(r.price)) + ')').join(', ') + ' = ' + coins(pick.reduce((t, r) => t + (r.owned ? 0 : r.price), 0)) + ' for +' + acc + ' XP' : 'not reachable with priced items') + '.</p>';
    return h + '</section>';
}
document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-muscat],[data-musmore]'); if (!b || !STATE) return; const ST = STATE.musSt = STATE.musSt || { cat: 'combat', show: 60 }; if (b.dataset.muscat) ST.cat = b.dataset.muscat; if (b.dataset.musmore) ST.show += 60; render(); });

// ---- minions


// ---- shared helpers: storage, toast, clipboard, autofill dropdown, charts, SkyCofl data (third party, CORS open, no key)
const lsGet = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
function toast(msg) { let t = document.getElementById('toast'); if (!t) { t = document.createElement('div'); t.id = 'toast'; document.body.appendChild(t); } t.textContent = msg; t.className = 'show'; clearTimeout(toast.h); toast.h = setTimeout(() => { t.className = ''; }, 2200); }
async function copyText(txt) { try { await navigator.clipboard.writeText(txt); return true; } catch { const a = document.createElement('textarea'); a.value = txt; document.body.appendChild(a); a.select(); let ok = false; try { ok = document.execCommand('copy'); } catch {} a.remove(); return ok; } }
const COFL = 'https://sky.coflnet.com/api';
const CF = {}; // cache of SkyCofl responses
function cflGet(path) { if (CF[path] !== undefined) return CF[path]; if (!CF['?' + path]) { CF['?' + path] = 1; fetch(COFL + path).then((r) => r.ok ? r.json() : null).catch(() => null).then((d) => { CF[path] = d; if (CHART && STATE && path.includes(encodeURIComponent(CHART.tag))) render(); if (typeof LAST_ME !== 'undefined' && LAST_ME && HOVER_AH) hoverAt(LAST_ME); if (CF_CB[path]) CF_CB[path](d); }); } return undefined; }
const CF_CB = {}; let HOVER_AH = false;
const median = (a) => { const b = a.filter((x) => x != null && isFinite(x)).sort((x, y) => x - y); if (!b.length) return null; const m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
// autofill dropdown: up to 4 matches (own past searches first, then names from the loaded data)
const SUG = { el: null, target: null, items: [], i: -1 };
function sugCandidates(id, v) {
    const q = v.toLowerCase(); if (!q) return [];
    const hist = lsGet('hist_' + id, []).filter((h) => h.toLowerCase().includes(q) && h.toLowerCase() !== q);
    let data = [];
    if (id === 'ahq' && AH.items.length) { const seen = new Set(); for (const x of AH.items) { const n = x.n.replace(/[\u2726-\u2729\u272a\u272f\u278a-\u278e\u2740-\u2760]+/g, '').replace(/^\[Lvl \d+\]\s*/, '').trim(); const k = n.toLowerCase(); if (k.includes(q) && !seen.has(k)) { seen.add(k); data.push(n); if (data.length > 400) break; } } data.sort((a, b) => (b.toLowerCase().startsWith(q)) - (a.toLowerCase().startsWith(q)) || a.length - b.length); }
    if (id === 'bzq' && STATE) data = Object.keys(STATE.bazaar.products).map(prettyName).filter((n) => n.toLowerCase().includes(q)).sort((a, b) => (b.toLowerCase().startsWith(q)) - (a.toLowerCase().startsWith(q)) || a.length - b.length);
    return [...new Set([...hist, ...data])].slice(0, 4);
}
function sugShow(inp) {
    if (!SUG.el) { SUG.el = document.createElement('div'); SUG.el.id = 'sug'; document.body.appendChild(SUG.el); SUG.el.addEventListener('mousedown', (e) => { const d = e.target.closest('[data-sug]'); if (d) { e.preventDefault(); sugPick(+d.dataset.sug); } }); }
    SUG.target = inp.id; SUG.items = sugCandidates(inp.id, inp.value); SUG.i = -1;
    if (!SUG.items.length) { SUG.el.style.display = 'none'; return; }
    const r = inp.getBoundingClientRect();
    SUG.el.style.cssText = 'display:block;left:' + (r.left + scrollX) + 'px;top:' + (r.bottom + scrollY + 2) + 'px;width:' + Math.max(r.width, 200) + 'px';
    SUG.el.innerHTML = SUG.items.map((x, k) => '<div data-sug="' + k + '">' + esc(x) + '</div>').join('');
}
function sugPick(k) {
    const v = SUG.items[k]; const inp = document.getElementById(SUG.target); if (!inp || v == null) return;
    inp.value = v; SUG.el.style.display = 'none'; histAdd(SUG.target, v);
    if (SUG.target === 'ign') $('#load').click(); else inp.dispatchEvent(new Event('input', { bubbles: true }));
}
function histAdd(id, v) { v = (v || '').trim(); if (!v) return; const h = lsGet('hist_' + id, []).filter((x) => x.toLowerCase() !== v.toLowerCase()); h.unshift(v); lsSet('hist_' + id, h.slice(0, 30)); }
document.addEventListener('input', (e) => { if (['ign', 'ahq', 'bzq'].includes(e.target.id)) setTimeout(() => { const el = document.getElementById(e.target.id); if (el && document.activeElement === el) sugShow(el); }, 0); });
document.addEventListener('focusin', (e) => { if (['ign', 'ahq', 'bzq'].includes(e.target.id) && e.target.value) sugShow(e.target); });
document.addEventListener('focusout', (e) => { if (['ign', 'ahq', 'bzq'].includes(e.target.id)) { histAdd(e.target.id, e.target.value); setTimeout(() => { if (SUG.el) SUG.el.style.display = 'none'; }, 150); } });
document.addEventListener('keydown', (e) => { if (!SUG.el || SUG.el.style.display === 'none' || !['ign', 'ahq', 'bzq'].includes(e.target.id)) return; if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); SUG.i = (SUG.i + (e.key === 'ArrowDown' ? 1 : -1) + SUG.items.length) % SUG.items.length; [...SUG.el.children].forEach((c, k) => c.classList.toggle('on', k === SUG.i)); } else if (e.key === 'Enter' && SUG.i >= 0) { e.preventDefault(); sugPick(SUG.i); } else if (e.key === 'Escape') SUG.el.style.display = 'none'; });
// SVG line chart. series: [{label,color,pts:[[ms,value],...]}]
function chartSvg(series, w, h, fmt) { fmt = fmt || coins;
    const all = series.flatMap((x) => x.pts); if (all.length < 2) return '<p class="empty">Not enough history.</p>';
    const t0 = Math.min(...all.map((p) => p[0])), t1 = Math.max(...all.map((p) => p[0])); let v0 = Math.min(...all.map((p) => p[1])), v1 = Math.max(...all.map((p) => p[1])); if (v0 === v1) { v0 *= 0.9; v1 *= 1.1; }
    const L = 62, B = 22, T = 8, R = 8, X = (t) => L + ((t - t0) / (t1 - t0 || 1)) * (w - L - R), Y = (v) => T + (1 - (v - v0) / (v1 - v0)) * (h - T - B);
    let g = ''; for (let k = 0; k <= 4; k++) { const v = v0 + ((v1 - v0) * k) / 4, y = Y(v); g += '<line x1="' + L + '" x2="' + (w - R) + '" y1="' + y + '" y2="' + y + '" stroke="#2a2d34"/><text x="' + (L - 4) + '" y="' + (y + 4) + '" fill="#8a8f98" font-size="10" text-anchor="end">' + fmt(v) + '</text>'; }
    const d = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) + (t1 - t0 < 3 * 864e5 ? ' ' + new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '');
    g += '<text x="' + L + '" y="' + (h - 6) + '" fill="#8a8f98" font-size="10">' + d(t0) + '</text><text x="' + (w - R) + '" y="' + (h - 6) + '" fill="#8a8f98" font-size="10" text-anchor="end">' + d(t1) + '</text>';
    for (const sr of series) g += '<polyline fill="none" stroke="' + sr.color + '" stroke-width="1.6" points="' + sr.pts.map((p) => X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1)).join(' ') + '"/>';
    const data = esc(JSON.stringify(series.map((x) => ({ l: x.label, c: x.color, p: x.pts }))));
    return '<svg class="chart" viewBox="0 0 ' + w + ' ' + h + '" data-chart="' + data + '" data-geo="' + [L, T, R, B, w, h, t0, t1, v0, v1].join(',') + '" style="width:100%;max-width:' + w + 'px;background:#15171c;border-radius:4px">' + g + '<line class="xh" y1="' + T + '" y2="' + (h - B) + '" stroke="#888" style="display:none"/></svg><div class="chartread hint" style="min-height:18px"></div><div class="hint">' + series.map((x) => '<span style="color:' + x.color + '">&#9632;</span> ' + esc(x.label)).join(' &nbsp; ') + '</div>';
}
document.addEventListener('mousemove', (e) => {
    const sv = e.target.closest?.('svg.chart'); if (!sv) return;
    const [L, T, R, B, w, h, t0, t1, v0, v1] = sv.dataset.geo.split(',').map(Number); const rc = sv.getBoundingClientRect(); const x = ((e.clientX - rc.left) / rc.width) * w; if (x < L || x > w - R) return;
    const t = t0 + ((x - L) / (w - L - R)) * (t1 - t0); const sr = JSON.parse(sv.dataset.chart);
    const out = sr.map((s2) => { let best = s2.p[0]; for (const p of s2.p) if (Math.abs(p[0] - t) < Math.abs(best[0] - t)) best = p; return '<span style="color:' + s2.c + '">' + esc(s2.l) + ' ' + num(best[1]) + '</span>@' + new Date(best[0]).toLocaleString(); }).join(' &nbsp; ');
    sv.querySelector('.xh').setAttribute('x1', x); sv.querySelector('.xh').setAttribute('x2', x); sv.querySelector('.xh').style.display = ''; sv.nextElementSibling.innerHTML = out;
});
let CHART = null; // {kind, tag, title, range}
function chartHtml() {
    const c = CHART; if (!c) return '';
    const ranges = [['day', '24h'], ['week', '7d'], ['month', '30d'], ['full', 'All']];
    let body;
    if (c.kind === 'ah') {
        const d = cflGet('/item/price/' + encodeURIComponent(c.tag) + '/history/' + c.range);
        if (d === undefined) body = '<p class="hint">Loading price history from SkyCofl...</p>'; else if (!d || !d.length) body = '<p class="empty">No price history for ' + esc(c.tag) + ' (SkyCofl has none, or it is not sold on the AH).</p>';
        else body = chartSvg([{ label: 'Max', color: '#f55', pts: d.map((p) => [Date.parse(p.time + 'Z'), p.max]) }, { label: 'Avg', color: '#fa0', pts: d.map((p) => [Date.parse(p.time + 'Z'), p.avg]) }, { label: 'Min', color: '#5f5', pts: d.map((p) => [Date.parse(p.time + 'Z'), p.min]) }], 720, 300);
    } else {
        const d = cflGet('/bazaar/' + encodeURIComponent(c.tag) + '/history');
        if (d === undefined) body = '<p class="hint">Loading price history from SkyCofl...</p>'; else if (!d || !d.length) body = '<p class="empty">No Bazaar history for ' + esc(c.tag) + '.</p>';
        else { const lim = { day: 864e5, week: 7 * 864e5, month: 30 * 864e5, full: 1e15 }[c.range]; const last = Date.parse(d[d.length - 1].timestamp + 'Z'); const f = d.filter((p) => last - Date.parse(p.timestamp + 'Z') <= lim); body = chartSvg([{ label: 'Buy (instant buy)', color: '#fa0', pts: f.map((p) => [Date.parse(p.timestamp + 'Z'), p.buy]) }, { label: 'Sell (instant sell)', color: '#5cf', pts: f.map((p) => [Date.parse(p.timestamp + 'Z'), p.sell]) }], 720, 300); }
    }
    return '<div class="bzgui" style="margin-top:10px"><h4>Price history: ' + esc(c.title) + ' <span style="float:right"><a data-chart-close="1" style="cursor:pointer;color:#9aa0aa">close &#10005;</a></span></h4><div style="display:flex;gap:6px;margin-bottom:6px">' + ranges.map(([k, n]) => '<button class="tab' + (c.range === k ? ' on' : '') + '" data-chart-range="' + k + '">' + n + '</button>').join('') + '</div>' + body + '<div class="hint" style="color:#9aa0aa">Source: SkyCofl public API (sky.coflnet.com), third party. Prices are hourly or daily aggregates from their own tracking, not from Hypixel.</div></div>';
}
document.addEventListener('click', (e) => {
    const r = e.target.closest?.('[data-chart-range],[data-chart-close]'); if (!r || !CHART) return;
    if (r.dataset.chartClose) CHART = null; else CHART.range = r.dataset.chartRange; render();
});

// ---- Auction House: live data from api.hypixel.net/v2/skyblock/auctions (keyless, paged 1000/page, ~1 min cache; active auctions only)
const AH = { items: [], loaded: 0, total: 0, started: false, at: 0, nameId: null };
const AH_CATS = [['weapon', 'Weapons', 'item/diamond_sword'], ['armor', 'Armor', 'item/diamond_chestplate'], ['accessories', 'Accessories', 'item/gold_ingot'], ['consumables', 'Consumables', 'item/golden_apple'], ['blocks', 'Blocks', 'item/brick'], ['misc', 'Tools & Misc', 'item/stick']];
const AH_SORT = [['low', 'Lowest Price'], ['high', 'Highest Price'], ['end', 'Ending Soon']];
const AH_TYPE = [['all', 'All'], ['bin', 'BIN Only'], ['auc', 'Auctions Only']];
const AH_R = ['ALL', 'COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC', 'DIVINE', 'SPECIAL', 'VERY_SPECIAL'];
const AH_PER = 24;
async function ahLoad() {
    if (AH.started) return; AH.started = true;
    const gen = AH.gen = (AH.gen || 0) + 1; const seen = new Set(); const take = (d) => { if (gen !== AH.gen) return; for (const a of d.auctions) if (!a.claimed && !seen.has(a.uuid)) { seen.add(a.uuid); AH.items.push({ n: a.item_name, l: a.item_lore, t: a.tier, c: a.category, p: a.bin ? a.starting_bid : Math.max(a.highest_bid_amount || 0, a.starting_bid), b: !!a.bin, e: a.end, u: a.uuid, s: a.auctioneer, bids: (a.bids || []).length, ib: a.item_bytes }); } };
    try {
        const f = async (p) => { const r = await fetch('https://api.hypixel.net/v2/skyblock/auctions?page=' + p); if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); };
        const d0 = await f(0); AH.total = d0.totalPages; AH.at = d0.lastUpdated; take(d0); AH.loaded = 1; ahRender();
        AH.lim = matchMedia('(hover: none)').matches && !AH.all ? Math.min(8, AH.total) : AH.total; let next = 1; const worker = async () => { while (next < AH.lim) { const p = next++; try { take(await f(p)); } catch (e) { AH.err = (AH.err || 0) + 1; } AH.loaded++; if (AH.loaded % 4 === 0 || AH.loaded === AH.lim) ahRender(); } };
        await Promise.all([worker(), worker(), worker(), worker(), worker()]); ahRender();
    } catch (e) { AH.fail = String(e); ahRender(); }
}
function ahRender() { if (STATE?.tab === 'ah' && !document.activeElement?.matches?.('#ahq,#ahl')) render(); }
const MSTAR = { '\u278a': 1, '\u278b': 2, '\u278c': 3, '\u278d': 4, '\u278e': 5 };
function ahStars(n) { let c = (n.match(/\u272a/g) || []).length; for (const ch of n) if (MSTAR[ch]) c = 5 + MSTAR[ch]; return c; }
function ahKey(x) { if (x.k) return x.k; const ea = x.it?.tag?.ExtraAttributes; let k = ea?.id; if (k === 'PET' && ea.petInfo) { try { const pi = typeof ea.petInfo === 'string' ? JSON.parse(ea.petInfo) : ea.petInfo; k = 'PET_' + pi.type + '_' + (pi.tier || x.t); } catch {} } if (!k) { const pm = /^\[Lvl \d+\]\s*(.+)$/.exec(x.n); k = pm ? 'PET_' + pm[1].trim().toUpperCase().replace(/[^A-Z]+/g, '_') + '_' + x.t : ahItemId(x.n) || x.n.replace(/[\u2726-\u2729\u272a\u278a-\u278e\u272f]+/g, '').trim(); } x.k = k; return k; }
function ahTag(x) { const k = ahKey(x); if (/^PET_/.test(k)) return k.replace(/_(COMMON|UNCOMMON|RARE|EPIC|LEGENDARY|MYTHIC)$/, ''); return /^[A-Z0-9_;]+$/.test(k) ? k : null; }
const medTxt = (d, n) => { if (d === undefined) return 'loading...'; if (!d || !d.length) return 'n/a'; const lim = Date.now() - n; return coins(median(d.filter((p) => Date.parse(p.time + 'Z') >= lim).map((p) => p.avg))); };
// ---- Lowest BIN for a listing: ONE number from other BIN listings of the same item whose value-driving upgrades match (strict), else a relaxed match, else none.
const GEMRANK = { ROUGH: 1, FLAWED: 2, FINE: 3, FLAWLESS: 4, PERFECT: 5 };
const AH_CAP = 600; // max same-item listings decoded per comparison (cheapest first)
const AH_XTRA = ['wood_singularity_count', 'jalapeno_count', 'farming_for_dummies_count', 'mana_disintegrator_count', 'talisman_enrichment', 'tuned_transmission', 'ethermerge', 'power_ability_scroll', 'drill_part_upgrade_module', 'drill_part_fuel_tank', 'drill_part_engine', 'artOfPeaceApplied', 'dye_item', 'skin', 'art_of_war_count', 'rarity_upgrades', 'is_shiny', 'party_hat_color', 'party_hat_emoji'];
function ahSig(x) {
    if (x.sig !== undefined) return x.sig; const ea = x.it?.tag?.ExtraAttributes; if (!ea) return null;
    const unwrap = (v) => v && typeof v === 'object' && !Array.isArray(v) ? (v.quality ?? v.value ?? JSON.stringify(v)) : v;
    const g = ea.gems || {}, gems = []; for (const [k, v] of Object.entries(g)) { if (/_gem$|^unlocked_slots$/.test(k)) continue; const q = String(unwrap(v)).toUpperCase(); const ty = String(g[k + '_gem'] || k.replace(/_\d+$/, '')).toUpperCase(); if (GEMRANK[q]) gems.push([ty, GEMRANK[q]]); }
    const ench = {}; for (const [k, v] of Object.entries(ea.enchantments || {})) ench[k] = +v;
    const attrs = {}; for (const [k, v] of Object.entries(ea.attributes || {})) attrs[k] = +v;
    const xt = {}; for (const k of AH_XTRA) if (ea[k] !== undefined && ea[k] !== 0 && ea[k] !== '') xt[k] = String(unwrap(ea[k]));
    let pet = null; if (ea.id === 'PET' && ea.petInfo) { try { const pi = typeof ea.petInfo === 'string' ? JSON.parse(ea.petInfo) : ea.petInfo; pet = { held: pi.heldItem || '', skin: pi.skin || '', lvl: +(/^\[Lvl (\d+)\]/.exec(x.n) || [0, 0])[1] }; } catch {} }
    x.sig = { stars: +(ea.upgrade_level ?? ea.dungeon_item_level ?? ahStars(x.n)) || 0, reforge: ea.modifier || '', hp: +ea.hot_potato_count || 0, boost: +ea.baseStatBoostPercentage || 0, scrolls: (ea.ability_scroll || []).slice().sort().join(','), ench, attrs, gems, xt, pet };
    return x.sig;
}
function ahSame(a, b, rx) { // true when listing b is comparable to a. rx = relaxed (reforge ignored, wider tolerances)
    if (a.stars !== b.stars || a.scrolls !== b.scrolls) return false;
    if (JSON.stringify(a.xt) !== JSON.stringify(b.xt)) return false;
    if (!rx && a.reforge !== b.reforge) return false;
    const hb = (v) => Math.min(v, 10), hf = (v) => Math.max(0, v - 10); if (Math.abs(hb(a.hp) - hb(b.hp)) > (rx ? 5 : 2) || Math.abs(hf(a.hp) - hf(b.hp)) > (rx ? 2 : 0)) return false;
    if (Math.abs(a.boost - b.boost) > (rx ? 10 : 5)) return false;
    const ka = Object.keys(a.attrs), kb = Object.keys(b.attrs); if ([...new Set([...ka, ...kb])].some((k) => Math.abs((a.attrs[k] || 0) - (b.attrs[k] || 0)) > (rx ? 2 : 1))) return false;
    const ult = (e) => JSON.stringify(Object.entries(e).filter(([k]) => k.startsWith('ultimate_')).sort()); if (ult(a.ench) !== ult(b.ench)) return false;
    let tot = 0; for (const k of new Set([...Object.keys(a.ench), ...Object.keys(b.ench)])) { if (k.startsWith('ultimate_')) continue; const d = Math.abs((a.ench[k] || 0) - (b.ench[k] || 0)); if (d > (rx ? 3 : 1)) return false; tot += d; } if (tot > (rx ? 7 : 2)) return false;
    const gm = (G) => { const m = {}; for (const [t, r] of G) (m[t] ||= []).push(r); for (const t in m) m[t].sort((p, q) => q - p); return m; }; const A = gm(a.gems), B = gm(b.gems); let gd = 0;
    for (const t of new Set([...Object.keys(A), ...Object.keys(B)])) { const p = A[t] || [], q = B[t] || []; for (let i = 0; i < Math.max(p.length, q.length); i++) { const u = p[i] || 0, v = q[i] || 0; if (u !== v) { if ((u === 5 || v === 5) && (!rx || Math.abs(u - v) > 1)) return false; gd += Math.abs(u - v); } } }
    if (gd > (rx ? 4 : 1)) return false;
    if (a.pet || b.pet) { if (!a.pet || !b.pet || a.pet.held !== b.pet.held || a.pet.skin !== b.pet.skin) return false; const d = Math.abs(a.pet.lvl - b.pet.lvl); if (d > (rx ? 5 : (a.pet.lvl >= 100 ? 0 : 2))) return false; }
    return true;
}
async function ahDec(list) { const need = list.filter((y) => y.ib && !y.it && y.it !== null); await Promise.all(need.map(async (y) => { try { const arr = await decodeInventory({ data: y.ib }); y.it = arr[0] || null; } catch { y.it = null; } })); }
async function ahCompare(x) {
    if (x.cmp || x.cmpBusy) return; x.cmpBusy = 1;
    try {
        const k = ahKey(x); const cands = AH.items.filter((y) => y.b && y.u !== x.u && ahKey(y) === k).sort((p, q) => p.p - q.p);
        await ahDec([x]); const sa = ahSig(x); if (!sa) { x.cmp = { err: 'no item data' }; return; }
        let strict = null, relaxed = null, checked = 0;
        for (let i = 0; i < cands.length && i < AH_CAP && !strict; i += 60) { const ch = cands.slice(i, i + 60); await ahDec(ch); for (const y of ch) { checked++; const sb = ahSig(y); if (!sb) continue; if (!relaxed && ahSame(sa, sb, true)) relaxed = y; if (ahSame(sa, sb, false)) { strict = y; break; } } }
        x.cmp = { strict, relaxed, checked, total: cands.length, at: AH.loaded };
    } finally { x.cmpBusy = 0; }
}
function ahFoot(x) {
    const out = ['', '\u00a78----- Lowest BIN of comparable listings (live) -----']; const f = (v) => '\u00a76' + num(v);
    const stillLoading = !AH.total || AH.loaded < (AH.lim || AH.total);
    if (x.cmp && x.cmp.at !== AH.loaded && !x.cmpBusy && stillLoading === false && x.cmp.at < (AH.lim || AH.total)) x.cmp = null; // AH finished loading since: recompute
    if (!x.cmp) { ahCompare(x); out.push('\u00a78Comparing against same-item listings... (move the mouse to refresh)'); }
    else if (x.cmp.err) out.push('\u00a78' + x.cmp.err);
    else if (x.cmp.strict) { const y = x.cmp.strict; out.push('\u00a77Comparable lowest BIN: ' + f(y.p), '\u00a78Matches stars, recomb, scrolls, reforge, gems, enchants, hot potatoes (see AH tab note)'); }
    else if (x.cmp.relaxed) { const y = x.cmp.relaxed; out.push('\u00a77No close match. Loosely comparable lowest BIN: ' + f(y.p), '\u00a78Relaxed: reforge ignored, wider tolerances. Treat as a rough guide.'); }
    else out.push('\u00a78No comparable listing found (checked ' + (x.cmp.checked || 0) + ' of ' + (x.cmp.total || 0) + ' other listings of this item)');
    if (x.cmp && !x.cmp.err && x.cmp.checked < x.cmp.total && !x.cmp.strict) out.push('\u00a78Only the ' + x.cmp.checked + ' cheapest same-item listings were checked');
    if (x.cmp?.strict || x.cmp?.relaxed) out.push('\u00a78Compared listing: /viewauction ' + (x.cmp.strict || x.cmp.relaxed).u);
    if (stillLoading) out.push('\u00a78AH still loading, number can drop');
    else if (AH.lim < AH.total) out.push('\u00a78Phone mode: only part of the AH is loaded');
    const tag = ahTag(x);
    if (tag) { const dd = cflGet('/item/price/' + encodeURIComponent(tag) + '/history/day'), ww = cflGet('/item/price/' + encodeURIComponent(tag) + '/history/week'); out.push('\u00a77Median 24h (all versions): \u00a76' + medTxt(dd, 864e5), '\u00a77Median 7d (all versions): \u00a76' + medTxt(ww, 7 * 864e5), '\u00a78(median of hourly averages, SkyCofl; ' + esc(tag) + ')'); }
    else out.push('\u00a78No SkyCofl tag for this item, no median');
    return out;
}
function bzxClick(v) {
    const [k, x] = v.split('|'); const b = STATE.bz = STATE.bz || { path: [], mode: 'direct', q: '' };
    if (k === 'psave') { const nm = (prompt('Name for this preset:', b.q || (b.path[2] ? prettyName(b.path[2]) : 'My preset')) || '').trim(); if (nm) { const pr = lsGet('presets_bz', []); pr.push({ name: nm, q: b.q, path: b.path.slice(), mode: b.mode }); lsSet('presets_bz', pr); toast('Preset saved'); } }
    if (k === 'preset') { const p = lsGet('presets_bz', [])[+x]; if (p) { b.q = p.q; b.path = p.path.slice(); b.mode = p.mode; } }
    if (k === 'pdel') { const pr = lsGet('presets_bz', []); pr.splice(+x, 1); lsSet('presets_bz', pr); }
    render();
}
function ahClick(v) {
    const a = STATE.ah, [k, x] = v.split('|');
    if (k === 'cat') { a.cat = a.cat === x ? '' : x; a.page = 0; }
    if (k === 'sort') a.sort = AH_SORT[(AH_SORT.findIndex((y) => y[0] === a.sort) + 1) % AH_SORT.length][0];
    if (k === 'type') a.type = AH_TYPE[(AH_TYPE.findIndex((y) => y[0] === a.type) + 1) % AH_TYPE.length][0];
    if (k === 'rar') a.rar = AH_R[(AH_R.indexOf(a.rar) + 1) % AH_R.length];
    if (k === 'pg') a.page = Math.max(0, a.page + (+x));
    if (k === 'loreonly') a.loreOnly = !a.loreOnly;
    if (k === 'psave') { const nm = (prompt('Name for this preset:', a.q || a.lore || 'My preset') || '').trim(); if (nm) { const pr = lsGet('presets_ah', []); pr.push({ name: nm, q: a.q, lore: a.lore, loreOnly: a.loreOnly, cat: a.cat, sort: a.sort, type: a.type, rar: a.rar, stars: a.stars || '' }); lsSet('presets_ah', pr); toast('Preset saved'); } }
    if (k === 'preset') { const p = lsGet('presets_ah', [])[+x]; if (p) Object.assign(a, { q: p.q, lore: p.lore, loreOnly: p.loreOnly, cat: p.cat, sort: p.sort, type: p.type, rar: p.rar, stars: p.stars || '' }); }
    if (k === 'pdel') { const pr = lsGet('presets_ah', []); pr.splice(+x, 1); lsSet('presets_ah', pr); }
    if (k === 'copy') { copyText('/viewauction ' + x).then((ok) => toast(ok ? 'Copied /viewauction ' + x.slice(0, 8) + '... paste it in game chat' : 'Copy failed, long-press the auction id in the tooltip')); return; }
    if (k === 'graph') { const [tag, nm] = x.split('~'); CHART = { kind: 'ah', tag, title: decodeURIComponent(nm), range: 'week' }; }
    if (k === 'all') { AH.all = true; AH.items = []; AH.loaded = 0; AH.started = false; ahLoad(); }
    if (k === 'reload') { AH.items = []; AH.loaded = 0; AH.started = false; AH.err = 0; ahLoad(); }
    if (k !== 'pg' && k !== 'graph' && k !== 'psave') a.page = 0; render();
}
function ahItemId(name) {
    if (!AH.nameId) { AH.nameId = {}; for (const [id, m] of Object.entries(RES.items)) { const n = strip(m.name).toLowerCase(); if (!(n in AH.nameId)) AH.nameId[n] = id; } }
    let n = name.replace(/[\u2726-\u2729\u272a\u272f\u2740-\u2760]+/g, '').replace(/\[Lvl \d+\]\s*/, '').trim().toLowerCase();
    const parts = n.split(' ');
    for (let i = 0; i < Math.min(3, parts.length); i++) { const k = parts.slice(i).join(' '); if (AH.nameId[k]) return AH.nameId[k]; }
    return null;
}
const ahTime = (ms) => { const m = Math.max(0, Math.round((ms - Date.now()) / 60000)); return m >= 1440 ? Math.floor(m / 1440) + 'd ' + Math.floor((m % 1440) / 60) + 'h' : m >= 60 ? Math.floor(m / 60) + 'h ' + (m % 60) + 'm' : m + 'm'; };
const AH_RC = { COMMON: '#fff', UNCOMMON: '#5f5', RARE: '#55f', EPIC: '#a0a', LEGENDARY: '#fa0', MYTHIC: '#f5f', DIVINE: '#5ff', SPECIAL: '#f55', VERY_SPECIAL: '#f55' };
const AH_STARS = [['', 'Stars: off'], ['\u272a', '\u272a (1)'], ['\u272a\u272a', '\u272a\u272a (2)'], ['\u272a\u272a\u272a', '\u272a\u272a\u272a (3)'], ['\u272a\u272a\u272a\u272a', '\u272a\u272a\u272a\u272a (4)'], ['\u272a\u272a\u272a\u272a\u272a', '5 stars (no master star)'], ['\u272a\u272a\u272a\u272a\u272a\u278a', '5 + master \u278a'], ['\u272a\u272a\u272a\u272a\u272a\u278b', '5 + master \u278b'], ['\u272a\u272a\u272a\u272a\u272a\u278c', '5 + master \u278c'], ['\u272a\u272a\u272a\u272a\u272a\u278d', '5 + master \u278d'], ['\u272a\u272a\u272a\u272a\u272a\u278e', '5 + master \u278e']];
// Effective search text: the stars go right after the typed name with exactly one space (none added if the text already ends in a space; none needed if the box is empty)
const ahEffQ = (q, st) => !st ? q : (q === '' || /\s$/.test(q)) ? q + st : q + ' ' + st;
// A star search must match the exact star count: the character after the stars may not be another star or a master-star glyph
const ahNameHas = (n, eff, st) => { const nl = n.toLowerCase(); if (!st) return nl.includes(eff); let i = nl.indexOf(eff); while (i >= 0) { const nx = nl[i + eff.length], pv = i > 0 ? nl[i - 1] : ''; if ((!nx || !/[\u272a\u278a-\u278e]/.test(nx)) && !/[\u272a\u278a-\u278e]/.test(pv)) return true; i = nl.indexOf(eff, i + 1); } return false; };
// Search match: every typed word must appear in the name (apostrophes ignored, so "necron leggings" finds "Necron's Leggings"); a star filter must equal the item's exact star run (5 stars alone never matches 5 + master).
const ahNorm = (t) => t.toLowerCase().replace(/[\u2018\u2019']/g, '');
function ahMatch(n, q, st) {
    const base = n.replace(/[\u272a\u278a-\u278e]/g, ' ');
    if (!ahNorm(q).split(/\s+/).filter(Boolean).every((w) => ahNorm(base).includes(w))) return false;
    if (!st) return true;
    const m = n.match(/\u272a+[\u278a-\u278e]?/); return !!m && m[0] === st;
}
const show0 = (L, a) => L.slice(a.page * AH_PER, (a.page + 1) * AH_PER);
function tabAh(s) {
    s.ah = s.ah || { cat: '', sort: 'low', type: 'bin', rar: 'ALL', q: '', lore: '', loreOnly: false, page: 0 }; const a = s.ah; ahLoad();
    const st = a.stars || '', q = ahEffQ(a.q, st).toLowerCase();
    if (/[\u278a-\u278e]/.test(st) && AH.lim && AH.lim < AH.total && !AH.all) setTimeout(() => { if (!AH.all) { AH.all = true; AH.items = []; AH.loaded = 0; AH.started = false; ahLoad(); } }, 0);
    if (a.seller && AH.lim && AH.lim < AH.total && !AH.all) setTimeout(() => { if (!AH.all) { AH.all = true; AH.items = []; AH.loaded = 0; AH.started = false; ahLoad(); } }, 0);
    /* master stars are rare: a partial slice hides most of them, so load every page */
    const lq = (a.lore || '').toLowerCase().trim(); const loreHit = (x) => !!lq && strip(x.l || '').toLowerCase().includes(lq);
    let L = AH.items.filter((x) => (!a.cat || x.c === a.cat) && (a.type === 'all' || (a.type === 'bin') === x.b) && (a.rar === 'ALL' || x.t === a.rar) && ahMatch(x.n, a.q, st) && (!(a.loreOnly && lq) || loreHit(x)) && (!a.seller || x.s === a.seller.uuid));
    L = a.sort === 'end' ? L.sort((x, y) => x.e - y.e) : L.sort((x, y) => (a.sort === 'low' ? x.p - y.p : y.p - x.p));
    const pages = Math.max(1, Math.ceil(L.length / AH_PER)); a.page = Math.min(a.page, pages - 1);
    const show = show0(L, a);
    for (const x of show) sellerName(x.s);
    const need = show.filter((x) => x.ib && !x.it && !x.dec); if (need.length) { for (const x of need) x.dec = 1; Promise.all(need.map(async (x) => { try { const arr = await decodeInventory({ data: x.ib }); x.it = arr[0] || null; } catch { x.it = null; } })).then(() => neuModels(need.map((x) => x.it).filter(Boolean)).catch(() => {})).then(() => { if (STATE?.tab === 'ah') render(); }); }
    const status = AH.fail ? 'Could not load auctions: ' + esc(AH.fail) : (AH.loaded < (AH.lim || AH.total) || !AH.total ? 'Loading auctions: page ' + AH.loaded + '/' + (AH.total || '?') + '...' : AH.items.length.toLocaleString() + ' active auctions' + (AH.err ? ' (' + AH.err + ' pages failed)' : '') + ', data as of ' + new Date(AH.at).toLocaleTimeString() + (AH.lim < AH.total ? '. Phone mode: only ' + AH.lim + ' of ' + AH.total + ' pages loaded to save data (about ' + Math.round(AH.lim * 2.3) + ' MB), so this is a partial slice of the AH, not the full lowest BIN. Tap Load all for everything (about 100 MB)' : ''));
    let h = '<section><h3>' + icon('Auction House') + 'Auction House</h3><p class="hint">' + status + '. Source: the public Hypixel auctions endpoint (active, unclaimed auctions only; refreshes about every minute; ended auctions are not in it). Prices: BIN = buy-it-now price, otherwise the highest bid or starting bid. Hover for lore. Item art is matched by name (reforge and star prefixes stripped), so some items show a letter tile.</p>';
    h += '<details class="hint" style="margin:6px 0"><summary>How the "comparable lowest BIN" in item hovers works</summary><p>For the hovered listing it takes every <b>other BIN listing of the same item</b> (same SkyBlock id, same pet type and rarity) and decodes each one\'s item data. A listing counts as comparable only if it matches on <b>all</b> of these: stars (including master stars), ability scrolls (the exact set, so 2 of 3 scrolls never matches 3 of 3), recombobulator, ultimate enchant (name and level), power scroll, Art of War, hot potato books (up to 10 within 2, fuming books exact), reforge, applied extras (Wood Singularity, Jalapeno, Farming for Dummies, Mana Disintegrator, enrichment, Ethermerge, Tuned Transmission, drill parts, dye, skin), Kuudra attributes (levels within 1), dungeon stat boost (within 5%), gemstones (no Perfect mismatch, at most one gem one quality off), and the rest of the enchants (each within 1 level, total difference at most 2 levels). Pets also need the same held item and skin and a level within 2 (exact at 100+). The number shown is the <b>cheapest comparable listing</b>. If none matches, a relaxed pass ignores the reforge and widens the tolerances (labelled "loosely comparable"). If that finds nothing it says so; it never falls back to "same stars or higher". It checks the cheapest 600 same-item listings at most. The tolerances are my own choices, not a published rule.</p></details>';
    h += '<div class="bzbar"><input id="ahq" placeholder="Search auctions" value="' + esc(a.q) + '" style="width:260px"><button class="tab" data-clr="ahq" title="Clear search">&#10005; Clear</button><select id="ahstars" title="Add stars to the search: they are placed one space after the item name (no extra space if you already typed one), and the star count must match exactly">' + AH_STARS.map(([v, t]) => '<option value="' + v + '"' + ((a.stars || '') === v ? ' selected' : '') + '>' + t + '</option>').join('') + '</select>' + [['sort', 'Sort: ' + AH_SORT.find((y) => y[0] === a.sort)[1]], ['type', 'Type: ' + AH_TYPE.find((y) => y[0] === a.type)[1]], ['rar', 'Rarity: ' + (a.rar === 'ALL' ? 'All' : a.rar.replace('_', ' '))], ['reload', 'Reload']].concat(AH.lim < AH.total ? [['all', 'Load all']] : []).map(([k, n]) => '<button class="tab" data-ah="' + k + '">' + n + '</button>').join('') + '</div>';
    h += '<div class="bzbar"><input id="ahseller" placeholder="Seller IGN: show only their active auctions" value="' + esc(a.sellerIn ?? a.seller?.ign ?? '') + '" style="width:300px" autocomplete="off" autocapitalize="off"><button class="tab" data-ahs="go">Show seller</button>' + (a.seller || a.sellerIn ? '<button class="tab" data-ahs="clear">&#10005; Clear seller</button>' : '') + (a.sellerErr ? '<span style="color:#f55">' + esc(a.sellerErr) + '</span>' : '') + '</div>';
    if (a.seller) { const mine = AH.items.filter((x) => x.s === a.seller.uuid), tot = mine.reduce((t, x) => t + x.p, 0); h += '<p class="hint"><b>' + esc(a.seller.ign) + '</b> (' + esc(a.seller.uuid) + '): ' + (AH.loaded < (AH.lim || AH.total) || !AH.total ? 'still loading auction pages, so the list may be incomplete. ' : '') + mine.length + ' active auction' + (mine.length === 1 ? '' : 's') + ', ' + mine.filter((x) => x.b).length + ' BIN, listed value ' + coins(tot) + ' (BIN price or highest bid; unsold, so not money they have). The category, type, rarity and search filters below still apply on top of the seller filter.</p>'; }
    const pr = lsGet('presets_ah', []);
    h += '<div class="bzbar"><input id="ahl" placeholder="Lore search (highlights matching items)" value="' + esc(a.lore || '') + '" style="width:300px"><button class="tab" data-clr="ahl" title="Clear lore search">&#10005; Clear</button><button class="tab' + (a.loreOnly ? ' on' : '') + '" data-ah="loreonly">Only matches</button>' + (lq ? '<span class="hint">' + L.filter(loreHit).length.toLocaleString() + ' of ' + L.length.toLocaleString() + ' results match, ' + show0(L, a).filter(loreHit).length + ' on this page</span>' : '') + '</div>';
    h += '<div class="bzbar"><span class="hint">Presets:</span>' + pr.map((p, i) => '<span class="chip"><a data-ah="preset|' + i + '">' + esc(p.name) + '</a><a data-ah="pdel|' + i + '" title="Delete">&#10005;</a></span>').join('') + '<button class="tab" data-ah="psave">+ Save current search</button></div>';
    h += '<div class="bzgui"><h4>Auction Browser' + (a.cat ? ' &#10142; ' + AH_CATS.find((c) => c[0] === a.cat)[1] : '') + '</h4><div class="bzgrid" style="margin-bottom:6px">' + AH_CATS.map(([k, n, ic]) => '<div class="bzslot" data-ah="cat|' + k + '" style="' + (a.cat === k ? 'outline:2px solid #ff5;' : '') + '" data-tip="' + esc('<div style="color:#fa0;font-weight:700">' + n + '</div><div style="color:#aaa">' + AH.items.filter((x) => x.c === k).length.toLocaleString() + ' auctions</div><div style="color:#ff5">Click to filter</div>') + '">' + tabIcon(ic) + '</div>').join('') + '</div>';
    h += '<div class="bzgrid ahgrid">' + show.map((x) => {
        const id = ahItemId(x.n); const real = x.it && x.it.tag ? x.it : null; const it = real ? { ...real, tag: { ...real.tag } } : id ? fakeItem(id, x.n) : { Count: 1, tag: { ExtraAttributes: { id: '?' }, display: { Name: x.n } } };
        const baseLore = real?.tag?.display?.Lore; const baseName = real?.tag?.display?.Name;
        it.tag.display = { Name: baseName || '\u00a7' + ({ COMMON: 'f', UNCOMMON: 'a', RARE: '9', EPIC: '5', LEGENDARY: '6', MYTHIC: 'd', DIVINE: 'b', SPECIAL: 'c', VERY_SPECIAL: 'c' }[x.t] || 'f') + x.n, Lore: (baseLore || (x.l || '').split('\n')).concat(['', '\u00a77Seller price: \u00a76' + num(x.p) + ' coins', '\u00a77Seller: \u00a7f' + sellerLabel(x.s), '\u00a77' + (x.b ? 'Buy it now' : 'Bids: \u00a7f' + x.bids) , '\u00a77Ends in: \u00a7e' + ahTime(x.e), '\u00a78/viewauction ' + x.u.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, '$1-$2-$3-$4-$5')]) };
        const rid = ++regN; it.__foot = () => ahFoot(x); REG.set(rid, it); const tg = ahTag(x);
        return '<div class="slot has' + (loreHit(x) ? ' hl' : '') + '" data-r="' + rid + '" data-ah="copy|' + x.u + '" title="Click to copy /viewauction" style="position:relative;cursor:pointer;width:auto;height:auto;flex-direction:column;padding:6px;gap:3px;min-height:92px;justify-content:flex-start">' + visual(it) + '<span style="font-size:11px;line-height:1.1;text-align:center;color:' + (AH_RC[x.t] || '#fff') + '">' + esc(x.n) + '</span><span style="font-size:12px;color:#fa0;font-weight:700">' + coins(x.p) + '</span><span style="font-size:10px;color:#555">' + (x.b ? 'BIN' : 'Bid') + ' &middot; ' + ahTime(x.e) + '</span><span style="font-size:10px;color:#8a93a6" title="Seller (looked up by UUID)">' + esc(sellerLabel(x.s)) + '</span>' + (tg ? '<span class="gbtn" data-ah="graph|' + esc(tg) + '~' + encodeURIComponent(x.n.replace(/[^\w \[\]\-\']/g, '')) + '" title="Price history">&#128200;</span>' : '') + '</div>';
    }).join('') + '</div>' + (CHART && CHART.kind === 'ah' ? chartHtml() : '');
    h += '<div style="display:flex;gap:8px;align-items:center;margin-top:8px;color:#c9ccd3"><button class="tab" data-ah="pg|-1">&larr; Previous</button><span>Page ' + (a.page + 1) + ' / ' + pages + ' (' + L.length.toLocaleString() + ' results)</span><button class="tab" data-ah="pg|1">Next &rarr;</button></div></div></section>';
    return h;
}

// ---- Money & Dailies. Stage 1: stats and daily states straight from the API. Day stamps are UTC days since epoch; the real reset time is UNVERIFIED.
const prettyKey = (k) => String(k).replace(/^toggle_/, '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
const todayStamp = () => Math.floor(Date.now() / 864e5);
const dayOf = (st) => new Date(st * 864e5).toISOString().slice(0, 10);
const when = (ms) => ms ? new Date(ms).toLocaleString() : 'never';
const mrow = (name, val, detail, tip) => '<div class="row"' + (tip ? ' data-tip="' + esc(tip) + '"' : '') + '><span class="name">' + name + '</span><span class="val">' + val + '</span><span class="detail">' + (detail || '') + '</span></div>';
function dailyState(stamp, count, cap) { const t = todayStamp(); const fresh = stamp === t; return { fresh, n: fresh ? count : 0, ready: (fresh ? count : 0) < cap, note: fresh ? 'today (day ' + stamp + ')' : 'last recorded day ' + stamp + ' (' + dayOf(stamp) + '), so 0 today by the stamp' }; }

// ---- HotM / HotF tree GUI. Layout, max levels, powder types, cost and effect formulas: NEU-REPO constants/hotmlayout.json and hotflayout.json (the formulas are small lisp expressions, evaluated below).
// Cross-check: max levels for the 35 HotM perks that SkyCrypt's src/constants/hotm.js also lists match NEU exactly. Upgrade cost follows SkyCrypt: cost = f(current level) as NEU writes it.
// Not verifiable: prerequisite links between nodes (NEU has none), so "locked" here only means level 0, not "cannot be unlocked yet". Peak of the Mountain tier (potm) is not read from the API and is assumed 0.
const TREES = { hotm: null, hotf: null };
Promise.all([fetch('hotm-layout.json').then((r) => r.json()), fetch('hotf-layout.json').then((r) => r.json())]).then(([a, b]) => { TREES.hotm = a; TREES.hotf = b; if (STATE?.tab === 'overview') render(); }).catch(() => { TREES.err = true; });
function lispParse(src) { const t = String(src).match(/"[^"]*"|\(|\)|'|[^\s()']+/g) || []; let i = 0; const rd = () => { const x = t[i++]; if (x === '(') { const l = []; while (t[i] !== ')') l.push(rd()); i++; return l; } if (x === "'") return rd(); if (x[0] === '"') return { s: x.slice(1, -1) }; if (x[0] === ':') return { k: x.slice(1) }; if (!isNaN(Number(x))) return Number(x); return x; }; return rd(); }
function lispEval(e, env, fns) {
    if (typeof e === 'number') return e; if (e.s !== undefined) return e.s; if (e.k !== undefined) return e.k;
    if (typeof e === 'string') { if (e === 'true') return true; if (e === 'false') return false; if (e in env) return env[e]; return e; }
    const [h, ...a] = e; const ev = (x) => lispEval(x, env, fns);
    switch (h) {
        case 'if': return ev(a[0]) ? ev(a[1]) : (a[2] !== undefined ? ev(a[2]) : ''); case 'lt': return ev(a[0]) < ev(a[1]); case 'gt': return ev(a[0]) > ev(a[1]); case '=': return ev(a[0]) === ev(a[1]);
        case '+': return a.reduce((s, x) => s + ev(x), 0); case '*': return a.reduce((s, x) => s * ev(x), 1); case '-': return a.length === 1 ? -ev(a[0]) : ev(a[0]) - ev(a[1]); case '/': return ev(a[0]) / ev(a[1]);
        case 'pow': return Math.pow(ev(a[0]), ev(a[1])); case 'round': return Math.round(ev(a[0])); case 'floor': return Math.floor(ev(a[0])); case 'list.new': return a.map(ev); case 'list.at': return ev(a[0])[ev(a[1])];
        default: { const f = fns[h]; if (!f) throw new Error('lisp: ' + h); const env2 = { ...env }; f.params.forEach((p, k) => { env2[p] = ev(a[k]); }); return lispEval(f.body, env2, fns); }
    }
}
function lispFns(prelude) { const fns = {}; for (const p of prelude) { const d = lispParse(p); if (d[0] === 'defun') fns[d[1]] = { params: d[2], body: d[3] }; } return fns; }
const lispTry = (src, env, fns) => { try { return lispEval(lispParse(src), env, fns); } catch (e) { return null; } };
const fmtN = (v) => typeof v === 'number' ? (Number.isInteger(v) ? v.toLocaleString() : String(Math.round(v * 100) / 100)) : String(v ?? '');
function treeNodeTip(T, fns, id, pk, level, extra) {
    const max = pk.maxLevel, shown = Math.max(level, 1); const env = { level: shown, level0: level, maxLevel: max, potm: 0 };
    const col = level >= max ? 'a' : level > 0 ? 'a' : 'c'; let out = '\u00a7' + col + pk.name + (pk.isAbility ? ' \u00a76(Ability)' : '') + '\n\u00a77Level ' + level + '\u00a78/' + max + (level === 0 ? ' \u00a7c(not unlocked)' : level >= max ? ' \u00a7a(MAXED)' : '') + '\n';
    const vals = { stat: pk.stat ? lispTry(pk.stat, env, fns) : null }; for (const k of Object.keys(pk)) if (/^stat[A-Z]/.test(k)) vals[k] = lispTry(pk[k], env, fns);
    const sub = (l) => l.replace(/\{(\w+)\}/g, (m, k) => k === 'level' ? String(shown) : k in vals ? fmtN(vals[k]) : m);
    for (const l of pk.lore || []) { if (typeof l === 'string') out += '\n' + sub(l); else if (!l.onlyIf || lispTry(l.onlyIf, env, fns)) out += '\n' + sub(l.text); }
    if (level < max) {
        const pw = typeof pk.powder === 'string' && pk.powder[0] === '(' ? lispTry(pk.powder, { ...env, level }, fns) : pk.powder; const cost = pk.cost ? lispTry(pk.cost, { ...env, level }, fns) : null;
        const line = T.powders?.[pw]?.costLine;
        out += '\n\n' + (cost !== null && cost !== '' && line ? line.replace('{cost}', fmtN(Math.floor(cost))) : '\u00a77Cost: \u00a78not in source for this node');
    }
    out += '\n\n\u00a78Source: NEU-REPO layout. Prerequisites not verified.';
    return out + (extra || '');
}
function treeGui(which, nodes, whichLabel) {
    const D = TREES[which]; if (!D) return TREES.err ? '<p class="empty">Could not load the tree layout.</p>' : '<p class="hint">Loading tree layout...</p>';
    const T = D[which], fns = lispFns(D.prelude), perks = T.perks, ids = Object.keys(perks);
    const maxY = Math.max(...ids.map((i) => perks[i].y)), maxX = Math.max(...ids.map((i) => perks[i].x));
    const itemOf = (pk, level) => { const r = lispTry(pk.item, { level0: level, maxLevel: pk.maxLevel, level, potm: 0 }, fns); return typeof r === 'string' ? r.toLowerCase() : 'barrier'; };
    const at = {}; ids.forEach((i) => { at[pk_key(perks[i])] = i; }); function pk_key(p) { return p.x + ',' + p.y; }
    let h = '<div class="tgrid" style="grid-template-columns:repeat(' + (maxX + 1) + ',56px)">';
    for (let y = maxY; y >= 0; y--) for (let x = 0; x <= maxX; x++) {
        const id = at[x + ',' + y]; if (!id) { h += '<div class="tcell empty"></div>'; continue; }
        const pk = perks[id], lv = Number(nodes[id] || 0), f = itemOf(pk, lv);
        const cands = ['item/' + f, 'block/' + f, 'block/' + f + '_side', 'block/' + f + '_top', 'block/' + f.replace(/_(button|sapling)$/, '_planks')].map(texUrl);
        h += '<div class="tcell ' + (lv >= pk.maxLevel ? 'max' : lv > 0 ? 'on' : 'off') + (pk.isAbility ? ' abil' : '') + '" data-tip="' + esc(mc(treeNodeTip(T, fns, id, pk, lv)).replace(/\n/g, '<br>')) + '">' + imgTag(cands, { ini: pk.name[0], col: '#888', id }) + '<span class="tlv">' + (lv > 0 ? lv : '') + '</span></div>';
    }
    h += '</div>';
    const un = Object.keys(nodes).filter((k) => !k.startsWith('toggle_') && !perks[k] && nodes[k]);
    if (un.length) h += '<p class="hint">Nodes in your data that the layout source does not have: ' + un.map((k) => esc(prettyKey(k)) + ' ' + nodes[k]).join(', ') + '.</p>';
    return h;
}

// ---- Networth. Method = SkyHelper networth (github.com/Altpapier/skyhelper-networth, MIT), which SkyCrypt also uses: base item price + each modifier priced at a fraction ("application worth") of its market price.
// Prices = SkyHelperBot/Prices pricesV2.json (third party, community maintained, not Hypixel). Multipliers and rules below are copied from that library's source files. PARTIAL port: see NW_NOT_PORTED.
const NW_URL = 'https://raw.githubusercontent.com/SkyHelperBot/Prices/main/pricesV2.json';
let NWP = null, NWP_ERR = null, NWP_AT = null;
function nwLoad() { if (NWP || NWP_ERR || nwLoad.p) return; nwLoad.p = fetch(NW_URL).then((r) => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))).then((d) => { NWP = d; NWP_AT = new Date(); }).catch((e) => { NWP_ERR = String(e); }).then(() => { if (STATE?.tab === 'nw' || STATE?.tab === 'money' || STATE?.tab === 'pets') { STATE.nw = null; render(); } }); }
const NW_AW = { silex: 0.75, essence: 0.75, enchantmentUpgrades: 0.8, recombobulator: 0.8, enchantments: 0.85, masterStar: 1, gemstone: 1, hotPotatoBook: 1, fumingPotatoBook: 0.6, reforge: 1 };
const NW_ENW = { COUNTER_STRIKE: 0.2, BIG_BRAIN: 0.35, ULTIMATE_INFERNO: 0.35, OVERLOAD: 0.35, ULTIMATE_SOUL_EATER: 0.35, ULTIMATE_FATAL_TEMPO: 0.65 };
const NW_BLOCK = { BONE_BOOMERANG: ['OVERLOAD', 'POWER', 'ULTIMATE_SOUL_EATER'], DEATH_BOW: ['OVERLOAD', 'POWER', 'ULTIMATE_SOUL_EATER'], GARDENING_AXE: ['REPLENISH'], GARDENING_HOE: ['REPLENISH'], ADVANCED_GARDENING_AXE: ['REPLENISH'], ADVANCED_GARDENING_HOE: ['REPLENISH'] };
const NW_STACKING = ['EXPERTISE', 'COMPACT', 'ABSORB', 'CULTIVATING', 'CHAMPION', 'HECATOMB', 'TOXOPHILITE'];
const NW_MS = ['FIRST_MASTER_STAR', 'SECOND_MASTER_STAR', 'THIRD_MASTER_STAR', 'FOURTH_MASTER_STAR', 'FIFTH_MASTER_STAR'];
const NW_RECOMB_CATS = ['ACCESSORY', 'NECKLACE', 'GLOVES', 'BRACELET', 'BELT', 'CLOAK', 'VACUUM'];
const NW_RECOMB_IDS = ['DIVAN_HELMET', 'DIVAN_CHESTPLATE', 'DIVAN_LEGGINGS', 'DIVAN_BOOTS', 'FERMENTO_HELMET', 'FERMENTO_CHESTPLATE', 'FERMENTO_LEGGINGS', 'FERMENTO_BOOTS', 'SHADOW_ASSASSIN_CLOAK', 'STARRED_SHADOW_ASSASSIN_CLOAK'];
const NW_SLOTS = ['COMBAT', 'OFFENSIVE', 'DEFENSIVE', 'MINING', 'UNIVERSAL', 'CHISEL'];
const NW_TURBO = [{ i: 'TURBO_GOURD', t: 6, once: 1 }, { i: 'ENCHANTED_TURBO_GOURD', t: 7, once: 1 }];
const NW_UP = { SCAVENGER: [{ i: 'GOLDEN_BOUNTY', t: 6 }], PESTERMINATOR: [{ i: 'PESTHUNTING_GUIDE', t: 6 }], LUCK_OF_THE_SEA: [{ i: 'GOLD_BOTTLE_CAP', t: 7 }], PISCARY: [{ i: 'TROUBLED_BUBBLE', t: 7 }], FRAIL: [{ i: 'SEVERED_PINCER', t: 7 }], SPIKED_HOOK: [{ i: 'OCTOPUS_TENDRIL', t: 7 }], CHARM: [{ i: 'CHAIN_END_TIMES', t: 6 }], SMITE: [{ i: 'SEVERED_HAND', t: 7 }], ENDER_SLAYER: [{ i: 'ENDSTONE_IDOL', t: 7 }], BANE_OF_ARTHROPODS: [{ i: 'ENSNARED_SNAIL', t: 7 }], VENOMOUS: [{ i: 'FATEFUL_STINGER', t: 7 }], THORNS: [{ i: 'PRICKLY_CREEPER', t: 4 }], SCUBA: [{ i: 'VIBRANT_CORAL', t: 6 }], FOREST_PLEDGE: [{ i: 'WATER_HYACINTH', t: 6 }], KARMA: [{ i: 'FORESTS_FAVOR', t: 6 }], STEALTH: [{ i: 'DISTANT_ECHO', t: 6 }], BUTCHER: [{ i: 'NATURE_SPIRIT', t: 7 }], CRITICAL: [{ i: 'POINTY_EYE', t: 7 }] };
['WHEAT', 'CARROT', 'POTATO', 'PUMPKIN', 'MELON', 'MUSHROOMS', 'COCOA', 'CACTI', 'CANE', 'WARTS', 'SUNFLOWER', 'MOONFLOWER', 'ROSE'].forEach((c) => { NW_UP['TURBO_' + c] = NW_TURBO; });
const NW_REFORGES_URL = 'https://raw.githubusercontent.com/Altpapier/skyhelper-networth/HEAD/constants/reforges.js';
let NW_REF = null; fetch(NW_REFORGES_URL).then((r) => r.text()).then((t) => { const m = t.match(/const REFORGES = (\{[\s\S]*?\n\});/); if (m) NW_REF = Function('return (' + m[1] + ')')(); }).catch(() => { });
const NW_NOT_PORTED = 'Prestige items (only used when the item has no price of its own), Shen\'s Auction, Midas weapons, Pickonimbus, Avarice coins, duplicate-modifier removal for Safari Belt';
function nwStar(P, ups, calc) { let tot = 0; ups.forEach((u, idx) => { for (const c of (Array.isArray(u) ? u : [u])) { const pr = c.essence_type ? P['ESSENCE_' + c.essence_type] : P[c.item_id]; if (!pr) continue; const v = (c.amount || 0) * pr * (c.essence_type ? NW_AW.essence : 1); tot += v; calc.push({ t: 'Star ' + (idx + 1), id: c.essence_type ? c.essence_type + ' essence' : c.item_id, p: v }); } }); return tot; }
const NW_ENRICH = ['CRITICAL_CHANCE', 'CRITICAL_DAMAGE', 'DEFENSE', 'HEALTH', 'INTELLIGENCE', 'MAGIC_FIND', 'WALK_SPEED', 'STRENGTH', 'ATTACK_SPEED', 'FEROCITY', 'SEA_CREATURE_CHANCE'].map((x) => 'TALISMAN_ENRICHMENT_' + x);
const NW_TIERS = ['COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY', 'MYTHIC', 'DIVINE', 'SPECIAL', 'VERY_SPECIAL', 'ULTIMATE'];
// Counted-item handlers from skyhelper-networth/calculators/handlers, constants from constants/applicationWorth.js
const NW_COUNTED = [['sack_pss', 'POCKET_SACK_IN_A_SACK', 0.7], ['wood_singularity_count', 'WOOD_SINGULARITY', 0.5], ['jalapeno_count', 'JALAPENO_BOOK', 0.8], ['polarvoid', 'POLARVOID_BOOK', 1], ['farming_for_dummies_count', 'FARMING_FOR_DUMMIES', 0.5], ['mana_disintegrator_count', 'MANA_DISINTEGRATOR', 0.8], ['tuned_transmission', 'TRANSMISSION_TUNER', 0.7], ['art_of_war_count', 'THE_ART_OF_WAR', 0.6], ['artOfPeaceApplied', 'THE_ART_OF_PEACE', 0.8], ['levelable_overclocks', 'OVERCLOCKER_3000', 0.9]];
function nwExtra(ea, P, add, id, nc) {
    const arr = (v) => Array.isArray(v) ? v : (v && typeof v === 'object' ? Object.values(v) : []);
    for (const sc of arr(ea.ability_scroll)) add('Ability scroll', sc, (P[String(sc).toUpperCase()] ?? 0) * 1);
    if (ea.power_ability_scroll) add('Gemstone power scroll', ea.power_ability_scroll, (P[ea.power_ability_scroll] ?? 0) * 0.5);
    for (const [k, pid, w] of NW_COUNTED) { const n = Number(ea[k]); if (n > 0) add(pid, 'x' + n, (P[pid] ?? 0) * n * w); }
    if (ea.divan_powder_coating > 0) add('Divan powder coating', 'DIVAN_POWDER_COATING', (P.DIVAN_POWDER_COATING ?? 0) * 0.8);
    if (ea.talisman_enrichment) { const mn = Math.min(...NW_ENRICH.map((x) => P[x] ?? Infinity)); if (mn !== Infinity) add('Enrichment', String(ea.talisman_enrichment).toUpperCase(), mn * 0.5); }
    if (ea.dye_item && !nc) add('Dye', ea.dye_item, (P[String(ea.dye_item).toUpperCase()] ?? 0) * 0.9);
    if (!nc && ea.runes && typeof ea.runes === 'object' && !String(id).startsWith('RUNE')) { const e = Object.entries(ea.runes)[0]; if (e) { const rid = 'RUNE_' + e[0] + '_' + e[1]; if (P[rid]) add('Rune', rid, P[rid] * 0.6); } }
    for (const t of ['drill_part_upgrade_module', 'drill_part_fuel_tank', 'drill_part_engine']) if (ea[t]) add('Drill part', String(ea[t]).toUpperCase(), (P[String(ea[t]).toUpperCase()] ?? 0) * 1);
    for (const t of ['line', 'hook', 'sinker']) if (ea[t]?.part) add('Rod part', String(ea[t].part).toUpperCase(), (P[String(ea[t].part).toUpperCase()] ?? 0) * 1);
    if (ea.ethermerge) add('Etherwarp conduit', 'ETHERWARP_CONDUIT', (P.ETHERWARP_CONDUIT ?? 0) * 1);
    if (id === 'PULSE_RING' && ea.thunder_charge > 0) { const n = Math.floor(Math.min(ea.thunder_charge, 5000000) / 50000); add('Thunder charge', 'THUNDER_IN_A_BOTTLE x' + n, (P.THUNDER_IN_A_BOTTLE ?? 0) * n * 0.8); }
    if (arr(ea.new_year_cake_bag_years).length) add('New Year cakes', 'cakes', arr(ea.new_year_cake_bag_years).reduce((t, y) => t + (P['NEW_YEAR_CAKE_' + y] ?? 0), 0));
    if (ea.booster_tiers && Object.keys(ea.booster_tiers).length) for (const [b, tier] of Object.entries(ea.booster_tiers)) { const ids = [b.toUpperCase() + '_BOOSTER']; for (let t = 0; t < tier - 1; t++) ids.push(b.toUpperCase() + '_BOOSTER_' + NW_TIERS[t + 1]); for (let bid of ids) { let p = P[bid] ?? 0; if (!p && bid.endsWith('_BOOSTER')) { bid += '_COMMON'; p = P[bid] ?? 0; } if (p) add('Booster', bid, p * 0.8); } }
    else for (const b of arr(ea.boosters)) { const bid = String(b).toUpperCase() + '_BOOSTER'; if (P[bid]) add('Booster', bid, P[bid] * 0.8); }
}
function nwItem(it, P, nc) {
    const ea = it?.tag?.ExtraAttributes; if (!ea || !ea.id || !it.tag.display?.Name) return null;
    if (ea.petInfo) { try { const pd = JSON.parse(ea.petInfo); const r = nwPet(pd, P, nc); if (r) return r; } catch { } }
    let id = ea.id; const meta = RES.items[id] || {}; const calc = []; let price = 0; const cnt = it.Count || 1;
    const hasRunes = ea.runes && Object.keys(ea.runes).length > 0, isRune = (id === 'RUNE' || id === 'UNIQUE_RUNE') && hasRunes;
    // Item id used for the base price: same order as skyhelper-networth getItemId
    if (ea.skin && !nc && P[id + '_SKINNED_' + ea.skin] > (P[id] ?? 0)) id = id + '_SKINNED_' + ea.skin;
    else if (id === 'PARTY_HAT_SLOTH' && ea.party_hat_emoji && P[id + '_' + String(ea.party_hat_emoji).toUpperCase()]) id = id + '_' + String(ea.party_hat_emoji).toUpperCase();
    else if (isRune && !nc) { const [rt, rl] = Object.entries(ea.runes)[0]; id = ('RUNE_' + rt + '_' + rl).toUpperCase(); }
    else if (id === 'NEW_YEAR_CAKE') id = 'NEW_YEAR_CAKE_' + ea.new_years_cake;
    else if (['PARTY_HAT_CRAB', 'PARTY_HAT_CRAB_ANIMATED', 'BALLOON_HAT_2024', 'BALLOON_HAT_2025'].includes(id) && ea.party_hat_color) id = id + '_' + String(ea.party_hat_color).toUpperCase();
    else if (id === 'DCTR_SPACE_HELM' && ea.edition !== undefined) id = 'DCTR_SPACE_HELM_EDITIONED';
    else if (id === 'CREATIVE_MIND' && !ea.edition) id = 'CREATIVE_MIND_UNEDITIONED';
    else if (id === 'ANCIENT_ELEVATOR' && ea.edition !== undefined) id = 'ANCIENT_ELEVATOR_EDITIONED';
    else if (ea.is_shiny && P[id + '_SHINY']) id += '_SHINY';
    else if (id.startsWith('STARRED_') && !P[id] && P[id.slice(8)]) id = id.slice(8);
    if ((id === 'RUNE' || id === 'UNIQUE_RUNE') && !isRune) return null;
    const lore0 = it.tag.display.Lore || [], name0 = it.tag.display.Name.replace(/\u00a7[0-9a-fk-or]/gi, '');
    const cosmetic = meta.category === 'COSMETIC' || String(lore0.at(-1) || '').includes('COSMETIC') || (id + name0).toUpperCase().includes('DYE') || (id + name0).toUpperCase().includes('SKIN') || meta.category === 'MEMENTO' || ['ANCIENT_ELEVATOR', 'BEDROCK', 'CREATIVE_MIND', 'DCTR_SPACE_HELM', 'DEAD_BUSH_OF_LOVE', 'DUECES_BUILDER_CLAY', 'GAME_BREAKER', 'POTATO_BASKET'].includes(ea.id) || isRune;
    if (nc && cosmetic) return null;
    const soul = !!(ea.donated_museum || lore0.includes('\u00a78\u00a7l* \u00a78Co-op Soulbound \u00a78\u00a7l*') || lore0.includes('\u00a78\u00a7l* \u00a78Soulbound \u00a78\u00a7l*')); let soulPart = 0;
    let base = (P[id] ?? 0) * cnt; const ench = ea.enchantments || {}; const upl = Math.max(parseInt(String(ea.dungeon_item_level ?? 0).replace(/\D/g, '')) || 0, parseInt(String(ea.upgrade_level ?? 0).replace(/\D/g, '')) || 0);
    const add = (t, i, p) => { if (p) { price += p; calc.push({ t, id: i, p }); } };
    if (ea.id === 'ENCHANTED_BOOK') { const ks = Object.keys(ench), single = ks.length === 1; let e = 0; for (const [n, v] of Object.entries(ench)) { const pr = P['ENCHANTMENT_' + n.toUpperCase() + '_' + v]; if (!pr) continue; const w = pr * (single ? 1 : NW_AW.enchantments); e += w; calc.push({ t: 'Enchant', id: n + ' ' + v, p: w }); } if (e) base = e; }
    else {
        const applied = new Set();
        for (let [n, v] of Object.entries(ench)) {
            n = n.toUpperCase(); if (NW_BLOCK[ea.id]?.includes(n)) continue; if (n === 'SCAVENGER' && v === 5) continue; if (NW_STACKING.includes(n)) v = 1;
            if (n === 'EFFICIENCY' && v >= 6 && !['PROMISING_SPADE', 'PROMISING_AXE'].includes(ea.id)) { const el = v - (ea.id === 'STONK_PICKAXE' ? 6 : 5); if (el > 0) add('Silex', 'SIL_EX x' + el, (P.SIL_EX ?? 0) * el * NW_AW.silex); }
            for (const u of NW_UP[n] || []) if (v >= u.t && (!u.once || !applied.has(u.i))) { add('Enchant upgrade', u.i, (P[u.i] ?? 0) * NW_AW.enchantmentUpgrades); if (u.once) applied.add(u.i); }
            add('Enchant', n + ' ' + v, (P['ENCHANTMENT_' + n + '_' + v] ?? 0) * (NW_ENW[n] || NW_AW.enchantments));
        }
    }
    if (ea.hot_potato_count > 0) { const c = Number(ea.hot_potato_count), h = Math.min(c, 10); add('Hot potato book', 'x' + h, (P.HOT_POTATO_BOOK ?? 0) * h * NW_AW.hotPotatoBook); if (c > 10) add('Fuming potato book', 'x' + (c - 10), (P.FUMING_POTATO_BOOK ?? 0) * (c - 10) * NW_AW.fumingPotatoBook); }
    { const lore = it.tag.display.Lore || [], last = lore.length ? lore[lore.length - 1] : ''; const hasE = Object.keys(ench).length > 0, allow = NW_RECOMB_CATS.includes(meta.category) || NW_RECOMB_IDS.includes(ea.id), acc = /ACCESSORY|HATCESSORY/.test(last);
        if (ea.rarity_upgrades > 0 && !ea.item_tier && (hasE || allow || acc)) add('Recombobulator', 'RECOMBOBULATOR_3000', (P.RECOMBOBULATOR_3000 ?? 0) * (ea.id === 'BONE_BOOMERANG' ? NW_AW.recombobulator * 0.5 : NW_AW.recombobulator)); }
    const gs = meta.gemstone_slots;
    if (ea.gems && Object.keys(ea.gems).length && gs?.length) { const g = JSON.parse(JSON.stringify(ea.gems)); const gems = [], unl = [];
        gs.forEach((slot) => { if (slot.costs && g.unlocked_slots) { const k = g.unlocked_slots.findIndex((t) => t.startsWith(slot.slot_type)); if (k > -1) { unl.push(slot.slot_type); g.unlocked_slots.splice(k, 1); } } if (!slot.costs) unl.push(slot.slot_type); const key = Object.keys(g).find((k) => k.startsWith(slot.slot_type) && !k.endsWith('_gem') && k !== 'unlocked_slots'); if (key) { const type = NW_SLOTS.includes(slot.slot_type) ? g[key + '_gem'] : slot.slot_type; gems.push({ type, tier: g[key] instanceof Object ? g[key].quality : g[key] }); delete g[key]; if (slot.costs && !g.unlocked_slots) unl.push(slot.slot_type); } });
        const isDivan = /^DIVAN_(HELMET|CHESTPLATE|LEGGINGS|BOOTS|PENDANT)$/.test(ea.id), isKuudra = /^((HOT|FIERY|BURNING|INFERNAL)_)?(AURORA|CRIMSON|TERROR|HOLLOW|FERVOR)_(HELMET|CHESTPLATE|LEGGINGS|BOOTS)$/.test(ea.id);
        if (isDivan || isKuudra) { const left = JSON.parse(JSON.stringify(gs)); for (const us of unl) { const k = left.findIndex((x) => x.slot_type === us); if (k < 0) continue; let t = 0; for (const c of left[k].costs || []) { if (c.type === 'COINS') t += c.coins; else if (c.type === 'ITEM') t += (P[String(c.item_id).toUpperCase()] ?? 0) * c.amount; } add('Gem slot', us, t * (isDivan ? 0.9 : 0.6)); left.splice(k, 1); } }
        for (const x of gems) add('Gemstone', x.tier + ' ' + x.type, (P[(x.tier + '_' + x.type + '_GEM').toUpperCase()] ?? 0) * NW_AW.gemstone); }
    if (ea.modifier && meta.category !== 'ACCESSORY' && NW_REF?.[ea.modifier]) add('Reforge', NW_REF[ea.modifier], (P[NW_REF[ea.modifier]] ?? 0) * NW_AW.reforge);
    if (meta.upgrade_costs?.length > 5 || (meta.upgrade_costs?.length && upl > 0)) { /* essence stars below */ }
    if (meta.upgrade_costs?.length > 0 && upl > 0) { const t0 = calc.length; const tot = nwStar(P, meta.upgrade_costs.slice(0, upl), calc); price += tot; }
    if (meta.upgrade_costs && upl > 5 && meta.upgrade_costs.length <= 5) for (let k = 0; k < Math.min(upl - 5, 5); k++) add('Master star', NW_MS[k], (P[NW_MS[k]] ?? 0) * NW_AW.masterStar);
    nwExtra(ea, P, add, id, nc);
    if (ea.skin && !ea.id.includes(ea.skin) && soul && !nc && P[ea.skin]) add('Soulbound skin', ea.skin, P[ea.skin] * 0.8);
    for (const t of ['line', 'hook', 'sinker']) if (ea[t]?.part && ea[t].donated_museum) soulPart += (P[String(ea[t].part).toUpperCase()] ?? 0);
    return { name: name0, id: ea.id, price: base + price, base, count: cnt, calc, priced: !!P[id], soulbound: soul, sp: soulPart, cosmetic, it };
}
const NW_PLEVELS = [
    100, 110, 120, 130, 145, 160, 175, 190, 210, 230, 250, 275, 300, 330, 360, 400, 440, 490, 540, 600, 660, 730, 800, 880, 960, 1050, 1150, 1260, 1380, 1510, 1650, 1800,
    1960, 2130, 2310, 2500, 2700, 2920, 3160, 3420, 3700, 4000, 4350, 4750, 5200, 5700, 6300, 7000, 7800, 8700, 9700, 10800, 12000, 13300, 14700, 16200, 17800, 19500,
    21300, 23200, 25200, 27400, 29800, 32400, 35200, 38200, 41400, 44800, 48400, 52200, 56200, 60400, 64800, 69400, 74200, 79200, 84700, 90700, 97200, 104200, 111700,
    119700, 128200, 137200, 146700, 156700, 167700, 179700, 192700, 206700, 221700, 237700, 254700, 272700, 291700, 311700, 333700, 357700, 383700, 411700, 441700,
    476700, 516700, 561700, 611700, 666700, 726700, 791700, 861700, 936700, 1016700, 1101700, 1191700, 1286700, 1386700, 1496700, 1616700, 1746700, 1886700, 1886700,
    1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700,
    1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700,
    1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700,
    1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700,
    1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700,
    1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700, 1886700,
];
const NW_ROFF = { COMMON: 0, UNCOMMON: 6, RARE: 11, EPIC: 16, LEGENDARY: 20, MYTHIC: 20, SPECIAL: 16, VERY_SPECIAL: 20 };
const NW_XP100 = Object.fromEntries(Object.entries(NW_ROFF).map(([r, o]) => [r, NW_PLEVELS.slice(o, o + 99).reduce((a, b) => a + b, 0)]));
// Pet pricing from skyhelper-networth/calculators/PetNetworthCalculator.js + helpers/PetNetworthHelper.js + handlers/Pet*.js
function nwPet(pd, P, nc) {
    if (!pd || pd.type === undefined || pd.tier === undefined || pd.exp === undefined) return null;
    const tier = NW_TIERS.indexOf(pd.tier), boosted = pd.heldItem === 'PET_ITEM_TIER_BOOST' && pd.type !== 'PHOENIX' ? tier + 1 : tier, bname = NW_TIERS[boosted];
    const maxL = { GOLDEN_DRAGON: 200, JADE_DRAGON: 200, ROSE_DRAGON: 200 }[pd.type] || 100, off = NW_ROFF[pd.type === 'BINGO' ? 'COMMON' : bname], pl = NW_PLEVELS.slice(off, off + maxL - 1);
    let level = 1, tot = 0; for (let i = 0; i < maxL; i++) { tot += pl[i]; if (tot > pd.exp) break; level++; } level = Math.min(level, maxL);
    const xpMax = pl.reduce((a, b) => a + b, 0), xpMax100 = NW_XP100[bname];
    const baseId = pd.tier + '_' + pd.type, skinU = pd.skin && !nc, pid = baseId + (skinU ? '_SKINNED_' + pd.skin : '');
    const bp = { L1: P['LVL_1_' + baseId] ?? 0, L100: P['LVL_100_' + baseId] ?? 0, L200: P['LVL_200_' + baseId] ?? 0 };
    const pp = skinU ? { L1: Math.max(P['LVL_1_' + pid] ?? 0, bp.L1), L100: Math.max(P['LVL_100_' + pid] ?? 0, bp.L100), L200: Math.max(P['LVL_200_' + pid] ?? 0, bp.L200) } : bp;
    let base = level <= 100 ? pp.L100 : (pp.L200 || pp.L100);
    if (level < 100 && xpMax) { const f = (pp.L100 - pp.L1) / xpMax100; if (f) base = f * pd.exp + pp.L1; }
    if (level > 100 && level < 200) { const f = (pp.L200 - pp.L100) / 100; if (f) base = f * Number(String(level).slice(1)) + pp.L100; }
    const calc = []; let price = 0; const add = (t, i, p) => { if (p) { price += p; calc.push({ t, id: i, p }); } };
    if (pd.heldItem) add('Pet item', pd.heldItem, (P[pd.heldItem] ?? 0) * 1);
    const sb = ['GRANDMA_WOLF', 'KUUDRA', 'BINGO'].includes(pd.type);
    if (pd.skin && sb && P['PET_SKIN_' + pd.skin]) add('Soulbound pet skin', pd.skin, P['PET_SKIN_' + pd.skin] * 0.8);
    if (pd.type === 'PRECURSOR_DRONE') for (const [k, v] of Object.entries(pd.extra || {})) if (k.endsWith('_mod') && v) { const iid = k.slice(0, -4).toUpperCase(); if (P[iid]) add('Drone mod', iid, P[iid]); }
    if (pd.candyUsed > 0 && !['ENDER_DRAGON', 'GOLDEN_DRAGON', 'SCATHA', 'JADE_DRAGON', 'ROSE_DRAGON'].includes(pd.type) && (pd.exp - pd.candyUsed * 1000000) < xpMax) add('Pet candy', 'x' + pd.candyUsed, -Math.min(base * (1 - 0.65), level === 100 ? 5000000 : 2500000));
    const nm = (x) => x.toLowerCase().replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    const name = '[Lvl ' + level + '] ' + nm(bname + ' ' + ({ TYRANNOSAURUS: 'T-Rex', FRACTURED_MONTEZUMA_SOUL: 'Montezuma' }[pd.type] || pd.type)) + (pd.skin ? ' \u2726' : '');
    return { name, id: pd.type, price: base + price, base, count: 1, calc, priced: base > 0, soulbound: sb, cosmetic: !!pd.skin, sp: 0, pet: pd, it: { Count: 1, tag: { display: { Name: '\u00a76' + name, Lore: [] }, ExtraAttributes: { id: 'PET', petInfo: JSON.stringify(pd) } } } };
}
function nwCompute(s) {
    // One pass computes the normal price, the non-cosmetic price (skyhelper-networth getNonCosmeticNetworth) and the unsoulbound part per item
    const P = NWP, me = s.me, inv = me.inventory || {}; const cats = {}; const unpriced = [];
    const fin = (c, r, rn) => { r.ncPrice = rn ? rn.price : 0; r.cosPart = r.price - r.ncPrice; r.unsoul = r.soulbound ? 0 : r.price - (r.sp || 0); c.total += r.price; c.nc += r.ncPrice; c.unsoul += r.unsoul; c.items.push(r); };
    const add = (cat, items) => { const c = cats[cat] || (cats[cat] = { total: 0, nc: 0, unsoul: 0, items: [], n: 0 }); for (const it of items) { if (!it) continue; const r = nwItem(it, P, false); if (!r) continue; c.n++; if (!r.priced && !r.price) { unpriced.push(r.name); continue; } fin(c, r, nwItem(it, P, true)); } };
    add('Armor', s.armor); add('Equipment', [...s.equip, ...Object.values(s.eqs || {}).flat()]); add('Wardrobe', Object.values(s.ward || {}).flat()); add('Inventory', s.main); add('Ender chest', s.ender);
    add('Backpacks', [...s.bps.flatMap((b) => b.items), ...s.bps.map((b) => b.icon)]); add('Museum', s.museum || []); add('Sacks bag', s.sbag); add('Fishing bag', s.fbag); add('Accessory bag', s.talis); add('Personal vault', s.vault); add('Potion bag', s.potion); add('Quiver', s.quiver);
    add('Farming toolkit', s.fkit || []); add('Hunting toolkit', s.hkit || []);
    { const c = cats.Pets = { total: 0, nc: 0, unsoul: 0, items: [], n: 0 }; for (const pd of (me.pets_data?.pets || [])) { const r = nwPet(pd, P); if (!r) continue; c.n++; fin(c, r, nwPet(pd, P, true)); } }
    const basic = (cat, rows, nm) => { const c = cats[cat] = { total: 0, nc: 0, unsoul: 0, items: [], n: 0 }; for (const [id, amt] of rows) { if (!amt || !P[id]) continue; c.n++; const v = P[id] * amt; c.total += v; c.nc += v; c.unsoul += v; c.items.push({ name: nm(id), id, price: v, ncPrice: v, cosPart: 0, unsoul: v, count: amt, calc: [], priced: true, basic: true }); } };
    basic('Sacks', Object.entries(inv.sacks_counts || me.sacks_counts || {}), (id) => prettyKey(id.toLowerCase()));
    basic('Essence', Object.entries(me.currencies?.essence || {}).map(([k, v]) => ['ESSENCE_' + k.toUpperCase(), v.current]), (id) => prettyKey(id.slice(8).toLowerCase()) + ' Essence');
    const purse = me.currencies?.coin_purse || 0, bank = s.p.banking?.balance || 0, pbank = me.profile?.bank_account || 0, coins0 = purse + bank + pbank;
    for (const c of Object.values(cats)) c.items.sort((a, b) => b.price - a.price);
    const sum = (k) => Object.values(cats).reduce((t, c) => t + c[k], 0);
    const items = sum('total');
    return { cats, purse, bank, pbank, total: items + coins0, items, nc: sum('nc') + coins0, unsoul: sum('unsoul') + coins0, unpriced };
}
function nwTip(r) { const l = ['\u00a76' + r.name + (r.count > 1 ? ' \u00a77x' + r.count : ''), '', '\u00a77Base: \u00a76' + num(Math.round(r.base)) + (r.priced ? '' : ' \u00a7c(no price in list)')]; for (const c of r.calc.slice().sort((a, b) => b.p - a.p).slice(0, 14)) l.push('\u00a77' + c.t + ' ' + String(c.id) + ': \u00a76' + num(Math.round(c.p))); if (r.calc.length > 14) l.push('\u00a78+' + (r.calc.length - 14) + ' more'); l.push('', '\u00a77Total: \u00a76' + num(Math.round(r.price)) + ' coins'); return l; }
function tabNw(s) {
    nwLoad(); let h = '<section><h3>Networth</h3>';
    if (NWP_ERR) return h + '<p class="empty">Could not load the price list: ' + esc(NWP_ERR) + '</p></section>';
    if (!NWP) return h + '<p class="hint">Loading the price list (about 770 KB)...</p></section>';
    if (!s.nw) s.nw = nwCompute(s); const n = s.nw;
    const V = s.nwView || 'all', VIEWS = [['all', 'All'], ['nc', 'Non-cosmetic'], ['cos', 'Cosmetic only'], ['unsoul', 'Unsoulbound'], ['soul', 'Soulbound only']];
    const val = { all: (c) => c.total, nc: (c) => c.nc, cos: (c) => c.total - c.nc, unsoul: (c) => c.unsoul, soul: (c) => c.total - c.unsoul }[V];
    const ipr = { all: (r) => r.price, nc: (r) => r.ncPrice, cos: (r) => r.cosPart, unsoul: (r) => r.unsoul, soul: (r) => r.price - r.unsoul }[V];
    const cs = Object.entries(n.cats).map(([k, c]) => [k, { ...c, view: val(c), vitems: c.items.filter((x) => ipr(x) > 0.5) }]).sort((a, b) => b[1].view - a[1].view);
    const vTot = cs.reduce((t, [, c]) => t + c.view, 0);
    h += '<div class="rows">' + mrow('Total networth (approximate)', '<span style="color:#fa0;font-size:20px">' + coins(n.total) + '</span>', num(Math.round(n.total)) + ' coins') + mrow('Non-cosmetic networth', coins(n.nc), 'no skins, dyes, runes, cosmetic items') + mrow('Cosmetic networth', coins(n.total - n.nc), 'total minus non-cosmetic (same definition as SkyHelper)') + mrow('Unsoulbound networth', coins(n.unsoul), 'excludes soulbound and museum-donated items') + mrow('Soulbound networth', coins(n.total - n.unsoul), 'items you cannot trade') + mrow('Items', coins(n.items), '') + mrow('Purse', coins(n.purse), '') + mrow('Bank (co-op)', coins(n.bank), '') + mrow('Personal bank', coins(n.pbank), '') + '</div>';
    h += '<div class="bzbar" style="margin:6px 0">' + VIEWS.map(([k, t]) => '<button class="tab' + (V === k ? ' on' : '') + '" data-nwview="' + k + '">' + t + '</button>').join('') + '</div>';
    if (V !== 'all') h += '<p class="hint" style="margin:0 0 4px">' + ({ nc: 'Non-cosmetic: skins, dyes, runes, memento and cosmetic-category items are removed and skinned items are priced as the plain item (SkyHelper getNonCosmeticNetworth).', cos: 'Cosmetic only: what is lost when cosmetics are removed. Whole cosmetic items, plus skin, dye and rune value sitting on other items. Coins are not counted here.', unsoul: 'Unsoulbound: everything you could trade. Soulbound items (including everything donated to the museum) and soulbound rod parts are removed. Coins are counted in the headline row only.', soul: 'Soulbound only: items that cannot be traded, including museum donations.' })[V] + ' Shown below: ' + coins(vTot) + ' in items.</p>';
    h += '<p class="hint">Method: same as SkyHelper and SkyCrypt (github.com/Altpapier/skyhelper-networth): item base price plus each modifier at a fraction of its market price. Prices: SkyHelper price list (github.com/SkyHelperBot/Prices), third party, loaded ' + esc(NWP_AT.toLocaleTimeString()) + '. Compared item by item against the real skyhelper-networth package (v2.12.1) on two profiles. Handlers still not ported (they did not apply to the profiles checked, so they could make other profiles read lower than SkyHelper): ' + esc(NW_NOT_PORTED) + '. Not compared against the SkyCrypt website. Co-op bank is counted at the full balance if the API shows it.</p>';
    h += '<table class="floors lt"><thead><tr><th>Category</th><th>Value</th><th>Share</th><th>Items priced</th></tr></thead><tbody>' + cs.filter(([, c]) => V === 'all' || c.view > 0.5).map(([k, c]) => '<tr><td style="text-align:left">' + esc(k) + '</td><td>' + coins(c.view) + '</td><td>' + (vTot ? (c.view / vTot * 100).toFixed(1) : 0) + '%</td><td>' + (V === 'all' ? c.items.length : c.vitems.length) + ' / ' + c.n + '</td></tr>').join('') + '</tbody></table>';
    h += '<div class="subgrp">Most valuable items (hover for the price breakdown)</div><div class="grid wide">';
    const top = cs.flatMap(([k, c]) => c.vitems.filter((x) => !x.basic).map((x) => ({ ...x, cat: k }))).sort((a, b) => ipr(b) - ipr(a)).slice(0, 60);
    h += top.map((r) => { const it = { ...r.it, tag: { ...r.it.tag } }; it.__foot = () => { const l = nwTip(r).slice(2); if (V !== 'all') l.push('\u00a77In this view: \u00a76' + num(Math.round(ipr(r))) + ' coins'); return l; }; return slotHtml(it); }).join('') + '</div>';
    h += '<div class="subgrp">Biggest sacks and essence</div><div class="rows">' + [...(n.cats.Sacks?.items || []).slice(0, 8), ...(n.cats.Essence?.items || [])].map((r) => mrow(esc(r.name), coins(r.price), num(r.count) + ' x ' + coins(r.price / r.count))).join('') + '</div>';
    if (n.unpriced.length) h += '<p class="hint">' + n.unpriced.length + ' items have no price in the list and count as 0 (e.g. ' + esc([...new Set(n.unpriced)].slice(0, 8).join(', ')) + ').</p>';
    return h + '</section>';
}
function ovCrimson(me) {
    let h = '';
    const ni = me.nether_island_player_data || {};
    const kt = ni.kuudra_completed_tiers || {};
    const KT = [['none', 'Basic'], ['hot', 'Hot'], ['burning', 'Burning'], ['fiery', 'Fiery'], ['infernal', 'Infernal']];
    h += '<section><h3>Crimson Isle: Kuudra and reputation</h3><div class="rows">' + KT.map(([k, n]) => mrow('Kuudra ' + n, num(kt[k] || 0) + ' completions', 'highest wave ' + (kt['highest_wave_' + k] ?? '-'))).join('') +
        mrow('Faction', esc(prettyKey(ni.selected_faction || 'none')), '') + mrow('Mage reputation', num(ni.mages_reputation || 0), 'highest ' + num(ni.mages_reputation_highest || 0)) + mrow('Barbarian reputation', num(ni.barbarians_reputation || 0), ni.barbarians_reputation === undefined ? 'no data (not his faction, or field name unverified)' : 'highest ' + num(ni.barbarians_reputation_highest || 0)) + '</div>';
    h += '<p class="hint">Kuudra completions and faction rep come from nether_island_player_data. Barbarian reputation field name is unverified (no barbarian profile to check).</p></section>';
    return h;
}
function ovMiningForaging(me) {
    let h = '';
    const mc = me.mining_core || {}, st = me.skill_tree || {};
    const mt = (st.nodes?.mining) || {}, ft = (st.nodes?.foraging) || {};
    const nodeRows = (o) => Object.entries(o).filter(([k]) => !k.startsWith('toggle_')).map(([k, v]) => mrow(esc(prettyKey(k)), String(v), o['toggle_' + k] === false ? '<span style="color:#f55">toggled off</span>' : '')).join('') || '<p class="empty">No nodes unlocked.</p>';
    h += '<section><h3>Mining</h3><div class="rows">' + mrow('Mining skill tree XP', num(st.experience?.mining || 0), '') + mrow('Tokens spent (mountain)', String(st.tokens_spent?.mountain ?? 0), '') + mrow('Selected ability', esc(prettyKey(st.selected_ability?.mining || 'none')), '') +
        mrow('Mithril powder', num(mc.powder_mithril || 0), 'total earned ' + num(mc.powder_mithril_total || 0) + ', spent ' + num(mc.powder_spent_mithril || 0)) + mrow('Gemstone powder', num(mc.powder_gemstone || 0), 'total earned ' + num(mc.powder_gemstone_total || 0) + ', spent ' + num(mc.powder_spent_gemstone || 0)) + mrow('Glacite powder', num(mc.powder_glacite || 0), 'spent ' + num(mc.powder_spent_glacite || 0)) +
        mrow('Last Greater Mines visit', when(mc.greater_mines_last_access), '') + '</div>' +
        '<div class="subgrp">Heart of the Mountain</div>' + treeGui('hotm', mt) +
        '<p class="hint">Tree grid: your levels come from skill_tree.nodes.mining. Layout, max levels, costs and effects come from the NEU-REPO tree file (all 35 perks that SkyCrypt also lists have matching max levels). Dim = level 0, green = unlocked, gold = maxed. Node prerequisites are not in the source, and Peak of the Mountain tier is not in the API (assumed 0, so a few ability numbers may be low). Mining commissions: the API does not expose today\'s commissions or a completed count, only claimed milestone rewards, so no commission tracker is possible. Milestones claimed: ' + (Object.keys(me.player_data?.unlocked_coll_tiers ? {} : {}).length ? '' : (JSON.stringify(me).match(/commission_milestone_reward_[a-z_0-9]+/g) || []).filter((v, i, a) => a.indexOf(v) === i).map((k) => prettyKey(k.replace('commission_milestone_reward_', ''))).slice(0, 8).join(', ') || 'none found') + '.</p></section>';
    const fw = me.foraging_core?.whispers || {};
    h += '<section><h3>Foraging</h3><div class="rows">' + mrow('Foraging tree XP', num(st.experience?.foraging || 0), '') + mrow('Tokens spent (forest)', String(st.tokens_spent?.forest ?? 0), '') + mrow('Whispers (forest)', num(fw.forest?.total || 0), '') + mrow('Whispers (desert)', num(fw.desert?.total || 0), '') + mrow('Daily gifts', String(me.foraging_core?.daily_gifts ?? 0), '') + '</div>' +
        '<div class="subgrp">Heart of the Forest</div>' + treeGui('hotf', ft) + '<p class="hint">Your levels come from skill_tree.nodes.foraging. Layout, max levels and effects come from the NEU-REPO Heart of the Forest file only; I found no second source to cross-check it, so treat it as single-sourced. Foraging costs are mostly blank in that source.</p></section>';
    return h;
}
function tabMoney(s) {
    let pre = '<p style="background:rgba(255,170,0,.12);border:1px solid rgba(255,170,0,.4);border-radius:6px;padding:6px 10px;margin:0 0 8px"><b>Work in progress.</b> Methods and routes here are still being expanded and re-verified, and rates are community averages (SkyCofl task tracker), not tuned to your gear. Treat every number as an estimate.</p>'; try { const L = setupLean(s); pre += '<details class="hint" style="margin:6px 0"><summary><b>Your setup: ' + L.lean + '</b> (Intelligence ' + num(L.totI) + ' vs Strength + Crit Damage ' + num(L.totM) + ' on your worn gear). Click for the evidence, finishing steps and the Voidgloom to Terminator path.</summary>' + setupHtml(s) + slayerPathHtml(s) + '</details>'; } catch (e) { pre = '<p class="hint">Setup detection failed: ' + esc(String(e.message || e)) + '</p>'; }
    return pre + methodsHtml(s) + (s.route ? routeHtml(s) : '');
}

// ---- Money methods. Rates: SkyCofl community task tracker (sky.coflnet.com/api/tasks), third party. They are averages across players, not tuned to his gear.
let TASKS = null, TASKS_ERR = null;
function tasksLoad() { if (TASKS || TASKS_ERR || tasksLoad.p) return; tasksLoad.p = fetch(COFL + '/tasks').then((r) => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))).then((d) => { TASKS = d.concat(LOCAL_METHODS.filter((m) => !d.some((t) => t.slug === m.slug))); }).catch((e) => { TASKS_ERR = String(e); }).then(() => { if (STATE?.tab === 'money') render(); }); }
// Hourly snapshots of the SkyCofl data (written by a scheduled GitHub Actions job to the repo's data branch): history, trend, game-update signal.
let SNAP = null, SNAP_ERR = null;
function snapLoad() { if (SNAP || SNAP_ERR || snapLoad.p) return; snapLoad.p = fetch('https://raw.githubusercontent.com/AverageCabbage/skyblock-tracker/data/summary.json').then((r) => r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status))).then((d) => { SNAP = d; }).catch((e) => { SNAP_ERR = String(e); }).then(() => { if (STATE?.tab === 'money') render(); }); }
const ago = (ms) => { const h = (Date.now() - ms) / 36e5; return h < 1 ? Math.max(1, Math.round(h * 60)) + ' min' : h < 48 ? h.toFixed(1) + ' h' : (h / 24).toFixed(1) + ' days'; };
function bestObs(t) { const z = (t.bestZones || []).filter((x) => x.coinsPerHour > 0); if (!z.length) return null; const solid = z.filter((x) => x.players >= 5); const pool = solid.length ? solid : z; const b = pool.reduce((m, x) => x.coinsPerHour > m.coinsPerHour ? x : m); return { ...b, thin: !solid.length }; }
function myStats(s) {
    const me = s.me, exp = me.player_data?.experience || {}; const skill = {};
    for (const k of SKILL_NAMES) { const def = RES.skills[k.toUpperCase()]; skill[k] = def ? levelFrom(exp['SKILL_' + k.toUpperCase()] || 0, def.levels.map((l) => l.totalExpRequired), def.maxLevel).lvl : 0; }
    const ct = me.dungeons?.dungeon_types?.catacombs || {}, mc = me.dungeons?.dungeon_types?.master_catacombs || {}; const ni = me.nether_island_player_data || {}, sl = me.slayer?.slayer_bosses || {};
    return { skill, cata: cataLevel(ct.experience || 0).lvl, ct, mc, kt: ni.kuudra_completed_tiers || {}, rep: Math.max(ni.mages_reputation || 0, ni.barbarians_reputation || 0), sbl: Math.floor((me.leveling?.experience || 0) / 100), sl };
}
const KT_KEYS = ['none', 'hot', 'burning', 'fiery', 'infernal'];
function reqCheck(r, st) { // returns true / false / null (cannot be checked from the API)
    switch (r.kind) {
        case 'skill_level': return st.skill[r.key] === undefined ? null : st.skill[r.key] >= r.target;
        case 'catacombs_level': return st.cata >= r.target;
        case 'skyblock_level': return st.sbl >= r.target;
        case 'slayer_level': { const x = st.sl[r.key]; return x ? slayerLevel(r.key, x.xp || 0) >= r.target : false; }
        case 'slayer_tier': { const x = st.sl[r.key]; if (!x) return false; for (let t = r.target - 1; t < 5; t++) if ((x['boss_kills_tier_' + t] || 0) > 0) return true; return false; }
        case 'dungeon_floor': { const o = r.key === 'master' ? st.mc : st.ct; return (o.tier_completions?.[String(r.target)] || 0) > 0; }
        case 'kuudra_tier': return (st.kt[KT_KEYS[r.target - 1]] || 0) > 0;
        case 'kuudra_reputation': return st.rep >= r.target;
        default: return null; // hotm_tier and hotf_tier: not readable from the API as a single number
    }
}
function liveDropValue(s, t) { let tot = 0, n = 0, cov = 0; for (const d of t.drops || []) { n++; const bz = s.bazaar.products[d.itemTag]?.sell_summary?.[0]?.pricePerUnit; const px = bz ?? LB?.[d.itemTag] ?? null; if (px != null) { cov++; tot += d.ratePerHour * px; } else tot += d.ratePerHour * d.priceEach; } return { tot, cov, n }; }
function methodConf(t) { if (t.source === 'research') return ['low', 'built from community guides and posts, not player-tracked measurements']; if (t.source === 'formula') return ['low', 'formula estimate, not measured by players']; const h = t.communityTrackedHours || 0, c = t.contributors || 0; if (h >= 10 && c >= 10) return ['high', c + ' contributors, ' + h.toFixed(0) + ' tracked hours']; if (h >= 2 && c >= 3) return ['medium', c + ' contributors, ' + h.toFixed(1) + ' tracked hours']; return ['low', c + ' contributors, ' + h.toFixed(1) + ' tracked hours']; }
// 0.28 (Mining Remastered, live Dec 8 2026) staleness note. Source: Hypixel patch notes thread hypixel.net/threads/hypixel-skyblock-0-28-mining-remastered-t5-wolf-slayer-revamps-to-fishing-outpost-pet-luck-clover-helmet.6179435/. Glacite and gemstone methods are not named in those notes, so whether they are affected is unverified.
const STALE_028 = 'SkyBlock 0.28 (Mining Remastered) went live on Dec 8, 2026. These mining rates and community figures predate it and may be stale. The patch notes do not name this method specifically, so whether it changed is unverified.';
const staleMining = (slug) => /(^|-)(mining|mineshafts|deposits|excavation)(-|$)|^corleone$|golemheart/.test(slug) && !/farming|fishing|hunting/.test(slug);
const METHOD_EXTRAS = { 'lunar-moth-trapping': { note: 'Flagged earlier as likely a trap: the rate depends on a thin, easily moved market. Repriced figure differs a lot from the community figure. Verify before relying on it.' }, 'experimentation-table': { note: 'Limited by charges: one free charge per 24h, up to three stored, so the hourly rate only applies to the time spent, not nonstop.' }, 'frag-running': { note: 'Assumes 40 runs/h with about 0.5 frag drops per run split evenly across the four giants; community posts (Jun-Oct 2025) put drops per run anywhere from 0.25 to 1.0. Repriced column recomputes from live frag prices.' }, 'diana-mythological': { note: 'Repriced column excludes Chimera book drops (Minos Inquisitor lootshare): rare, very high value, and the main driver of the 75-100M+/h community figures. Not live-priced.' } }; // // extensible: slug -> { note, adjust(stats) } for hand-added methods or per-method notes later

// Local methods: SkyCofl /tasks does not track these. Rates are GUIDE builds from named community sources, not player-tracked measurements; drops reprice live.
const LOCAL_METHODS = [
  {
    name: 'Frag Running (F7)', slug: 'frag-running', category: 'Dungeon',
    description: 'Rush the Floor VII blood room, kill the four giants, reset without finishing the boss. Income is their frag drops: Diamante\'s Handle, L.A.S.R.\'s Eye, Bigfoot\'s Bola and Jolly Pink Rock. SkyCofl does not track this, so the typical rate is a community build: 40 runs/h at ~0.5 frag drops per run (r/HypixelSkyblock and Hypixel forums, Jun-Oct 2025). L.A.S.R.\'s Eye is the big ticket since the Skeleton Master Chestplate meta (forums, Oct 2025).',
    type: 'active', coinsPerHour: 12e6, source: 'research', communityTrackedHours: 0, contributors: 0,
    island: 'Dungeon Hub', where: 'The Catacombs (F7) - blood room', warp: '/warp dungeon_hub',
    wikiUrl: 'https://hypixelskyblock.minecraft.wiki/w/The_Catacombs_-_Floor_VII', whereWikiUrl: 'https://hypixelskyblock.minecraft.wiki/w/Dungeon_Hub',
    steps: [
      { number: 1, text: 'Type /warp dungeon_hub and queue Floor VII solo (needs Catacombs 24+ and Floor 6 cleared).' },
      { number: 2, text: 'Rush straight to the blood room. Community posts name Skeleton Master Chestplate as the cheap fast-clear piece (Hypixel forums, Oct 2025); check the current meta before investing.' },
      { number: 3, text: "Kill the Watcher's blood-room giants: Diamante Giant, L.A.S.R., Bigfoot and Jolly Pink Giant. Community advice is high Looting on the weapon (r/HypixelSkyblock, Jun 2025)." },
      { number: 4, text: 'Leave and requeue; 40 runs/h is the community benchmark. Your pace may differ.' },
      { number: 5, text: 'Sell the frags on the Auction House. The Repriced column values 5 of each frag per hour at live prices: 40 runs/h x ~0.5 drops split four ways. L.A.S.R.\'s Eye dominates the total right now.' },
    ],
    drops: [
      { itemTag: 'GIANT_FRAGMENT_DIAMOND', itemName: 'Diamante\'s Handle', ratePerHour: 5, priceEach: 5.3e5 },
      { itemTag: 'GIANT_FRAGMENT_LASER', itemName: 'L.A.S.R.\'s Eye', ratePerHour: 5, priceEach: 1.81e6 },
      { itemTag: 'GIANT_FRAGMENT_BIGFOOT', itemName: 'Bigfoot\'s Bola', ratePerHour: 5, priceEach: 4.8e4 },
      { itemTag: 'GIANT_FRAGMENT_BOULDER', itemName: 'Jolly Pink Rock', ratePerHour: 5, priceEach: 4.8e4 },
    ],
    requirements: [
      { label: 'Combat 15', kind: 'skill_level', key: 'combat', target: 15, hard: true },
      { label: 'Catacombs 24', kind: 'catacombs_level', key: null, target: 24, hard: true },
      { label: 'Clear Floor 6', kind: 'dungeon_floor', key: 'normal', target: 6, hard: true },
    ],
    available: true,
  },
  {
    name: 'Diana (Mythological Ritual)', slug: 'diana-mythological', category: 'Mob Farming',
    description: 'Dig Griffin burrow chains with an Ancestral Spade while Mayor Diana holds the Mythological Ritual perk, kill the mythological mobs, and lootshare Minos Inquisitors for Chimera books. SkyCofl does not track this; the 75-100M+/h figure is from a 2026 Hypixel forums guide and leans heavily on Chimera luck. The Repriced column values only the common drops live.',
    type: 'active', coinsPerHour: 75e6, source: 'research', communityTrackedHours: 0, contributors: 0,
    island: 'Hub', where: 'Hub (burrows spawn across the island)', warp: '/warp hub',
    wikiUrl: 'https://hypixelskyblock.minecraft.wiki/w/Diana', whereWikiUrl: 'https://hypixelskyblock.minecraft.wiki/w/Hub',
    requiredEvent: 'Mythological Ritual (Mayor Diana)', available: false,
    availabilityNote: 'Event method: only while Mayor Diana is elected with the Mythological Ritual perk. Not active as of Dec 7, 2026 (Finnegan is mayor).',
    steps: [
      { number: 1, text: 'Requires Diana elected with Mythological Ritual. Get an Ancestral Spade (Diana event shop) and a Legendary Griffin pet; community guides treat the griffin as near-required for good rates.' },
      { number: 2, text: 'Hold the spade: it points to the next burrow in a chain of 4. The last burrow spawns a mythological mob.' },
      { number: 3, text: 'Kill mobs with high Magic Find. Minos Inquisitors drop Chimera books via lootshare: rare, huge value, and the main driver of the 75-100M+/h community figures (Hypixel forums, 2026).' },
      { number: 4, text: 'Repriced column assumes per hour (GUIDE assumptions, unverified): ~30 Griffin Feathers, ~25 Enchanted Ancient Claws, ~1 each of Dwarf Turtle Shelmet, Antique Remedies and Crochet Tiger Plushie, ~0.5 Daedalus Stick, ~0.3 Minos Relic, ~0.2 Crown of Greed.' },
      { number: 5, text: 'Sell during the event; prices fall as supply floods in, so the early hours of Diana earn the most.' },
    ],
    drops: [
      { itemTag: 'GRIFFIN_FEATHER', itemName: 'Griffin Feather', ratePerHour: 30, priceEach: 1.36e5 },
      { itemTag: 'ENCHANTED_ANCIENT_CLAW', itemName: 'Enchanted Ancient Claw', ratePerHour: 25, priceEach: 3.06e4 },
      { itemTag: 'DWARF_TURTLE_SHELMET', itemName: 'Dwarf Turtle Shelmet', ratePerHour: 1, priceEach: 1.96e5 },
      { itemTag: 'ANTIQUE_REMEDIES', itemName: 'Antique Remedies', ratePerHour: 1, priceEach: 1.96e5 },
      { itemTag: 'CROCHET_TIGER_PLUSHIE', itemName: 'Crochet Tiger Plushie', ratePerHour: 1, priceEach: 3.43e5 },
      { itemTag: 'DAEDALUS_STICK', itemName: 'Daedalus Stick', ratePerHour: 0.5, priceEach: 4.79e5 },
      { itemTag: 'MINOS_RELIC', itemName: 'Minos Relic', ratePerHour: 0.3, priceEach: 9.31e6 },
      { itemTag: 'CROWN_OF_GREED', itemName: 'Crown of Greed', ratePerHour: 0.2, priceEach: 1.74e6 },
    ],
    requirements: [],
  },
];

// ---- Profile readiness model. HEURISTIC (my own, not from SkyCofl or Hypixel): the community rate is an average over mostly strong players, so a method is
// only "ready" if the profile's gear and relevant skill are at least at the tier that rate implies. Thresholds below are judgement calls, flagged as unverified.
const FIT_GEAR = [1e6, 5e6, 2e7, 6e7, 1.5e8];            // gear value (armor + equipment + best matching tool) needed to reach tier 1..5
const FIT_RATE = [1e6, 3e6, 8e6, 2e7, 4e7];               // community coins per hour at which a method needs tier 1..5
const FIT_SKILL = [15, 25, 35, 45, 55];                   // skill level to reach tier 1..5
const FIT_CATA = [10, 20, 28, 35, 42];
const tierOf = (v, th) => th.filter((x) => v >= x).length;
const FIT_CAT = { 'Mob Farming': ['weapon', 'combat'], Combat: ['weapon', 'combat'], Slayer: ['weapon', 'combat'], Dungeon: ['weapon', 'cata'], Kuudra: ['weapon', 'combat'], Hunting: ['weapon', 'hunting'], Mining: ['mining', 'mining'], Fishing: ['rod', 'fishing'], Farming: ['hoe', 'farming'], Garden: ['hoe', 'farming'], Foraging: ['axe', 'foraging'] };
const FIT_TOOLCAT = { weapon: ['SWORD', 'LONGSWORD', 'BOW', 'WAND', 'GAUNTLET', 'FISHING_WEAPON'], mining: ['PICKAXE', 'DRILL', 'GAUNTLET'], rod: ['FISHING_ROD'], hoe: ['HOE'], axe: ['AXE'] };
function fitProfile(s) {
    if (s._fit) return s._fit;
    nwLoad(); if (!NWP) return null;
    if (!s.nw) s.nw = nwCompute(s);
    const c = s.nw.cats, base = (c.Armor?.total || 0) + (c.Equipment?.total || 0);
    const pool = [...(c.Inventory?.items || []), ...(c['Ender chest']?.items || []), ...(c.Backpacks?.items || []), ...(c.Wardrobe?.items || [])];
    const best = {};
    for (const k of Object.keys(FIT_TOOLCAT)) { const cat = FIT_TOOLCAT[k]; best[k] = Math.max(0, ...pool.filter((r) => cat.includes((RES.items[r.id] || {}).category)).map((r) => r.price)); }
    s._fit = { base, best, st: myStats(s) };
    return s._fit;
}
function fitFor(s, t, rq, miss, unk) { // returns { verdict: ready|close|not|unknown, conf, why[] }
    const F = fitProfile(s), why = [];
    const rateT = tierOf(t.coinsPerHour || 0, FIT_RATE);
    if (miss.length) return { verdict: 'not', conf: 'high', why: ['Missing requirement: ' + miss.map((m) => m.r.label).join(', ')], tier: rateT, mine: 0 };
    const spec = FIT_CAT[t.category];
    if (!F) return { verdict: 'unknown', conf: 'low', why: ['Price list still loading, gear value not known yet'], tier: rateT, mine: null };
    let mine, lim = [];
    if (!spec) { mine = tierOf(F.st.sbl, [25, 60, 100, 150, 200]); lim.push('SkyBlock level ' + F.st.sbl); }
    else {
        const [tool, sk] = spec; const gv = F.base + (F.best[tool] || 0), gT = tierOf(gv, FIT_GEAR);
        const lv = sk === 'cata' ? F.st.cata : (F.st.skill[sk] ?? 0), sT = tierOf(lv, sk === 'cata' ? FIT_CATA : FIT_SKILL);
        mine = Math.min(gT, sT); lim.push('gear value ' + coins(gv) + ' (tier ' + gT + ')', (sk === 'cata' ? 'Catacombs ' : prettyKey(sk) + ' ') + lv + ' (tier ' + sT + ')');
        if (!(F.best[tool] > 0)) why.push('No ' + (tool === 'weapon' ? 'weapon' : tool) + ' of the right type found in inventory, ender chest, backpacks or wardrobe');
    }
    why.unshift('Method needs tier ' + rateT + ' of 5 (about ' + coins(t.coinsPerHour) + '/h); you are tier ' + mine + ' (' + lim.join(', ') + ')');
    const d = mine - rateT; let verdict = d >= 0 ? 'ready' : d === -1 ? 'close' : 'not';
    let conf = Math.abs(d) >= 2 || (d >= 0 && mine >= 4) ? 'high' : 'medium';
    if (unk.length) { conf = 'low'; why.push('Not checkable from the API: ' + unk.map((m) => m.r.label).join(', ')); }
    return { verdict, conf, why, tier: rateT, mine };
}
// "Your estimate": PROXY, not a measurement. Scaling constants below are my judgement (unverified): each tier of gear/skill above or below the tier the method's community rate implies
// scales the community rate by 1.5x, central factor clamped to 0.15..2.0, shown as a range of the central factor divided and multiplied by 1.5.
const EST_STEP = 1.5, EST_MIN = 0.15, EST_MAX = 2.0;
function estimate(x) {
    const f = x.fit, t = x.t; if (x.miss.length) return { locked: x.miss.map((m) => m.r.label).join(', ') };
    if (f.mine == null || !(t.coinsPerHour > 0)) return null;
    const d = f.mine - f.tier, c = Math.min(EST_MAX, Math.max(EST_MIN, Math.pow(EST_STEP, d)));
    const lo = Math.max(0, c / EST_STEP), hi = Math.min(EST_MAX * EST_STEP, c * EST_STEP);
    return { d, c, lo, hi, lo$: lo * t.coinsPerHour, hi$: hi * t.coinsPerHour, mid$: c * t.coinsPerHour };
}
function snapBanner() {
    if (SNAP_ERR) return '<p class="hint" style="color:#fa0">History snapshots unavailable (' + esc(SNAP_ERR) + '), so there is no trend or staleness check. The rates below are the live SkyCofl figures only.</p>';
    if (!SNAP) return '<p class="hint">Loading snapshot history...</p>';
    const age = Date.now() - SNAP.updated, stale = age > 3 * 36e5; let t = '<p class="hint" style="color:' + (stale || SNAP.lastError ? '#fa0' : '#8c8') + '">Snapshot history: last snapshot ' + ago(SNAP.updated) + ' ago, ' + SNAP.snapshots + ' snapshot' + (SNAP.snapshots === 1 ? '' : 's') + ' covering ' + SNAP.spanHours + ' h.' + (stale ? ' <b>Stale: the hourly snapshot job has not run for over 3 hours, so trend and median are out of date.</b>' : '') + (SNAP.lastError ? ' Last run error: ' + esc(SNAP.lastError) + '.' : '');
    if (SNAP.items?.lu) t += ' Hypixel item data last changed ' + ago(SNAP.items.lu) + ' ago' + (SNAP.itemsChangedAt && Date.now() - SNAP.itemsChangedAt < 7 * 864e5 ? '; <b>a change was seen in the last 7 days, so community rates may lag a game update</b>' : '') + ' (signal: the Hypixel items resource timestamp, which does not cover every kind of game change).';
    return t + '</p>';
}
function methodsHtml(s) {
    tasksLoad(); snapLoad(); s.mm = s.mm || { cat: '', mine: false, kuudra: true };
    let h = '<section><h3>Money methods</h3>';
    if (TASKS_ERR) return h + '<p class="empty">Could not load the SkyCofl task list: ' + esc(TASKS_ERR) + '</p></section>';
    if (!TASKS) return h + '<p class="hint">Loading the SkyCofl task list (about 1 MB)...</p></section>';
    const st = myStats(s), mm = s.mm;
    const rows = TASKS.filter((t) => t.type !== 'passive').map((t) => { const rq = (t.requirements || []).map((r) => ({ r, ok: reqCheck(r, st) })); const hard = rq.filter((x) => x.r.hard); const miss = hard.filter((x) => x.ok === false), unk = hard.filter((x) => x.ok === null); const fit = fitFor(s, t, rq, miss, unk); return { t, rq, miss, unk, fit, can: fit.verdict === 'ready' || (fit.verdict === 'unknown' && !miss.length), live: liveDropValue(s, t) }; });
    const cats = [...new Set(rows.map((x) => x.t.category))].sort();
    let vis = rows.filter((x) => (!mm.cat || x.t.category === mm.cat) && (!mm.mine || x.can)).sort((a, b) => b.t.coinsPerHour - a.t.coinsPerHour);
    h += '<p class="hint">Rates are coins per hour of nonstop play, from the SkyCofl community tracker (sky.coflnet.com, third party, ' + TASKS.length + ' tasks). They are player averages, <b>not tuned to your gear</b> ("Typical"). "Best zone" is SkyCofl\'s own per-zone figure for the busiest-best zone; it is a different measurement that can come out below or far above the overall average (for example Kuudra T5 shows lower than its average), so it is <b>not a max-gear ceiling</b> and I have not verified how SkyCofl computes it. There is no verified source for a max-gear rate: SkyCofl does not publish a per-gear formula and I have no verified source for one, so there is no "your best setup" adjustment yet. The SkyCofl figure includes some costs as negative drops (for example Kuudra keys, arrows and Kismet feathers show up as negative entries), but which costs are counted for each method is not documented, so check each method\'s costs yourself. "Repriced" re-values each method\'s listed drops at current Bazaar sell or lowest BIN prices; where an item has no live price it keeps SkyCofl\'s own price. Requirements are checked against your profile; Heart of the Mountain and Heart of the Forest tiers cannot be read from the API, so those show "?".</p>';
    h += snapBanner();
    h += '<div class="catbar"><button class="tab' + (!mm.cat ? ' on' : '') + '" data-mm="cat|">All</button>' + cats.map((c) => '<button class="tab' + (mm.cat === c ? ' on' : '') + '" data-mm="cat|' + esc(c) + '">' + esc(c) + '</button>').join('') + ' <button class="tab' + (mm.mine ? ' on' : '') + '" data-mm="mine">Only ones I qualify for</button></div>';
    h += '<p class="hint">Showing ' + vis.length + ' of ' + rows.length + '.</p>';
    h += '<table class="floors lt"><thead><tr><th>#</th><th>Method</th><th>Type</th><th>Typical (community)</th><th>Best zone (Cofl)</th><th>Your estimate (low confidence)</th><th>Repriced</th><th>Trend</th><th>Your readiness (confidence)</th><th>Data confidence</th></tr></thead><tbody>' + vis.slice(0, 80).map((x, i) => {
        const t = x.t, [cf, why] = methodConf(t); const tip = '<div style="color:#fa0;font-weight:700">' + esc(t.name) + '</div><div style="color:#ccc;max-width:380px;white-space:normal">' + esc(t.description) + '</div>' +
            (t.where ? '<div style="color:#aaa">Where: <span style="color:#fff">' + esc(t.where) + '</span> ' + (t.warp ? '(' + esc(t.warp) + ')' : '') + '</div>' : '') +
            '<div style="color:#aaa;margin-top:4px">Requirements:</div>' + (x.rq.length ? x.rq.map((q) => '<div style="color:' + (q.ok === true ? '#5f5' : q.ok === false ? '#f55' : '#fa0') + '">' + (q.ok === true ? '&#10003; ' : q.ok === false ? '&#10007; ' : '? ') + esc(q.r.label) + (q.r.hard ? '' : ' (soft)') + '</div>').join('') : '<div style="color:#fff">none listed</div>') +
            '<div style="color:#aaa;margin-top:4px">Top drops per hour:</div>' + (t.drops || []).slice().sort((a, b) => b.contributionPerHour - a.contributionPerHour).slice(0, 6).map((d) => '<div style="color:#fff">' + esc(d.itemName) + ': ' + (d.ratePerHour >= 10 ? Math.round(d.ratePerHour) : d.ratePerHour.toFixed(2)) + '/h x ' + coins(d.priceEach) + ' = ' + coins(d.contributionPerHour) + '</div>').join('') +
            '<div style="color:' + ({ ready: '#5f5', close: '#fa0', not: '#f55', unknown: '#aaa' })[x.fit.verdict] + ';margin-top:4px">Your readiness: ' + x.fit.verdict + ' (' + x.fit.conf + ' confidence)</div>' + x.fit.why.map((w) => '<div style="color:#ccc">' + esc(w) + '</div>').join('') + (() => { const e = estimate(x); return e && !e.locked ? '<div style="color:#fa0;margin-top:4px">Your estimate (proxy, low confidence): ' + coins(e.lo$) + ' to ' + coins(e.hi$) + '</div><div style="color:#ccc">Typical ' + coins(t.coinsPerHour) + ' x ' + EST_STEP + '^(' + e.d + ' tiers) = x' + e.c.toFixed(2) + ', range /' + EST_STEP + ' to x' + EST_STEP + '. Inputs: method needs tier ' + x.fit.tier + ', you are tier ' + x.fit.mine + '. ' + esc(x.fit.why[0]) + '</div>' : e?.locked ? '<div style="color:#f55;margin-top:4px">No estimate: missing requirement ' + esc(e.locked) + '</div>' : ''; })() + '<div style="color:#aaa;margin-top:4px">Data confidence ' + cf + ': ' + esc(why) + '</div>' + (t.availabilityNote ? '<div style="color:#fa0">' + esc(t.availabilityNote) + '</div>' : '') + ((METHOD_EXTRAS[t.slug]?.note ? '<div style="color:#ccc">' + esc(METHOD_EXTRAS[t.slug].note) + '</div>' : '') + (staleMining(t.slug) ? '<div style="color:#fa0">' + esc(STALE_028) + '</div>' : ''));
        const fv = x.fit, FC = { ready: '#5f5', close: '#fa0', not: '#f55', unknown: '#aaa' }, FL = { ready: 'Ready', close: 'Close', not: 'Not ready', unknown: '?' };
        const can = '<span style="color:' + FC[fv.verdict] + ';font-weight:700">' + FL[fv.verdict] + '</span> <span style="color:#888">(' + fv.conf + ')</span><div style="color:#888;font-size:11px;white-space:normal;max-width:260px">' + esc(fv.why[0]) + '</div>';
        const b = bestObs(t), bo = b ? coins(b.coinsPerHour) + '<div style="color:#888;font-size:11px;white-space:normal;max-width:150px">' + esc(b.zone) + ' (' + b.players + ' players' + (b.thin ? ', thin sample' : '') + ')</div>' : '<span style="color:#888">no zone data</span>';
        const sm = SNAP?.methods?.[t.slug]; const fl = []; if (sm && sm.chg24 != null && Math.abs(sm.chg24) >= 50) fl.push('rate moved ' + (sm.chg24 > 0 ? '+' : '') + sm.chg24 + '% in 24h'); if (sm && sm.n >= 6 && sm.med && Math.abs(t.coinsPerHour / sm.med - 1) >= 0.5) fl.push('now differs from the ' + sm.n + '-snapshot median ' + coins(sm.med) + ' by over 50%'); if (SNAP && !sm) fl.push('new since the last snapshot');
        const tr = sm ? (sm.chg24 == null ? '<span style="color:#888">24h: n/a</span>' : '<span style="color:' + (sm.chg24 > 0 ? '#5f5' : sm.chg24 < 0 ? '#f55' : '#aaa') + '">' + (sm.chg24 > 0 ? '+' : '') + sm.chg24 + '% 24h</span>') + '<div style="color:#888;font-size:11px;white-space:normal">median ' + coins(sm.med) + ' (' + sm.n + ' snaps)</div>' + (fl.length ? '<div style="color:#fa0;font-size:11px;white-space:normal;max-width:170px">' + esc(fl.join('; ')) + '</div>' : '') : '<span style="color:#888">no history</span>';
        const es = estimate(x); const estCell = !es ? '<span style="color:#888">?</span>' : es.locked ? '<span style="color:#f55">Locked</span><div style="color:#888;font-size:11px;white-space:normal;max-width:170px">missing: ' + esc(es.locked) + '</div>' : '<span style="color:#fa0">' + coins(es.lo$) + ' to ' + coins(es.hi$) + '</span><div style="color:#888;font-size:11px;white-space:normal;max-width:170px">central ' + coins(es.mid$) + ' (x' + es.c.toFixed(2) + ' of typical, ' + (es.d >= 0 ? '+' : '') + es.d + ' tier' + (Math.abs(es.d) === 1 ? '' : 's') + ')</div>';
        const diff = x.live.tot && Math.abs(x.live.tot - t.coinsPerHour) / t.coinsPerHour > 0.15;
        return '<tr data-tip="' + esc(tip) + '"><td>' + (i + 1) + '</td><td style="text-align:left">' + esc(t.name) + (t.available ? '' : ' <span style="color:#f55">(unavailable)</span>') + ' <button class="tab rbtn" data-route="' + esc(t.slug) + '" title="Open the step-by-step route for this method">Route</button></td><td style="text-align:left">' + esc(t.category) + ' &middot; ' + esc(t.type) + '</td><td>' + coins(t.coinsPerHour) + '</td><td>' + bo + '</td><td style="text-align:left">' + estCell + '</td><td' + (diff ? ' style="color:#fa0"' : '') + '>' + coins(x.live.tot) + '</td><td style="text-align:left">' + tr + '</td><td style="text-align:left">' + can + '</td><td style="text-align:left;color:' + { high: '#5f5', medium: '#fa0', low: '#f55' }[cf] + '">' + cf + '</td></tr>';
    }).join('') + '</tbody></table>' + (vis.length > 80 ? '<p class="hint">Top 80 shown. Use the filters.</p>' : '');
    h += '<p class="hint"><b>Your readiness</b> is a heuristic I built, not a Hypixel or SkyCofl number. Hard requirements must pass. Then your tier (0 to 5) is the lower of your gear value (armor + equipment + your best tool of the matching type, priced with the networth price list) and the relevant skill level (Catacombs for dungeons). It is compared with the tier the method\'s community rate implies (1M, 3M, 8M, 20M, 40M coins/hour = tiers 1 to 5). Ready = your tier is at least the method\'s, Close = one below, Not ready = two or more below. The tier thresholds are my judgement and unverified; the readiness confidence is high when you are clearly above or below, medium when it is near, low when something could not be checked. <b>Your estimate</b> is also my proxy, not a measurement: it scales the community rate by 1.5 for each tier you are above (or 1/1.5 for each tier below) the tier the method\'s rate implies, clamped to 0.15x to 2x, and shows a range of one more step either way (central factor divided and multiplied by 1.5). The 1.5 step and the clamps are my judgement, unverified against real player data, and it ignores stats the API does not give (damage, magic find, fortune). It does not use a max-gear ceiling because no source for one exists. Methods with a missing hard requirement show Locked. <b>Data confidence</b> is separate: how well the community rate was measured.</p>' + '<p class="hint">Hover a row for steps, requirements, top drops and how the confidence was set (high: 10+ contributors and 10+ tracked hours; medium: 3+ and 2+; low: less, or a formula). Repriced in amber means it differs from the community figure by more than 15 percent.</p></section>';
    return h;
}
function tabMin(s) {
    if (!REC) return '<p class="empty">Recipe data not loaded.</p>';
    const crafted = new Set(s.me.player_data?.crafted_generators || []); const types = {};
    for (const [id, nm] of Object.entries(REC.names)) { const m = /^([A-Z0-9_]+)_GENERATOR_(\d+)$/.exec(id); if (!m || !/Minion/.test(nm)) continue; (types[m[1]] ||= { name: nm.replace(/ Minion.*$/, ''), max: 0 }).max = Math.max(types[m[1]].max, +m[2]); }
    const rows = Object.entries(types).map(([t, d]) => {
        let hi = 0; for (let n = 1; n <= d.max; n++) if (crafted.has(t + '_' + n)) hi = n;
        const nextId = hi < d.max ? t + '_GENERATOR_' + (hi + 1) : null; const prevId = t + '_GENERATOR_' + hi;
        const nxt = nextId && REC.recipes[nextId] ? craftCost(s, nextId, hi ? new Set([prevId]) : null) : { c: null };
        let toMax = 0, okMax = true; for (let n = hi + 1; n <= d.max; n++) { const idn = t + '_GENERATOR_' + n, c = REC.recipes[idn] ? craftCost(s, idn, n > hi + 1 || hi ? new Set([t + '_GENERATOR_' + (n - 1)]) : null) : { c: null }; if (c.c == null) okMax = false; else toMax += c.c; }
        return { t, name: d.name, max: d.max, hi, next: nxt.c, nextOk: nxt.ok, toMax, okMax };
    });
    const done = rows.filter((r) => r.hi >= r.max).length;
    rows.sort((a, b) => (a.hi >= a.max) - (b.hi >= b.max) || (a.next ?? 1e18) - (b.next ?? 1e18));
    return '<section><h3>Minions</h3><p class="hint">' + rows.length + ' minion types (from NEU-REPO recipes). Tiers crafted come from the API (player_data.crafted_generators): <b>' + done + '</b> types at max tier. Costs are craft cost only (Bazaar buy price for ingredients, crafting sub-items when cheaper), no AH. "Next tier" excludes the tier below you already have. "To max" assumes you craft each tier in order, reusing the previous minion. Costs marked ~ have an unpriced ingredient and are understated. Some minions need special items or unlocks that this does not check. Max tier per type is the highest tier with a recipe in the data (usually XI).</p>' +
        tbl(['Minion', 'Tier', 'Next tier cost', 'Cost to max'], rows.map((r) => '<tr class="' + (r.hi >= r.max ? 'maxed' : '') + '"><td style="text-align:left">' + esc(r.name) + '</td><td style="text-align:left">' + (r.hi ? roman(r.hi) : '-') + ' / ' + roman(r.max) + (r.hi >= r.max ? ' (max)' : '') + '</td><td>' + (r.hi >= r.max ? '-' : coins(r.next) + (r.nextOk ? '' : ' ~')) + '</td><td>' + (r.hi >= r.max ? '-' : coins(r.toMax) + (r.okMax ? '' : ' ~')) + '</td></tr>').join('')) + '</section>';
}
// Caps that can be raised beyond the base level. UNVERIFIED against the API: sources are the wiki Skills page, the fandom Taming page and a community Foraging guide; the tracker judges against the Hypixel skills resource maxLevel.
const CAP_NOTE = { farming: ' Cap can be raised by Jacob\'s Contest gold medal perks (up to +10, per wiki).', taming: ' Cap can be raised from 50 by giving George pets (per fandom wiki, unverified).', foraging: ' Cap can be raised by Fig, Mangrove and Helix log collections (per community guide, unverified).', combat: '', mining: '', fishing: '', enchanting: '', alchemy: '', carpentry: '', runecrafting: '', social: '', hunting: '' };
const ROMAN = ['0','I','II','III','IV','V','VI','VII','VIII','IX','X','XI','XII','XIII','XIV','XV','XVI','XVII','XVIII','XIX','XX'];
const roman = (n) => ROMAN[n] || String(n);
function prettyName(id) {
    const m = RES.items[id]?.name; if (m) return strip(m);
    const e = id.match(/^ENCHANTMENT_(?:ULTIMATE_)?(.+)_(\d+)$/); if (e) return e[1].split('_').map(cap).join(' ') + ' ' + roman(+e[2]);
    return id.split('_').map(cap).join(' ');
}
const cap = (w) => w.charAt(0) + w.slice(1).toLowerCase();
function fakeItem(id, name) { return { Count: 1, tag: { ExtraAttributes: { id: /^ENCHANTMENT_/.test(id) ? 'ENCHANTED_BOOK' : id }, display: { Name: '\u00a7f' + name } } }; }
const PV_Q = new Set(); let pvT = 0; // bazaar/collection ids whose texture needs the NEU repo (Hypixel items.paper placeholder or no entry): fetch once, then re-render
function productVisual(id) {
    const meta = RES.items[id]; const k = /^ENCHANTMENT_/.test(id) ? 'ENCHANTED_BOOK' : id;
    if (!(k in NEU_MODEL) && (!meta || meta.material === 'PAPER' || (meta.material === 'SKULL_ITEM' && !meta.skin))) { PV_Q.add(k); clearTimeout(pvT); pvT = setTimeout(async () => { const ids = [...PV_Q]; PV_Q.clear(); await neuModels(ids.map((i) => ({ tag: { ExtraAttributes: { id: i } } })).map((x) => [x])); for (const i of ids) if (!(i in NEU_MODEL)) NEU_MODEL[i] = ''; render(); }, 150); } // the trailing mark matters: neuModels skips ids whose material already resolves (e.g. ENCHANTED_BOOK), and without a mark they were re-queued every render, looping a re-render every 150 ms forever
    return visual(fakeItem(id, prettyName(id)));
}

// ---- Collections ----
function collectionAmounts(s) {
    const mine = s.me.collection || {}, total = {};
    for (const m of Object.values(s.p.members)) for (const [k, v] of Object.entries(m.collection || {})) total[k] = (total[k] || 0) + v;
    return { mine, total, members: Object.values(s.p.members).filter((m) => m.collection).length };
}
const COL_CATS = [['FARMING', 'Farming', 'item/diamond_hoe'], ['MINING', 'Mining', 'item/diamond_pickaxe'], ['COMBAT', 'Combat', 'item/iron_sword'], ['FORAGING', 'Foraging', 'block/jungle_log'], ['FISHING', 'Fishing', 'item/fishing_rod'], ['RIFT', 'Rift', 'item/ender_eye']];
function tabCol(s) {
    const { mine, total, members } = collectionAmounts(s); const cat = s.colCat || 'FARMING';
    let h = '<section><h3>Collections</h3><div class="picker">' + COL_CATS.map(([k, n, ic]) => '<button class="tab' + (k === cat ? ' on' : '') + '" data-cc="' + k + '">' + tabIcon(ic) + n + '</button>').join('') + '</div>';
    if (!Object.keys(mine).length && !Object.keys(total).length) return h + '<p class="empty">No collection data: this player has the Collections API setting turned off (or no profile data).</p></section>';
    h += '<p class="hint">Amounts are the co-op total (' + members + ' member' + (members === 1 ? '' : 's') + ' with collection data); your own amount is in the hover. Tier is computed from the co-op total. Hover a tile for progress to the next tier.</p><div class="grid wide" style="grid-template-columns:repeat(8,92px)">';
    for (const [id, def] of Object.entries(RES.collections[cat]?.items || {})) {
        const amt = total[id] || 0; const tiers = def.tiers || [];
        let tier = 0; for (const t of tiers) if (amt >= t.amountRequired) tier = t.tier;
        const next = tiers.find((t) => t.tier === tier + 1); const prev = tiers.find((t) => t.tier === tier);
        let tip = '<div style="color:#fa0;font-weight:700">' + esc(def.name) + ' ' + (tier ? roman(tier) : '0') + '</div>' +
            '<div style="color:#aaa">Co-op total: <span style="color:#fff">' + num(amt) + '</span></div><div style="color:#aaa">Your amount: <span style="color:#fff">' + num(mine[id] || 0) + '</span></div>';
        if (next) {
            const lo = prev ? prev.amountRequired : 0, hi = next.amountRequired;
            tip += '<div style="color:#aaa">Progress to tier ' + roman(next.tier) + ': <span style="color:#ff5">' + num(amt - lo) + '</span>/<span style="color:#5f5">' + num(hi - lo) + '</span> <span style="color:#55f">(' + (((amt - lo) / (hi - lo)) * 100).toFixed(1) + '%)</span></div>' +
                '<div style="color:#aaa">Amount for tier ' + roman(next.tier) + ': <span style="color:#fff">' + num(hi) + '</span> (' + num(hi - amt) + ' to go)</div>' +
                '<div style="color:#aaa;margin-top:4px">Tier ' + roman(next.tier) + ' rewards:</div>' + (next.unlocks || []).map((u) => '<div style="color:#fff">' + esc(strip(u)) + '</div>').join('');
        } else tip += '<div style="color:#5f5">Max tier</div>';
        h += '<div class="slot has' + (tier && !next ? ' maxed' : '') + '" style="width:92px;height:70px;flex-direction:column;gap:2px" data-tip="' + esc(tip) + '">' + productVisual(id) + '<span style="font-size:11px;color:var(--dim);text-align:center;line-height:1.1">' + esc(def.name) + ' <b style="color:var(--accent)">' + (tier ? roman(tier) : '0') + '</b></span></div>';
    }
    return h + '</div></section>';
}

// ---- Bazaar GUI ----
function bzPrice(n) { return n == null ? '-' : n >= 1000 ? num(n) : (Math.round(n * 10) / 10).toLocaleString(); }
function bzRow(s, id) {
    const p = s.bazaar.products[id]; if (!p) return '';
    const buy = p.buy_summary?.[0]?.pricePerUnit, sell = p.sell_summary?.[0]?.pricePerUnit; const q = p.quick_status || {};
    let r = '<tr class="bzrow" data-bzp="' + id + '" style="cursor:pointer"><td data-nid="' + id + '"><span class="bzico">' + productVisual(id) + '</span>' + prettyName(id) + '</td><td>' + bzPrice(buy) + '</td><td>' + bzPrice(sell) + '</td>';
    if (s.bz.mode === 'adv') r += '<td>' + num(q.buyOrders) + ' / ' + num(q.buyVolume) + '</td><td>' + num(q.sellOrders) + ' / ' + num(q.sellVolume) + '</td><td>' + num(q.buyMovingWeek) + '</td><td>' + num(q.sellMovingWeek) + '</td>';
    return r + '</tr>';
}
function bzTable(s, ids) {
    const adv = s.bz.mode === 'adv';
    let h = '<table class="bztable"><tr><th>Product</th><th>Buy price (instant buy)</th><th>Sell price (instant sell)</th>' + (adv ? '<th>Sell offers (orders / items)</th><th>Buy orders (orders / items)</th><th>Instant buys, 7d</th><th>Instant sells, 7d</th>' : '') + '</tr>';
    h += ids.map((i) => bzRow(s, i)).join('') + '</table>';
    return ids.length ? h : '<p class="empty">Nothing here.</p>';
}
function bzProduct(s, id) {
    const p = s.bazaar.products[id]; const buy = p.buy_summary || [], sell = p.sell_summary || [];
    const bi = buy[0]?.pricePerUnit, si = sell[0]?.pricePerUnit;
    const book = (arr) => arr.slice(0, 8).map((x) => '<tr><td>' + bzPrice(x.pricePerUnit) + '</td><td>' + num(x.amount) + '</td><td>' + x.orders + '</td></tr>').join('');
    return '<div class="bzbar"><span style="font-size:18px;font-weight:650" data-nid="' + esc(id) + '">' + productVisual(id) + ' ' + esc(prettyName(id)) + '</span><span class="hint">' + esc(id) + '</span></div><div id="bzlore" class="tt" style="position:static;display:block;max-width:420px;margin:6px 0">' + nidTip(id, true) + '</div>' +
        '<div class="statgrid"><div class="stat"><div class="k">Buy Instantly</div><div class="v">' + bzPrice(bi) + '</div></div><div class="stat"><div class="k">Sell Instantly</div><div class="v">' + bzPrice(si) + '</div></div>' +
        '<div class="stat"><div class="k">Create Buy Order (top + 0.1)</div><div class="v">' + bzPrice(si != null ? si + 0.1 : null) + '</div></div><div class="stat"><div class="k">Create Sell Offer (best - 0.1)</div><div class="v">' + bzPrice(bi != null ? bi - 0.1 : null) + '</div></div>' +
        '<div class="stat"><div class="k">Spread (offer - order)</div><div class="v">' + bzPrice(bi != null && si != null ? bi - si : null) + '</div></div></div>' +
        '<div style="display:flex;gap:24px;flex-wrap:wrap;margin-top:12px"><div><div class="subgrp">Sell offers (what Buy Instantly takes), top 8</div><table class="bztable"><tr><th>Price</th><th>Items</th><th>Offers</th></tr>' + book(buy) + '</table></div>' +
        '<div><div class="subgrp">Buy orders (what Sell Instantly fills), top 8</div><table class="bztable"><tr><th>Price</th><th>Items</th><th>Orders</th></tr>' + book(sell) + '</table></div></div>';
}
let BZ_INDEX = null;
function bzIndex(s) {
    if (BZ_INDEX && BZ_INDEX.n === Object.keys(s.bazaar.products).length) return BZ_INDEX;
    const idx = BZ_TREE.map((c) => ({}));
    for (const id of Object.keys(s.bazaar.products)) { const [ci, sub] = bzPlace(id); (idx[ci][sub] = idx[ci][sub] || []).push(id); }
    BZ_INDEX = { idx, n: Object.keys(s.bazaar.products).length }; return BZ_INDEX;
}
function tabBz(s) {
    s.bz = s.bz || { path: [], mode: 'direct', q: '' };
    const bz = s.bz, { idx } = bzIndex(s), P = bz.path;
    let h = '<section><h3>' + icon('Bazaar') + 'Bazaar</h3><div class="bzbar"><div class="bzcrumb"><a data-bz="">Bazaar</a>';
    if (P[0] !== undefined) h += ' &#10142; <a data-bz="' + P[0] + '">' + BZ_TREE[P[0]][0] + '</a>';
    if (P[1] !== undefined) h += ' &#10142; <a data-bz="' + P[0] + '|' + esc(P[1]) + '">' + esc(P[1]) + '</a>';
    if (P[2] !== undefined) h += ' &#10142; ' + esc(prettyName(P[2]));
    h += '</div><span style="flex:1"></span><input id="bzq" placeholder="Search all ' + Object.keys(s.bazaar.products).length + ' products" value="' + esc(bz.q) + '" style="width:260px"><button class="tab" data-clr="bzq" title="Clear search">&#10005; Clear</button><button class="tab' + (bz.mode === 'adv' ? ' on' : '') + '" data-bzmode="1">' + (bz.mode === 'adv' ? 'Advanced' : 'Direct') + ' mode</button></div>';
    { const pr = lsGet('presets_bz', []); h += '<div class="bzbar"><span class="hint">Presets:</span>' + pr.map((p, i2) => '<span class="chip"><a data-bzx="preset|' + i2 + '">' + esc(p.name) + '</a><a data-bzx="pdel|' + i2 + '" title="Delete">&#10005;</a></span>').join('') + '<button class="tab" data-bzx="psave">+ Save current view</button></div>'; }
    if (bz.q) {
        const q = bz.q.toLowerCase(); const ids = Object.keys(s.bazaar.products).filter((id) => prettyName(id).toLowerCase().includes(q) || id.toLowerCase().includes(q)).slice(0, 150);
        return h + bzTable(s, ids) + '<p class="hint">Showing up to 150 matches.</p></section>';
    }
    if (P[2] !== undefined) { if (!(CHART && CHART.kind === 'bz' && CHART.tag === P[2])) CHART = { kind: 'bz', tag: P[2], title: prettyName(P[2]), range: 'week' }; return h + bzProduct(s, P[2]) + chartHtml() + '</section>'; }
    if (P[0] === undefined) {
        h += '<div class="bzgui"><h4>Bazaar</h4><div class="bzgrid">' + BZ_TREE.map(([n, ic], i) => '<div class="bzslot" data-bz="' + i + '" data-tip="' + esc('<div style="color:#fa0;font-weight:700">' + n + '</div><div style="color:#aaa">' + Object.values(idx[i]).reduce((a, l) => a + l.length, 0) + ' products</div>') + '"><img src="' + texUrl(ic) + '" alt=""></div>').join('') + '</div></div>' +
            '<div class="rows" style="margin-top:10px">' + BZ_TREE.map(([n], i) => '<div class="row"><a data-bz="' + i + '" style="cursor:pointer;color:var(--accent)">' + n + '</a><span class="detail">' + Object.values(idx[i]).reduce((a, l) => a + l.length, 0) + ' products</span></div>').join('') + '</div><p class="hint">Click a category, like in game. Structure (5 categories and their subcategories) is from the Hypixel SkyBlock wiki; which product sits in which subcategory is my own ID-based placement and can differ from the game (use the search box for any product). Prices are the live bazaar.</p>';
        return h + '</section>';
    }
    if (P[1] === undefined) {
        const subs = BZ_TREE[P[0]][2].map(([n]) => n).concat(idx[P[0]]['Other (unsorted)'] ? ['Other (unsorted)'] : []);
        const avail = subs.filter((n) => (idx[P[0]][n] || []).length);
        h += '<div class="bzgui"><h4>Bazaar &#10142; ' + BZ_TREE[P[0]][0] + '</h4><div class="bzgrid">' + avail.map((n) => { const list = idx[P[0]][n]; return '<div class="bzslot" data-bz="' + P[0] + '|' + esc(n) + '" data-tip="' + esc('<div style="color:#fa0;font-weight:700">' + n + '</div><div style="color:#aaa">' + list.length + ' products</div>') + '">' + productVisual(list[0]) + '</div>'; }).join('') + '</div></div>' +
            '<div class="rows" style="margin-top:10px">' + avail.map((n) => '<div class="row"><a data-bz="' + P[0] + '|' + esc(n) + '" style="cursor:pointer;color:var(--accent)">' + esc(n) + '</a><span class="detail">' + idx[P[0]][n].length + ' products</span></div>').join('') + '</div>';
        return h + '</section>';
    }
    const ids = (idx[P[0]][P[1]] || []).slice().sort((a, b) => prettyName(a).localeCompare(prettyName(b)));
    return h + bzTable(s, ids) + '</section>';
}

// Attribute shard data: NEU-REPO constants/attribute_shards.json (full list incl. rarity, ability, family, shard id, per-level costs)
let ATTR_P = null;
function attrShards() { return ATTR_P || (ATTR_P = fetch('https://raw.githubusercontent.com/NotEnoughUpdates/NotEnoughUpdates-REPO/master/constants/attribute_shards.json').then((r) => r.json()).catch(() => null)); }
let REC = null, LB = null;
const recP = fetch('recipes.json').then((r) => r.json()).then((d) => { REC = d; }).catch(() => {});
const lbP = fetch('https://lb.tricked.pro/lowestbins').then((r) => r.json()).then((d) => { LB = d; }).catch(() => {});
let POWERS = [];
fetch('powers.json').then((r) => r.json()).then((l) => { POWERS = l; }).catch(() => {});
const RCOL = { COMMON: '#fff', UNCOMMON: '#5f5', RARE: '#55f', EPIC: '#a0a', LEGENDARY: '#fa0' };
function tabHunt(s) {
    const acc = s.me.accessory_bag_storage || {}, un = new Set(acc.unlocked_powers || []);
    let h = '<section><h3>Powerstones</h3>';
    const known = new Set(POWERS.map((x) => x.power.toLowerCase()));
    h += '<p class="hint">Unlocked powers: <b>' + [...un].filter((x) => known.has(x)).length + '/' + POWERS.length + '</b> stone powers. Selected power: <b>' + esc(acc.selected_power || 'none') + '</b>. Highest magical power: <b>' + (acc.highest_magical_power ?? '-') + '</b>. List of stones and requirements from the wiki (hypixelskyblock.minecraft.wiki/w/Power_Stone); unlocked state from the API (accessory_bag_storage.unlocked_powers).' +
        ([...un].filter((x) => !known.has(x)).length ? ' Unlocked but not in the wiki list: ' + esc([...un].filter((x) => !known.has(x)).join(', ')) + '.' : '') + '</p>';
    h += '<table class="floors lt"><thead><tr><th>Powerstone</th><th>Power</th><th>Requirement</th><th>Unlocked</th></tr></thead><tbody>' + POWERS.slice().sort((a, b) => (un.has(b.power.toLowerCase()) - un.has(a.power.toLowerCase())) || a.stone.localeCompare(b.stone)).map((x) => { const u = un.has(x.power.toLowerCase()); return '<tr><td style="text-align:left">' + esc(x.stone) + '</td><td style="text-align:left">' + esc(x.power) + '</td><td style="text-align:left">' + esc(x.req) + '</td><td style="text-align:left;color:' + (u ? '#5f5' : '#f55') + '">' + (u ? 'Yes' : 'No') + '</td></tr>'; }).join('') + '</tbody></table></section>';
    { const miss = POWERS.filter((x) => !un.has(x.power.toLowerCase())).map((x) => ({ x, p: bzBuy(s, x.id) }));
      const pr = miss.filter((m) => m.p != null).sort((a, b) => a.p - b.p), np = miss.filter((m) => m.p == null);
      h += '<h4 style="margin:12px 0 4px">Missing powerstones, cheapest first (' + miss.length + ')</h4><p class="hint">Price = Bazaar instant-buy price of the stone item (ids matched by name to Bazaar product ids). Stones with no Bazaar price are listed last, unpriced.</p>' +
        tbl(['Powerstone', 'Power', 'Bazaar buy', 'Requirement'], pr.concat(np).map((m) => '<tr><td style="text-align:left">' + esc(m.x.stone) + '</td><td style="text-align:left">' + esc(m.x.power) + '</td><td>' + (m.p == null ? 'no Bazaar price' : coins(m.p)) + '</td><td style="text-align:left">' + esc(m.x.req || '') + '</td></tr>').join('')) + '</section>'; }
    const d = s.shardData;
    if (!d) return h + '<section><h3>Hunting shards</h3><p class="empty">Could not load the shard list.</p></section>';
    const A = d.attributes, owned = {}; for (const o of s.me.shards?.owned || []) owned[o.type] = o;
    const stacks = s.me.attributes?.stacks || {}, lv = d.attribute_levelling;
    const lvlOf = (a) => { const st = stacks[a.internalName.replace(/^ATTRIBUTE_SHARD_/, '').replace(/;\d+$/, '').toLowerCase()] || 0; const c = lv[a.rarity]; let t = 0, l = 0; for (let i = 0; i < c.length; i++) { t += c[i]; if (st >= t) l = i + 1; } return { st, l, max: l >= c.length, next: l < c.length ? t + 0 : 0, cost: c }; };
    const rows = A.map((a) => ({ a, o: owned[a.bazaarName.replace(/^SHARD_/, '')], v: lvlOf(a) }));
    const f = s.shF || 'all', r = s.shR || 'ALL';
    const have = rows.filter((x) => x.o || x.v.st).length;
    h += '<section><h3>Hunting shards</h3><p class="hint">Shard list: ' + A.length + ' shards from NEU-REPO constants/attribute_shards.json. Owned = in your Hunting Box or already syphoned (API shards.owned and attributes.stacks). You have <b>' + have + '/' + A.length + '</b> (' + rows.filter((x) => x.o).length + ' currently in the box). Fused: ' + (s.me.shards?.fused ?? 0) + '. Attribute levels use the per-rarity syphon costs in the same file; I have not verified them against in-game for every rarity.</p>';
    h += '<div class="catbar">' + [['all', 'All'], ['have', 'Obtained'], ['miss', 'Missing']].map(([k, n]) => '<button class="tab' + (f === k ? ' on' : '') + '" data-shf="' + k + '">' + n + '</button>').join('') + ' ' + ['ALL', 'COMMON', 'UNCOMMON', 'RARE', 'EPIC', 'LEGENDARY'].map((k) => '<button class="tab' + (r === k ? ' on' : '') + '" data-shr="' + k + '">' + k[0] + k.slice(1).toLowerCase() + '</button>').join('') + '</div>';
    const vis = rows.filter((x) => (r === 'ALL' || x.a.rarity === r) && (f === 'all' || (f === 'have') === !!(x.o || x.v.st)));
    h += '<p class="hint">Showing ' + vis.length + '.</p><table class="floors lt"><thead><tr><th>ID</th><th>Shard</th><th>Attribute</th><th>Rarity</th><th>Category</th><th>Box</th><th>Level</th></tr></thead><tbody>' + vis.map((x) => { const a = x.a, got = x.o || x.v.st; const tip = '<div style="color:' + RCOL[a.rarity] + ';font-weight:700">' + esc(a.displayName) + ' Shard</div><div style="color:#aaa">' + esc(a.abilityName) + '</div><div style="color:#aaa">' + esc((a.family || []).join(', ') || 'No family') + ' &middot; ' + esc(a.alignment) + '</div><div style="color:#aaa">Per-level syphons: ' + x.v.cost.join(', ') + '</div>' + (x.v.st ? '<div style="color:#fff">Syphoned: ' + x.v.st + '</div>' : '');
        return '<tr data-tip="' + esc(tip) + '" style="opacity:' + (got ? 1 : 0.55) + '"><td style="text-align:left">' + esc(a.shardId) + '</td><td style="text-align:left;color:' + RCOL[a.rarity] + '">' + esc(a.displayName) + '</td><td style="text-align:left">' + esc(a.abilityName) + '</td><td style="text-align:left">' + a.rarity[0] + a.rarity.slice(1).toLowerCase() + '</td><td style="text-align:left">' + esc(a.alignment) + '</td><td>' + (x.o ? x.o.amount_owned : '-') + '</td><td>' + (x.v.st ? x.v.l + (x.v.max ? ' (max)' : '') : '-') + '</td></tr>'; }).join('') + '</tbody></table></section>';
    { const miss = rows.filter((x) => !(x.o || x.v.st)).map((x) => ({ a: x.a, p: bzBuy(s, x.a.bazaarName) }));
      const pr = miss.filter((m) => m.p != null).sort((a, b) => a.p - b.p), np = miss.filter((m) => m.p == null);
      h += '<section><h3>Missing hunting shards, cheapest first (' + miss.length + ')</h3><p class="hint">Price = Bazaar instant-buy of the shard (' + pr.length + ' priced, ' + np.length + ' with no Bazaar price' + (np.length ? ': ' + esc(np.map((m) => m.a.displayName).join(', ')) + ', listed last unpriced' : '') + '). Missing = not in your Hunting Box and no syphon progress.</p>' +
        tbl(['Shard', 'Attribute', 'Rarity', 'Category', 'Bazaar buy'], pr.concat(np).map((m) => '<tr><td style="text-align:left;color:' + RCOL[m.a.rarity] + '">' + esc(m.a.displayName) + '</td><td style="text-align:left">' + esc(m.a.abilityName) + '</td><td style="text-align:left">' + esc(m.a.rarity) + '</td><td style="text-align:left">' + esc((m.a.family || []).join(', ')) + '</td><td>' + (m.p == null ? 'no Bazaar price' : coins(m.p)) + '</td></tr>').join('')) + '</section>'; }
    return h;
}
document.addEventListener('click', (e) => {
    if (!STATE) return;
    const z = e.target.closest('[data-bz],[data-bzp],[data-bzmode],[data-cc],[data-shf],[data-shr],[data-ah],[data-bzx],[data-mm]'); if (!z) return;
    if (z.dataset.mm) { const [k, v] = z.dataset.mm.split('|'); const m = STATE.mm; if (k === 'cat') m.cat = v; if (k === 'mine') m.mine = !m.mine; if (k === 'kuudra') { m.kuudra = !m.kuudra; if (!m.kuudra && m.cat === 'Kuudra') m.cat = ''; } render(); return; }
    if (z.dataset.bzx) { bzxClick(z.dataset.bzx); return; }
    if (z.dataset.ah) { ahClick(z.dataset.ah); return; }
    if (z.dataset.shf) STATE.shF = z.dataset.shf; if (z.dataset.shr) STATE.shR = z.dataset.shr;
    STATE.bz = STATE.bz || { path: [], mode: 'direct', q: '' };
    if (z.dataset.cc) STATE.colCat = z.dataset.cc;
    if (z.dataset.bzmode) STATE.bz.mode = STATE.bz.mode === 'adv' ? 'direct' : 'adv';
    if (z.dataset.bz !== undefined) { STATE.bz.q = ''; const [a, b] = z.dataset.bz.split('|'); STATE.bz.path = a === '' ? [] : b === undefined ? [+a] : [+a, b]; }
    if (z.dataset.bzp) { STATE.bz.q = ''; } if (z.dataset.bzp) STATE.bz.path = [...STATE.bz.path.slice(0, 2), z.dataset.bzp];
    render();
});
document.addEventListener('input', (e) => { if ((e.target.id === 'ahq' || e.target.id === 'ahl') && STATE) { const iid = e.target.id; STATE.ah[iid === 'ahq' ? 'q' : 'lore'] = e.target.value; STATE.ah.page = 0; renderSoon(); return; }
    if (e.target.id === 'bzq' && STATE) { STATE.bz.q = e.target.value; renderSoon(); } });
document.addEventListener('click', (e) => {
    if (!STATE) return;
    const t = e.target.closest('[data-tab],[data-ep],[data-bp]'); if (!t) return;
    if (t.dataset.tab) STATE.tab = t.dataset.tab; if (t.dataset.ep !== undefined) STATE.enderPage = +t.dataset.ep; if (t.dataset.bp !== undefined) STATE.bpSel = +t.dataset.bp;
    render();
});
$('#setkey').addEventListener('click', () => {
    const cur = getKey();
    const k = prompt('Hypixel API key (stored only in this browser). Paste the key only, no quotes:', cur);
    if (k !== null) {
        const m = k.match(/[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}/); // keys are UUIDs; strips quotes, spaces, stray characters
        const clean = k.trim() ? (m ? m[0].toLowerCase() : k.replace(/[\s"'`]/g, '')) : '';
        setKey(clean);
        if (clean) fetch('https://api.hypixel.net/v2/skyblock/profiles?uuid=42c9996da7f14323b04b725994cdecb8', { headers: { 'API-Key': clean } }).then((r) => r.json()).then((d) => { alert(d.success ? 'Key accepted by Hypixel. Reload the page to use it.' : 'Hypixel rejected this key: ' + (d.cause || 'unknown') + '. Re-copy it from developer.hypixel.net (the key for this app) and try again.'); }).catch(() => alert('Saved, but could not reach Hypixel to test the key.'));
    }
    $('#keybanner').classList.add('hidden');
});
$('#load').addEventListener('click', () => {
    const ign = $('#ign').value.trim(); histAdd('ign', ign);
    if (ign) loadPlayer(ign).catch(showErr);
});
$('#keybanner').classList.add('hidden');

$('#ign').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#load').click(); });
document.addEventListener('change', (e) => { if (e.target.id === 'profsel') loadPlayer(e.target.dataset.ign, e.target.value).catch(showErr); });
if (INIT_VIEW.player) { $('#ign').value = INIT_VIEW.player; histAdd('ign', INIT_VIEW.player); loadPlayer(INIT_VIEW.player, INIT_VIEW.profile || undefined).catch(showErr); }

{ const f = lsGet('lorefont', 'mono'); document.body.dataset.font = f; const sel = document.getElementById('fontsel'); if (sel) { sel.value = f; sel.addEventListener('change', () => { document.body.dataset.font = sel.value; lsSet('lorefont', sel.value); const pv = document.createElement('div'); toast('Lore font: ' + sel.options[sel.selectedIndex].text.replace('Lore font: ', '')); }); } }

document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-clr]'); if (!b || !STATE) return; const id = b.dataset.clr; clearTimeout(RDT); if (id === 'ahq') { STATE.ah.q = ''; STATE.ah.page = 0; } else if (id === 'ahl') { STATE.ah.lore = ''; STATE.ah.page = 0; if ('onlyLore' in STATE.ah) STATE.ah.onlyLore = false; } else if (id === 'bzq') STATE.bz.q = ''; render(); const el = document.getElementById(id); if (el) el.focus(); });

function profSel(s) {
    const mode = (x) => { const g = x.game_mode || x.members?.[s.uuid]?.profile?.game_mode; return g ? { ironman: 'Iron Man', island: 'Stranded', bingo: 'Bingo' }[g] || prettyKey(g) : 'Classic'; };
    const card = (x) => { const m = x.members?.[s.uuid] || {}, n = Object.keys(x.members || {}).length, sel = x.cute_name === s.p.cute_name; const lvl = ((m.leveling?.experience || 0) / 100);
        return '<div class="pcard' + (sel ? ' cur' : '') + '" data-ps="pick|' + esc(x.cute_name) + '"><div class="pn">' + esc(x.cute_name) + (sel ? ' <span class="pb">viewing</span>' : '') + (x.selected ? ' <span class="pb g">last played in game</span>' : '') + '</div><div class="pm">' + mode(x) + ' &middot; ' + (n > 1 ? 'Co-op, ' + n + ' members' : 'Solo') + '</div><div class="pm">SkyBlock level ' + (lvl ? lvl.toFixed(0) : '?') + (x.created_at ? ' &middot; created ' + new Date(x.created_at).toLocaleDateString() : '') + '</div></div>'; };
    const cur = s.p, open = !!s.psOpen;
    return '<div class="psel"><button class="tab" data-ps="toggle" title="Switch profile">' + tabIcon('item/name_tag') + esc(cur.cute_name) + ' &#9662;</button>' + (open ? '<div class="plist">' + s.profiles.slice().sort((a, b) => (b.selected ? 1 : 0) - (a.selected ? 1 : 0) || ((b.members?.[s.uuid]?.leveling?.experience || 0) - (a.members?.[s.uuid]?.leveling?.experience || 0))).map(card).join('') + '<div class="pm" style="padding:4px 8px">Mode shows Classic when the API gives no mode field. Level is read from this player on each profile.</div></div>' : '') + '</div>';
}
document.addEventListener('click', (e) => { const z = e.target.closest?.('[data-ps]'); if (!STATE) return; if (!z) { if (STATE.psOpen) { STATE.psOpen = false; render(); } return; } const [k, v] = z.dataset.ps.split('|'); if (k === 'toggle') { STATE.psOpen = !STATE.psOpen; render(); } else if (k === 'pick') { STATE.psOpen = false; if (v === STATE.p.cute_name) { render(); return; } loadPlayer(STATE.ign, v).catch(showErr); } });

document.addEventListener('click', (e) => { const nb = e.target.closest?.('[data-nwview]'); if (nb && STATE) { STATE.nwView = nb.dataset.nwview; render(); return; } });
document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-viewauction]'); if (!b) return; const cmd = '/viewauction ' + b.dataset.viewauction; const done = () => { const t = b.textContent; b.textContent = 'Copied'; setTimeout(() => { b.textContent = t; }, 1500); }; if (navigator.clipboard?.writeText) navigator.clipboard.writeText(cmd).then(done, () => { prompt('Copy this, then paste it in game chat:', cmd); }); else prompt('Copy this, then paste it in game chat:', cmd); });
document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-accsort]'); if (!b || !STATE) return; const ST = STATE.accSort = STATE.accSort || { k: 'default', d: 1 }; const k = b.dataset.accsort; if (ST.k === k && k !== 'default') ST.d = -ST.d; else { ST.k = k; ST.d = ['rarity', 'mp', 'recomb', 'price'].includes(k) ? -1 : 1; } render(); });

// ---- auto refresh. Prices (Bazaar + lowest BIN) every 2 min; full profile reload every 6 min. Hypixel's key limit is 300 requests per 5 min (per a 2024 Hypixel forum post, not re-verified in the current docs); a profile reload is roughly 5 to 8 requests, so this stays far below it.
// It pauses while the tab is hidden, backs off (x2, up to 16 min) after any error, and never re-renders the Market and Auction House tabs (so a search in progress is not wiped); their data is still refreshed in memory.
const AR = { on: lsGet('autorefresh', true), tick: 0, busy: false, err: 0, last: null, timer: 0 };
function arPaint() { const b = document.getElementById('arbtn'), t = document.getElementById('arstat'); if (b) b.textContent = 'Auto-refresh: ' + (AR.on ? 'on' : 'off'); if (t) t.textContent = AR.last ? 'Data updated ' + AR.last.toLocaleTimeString() + (AR.err ? ' (last refresh failed, retrying later)' : '') : ''; }
async function arRun() {
    if (!AR.on || AR.busy || document.hidden || !STATE) return; AR.busy = true;
    try {
        AR.tick++;
        const [bz, lb] = await Promise.all([j('https://api.hypixel.net/v2/skyblock/bazaar'), fetch('https://lb.tricked.pro/lowestbins').then((r) => r.ok ? r.json() : Promise.reject(new Error('lb ' + r.status)))]);
        STATE.bazaar = bz; LB = lb; STATE.nw = null; STATE._ownAcc = null;
        if (AR.tick % 3 === 0) await loadPlayer(STATE.ign, STATE.p?.cute_name, true);
        else if (!['mk', 'ah'].includes(STATE.tab)) refreshRender();
        AR.last = new Date(); AR.err = 0;
    } catch (e) { AR.err = Math.min(AR.err + 1, 3); }
    AR.busy = false; arPaint(); arSchedule();
}
function arSchedule() { clearTimeout(AR.timer); if (AR.on) AR.timer = setTimeout(arRun, 120000 * Math.pow(2, AR.err)); }
document.addEventListener('click', (e) => { if (e.target.id !== 'arbtn') return; AR.on = !AR.on; localStorage.setItem('autorefresh', JSON.stringify(AR.on)); if (AR.on) arSchedule(); else clearTimeout(AR.timer); arPaint(); });
AR.last = new Date(); arPaint(); arSchedule();

document.addEventListener('change', (e) => { if (e.target.id === 'ahstars' && STATE?.ah) { STATE.ah.stars = e.target.value; STATE.ah.page = 0; render(); } });

// Compare two players: the second player is loaded with the same pipeline as the first (loadPlayer in compare mode) so every number uses the same method on both sides.
function cmpVals(S) {
    const me = S.me, exp = me.player_data?.experience || {}, V = {};
    const nw = S.nw; V.nw = nw ? nw.total : null; V.nwnc = nw ? nw.nc : null; V.coins = (me.currencies?.coin_purse || 0) + (S.p.banking?.balance || 0) + (me.profile?.bank_account || 0);
    V.sblvl = (me.leveling?.experience || 0) / 100;
    let sum = 0, cnt = 0; V.skills = {};
    for (const k of SKILL_NAMES) { const def = RES.skills[k.toUpperCase()]; const xp = exp['SKILL_' + k.toUpperCase()] || 0; if (!def) { V.skills[k] = null; continue; } const r = levelFrom(xp, def.levels.map((l) => l.totalExpRequired), def.maxLevel); V.skills[k] = { v: r.lvl + r.frac, t: lvlStr(r) }; sum += r.lvl + r.frac; cnt++; }
    V.avg = cnt ? sum / cnt : null;
    V.sl = {}; const bosses = me.slayer?.slayer_bosses || {};
    for (const k of SLAYER_KEYS) { const b = bosses[k]; V.sl[k] = { lv: b ? slayerLevel(k, b.xp || 0) : 0, xp: b?.xp || 0 }; }
    const dg = me.dungeons || {}, ct = dg.dungeon_types?.catacombs || {}; const cl = cataLevel(ct.experience || 0); V.cata = { v: cl.lvl + cl.frac, t: lvlStr(cl) }; V.secrets = dg.secrets || 0;
    V.classes = {}; for (const c of ['healer', 'mage', 'berserk', 'archer', 'tank']) { const r = cataLevel(dg.player_classes?.[c]?.experience || 0); V.classes[c] = { v: r.lvl + r.frac, t: lvlStr(r) }; }
    V.pets = (me.pets_data?.pets || []).length; V.fairy = me.fairy_soul?.total_collected ?? null; V.museum = S.museumVal ?? null;
    return V;
}
function tabCmp(s) {
    const c = s.cmp; let h = '<section><h3>' + tabIcon('item/compass') + 'Compare players</h3><div class="bzbar"><input id="cmpign" placeholder="Other player (IGN)" value="' + esc(c?.ign || '') + '" style="width:200px" autocomplete="off" autocapitalize="off"><input id="cmpprof" placeholder="Profile (blank = last played)" value="' + esc(c?.prof || '') + '" style="width:210px" autocomplete="off" autocapitalize="off"><button class="tab" data-cmp="go">' + tabIcon('item/compass') + 'Compare</button></div>';
    h += '<p class="hint">Compares ' + esc(s.ign) + ' (profile "' + esc(s.p.cute_name) + '") with another player. Both sides are loaded and calculated the same way (same skill tables, slayer tables, Networth pricing). Green = higher.</p>';
    if (!c) return h + '</section>';
    if (c.loading) return h + '<p class="empty">Loading ' + esc(c.ign) + '...</p></section>';
    if (c.err) return h + '<p class="empty">Could not compare: ' + esc(c.err) + '</p></section>';
    if (!c.s) return h + '<p class="empty">Press Compare to load ' + esc(c.ign || 'the other player') + '.</p></section>';
    const B = c.s, a = cmpVals(s), b = cmpVals(B);
    const note = c.prof && c.prof.toLowerCase() !== B.p.cute_name.toLowerCase() ? '<p class="hint">No profile named "' + esc(c.prof) + '" for ' + esc(B.ign) + ', so their last played profile "' + esc(B.p.cute_name) + '" is shown.</p>' : '';
    const cell = (x, y, f) => { const win = x != null && y != null && x > y; return '<td' + (win ? ' style="color:#5f5;font-weight:700"' : '') + '>' + (x == null ? '-' : f(x)) + '</td>'; };
    const row = (label, x, y, f, tx, ty) => '<tr><td style="text-align:left">' + label + '</td>' + cell(x, y, tx ? () => tx : f) + cell(y, x, ty ? () => ty : f) + '</tr>';
    const money = (n) => coins(n);
    let t = '<div class="tblwrap"><table class="floors lt"><thead><tr><th style="text-align:left"></th><th>' + esc(s.ign) + '<br><span class="hint">' + esc(s.p.cute_name) + '</span></th><th>' + esc(B.ign) + '<br><span class="hint">' + esc(B.p.cute_name) + '</span></th></tr></thead><tbody>';
    const sec = (n) => '<tr><td colspan="3" style="text-align:left;color:var(--dim)"><b>' + n + '</b></td></tr>';
    t += sec('Wealth') + row('Networth', a.nw, b.nw, money) + row('Non-cosmetic networth', a.nwnc, b.nwnc, money) + row('Purse + bank', a.coins, b.coins, money) + row('Museum value', a.museum, b.museum, money);
    t += sec('Progress') + row('SkyBlock level', a.sblvl, b.sblvl, (n) => n.toFixed(1)) + row('Fairy souls', a.fairy, b.fairy, num) + row('Pets', a.pets, b.pets, num);
    t += sec('Skills') + row('Skill average', a.avg, b.avg, (n) => n.toFixed(2));
    for (const k of SKILL_NAMES) t += row(icon(k) + prettyKey(k), a.skills[k]?.v, b.skills[k]?.v, null, a.skills[k]?.t, b.skills[k]?.t);
    t += sec('Slayers (level, XP)');
    for (const k of SLAYER_KEYS) t += row(icon(k) + prettyKey(k), a.sl[k].xp, b.sl[k].xp, null, a.sl[k].lv + ' (' + fmt(a.sl[k].xp) + ')', b.sl[k].lv + ' (' + fmt(b.sl[k].xp) + ')');
    t += sec('Dungeons') + row('Catacombs', a.cata.v, b.cata.v, null, a.cata.t, b.cata.t) + row('Secrets', a.secrets, b.secrets, num);
    for (const k of ['healer', 'mage', 'berserk', 'archer', 'tank']) t += row(prettyKey(k), a.classes[k].v, b.classes[k].v, null, a.classes[k].t, b.classes[k].t);
    return h + note + t + '</tbody></table></div><p class="hint">Not compared yet: Magical Power and stats (not computed on this site). A "-" means the API did not report it. Networth uses the same price list and rules for both players.</p></section>';
}
async function cmpGo() {
    const a = STATE; if (!a) return; const ign = ($('#cmpign')?.value || '').trim(), prof = ($('#cmpprof')?.value || '').trim(); if (!ign) return;
    a.cmp = { ign, prof, loading: true }; render();
    try {
        if (!NWP) { nwLoad(); await nwLoad.p; } if (!NWP) throw new Error('price list not loaded');
        const B = await loadPlayer(ign, prof || undefined, true, true); B.nw = nwCompute(B); if (!a.nw) a.nw = nwCompute(a);
        a.cmp = { ign: B.ign, prof, s: B };
    } catch (err) { a.cmp = { ign, prof, err: String(err.message || err) }; }
    if (STATE === a) render();
}
document.addEventListener('click', (e) => { if (e.target.closest?.('[data-cmp]')) cmpGo(); });
document.addEventListener('keydown', (e) => { if (e.target.id === 'cmpign' || e.target.id === 'cmpprof') { if (e.key === 'Enter') cmpGo(); } });

// ---- Rift tab. Every field comes from the profile member's `rift` object, `currencies.motes_purse`, `player_stats.rift`, `player_stats.races.rift_race_best_time`, `objectives.rift_*`, `player_data.visited_zones` and `slayer.slayer_bosses.vampire` (field names checked against live profiles).
const RIFT_SOULS = ["RIFT_1", "SOUL_IN_A_BOX", "WOODS_WATER_SOUL", "WOODS_FLOWER_POT", "BETWEEN_BRANCHES", "LAGOON_PARKOUR", "RIFT_CAKE_2", "RIFT_CAKE", "DOLPHIN_PARKOUR", "TREE_LAUNCH", "FARM_BALLOONS", "BACK2BASICS", "PIECE_TREE", "LAGOON_SHOP_SOUL", "FROG_JUMP_PAD", "BARK_TREE", "WOODS_PHANTOM", "HOT_DOG_SOUL", "WEST_VILLAGE_MIDAIR", "WEST_VILLAGE_KAT", "TWO_PLAYERS_SOUL", "buttons_soul", "BEANSTALK", "ROCKS_GAME_SOUL", "LONG_SHROOM", "TELKAR", "SCAMMER_SOUL", "PLAZA_BALLOONS", "LONELY_SOUL", "PLAZA_MIDAIR", "RABBIT_HAT_SOUL", "HORSING_AROUND", "PLAZA_PHANTOM", "LIVING_CAVE_WALL", "SAY_HI", "COLOSSEUM_PILLARS", "CASTLE_BALLOONS", "CASTLE_MIDAIR", "CASTLE_PHANTOM", "CASTLE_FLOWERS", "STANDING_THERE", "FAIRY_TOWER_SOUL", "MOUNTAIN_IKRUS", "WALK_OF_FAME_WALL", "MOUNTAIN_BALLOONS", "MOUNTAIN_UBIK_BOXES", "MOUNTAIN_SUNGECKO_PERKS", "MOUNTAIN_UBIK_TATS", "LEAP_OF_FAITH", "MOUNTAIN_PHANTOM", "MOUNTAIN_FLOWERS", "MOUNTAIN_UBIK_AVERAGES"]; // the 52 Enigma Soul ids: taken from a profile that has all 52 (wiki lists 52 as of the Dec 2024 Mountaintop update)
const RIFT_CHARMS = { wyldly_supreme: ['Supreme Timecharm', 'Wyld Woods'], chicken_n_egg: ['Chicken N Egg Timecharm', 'Village Plaza'], mirrored: ['Mirrored Timecharm', 'Mirrorverse'], citizen: ['SkyBlock Citizen Timecharm', 'Living Cave'], lazy_living: ['Living Timecharm', 'Living Cave'], slime: ['Globulate Timecharm', 'Barrier Street / Stillgore Chateau'], vampiric: ['Vampiric Timecharm', 'The Mountaintop (unobtainable since May 5, 2023 per the wiki)'], mountain: ['Celestial Timecharm', 'The Mountaintop'] };
const RIFT_EYES = { wizard_tower: 'Wizard Tower', fisherman_hut: 'Fisherman Hut', dreadfarm: 'Dreadfarm', plaza: 'Village Plaza', colosseum: 'Colosseum', castle: 'Stillgore Chateau (Castle)', mountaintop: 'The Mountaintop' };
const RIFT_STATS = { visits: 'Rift visits', pass_consumed: 'Rift Passes consumed', lifetime_motes_earned: 'Lifetime Motes earned', motes_orb_pickup: 'Motes orbs picked up', woods_larva_killed: 'Wyld Woods: larvae killed', woods_odonata_bottled: 'Wyld Woods: odonata bottled', lagoon_mushroom_popped_out: 'Black Lagoon: mushrooms popped', lagoon_leech_supreme_killed: 'Black Lagoon: Leech Supremes killed', lagoon_lil_pads_sold: 'Black Lagoon: Lil Pads sold', lagoon_rocks_game_complete: 'Black Lagoon: rocks game completed', dreadfarm_wilted_harvested: 'Dreadfarm: Wilted Berberis harvested', dreadfarm_bean_bulb_collected: 'Dreadfarm: Bean Bulbs collected', dreadfarm_caducous_harvested: 'Dreadfarm: Caducous Stems harvested', dreadfarm_agaricus_harvested: 'Dreadfarm: Agaricus Caps harvested', dreadfarm_chicken_killed: 'Dreadfarm: chickens killed', dreadfarm_riftwarts_harvested: 'Dreadfarm: Riftwarts harvested', west_vermin_vacuumed: 'West Village: vermin vacuumed', west_cake_part_eaten: 'West Village: cake parts eaten', west_hot_dogs_given: 'West Village: hot dogs given', plaza_red_light_deaths: 'Village Plaza: red light deaths', plaza_hay_deaths: 'Village Plaza: hay deaths', plaza_pillar_deaths: 'Village Plaza: pillar deaths', plaza_horsezooka_shot: 'Village Plaza: Horsezooka shots', popped_balloons: 'Balloons popped', living_metal_spawnegg_used: 'Living Metal spawn eggs used', living_metal_piece_maxed: 'Living Metal pieces maxed', living_cave_snake_collected: 'Living Cave: snakes collected', colosseum_blaster_shots: 'Colosseum: blaster shots', colosseum_bacte_defeated: 'Colosseum: Bacte defeated', colosseum_globowls_at_tentacle: 'Colosseum: globowls at the tentacle', castle_effigy_broken: 'Chateau: effigies broken', castle_sent_to_prison: 'Chateau: sent to prison', shen_item_bought: 'Shen: items bought' };
const rdate = (t) => t ? new Date(t).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' }) : '-';
const rname = (k) => prettyKey(String(k).replace(/^rift_/, ''));
function tabRift(s) {
    const me = s.me, r = me.rift || {}, ps = me.player_stats?.rift || {}, cur = me.currencies || {};
    const hasData = (o) => o !== null && typeof o === 'object' ? Object.values(o).some(hasData) : o != null; const none = !hasData({ ...r, access: null }) && !Object.keys(ps).length && cur.motes_purse == null;
    const tt = (n, lines) => '<div style="color:#fa0;font-weight:700">' + esc(n) + '</div>' + lines.map((l) => '<div style="color:#aaa">' + l + '</div>').join('');
    const stat = (k, v, tip, ic) => '<div class="stat"' + (tip ? ' data-tip="' + esc(tip) + '"' : '') + '><div class="k">' + (ic ? tabIcon(ic) : '') + esc(k) + '</div><div class="v">' + v + '</div></div>';
    let h = '<section><h3>' + tabIcon('item/ender_eye') + 'The Rift</h3>';
    if (none) return h + '<p class="empty">The API returns no Rift progress for this profile member: no Motes, souls, Timecharms, eyes, cats, Rift items or Rift stats. That means the Rift has not been entered on this profile (or the data is not shared).' + (r.access?.charge_track_timestamp ? ' The only Rift field present is a charge-track timestamp (' + rdate(r.access.charge_track_timestamp) + ').' : '') + '</p></section>';
    const lt = Object.entries(ps).filter(([k]) => k !== 'visits' && k !== 'pass_consumed' && k !== 'lifetime_motes_earned' && k !== 'motes_orb_pickup');
    h += '<div class="statgrid">' +
        stat('Motes (purse)', cur.motes_purse != null ? num(cur.motes_purse) : '-', tt('Motes purse', ['Current Motes, from currencies.motes_purse.']), 'item/ender_eye') +
        stat('Lifetime Motes earned', ps.lifetime_motes_earned != null ? num(ps.lifetime_motes_earned) : '-', tt('Lifetime Motes earned', ['player_stats.rift.lifetime_motes_earned', ps.lifetime_motes_earned != null ? 'Exact: ' + ps.lifetime_motes_earned.toLocaleString() : '']), 'item/ender_eye') +
        stat('Motes orbs picked up', ps.motes_orb_pickup != null ? num(ps.motes_orb_pickup) : '-', null, 'item/ender_eye') +
        stat('Rift visits', ps.visits != null ? num(ps.visits) : '-', tt('Rift visits', ['player_stats.rift.visits']), 'item/diamond') +
        stat('Rift Passes consumed', ps.pass_consumed != null ? num(ps.pass_consumed) : '-', tt('Rift Passes consumed', ['player_stats.rift.pass_consumed']), 'item/paper') +
        stat('Rift race best time', me.player_stats?.races?.rift_race_best_time != null ? (me.player_stats.races.rift_race_best_time / 1000).toFixed(3) + ' s' : '-', tt('Rift race best time', ['player_stats.races.rift_race_best_time (stored in ms).']), 'item/golden_boots') + '</div>';
    // Enigma souls
    const found = new Set(r.enigma?.found_souls || []); const known = new Set(RIFT_SOULS);
    const extra = [...found].filter((x) => !known.has(x));
    h += '<h3>' + tabIcon('item/ender_pearl') + 'Enigma Souls <span style="color:var(--dim);font-weight:400;font-size:14px">' + found.size + ' / ' + RIFT_SOULS.length + (r.enigma?.bought_cloak ? ' &middot; Enigma Cloak bought' : '') + (r.enigma?.claimed_bonus_index != null ? ' &middot; bonus index claimed: ' + r.enigma.claimed_bonus_index : '') + '</span></h3><div class="grid wide" style="grid-template-columns:repeat(auto-fill,40px)">' +
        RIFT_SOULS.concat(extra).map((id) => { const f = found.has(id); return '<div class="slot has" style="' + (f ? 'border-color:#5f5' : 'opacity:.4') + '" data-tip="' + esc(tt(rname(id), [f ? '<span style="color:#5f5">Found</span>' : '<span style="color:#f55">Not found</span>', 'API id: ' + esc(id)])) + '">' + tabIcon('item/ender_pearl') + '</div>'; }).join('') + '</div>' +
        '<p class="hint">Green outline = found. The id list is taken from a profile that has all 52 (the wiki also lists 52). The API gives ids only, not locations. ' + (extra.length ? extra.length + ' found id(s) not in that list are shown at the end. ' : '') + 'Soul-order and claim rewards (Enigma bonus levels) are not given beyond the claimed index.</p>';
    // Timecharms
    const tc = (r.gallery?.secured_trophies || []); const tcm = new Map(tc.map((x) => [x.type, x]));
    h += '<h3>' + tabIcon('item/diamond') + 'Timecharms <span style="color:var(--dim);font-weight:400;font-size:14px">' + tc.length + ' / ' + Object.keys(RIFT_CHARMS).length + ' secured</span></h3><div class="grid wide" style="grid-template-columns:repeat(auto-fill,48px)">' +
        Object.entries(RIFT_CHARMS).concat(tc.filter((x) => !RIFT_CHARMS[x.type]).map((x) => [x.type, [rname(x.type), '?']])).map(([k, [nm, where]]) => { const x = tcm.get(k); return '<div class="slot has" style="' + (x ? 'border-color:#5f5' : 'opacity:.4') + '" data-tip="' + esc(tt(nm, [x ? '<span style="color:#5f5">Secured ' + rdate(x.timestamp) + '</span>' : '<span style="color:#f55">Not secured</span>', x ? 'Rift visit number when secured: ' + x.visits : '', 'Where: ' + esc(where), 'API id: gallery.secured_trophies type "' + esc(k) + '"'])) + '">' + tabIcon('item/diamond') + '</div>'; }).join('') + '</div>' +
        '<p class="hint">Names and locations are from the Hypixel SkyBlock wiki (8 Timecharms). The API gives only the trophy type, date and the visit number. ' + (r.gallery?.sent_trophy_dialogues ? 'Elise dialogues sent: ' + r.gallery.sent_trophy_dialogues.length + '. ' : '') + (r.gallery?.elise_step != null ? 'Elise step ' + r.gallery.elise_step + '. ' : '') + 'Rift Necklace stat gains and Rift Time are not in the API.</p>';
    // Eyes, cats
    const eyes = r.wither_cage?.killed_eyes || [];
    h += '<h3>' + tabIcon('item/ender_eye') + 'Porhtal\'s Eyes (Wither Cage) <span style="color:var(--dim);font-weight:400;font-size:14px">' + eyes.length + ' / ' + Object.keys(RIFT_EYES).length + '</span></h3><div class="statgrid">' + Object.entries(RIFT_EYES).map(([k, n]) => { const f = eyes.includes(k); return stat(n, f ? '<span style="color:#5f5">Killed</span>' : '<span style="color:#f55">Not yet</span>', tt(n + ' eye', ['API id: wither_cage.killed_eyes "' + k + '"']), 'item/ender_eye'); }).join('') + '</div>';
    const cats = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eight', 'ninth']; const dc = r.dead_cats || {}; const fc = dc.found_cats || [];
    h += '<h3>' + tabIcon('item/bone') + 'Dead Cats <span style="color:var(--dim);font-weight:400;font-size:14px">' + fc.length + ' / ' + cats.length + '</span></h3><div class="statgrid">' + cats.map((c, i) => stat('Cat ' + (i + 1), fc.includes(c) ? '<span style="color:#5f5">Found</span>' : '<span style="color:#f55">Not found</span>', tt('Dead Cat ' + (i + 1), ['API id: dead_cats.found_cats "' + c + '"']), 'item/bone')).join('') +
        stat('Talked to Jacquelle', dc.talked_to_jacquelle ? 'Yes' : 'No', null, 'item/paper') + stat('Detector picked up', dc.picked_up_detector ? 'Yes' : 'No', null, 'item/compass') + stat('Montezuma pet unlocked', dc.unlocked_pet ? 'Yes' : 'No', null, 'item/bone') + '</div>';
    const mz = dc.montezuma;
    if (mz) h += '<div class="stat" style="margin:6px 0 20px" data-tip="' + esc(tt(rname(mz.type || 'Montezuma'), ['Rarity: ' + esc(mz.tier || '?'), 'Pet XP: ' + num(mz.exp || 0), 'Active: ' + (mz.active ? 'yes' : 'no'), 'Held item: ' + esc(mz.heldItem || 'none'), 'Candy used: ' + (mz.candyUsed || 0), 'Skin: ' + esc(mz.skin || 'none'), 'From dead_cats.montezuma (not in the normal pets list)'])) + '"><div class="k">' + tabIcon('item/bone') + 'Montezuma pet (Fractured Montezuma Soul)</div><div class="v">' + esc(prettyKey((mz.tier || '').toLowerCase())) + ' &middot; ' + num(mz.exp || 0) + ' XP' + (mz.active ? ' &middot; active' : '') + '</div></div>';
    // Gear
    h += '<h3>' + tabIcon('item/diamond_chestplate') + 'Rift armor & equipment</h3>' + '<div class="subgrp">Armor</div>' + gridHtml([...s.rArmor].reverse().length ? [...s.rArmor].reverse() : [null, null, null, null]) + '<div class="subgrp">Equipment</div>' + gridHtml(s.rEquip.length ? s.rEquip : [null, null, null, null]) +
        '<h3>' + tabIcon('block/barrel_side') + 'Rift inventory</h3>' + (s.rMain.length ? gridHtml(s.rMain.slice(9, 36)) + '<div class="subgrp">Hotbar</div>' + gridHtml(s.rMain.slice(0, 9)) : '<p class="hint">Empty.</p>') +
        '<h3>' + tabIcon('item/ender_pearl') + 'Rift ender chest</h3>' + (s.rEnder.some(Boolean) ? (() => { const pg = Math.ceil(s.rEnder.length / 45), cp = Math.min(s.enderPage, pg - 1); return (pg > 1 ? '<div class="picker">' + Array.from({ length: pg }, (_, i) => '<button class="tab' + (i === cp ? ' on' : '') + '" data-ep="' + i + '">Page ' + (i + 1) + '</button>').join('') + '</div>' : '') + gridHtml(s.rEnder.slice(cp * 45, cp * 45 + 45)); })() : '<p class="hint">Empty.</p>') +
        '<p class="hint">Rift items are untradeable, so there is no market price and no gear value (skyhelper-networth does not count the Rift inventory either). Hover items for full lore.</p>';
    // Per-area progress
    const A = (n, ic, rows) => '<div class="subgrp" style="color:var(--text)">' + tabIcon(ic) + ' <b>' + n + '</b></div>' + '<div class="rows">' + rows.filter(Boolean).join('') + '</div>';
    const row = (k, v, tip) => (v == null || v === '') ? '' : '<div class="row"><span class="name" style="flex:1">' + k + '</span><span class="val" style="text-align:right;max-width:70%">' + v + '</span></div>';
    const L = (a) => Array.isArray(a) ? a.length + (a.length ? ' (' + a.map((x) => esc(typeof x === 'object' ? JSON.stringify(x) : prettyKey(x))).join(', ') + ')' : '') : a;
    const yn = (b) => b == null ? null : b ? 'Yes' : 'No';
    const vp = r.village_plaza || {}, wv = r.west_village || {}, ww = r.wyld_woods || {}, bl = r.black_lagoon || {}, wt = r.wizard_tower || {}, ca = r.castle || {}, df = r.dreadfarm || {}, ac = r.access || {};
    h += '<h3>' + tabIcon('item/map') + 'Rift quest and area progress</h3>' +
        A('Village Plaza', 'item/oak_sign', [row('Murder mystery step (part 1 / 2 / 3)', vp.murder ? [vp.murder.step_index, vp.murder.step_index_pt2, vp.murder.step_index_pt3].map((x) => x ?? '-').join(' / ') : null), row('Murder room clues found', vp.murder ? L(vp.murder.room_clues || []) : null), row('Barry: talked / reward received', vp.barry_center ? yn(vp.barry_center.first_talk_to_barry) + ' / ' + yn(vp.barry_center.received_reward) : null), row('Barry: convinced', vp.barry_center ? L(vp.barry_center.convinced || []) : null), row('Cowboy: stage', vp.cowboy?.stage), row('Cowboy: hay eaten', vp.cowboy?.hay_eaten != null ? num(vp.cowboy.hay_eaten) : null), row('Cowboy: rabbit name', vp.cowboy?.rabbit_name), row('Cowboy: carrots exported', vp.cowboy?.exported_carrots), row('Lonely Dave: seconds sat', vp.lonely?.seconds_sitting != null ? num(vp.lonely.seconds_sitting) : null), row('Seraphine: step', vp.seraphine?.step_index), row('Got scammed', yn(vp.got_scammed)), row('Barter bank', vp.barter_bank && Object.keys(vp.barter_bank).length ? esc(JSON.stringify(vp.barter_bank)) : null)]) +
        A('Wyld Woods', 'item/stick', [row('Three Brothers talked to', L(ww.talked_threebrothers || [])), row('Bughunter step', ww.bughunter_step), row('Sirius Q&A started / chain done / completed', ww.sirius_started_q_a != null ? [ww.sirius_started_q_a, ww.sirius_q_a_chain_done, ww.sirius_completed_q_a].map(yn).join(' / ') : null), row('Sirius doubloon claimed', yn(ww.sirius_claimed_doubloon))]) +
        A('Black Lagoon', 'item/water_bucket', [row('Talked to Edwin', yn(bl.talked_to_edwin)), row('Science paper received / delivered', bl.received_science_paper != null ? yn(bl.received_science_paper) + ' / ' + yn(bl.delivered_science_paper) : null), row('Completed step', bl.completed_step)]) +
        A('Wizard Tower', 'item/blaze_rod', [row('Wizard quest step', wt.wizard_quest_step), row('Crumbs laid out', wt.crumbs_laid_out)]) +
        A('West Village', 'item/book', [row('Crazy Kloon: quest complete / talked', wv.crazy_kloon ? yn(wv.crazy_kloon.quest_complete) + ' / ' + yn(wv.crazy_kloon.talked) : null), row('Kloon terminals hacked', wv.crazy_kloon ? L(wv.crazy_kloon.hacked_terminals || []) : null), row('Kloon colors chosen', wv.crazy_kloon?.selected_colors ? Object.entries(wv.crazy_kloon.selected_colors).map(([a, b]) => esc(prettyKey(a) + ': ' + prettyKey(b.toLowerCase()))).join(', ') : null), row('Mirrorverse rooms visited', wv.mirrorverse ? L(wv.mirrorverse.visited_rooms || []) : null), row('Mirrorverse upside-down (hard)', yn(wv.mirrorverse?.upside_down_hard)), row('Mirrorverse reward claimed', yn(wv.mirrorverse?.claimed_reward)), row('Mirrorverse chest items claimed', wv.mirrorverse ? L(wv.mirrorverse.claimed_chest_items || []) : null), row('Kat house: Mosquito / Silverfish / Spider in bin', wv.kat_house ? [wv.kat_house.bin_collected_mosquito, wv.kat_house.bin_collected_silverfish, wv.kat_house.bin_collected_spider].map((x) => x ?? '-').join(' / ') : null), row('Glyphs: completed', yn(wv.glyphs?.completed)), row('Glyphs: current glyph', wv.glyphs?.current_glyph), row('Glyphs: wand / bracelet claimed', wv.glyphs ? yn(wv.glyphs.claimed_wand) + ' / ' + yn(wv.glyphs.claimed_bracelet) : null)]) +
        A('Stillgore Chateau', 'item/iron_bars', [row('Pathway skip unlocked', yn(ca.unlocked_pathway_skip)), row('Fairylosopher step', ca.fairy_step)]) +
        A('Dreadfarm', 'item/wheat', [row('Shania stage', df.shania_stage), row('Caducous Feeder uses', df.caducous_feeder_uses ? df.caducous_feeder_uses.length + (df.caducous_feeder_uses.length ? ' (last ' + rdate(Math.max(...df.caducous_feeder_uses)) + ')' : '') : null)]) +
        A('Access & boundaries', 'item/paper', [row('Last free Rift visit', ac.last_free ? rdate(ac.last_free) : null), row('Rift Prism consumed', yn(ac.consumed_prism)), row('Charge track timestamp', ac.charge_track_timestamp ? rdate(ac.charge_track_timestamp) : null), row('Purchased boundaries', r.lifetime_purchased_boundaries ? L(r.lifetime_purchased_boundaries) : null)]);
    const sq = r.slayer_quest; const vb = me.slayer?.slayer_bosses?.vampire;
    if (sq || vb) h += A('Vampire Slayer (Rift)', 'item/redstone', [row('Active quest tier / state', sq ? 'T' + sq.tier + ', completion state ' + sq.completion_state : null), row('Quest solo / used armor', sq ? yn(sq.solo) + ' / ' + yn(sq.used_armor) : null), row('Quest started', sq?.start_timestamp ? rdate(sq.start_timestamp) : null), row('Quest combat XP', sq?.combat_xp), row('Vampire slayer XP', vb ? num(vb.xp || 0) : null), row('Boss kills T0 to T4', vb ? [0, 1, 2, 3, 4].map((t) => vb['boss_kills_tier_' + t] || 0).join(' / ') : null), row('Boss attempts T3 / T4', vb ? (vb.boss_attempts_tier_3 || 0) + ' / ' + (vb.boss_attempts_tier_4 || 0) : null)]);
    // Lifetime stats (every key of player_stats.rift)
    h += '<h3>' + tabIcon('item/writable_book') + 'Lifetime Rift stats</h3><div class="statgrid">' + lt.map(([k, v]) => typeof v === 'object' ? stat(RIFT_STATS[k] || prettyKey(k), num(v.total ?? 0), tt(RIFT_STATS[k] || prettyKey(k), Object.entries(v).map(([a, b]) => esc(prettyKey(a)) + ': ' + num(b)).concat(['player_stats.rift.' + k]))) : stat(RIFT_STATS[k] || prettyKey(k), num(v), tt(RIFT_STATS[k] || prettyKey(k), ['player_stats.rift.' + k + (RIFT_STATS[k] ? '' : ' (name not in my list)')]))).join('') + '</div>';
    // Objectives
    const ob = Object.entries(me.objectives || {}).filter(([k]) => k.startsWith('rift_')).sort((a, b) => (b[1].completed_at || 0) - (a[1].completed_at || 0));
    const dn = ob.filter(([, v]) => v.status === 'COMPLETE').length;
    h += '<h3>' + tabIcon('item/writable_book') + 'Rift objectives <span style="color:var(--dim);font-weight:400;font-size:14px">' + dn + ' complete, ' + (ob.length - dn) + ' other</span></h3>';
    h += ob.length ? '<details><summary style="cursor:pointer;color:var(--accent)">Show all ' + ob.length + ' objectives</summary>' + tbl(['Objective', 'Status', 'Progress', 'Completed'], ob.map(([k, v]) => '<tr><td style="text-align:left">' + esc(rname(k)) + '</td><td style="color:' + (v.status === 'COMPLETE' ? '#5f5' : '#fd5') + '">' + esc(v.status) + '</td><td>' + (v.progress ?? '-') + '</td><td>' + (v.completed_at ? rdate(v.completed_at) : '-') + '</td></tr>').join('')) + '</details>' : '<p class="hint">None recorded.</p>';
    const vz = (me.player_data?.visited_zones || []).filter((z) => /^rift/i.test(z));
    h += '<h3>' + tabIcon('item/map') + 'Visited Rift zones <span style="color:var(--dim);font-weight:400;font-size:14px">' + vz.length + '</span></h3><p class="hint">' + (vz.length ? vz.map((z) => esc(rname(z))).join(', ') : 'None recorded.') + '</p>';
    h += '<h3>Not readable from the API</h3><p class="hint">Rift Time (and its sources), Rift Necklace stats, Enigma bonus stat totals, Motes per hour, Rift-specific SkyBlock XP, per-NPC dialogue progress beyond the fields above, and Rift item prices. Pets that give Rift Time are in the normal Pets tab. Names marked "from the wiki" are not API fields.</p></section>';
    return h;
}

// ---- Senither weight tab. Formula source: Senither/hypixel-skyblock-facade (src/generators/{Skills,Slayers,Dungeons}Generator.ts, src/constants), the same numbers as Altpapier/SkyHelperAPI constants/senitherWeight.js, which SkyHelper uses. Ported line by line; level tables from those repos.
const SW_XP = [50, 125, 200, 300, 500, 750, 1000, 1500, 2000, 3500, 5000, 7500, 10000, 15000, 20000, 30000, 50000, 75000, 100000, 200000, 300000, 400000, 500000, 600000, 700000, 800000, 900000, 1000000, 1100000, 1200000, 1300000, 1400000, 1500000, 1600000, 1700000, 1800000, 1900000, 2000000, 2100000, 2200000, 2300000, 2400000, 2500000, 2600000, 2750000, 2900000, 3100000, 3400000, 3700000, 4000000, 4300000, 4600000, 4900000, 5200000, 5500000, 5800000, 6100000, 6400000, 6700000, 7000000];
const SW_CATA = [50, 75, 110, 160, 230, 330, 470, 670, 950, 1340, 1890, 2665, 3760, 5260, 7380, 10300, 14400, 20000, 27600, 38000, 52500, 71500, 97000, 132000, 180000, 243000, 328000, 445000, 600000, 800000, 1065000, 1410000, 1900000, 2500000, 3300000, 4300000, 5600000, 7200000, 9200000, 12000000, 15000000, 19000000, 24000000, 30000000, 38000000, 48000000, 60000000, 75000000, 93000000, 116250000];
const SW_SKILLS = { mining: { e: 1.18207448, d: 259634, m: 60 }, foraging: { e: 1.232826, d: 259634, m: 50 }, enchanting: { e: 0.96976583, d: 882758, m: 60 }, farming: { e: 1.217848139, d: 220689, m: 60 }, combat: { e: 1.15797687265, d: 275862, m: 60 }, fishing: { e: 1.406418, d: 88274, m: 50 }, alchemy: { e: 1.0, d: 1103448, m: 50 }, taming: { e: 1.14744, d: 441379, m: 50 } };
const SW_SLAYERS = { revenant: { api: 'zombie', d: 2208, mod: 0.15 }, tarantula: { api: 'spider', d: 2118, mod: 0.08 }, sven: { api: 'wolf', d: 1962, mod: 0.015 }, enderman: { api: 'enderman', d: 1430, mod: 0.017 } };
const SW_CLASSES = { healer: 'healer', mage: 'mage', berserker: 'berserk', archer: 'archer', tank: 'tank' };
const SW_L50 = 569809640, SW_S50 = 55172425, SW_S60 = 111672425;
function swLevel(xp, table, max) { let lv = 0; for (const t of table) { xp -= t; if (xp < 0) return Math.min(lv + (1 - (-xp) / t), max); lv++; } return Math.min(lv, max); }
function swSkill(k, xp) { const g = SW_SKILLS[k]; const lv = swLevel(xp, SW_XP, g.m); const mx = g.m === 60 ? SW_S60 : SW_S50; let base = Math.pow(lv * 10, 0.5 + g.e + lv / 100) / 1250; if (xp > mx) base = Math.round(base); return { lv, xp, w: base, o: xp <= mx ? 0 : Math.pow((xp - mx) / g.d, 0.968) }; }
function swSlayer(k, xp) { const g = SW_SLAYERS[k]; if (xp <= 1e6) return { xp, w: xp === 0 ? 0 : xp / g.d, o: 0 }; let rem = xp - 1e6, mod = g.mod, o = 0; while (rem > 0) { const left = Math.min(rem, 1e6); o += Math.pow(left / (g.d * (1.5 + mod)), 0.942); mod += g.mod; rem -= left; } return { xp, w: 1e6 / g.d, o }; }
function swDung(type, xp) { const pm = type === 'catacombs' ? 0.0002149604615 : 0.0000045254834; const lv = swLevel(xp, SW_CATA, 50); const base = Math.pow(lv, 4.5) * pm; if (xp <= SW_L50) return { lv, xp, w: base, o: 0 }; const splitter = (4 * SW_L50) / base; return { lv, xp, w: Math.floor(base), o: Math.pow((xp - SW_L50) / splitter, 0.968) || 0 }; }
function senitherWeight(me) {
    const ex = me.player_data?.experience || {}, sb = me.slayer?.slayer_bosses || {}, dg = me.dungeons || {};
    const skills = {}; for (const k of Object.keys(SW_SKILLS)) skills[k] = swSkill(k, ex['SKILL_' + k.toUpperCase()] || 0);
    const slayers = {}; for (const [k, g] of Object.entries(SW_SLAYERS)) slayers[k] = swSlayer(k, sb[g.api]?.xp || 0);
    const dungeons = { catacombs: swDung('catacombs', dg.dungeon_types?.catacombs?.experience || 0) };
    for (const [k, api] of Object.entries(SW_CLASSES)) dungeons[k] = swDung(k, dg.player_classes?.[api]?.experience || 0);
    const sum = (o, f) => Object.values(o).reduce((t, x) => t + x[f], 0);
    const grp = (o) => ({ w: sum(o, 'w'), o: sum(o, 'o') });
    const g = { skills: grp(skills), slayers: grp(slayers), dungeons: grp(dungeons) };
    return { skills, slayers, dungeons, g, w: g.skills.w + g.slayers.w + g.dungeons.w, o: g.skills.o + g.slayers.o + g.dungeons.o };
}
function tabWeight(s) {
    const W = senitherWeight(s.me), L = lilyWeight(s.me); const f2 = (n) => n.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const hasSk = Object.values(W.skills).some((x) => x.xp > 0);
    const rows = (o, nm, ic, dung) => Object.entries(o).map(([k, x]) => '<tr data-tip="' + esc('<div style="color:#fa0;font-weight:700">' + prettyKey(k) + '</div><div style="color:#aaa">Weight ' + f2(x.w) + ' + overflow ' + f2(x.o) + ' = ' + f2(x.w + x.o) + '</div>' + (x.lv != null ? '<div style="color:#aaa">Level used: ' + x.lv.toFixed(2) + '</div>' : '') + '<div style="color:#aaa">XP: ' + Math.round(x.xp).toLocaleString() + '</div>') + '"><td style="text-align:left">' + tabIcon(ic[k] || ic._) + prettyKey(k) + '</td><td>' + (x.lv != null ? x.lv.toFixed(2) : '-') + '</td><td>' + num(x.xp) + '</td><td>' + f2(x.w) + '</td><td>' + f2(x.o) + '</td><td><b>' + f2(x.w + x.o) + '</b></td></tr>').join('');
    const head = ['Name', 'Level used', 'XP', 'Weight', 'Overflow', 'Total'];
    const sub = (n, g) => '<div class="subgrp" style="color:var(--text)"><b>' + n + '</b> &middot; weight ' + f2(g.w) + ' + overflow ' + f2(g.o) + ' = <b>' + f2(g.w + g.o) + '</b></div>';
    let h = '<section><h3>' + tabIcon('item/iron_ingot') + 'Weight (Senither and Lily)</h3><div class="statgrid">' +
        '<div class="stat"><div class="k">Total weight (weight + overflow)</div><div class="v">' + f2(W.w + W.o) + '</div></div>' +
        '<div class="stat"><div class="k">Weight (no overflow)</div><div class="v">' + f2(W.w) + '</div></div>' +
        '<div class="stat"><div class="k">Overflow</div><div class="v">' + f2(W.o) + '</div></div></div>' +
        '<div class="subgrp" style="color:var(--text)"><b>Lily weight</b> &middot; total <b>' + f2(L.total) + '</b></div>' + tbl(['Part', 'Weight'], [['Skills (base)', L.skill], ['Skills (overflow)', L.overflow], ['Slayers', L.slayer], ['Catacombs experience', L.cataExp], ['Catacombs completion', L.cataComp], ['Master Catacombs completion', L.masterComp]].map(([n, v]) => '<tr><td style="text-align:left">' + n + '</td><td>' + f2(v) + '</td></tr>').join('')) +
        '<div class="stagewrap" style="display:flex;flex-wrap:wrap;gap:18px;margin:12px 0">' + stageTbl('Senither stage', SW_STAGES, W.w + W.o) + stageTbl('Lily rank', LILY_RANKS, L.total) + '</div>' +
        sub('Skills', W.g.skills) + tbl(head, rows(W.skills, 'skills', { _: 'item/diamond_pickaxe', mining: 'item/iron_pickaxe', foraging: 'item/iron_axe', enchanting: 'item/enchanted_book', farming: 'item/iron_hoe', combat: 'item/iron_sword', fishing: 'item/fishing_rod', alchemy: 'item/brewing_stand', taming: 'item/bone' })) +
        sub('Slayers', W.g.slayers) + tbl(head, rows(W.slayers, 'slayers', { _: 'item/rotten_flesh', revenant: 'item/rotten_flesh', tarantula: 'item/spider_eye', sven: 'item/bone', enderman: 'item/ender_pearl' })) +
        sub('Dungeons', W.g.dungeons) + tbl(head, rows(W.dungeons, 'dungeons', { _: 'item/iron_sword', catacombs: 'item/nether_star' })) +
        '<p class="hint">Senither tables below. Lily weight is a second, separate formula (Antonio32A/lilyweight v2.7.0, the package SkyHelperAPI uses): skills (levels capped at 60, overflow counted past level 60), slayers including Blaze, Catacombs experience, and floor completions (normal and master). Stages and ranks use the thresholds SkyHelper shows (given to me from the bot; not read from a source file). Formula: Senither\'s weight (Senither/hypixel-skyblock-facade, ported line by line) with the same constants as Altpapier/SkyHelperAPI, which SkyHelper uses. Skills: 8 skills with weight (carpentry, runecrafting have none), level capped at 50 (Foraging, Fishing, Alchemy, Taming) or 60 (Mining, Enchanting, Farming, Combat); the weight uses the level with its fraction, and XP beyond the cap adds overflow. Slayers: Revenant, Tarantula, Sven, Enderman only, from slayer XP (Blaze and Vampire have no Senither weight). Dungeons: Catacombs plus the five classes, level capped at 50, overflow beyond. <b>Total</b> adds weight and overflow, as SkyHelperAPI does for its total. The original facade API reports them separately.</p>' +
        '<p class="hint">Caveats: Senither\'s formula is community-defined and old (its newest changelog entries predate the newer skills and caps), so it ranks players by its own scale, not by game power. I could not run SkyHelper\'s live bot to compare, so I verified against the source code only. If a player\'s skill API is off, the facade falls back to achievement levels; this page shows 0 for those skills.' + (hasSk ? '' : ' <b>No skill XP found for this profile member (skill API disabled or empty).</b>') + '</p></section>';
    return h;
}

// ---- Lily weight. Port of Antonio32A/lilyweight (lib/{index,skillWeight,slayerWeight,dungeonCompWeight,dungeonExpWeight}.js, constants.json), the package SkyHelperAPI (stats/weight.js, lilyweight ^2.7.0) calls.
const LILY = {"skillNames":{"experience_skill_enchanting":"skyblock_augmentation","experience_skill_taming":"skyblock_domesticator","experience_skill_alchemy":"skyblock_concoctor","experience_skill_mining":"skyblock_excavator","experience_skill_farming":"skyblock_harvester","experience_skill_foraging":"skyblock_gatherer","experience_skill_combat":"skyblock_combat","experience_skill_fishing":"skyblock_angler"},"dungeonExperienceTable":[0,50,125,235,395,625,955,1425,2095,3045,4385,6275,8940,12700,17960,25340,35640,50040,70040,97640,135640,188140,259640,356640,488640,668640,911640,1239640,1684640,2284640,3084640,4149640,5559640,7459640,9959640,13259640,17559640,23159640,30359640,39559640,51559640,66559640,85559640,109559640,139559640,177559640,225559640,285559640,360559640,453559640,569809640,999999999999999999999999999999999999999999999999999999],"dungeonMaxXP":569809640,"dungeonOverall":1.2733079672009227,"dungeonCompletionWorth":[0.0827,2.1034,4.5966,7.9383,13.4018,23.1071,43.7857,63.3437,29.048912,38.548938,51.624065,67.004612,75.234512,99.20524,295.090592],"dungeonCompletionBuffs":{"1":62.5,"2":125,"3":225,"4":387.5,"5":500,"6":700,"7":1500},"skillXPPerLevel":[0,50,125,200,300,500,750,1000,1500,2000,3500,5000,7500,10000,15000,20000,30000,50000,75000,100000,200000,300000,400000,500000,600000,700000,800000,900000,1000000,1100000,1200000,1300000,1400000,1500000,1600000,1700000,1800000,1900000,2000000,2100000,2200000,2300000,2400000,2500000,2600000,2750000,2900000,3100000,3400000,3700000,4000000,4300000,4600000,4900000,5200000,5500000,5800000,6100000,6400000,6700000,7000000],"skillMaxXP":111672425,"skillOverflowMultipliers":[7,4,1.5,25,70,125,125,85],"skillFactors":[0.956018746,0.9422102267,0.9227482118,0.9713042815,0.9861914807,0.9892892803,0.9892892803,0.9828798757],"skillRatioWeight":{"enchanting":[0,0.0125,0.025,0.0375,0.05,0.0625,0.075,0.0875,0.1,0.1125,0.125,0.1375,0.15,0.1625,0.175,0.1875,0.2,0.2125,0.225,0.2375,0.25,0.2625,0.275,0.2875,0.3,0.3125,0.325,0.3375,0.35,0.3625,0.375,0.3875,0.4,0.4125,0.425,0.4375,0.45,0.4625,0.475,0.4875,0.5,0.5125,0.525,0.5375,0.55,0.5625,0.575,0.5875,0.6,0.6125,0.625,0.640625,0.65625,0.671875,0.6875,0.703125,0.71875,0.734375,0.75,0.765625,0.78125,30],"taming":[0,0.01625,0.0325,0.04875,0.065,0.08125,0.0975,0.11375,0.13,0.14625,0.1625,0.17875,0.195,0.21125,0.2275,0.24375,0.26,0.27625,0.2925,0.30875,0.325,0.34125,0.3575,0.37375,0.39,0.40625,0.4225,0.43875,0.455,0.47125,0.4875,0.50375,0.52,0.53625,0.5525,0.56875,0.585,0.60125,0.6175,0.63375,0.65,0.66625,0.6825,0.69875,0.715,0.73125,0.7475,0.76375,0.78,0.79625,0.8125,0.832813,0.853125,0.873437,0.89375,0.914062,0.934375,0.954688,0.975,0.995313,1.015625,35],"alchemy":[0,0.01625,0.0325,0.04875,0.065,0.08125,0.0975,0.11375,0.13,0.14625,0.1625,0.17875,0.195,0.21125,0.2275,0.24375,0.26,0.27625,0.2925,0.30875,0.325,0.34125,0.3575,0.37375,0.39,0.40625,0.4225,0.43875,0.455,0.47125,0.4875,0.50375,0.52,0.53625,0.5525,0.56875,0.585,0.60125,0.6175,0.63375,0.65,0.66625,0.6825,0.69875,0.715,0.73125,0.7475,0.76375,0.78,0.79625,0.8125,0.832813,0.853125,0.873437,0.89375,0.914062,0.934375,0.954688,0.975,0.995313,1.015625,40],"mining":[0,0.01875,0.0375,0.05625,0.075,0.09375,0.1125,0.13125,0.15,0.16875,0.1875,0.20625,0.225,0.24375,0.2625,0.28125,0.3,0.31875,0.3375,0.35625,0.375,0.39375,0.4125,0.43125,0.45,0.46875,0.4875,0.50625,0.525,0.54375,0.5625,0.58125,0.6,0.61875,0.6375,0.65625,0.675,0.69375,0.7125,0.73125,0.75,0.76875,0.7875,0.80625,0.825,0.84375,0.8625,0.88125,0.9,0.91875,0.9375,0.960938,0.984375,1.007812,1.03125,1.054688,1.078125,1.101562,1.125,1.148438,1.171875,60],"farming":[0,0.0275,0.055,0.0825,0.11,0.1375,0.165,0.1925,0.22,0.2475,0.275,0.3025,0.33,0.3575,0.385,0.4125,0.44,0.4675,0.495,0.5225,0.55,0.5775,0.605,0.6325,0.66,0.6875,0.715,0.7425,0.77,0.7975,0.825,0.8525,0.88,0.9075,0.935,0.9625,0.99,1.0175,1.045,1.0725,1.1,1.1275,1.155,1.1825,1.21,1.2375,1.265,1.2925,1.32,1.3475,1.375,1.409375,1.44375,1.478125,1.5125,1.546875,1.58125,1.615625,1.65,1.684375,1.71875,80],"foraging":[0,0.025,0.05,0.075,0.1,0.125,0.15,0.175,0.2,0.225,0.25,0.275,0.3,0.325,0.35,0.375,0.4,0.425,0.45,0.475,0.5,0.525,0.55,0.575,0.6,0.625,0.65,0.675,0.7,0.725,0.75,0.775,0.8,0.825,0.85,0.875,0.9,0.925,0.95,0.975,1.0,1.025,1.05,1.075,1.1,1.125,1.15,1.175,1.2,1.225,1.25,1.28125,1.3125,1.34375,1.375,1.40625,1.4375,1.46875,1.5,1.53125,1.5625,80],"combat":[0,0.025,0.05,0.075,0.1,0.125,0.15,0.175,0.2,0.225,0.25,0.275,0.3,0.325,0.35,0.375,0.4,0.425,0.45,0.475,0.5,0.525,0.55,0.575,0.6,0.625,0.65,0.675,0.7,0.725,0.75,0.775,0.8,0.825,0.85,0.875,0.9,0.925,0.95,0.975,1.0,1.025,1.05,1.075,1.1,1.125,1.15,1.175,1.2,1.225,1.25,1.28125,1.3125,1.34375,1.375,1.40625,1.4375,1.46875,1.5,1.53125,1.5625,85],"fishing":[0,0.02125,0.0425,0.06375,0.085,0.10625,0.1275,0.14875,0.17,0.19125,0.2125,0.23375,0.255,0.27625,0.2975,0.31875,0.34,0.36125,0.3825,0.40375,0.425,0.44625,0.4675,0.48875,0.51,0.53125,0.5525,0.57375,0.595,0.61625,0.6375,0.65875,0.68,0.70125,0.7225,0.74375,0.765,0.78625,0.8075,0.82875,0.85,0.87125,0.8925,0.91375,0.935,0.95625,0.9775,0.99875,1.02,1.04125,1.0625,1.089063,1.115625,1.142187,1.16875,1.195312,1.221875,1.248437,1.275,1.301562,1.328125,85]},"slayerDeprecationScaling":[0.72529102591,0.7732512436,0.8085205492,0.8374104242,0.842],"skillOverall":1.816216216216216};
function lilySlayerScore(exp) { const d = exp / 100000; if (exp >= 6416) { const D = (d - Math.pow(3, -5 / 2)) * (d + Math.pow(3, -5 / 2)); const u = Math.cbrt(3 * (d + Math.sqrt(D))); const v = Math.cbrt(3 * (d - Math.sqrt(D))); return u + v - 1; } return Math.sqrt(4 / 3) * Math.cos(Math.acos(d * Math.pow(3, 5 / 2)) / 3) - 1; }
function lilySlayerVal(xp, i) { const score = Math.floor(lilySlayerScore(xp)); const sc = LILY.slayerDeprecationScaling[i]; let t = 0; for (let k = 1; k <= score; k++) t += (k ** 2 + k) * sc ** k; t = Math.round((1000000 * t * (0.05 / sc)) * 100) / 100; const actual = ((score ** 3 / 6) + (score ** 2 / 2) + (score / 3)) * 100000; return t + (xp - actual) * sc ** score; }
function lilySlayer(x) { const v = x.map((xp, i) => lilySlayerVal(xp, i)); const ind = v[0] / 9250 + v[1] / 7019.57 + v[2] / 2982.06 + v[3] / 996.3003 + v[4] / 935.0455; const extra = (x[0] + 1.6 * x[1] + 3.6 * x[2] + 10 * x[3] + 10 * x[4]) / 1000000; return 2 * (ind + extra); }
function lilySkill(levels, xps) {
    const avg = levels.reduce((a, b) => a + b, 0) / levels.length; const n = 12 * ((avg / 60) ** 2.44780217148309); const r2 = 2 ** 0.5; const keys = Object.keys(LILY.skillRatioWeight);
    let rating = 0; for (let i = 0; i < levels.length; i++) { const arr = LILY.skillRatioWeight[keys[i]]; rating += n * arr[levels[i]] * arr[arr.length - 1] + arr[arr.length - 1] * (levels[i] / 60) ** r2; }
    rating *= LILY.skillOverall; let over = 0;
    for (let i = 0; i < xps.length; i++) if (xps[i] > LILY.skillMaxXP) { const r = Math.pow(xps[i] - LILY.skillMaxXP, LILY.skillFactors[i]) / LILY.skillMaxXP; const t = r * LILY.skillOverflowMultipliers[i]; if (t > 0) over += LILY.skillOverall * t; }
    return [rating, over];
}
function lilyComp(cc, mc) {
    const W = LILY.dungeonCompletionWorth; let max = 0, mmax = 0; W.forEach((x, i) => { if (i < 8) max += x; else mmax += x; }); max *= 1000; mmax *= 1000;
    let upper = 1500, score = 0;
    Object.entries(cc).forEach(([fl, am]) => { let ex = 0; if (am > 1000) { ex = am - 1000; am = 1000; } let s = am * W[fl]; if (ex > 0) s *= Math.log(ex / 1000 + 1) / Math.log(7.5) + 1; score += s; });
    const rating = score / max * upper * 2;
    Object.entries(mc).forEach(([fl, am]) => { if (LILY.dungeonCompletionBuffs[fl] !== undefined) { const b = LILY.dungeonCompletionBuffs[fl]; upper += am >= 20 ? b : b * (am / 20) ** 1.840896416; } });
    let ms = 0; Object.entries(mc).forEach(([fl, am]) => { let ex = 0; if (am > 1000) { ex = am - 1000; am = 1000; } let s = am * W[7 + Number(fl)]; if (ex > 0) s *= (Math.log(ex / 1000 + 1) / Math.log(6)) + 1; ms += s; });
    return [rating, (ms / mmax) * upper * 2];
}
function lilyExp(xp) {
    const T = LILY.dungeonExperienceTable; let level = -1; for (let i = 0; i < T.length; i++) { if (xp >= T[i]) level++; else break; }
    if (level !== 50) { const nx = T[level + 1] - T[level]; level += Math.floor((xp - T[level]) / nx * 1000) / 1000; }
    let n, extra; if (xp < LILY.dungeonMaxXP) n = 0.2 * (level / 50) ** 1.538679118869934; else extra = 500 * ((xp - LILY.dungeonMaxXP) / 142452410) ** (1 / 1.781925776625157);
    if (level === 0) return 0; return xp < LILY.dungeonMaxXP ? LILY.dungeonOverall * ((1.18340401286164044 ** (level + 1) - 1.05994990217254) * (1 + n)) : (4100 + extra) * 2;
}
function lilySkillLevel(xp) { let lv = 0, add = 0; const T = [0, ...SW_XP]; for (let i = 1; i <= 60; i++) { add += T[i]; if (add <= xp) lv = i; } return lv; }
function lilyWeight(me, slayerOrder) {
    const ex = me.player_data?.experience || {}; const names = ['enchanting', 'taming', 'alchemy', 'mining', 'farming', 'foraging', 'combat', 'fishing'];
    const xps = names.map((k) => ex['SKILL_' + k.toUpperCase()] || 0); const levels = xps.map(lilySkillLevel);
    const sb = me.slayer?.slayer_bosses || {}; const sx = ['zombie', 'spider', 'wolf', 'enderman', 'blaze'].map((k) => sb[k]?.xp || 0);
    const dg = me.dungeons?.dungeon_types || {}; const cc = {}, mc = {};
    for (const [k, v] of Object.entries(dg.catacombs?.tier_completions || {})) if (/^[0-7]$/.test(k)) cc[k] = v; for (const [k, v] of Object.entries(dg.master_catacombs?.tier_completions || {})) if (/^[1-7]$/.test(k)) mc[k] = v; // only real floors: the API also has a "total" key
    const [sk, ov] = lilySkill(levels, xps); const [c1, c2] = lilyComp(cc, mc); const ce = lilyExp(dg.catacombs?.experience || 0); const sl = lilySlayer(sx);
    return { total: sk + ov + c1 + c2 + ce + sl, skill: sk, overflow: ov, slayer: sl, cataComp: c1, masterComp: c2, cataExp: ce, levels, xps, sx };
}

const SW_STAGES = [['Early Game', 0, 2000], ['Mid Game', 2000, 7000], ['Late Game', 7000, 10000], ['Early End', 10000, 15000], ['End Game', 15000, 30000], ['No Life', 30000, Infinity]];
const LILY_RANKS = [['Bronze', 0, 13425], ['Silver', 13425, 17900], ['Gold', 17900, 24500], ['Platinum', 24500, 37000], ['Diamond', 37000, 44500], ['Grandmaster', 44500, 50000], ['Prestigious', 50000, Infinity]];
const stageTbl = (name, list, val) => { const cur = list.findIndex(([, a, b]) => val >= a && val < b); return '<table class="floors lt"><thead><tr><th style="text-align:left">' + name + '</th><th>From</th><th>To</th><th></th></tr></thead><tbody>' + list.map(([n, a, b], i) => '<tr' + (i === cur ? ' style="background:#2a3a1f;font-weight:700"' : '') + '><td style="text-align:left">' + n + '</td><td>' + a.toLocaleString() + '</td><td>' + (b === Infinity ? '+' : b.toLocaleString()) + '</td><td style="color:#5f5">' + (i === cur ? '\u25c0 you (' + val.toLocaleString(undefined, { maximumFractionDigits: 1 }) + ')' : '') + '</td></tr>').join('') + '</tbody></table>'; };

// ---- Miscellaneous tab. Pet milestones: player_stats.pets.milestone.{ores_mined, sea_creatures_killed}. The next-pet targets (20,000 ores, 250 sea creatures) are only what SkyHelper's output implies for this account (8,593 + 11,407 and 45 + 205); the full tier list is not verified, so beyond the next target nothing is shown.
const PET_MILESTONES = [['ores_mined', 'Ores Mined', 'item/iron_pickaxe', 20000], ['sea_creatures_killed', 'Sea Creatures Killed', 'item/fishing_rod', 250]];
// ---- Setup tab: detects whether the equipped gear leans mage or melee, audits each piece for finishing steps (stars, recomb, potatoes, enchant levels) with live prices, and shows the Voidgloom to Terminator path. Orientation is a HEURISTIC from the lore stat lines of the worn pieces (see the per-piece table), not a game rule.
const STAT_RE = /^(Strength|Crit Damage|Crit Chance|Intelligence|Ability Damage|Ferocity|Attack Speed|Damage): \+?(-?[\d,.]+)/;
function loreStats(it) { const o = {}; for (const l of (it?.tag?.display?.Lore || [])) { const m = STAT_RE.exec(strip(l).trim()); if (m && !(m[1] in o)) o[m[1]] = parseFloat(m[2].replace(/,/g, '')) || 0; } return o; }
function setupPieces(s) {
    const out = []; const add = (slot, it) => { if (it?.tag?.ExtraAttributes?.id) out.push({ slot, it, ea: it.tag.ExtraAttributes, name: strip(it.tag.display?.Name || it.tag.ExtraAttributes.id), st: loreStats(it) }); };
    const nm = ['Boots', 'Leggings', 'Chestplate', 'Helmet']; (s.armor || []).forEach((it, i) => add(nm[i] || 'Armor', it));
    (s.equip || []).forEach((it, i) => add('Equipment ' + (i + 1), it));
    let best = null; for (const it of (s.main || [])) { const st = loreStats(it); if (it?.tag?.ExtraAttributes?.id && st.Damage > 0 && (!best || st.Damage > best.st.Damage)) best = { it, st }; }
    if (best) add('Best weapon in inventory', best.it);
    return out;
}
const SETUP_MSTAR = ['FIRST_MASTER_STAR', 'SECOND_MASTER_STAR', 'THIRD_MASTER_STAR', 'FOURTH_MASTER_STAR', 'FIFTH_MASTER_STAR'];
const SLAYER_XP = [10, 30, 250, 1500, 5000, 20000, 100000, 400000, 1000000];
function setupHtml(s) {
    const P = setupPieces(s); const pr = (id) => unitPx(s, id); const bzHas = (id) => !!s.bazaar?.products?.[id];
    let h = '<section><h3>' + tabIcon('item/diamond_chestplate') + 'Setup: mage or melee, and what to finish</h3>';
    h += '<p class="hint">Orientation is a <b>heuristic</b> (not a game rule): each worn armor or equipment piece, and your highest-Damage weapon in the inventory, votes mage if its Intelligence is higher than Strength + Crit Damage, melee if lower, and neutral if both are tiny (under 20 combined). The overall call compares the totals: mage if Intelligence is at least 1.5 times Strength + Crit Damage, melee if the reverse, otherwise mixed. Stats are read from the item lore the API gives. A piece\'s vote can be wrong for items whose power is in an ability, so the evidence is shown below. Hover an item for its lore.</p>';
    h += gridHtml(P.map((p) => p.it));
    let mage = 0, melee = 0, totI = 0, totM = 0; const rowsV = P.map((p) => { const i = (p.st.Intelligence || 0) + (p.st['Ability Damage'] || 0) * 0, m = (p.st.Strength || 0) + (p.st['Crit Damage'] || 0); const v = i + m < 20 ? 'neutral' : i > m ? 'mage' : i < m ? 'melee' : 'neutral'; if (v === 'mage') mage++; if (v === 'melee') melee++; totI += i; totM += m; return '<tr><td style="text-align:left">' + esc(p.slot) + '</td><td style="text-align:left">' + esc(p.name) + '</td><td>' + num(p.st.Intelligence || 0) + '</td><td>' + num(p.st.Strength || 0) + '</td><td>' + num(p.st['Crit Damage'] || 0) + '</td><td>' + num(p.st.Ferocity || 0) + '</td><td>' + num(p.st['Ability Damage'] || 0) + '</td><td style="color:' + (v === 'mage' ? '#5af' : v === 'melee' ? '#f95' : '#aaa') + '">' + v + '</td></tr>'; }).join('');
    const lean = totI >= 1.5 * totM ? 'mage' : totM >= 1.5 * totI ? 'melee' : 'mixed'; const strong = totI + totM > 0 ? 'Intelligence ' + num(totI) + ' vs Strength + Crit Damage ' + num(totM) + ' in total' : 'no stats found';
    h += '<div class="statgrid" style="margin:8px 0"><div class="stat"><div class="k">Detected setup</div><div class="v">' + (lean + ' (' + mage + ' mage pieces, ' + melee + ' melee pieces; ' + strong + ')') + '</div></div></div>';
    h += tbl(['Slot', 'Item', 'Intelligence', 'Strength', 'Crit Damage', 'Ferocity', 'Ability Damage', 'Vote'], rowsV);
    h += '<p class="hint">Ability Damage and Ferocity are shown for reference and are not used in the vote. Lore stats include reforge, gems and enchants, so a piece with an Intelligence reforge or gems can swing its own vote.</p></section>';
    // ---- finishing steps per piece
    const rc = pr('RECOMBOBULATOR_3000'), fume = pr('FUMING_POTATO_BOOK'), hotb = pr('HOT_POTATO_BOOK');
    const steps = []; // { piece, step, cost, src }
    for (const p of P) {
        const ea = p.ea, meta = RES.items[ea.id] || {}, nmx = p.slot + ': ' + p.name;
        const cat = meta.category || '';
        if (!(ea.rarity_upgrades > 0) && ACC_UP[meta.tier] && /SWORD|LONGSWORD|BOW|HELMET|CHESTPLATE|LEGGINGS|BOOTS|NECKLACE|CLOAK|BELT|GLOVES|BRACELET|WAND/.test(cat + ' ' + p.slot.toUpperCase() + ' ' + (ea.id || ''))) steps.push({ piece: nmx, step: 'Recombobulate (rarity ' + (meta.tier || '?') + ' to ' + ACC_UP[meta.tier] + ')', cost: rc, src: 'Recombobulator 3000, ' + (rc != null ? 'live price' : 'no price') });
        if ((ea.upgrade_level ?? 0) === 5 && /\u272a/.test(p.name)) { const ids = SETUP_MSTAR.filter(bzHas); const tot = ids.length === 5 ? SETUP_MSTAR.reduce((a, id) => a + (pr(id) || 0), 0) : null; steps.push({ piece: nmx, step: 'Master stars 6 to 10 (items with 5 stars can take up to 5 master stars)', cost: tot, src: tot != null ? 'First to Fifth Master Star, live Bazaar' : 'master star prices not all found' }); }
        const hp = ea.hot_potato_count || 0;
        if (hp < 10 && /SWORD|LONGSWORD|BOW|HELMET|CHESTPLATE|LEGGINGS|BOOTS/.test(cat + ' ' + p.slot.toUpperCase())) steps.push({ piece: nmx, step: 'Hot Potato Books (' + hp + ' of 10 applied)', cost: hotb != null ? hotb * (10 - hp) : null, src: 'Hot Potato Book x' + (10 - hp) + ', live price' });
        else if (hp >= 10 && hp < 15 && /SWORD|LONGSWORD|BOW|HELMET|CHESTPLATE|LEGGINGS|BOOTS/.test(cat + ' ' + p.slot.toUpperCase())) steps.push({ piece: nmx, step: 'Fuming Potato Books (' + (hp - 10) + ' of 5 applied)', cost: fume != null ? fume * (15 - hp) : null, src: 'Fuming Potato Book x' + (15 - hp) + ', live price' });
        const ench = ea.enchantments || {}; const gaps = [];
        for (const [k, lv] of Object.entries(ench)) { if (/^ultimate_/.test(k)) continue; const key = k.replace(/_/g, ' '), mx = ENCH[key] ?? ENCH[k.replace(/_/g, '-')]; if (!mx || lv >= mx) continue; const bid = 'ENCHANTMENT_' + k.toUpperCase() + '_' + mx; gaps.push({ k, lv, mx, px: bzHas(bid) ? pr(bid) : null }); }
        gaps.sort((a, b) => (b.px ?? -1) - (a.px ?? -1)); for (const g of gaps.slice(0, 5)) steps.push({ piece: nmx, step: 'Enchant ' + g.k.replace(/_/g, ' ') + ' ' + g.lv + ' to ' + g.mx + ' (community max table)', cost: g.px, src: g.px != null ? 'enchanted book on the Bazaar' : 'book not on the Bazaar (not priced)' });
    }
    h += '<section><h3>' + tabIcon('block/anvil') + 'Finishing steps for the worn setup (DATA)</h3><p class="hint">Read from the ExtraAttributes of each piece above: recomb count, upgrade level, potato counts and enchants. Prices are live (lower of Bazaar buy and lowest BIN). Enchant maxes come from the site\'s community max table (enchmax.json), so a level can be listed that is not obtainable on that item type; unpriced rows are marked. Gem slots and reforge choice are not judged here because the right pick depends on the item. Sorted cheapest first, unpriced last.</p>';
    steps.sort((a, b) => (a.cost == null) - (b.cost == null) || (a.cost ?? 0) - (b.cost ?? 0));
    h += steps.length ? tbl(['Piece', 'Step', 'Cost', 'Source'], steps.map((x) => '<tr><td style="text-align:left">' + esc(x.piece) + '</td><td style="text-align:left">' + esc(x.step) + '</td><td>' + (x.cost != null ? '<b>' + coins(x.cost) + '</b>' : '-') + '</td><td style="text-align:left;color:#aaa">' + esc(x.src) + '</td></tr>').join('')) : '<p class="empty">No open finishing steps found on the worn pieces.</p>';
    h += '</section>';
    s._lean = { lean, totI, totM, mage, melee };
    return h;
}
function slayerPathHtml(s) {
    const pr = (id) => unitPx(s, id); let h = '';
    // ---- Voidgloom to Terminator
    const sb = s.me.slayer?.slayer_bosses?.enderman || {}, xp = sb.xp || 0, k = (n) => sb['boss_kills_tier_' + n] || 0; let lvl = 0; SLAYER_XP.forEach((x, i) => { if (xp >= x) lvl = i + 1; });
    const owned = ownedItems(s), has = (id) => owned.some((e) => e.id === id); const need = Math.max(0, 100000 - xp), t4 = Math.ceil(need / 500);
    const parts = [['JUDGEMENT_CORE', 1, 'bin'], ['NULL_BLADE', 3, 'bz'], ['BRAIDED_GRIFFIN_FEATHER', 4, 'bz'], ['TESSELLATED_ENDER_PEARL', 8, 'bz'], ['TARANTULA_SILK', 128, 'bz']];
    let craft = 0, craftOk = true; const prow = parts.map(([id, n, src]) => { const px = src === 'bin' ? RT_LB(id) : pr(id); if (px == null) craftOk = false; else craft += px * n; return '<tr><td style="text-align:left">' + esc(prettyName(id)) + '</td><td>' + n + '</td><td>' + (px != null ? coins(px) : '-') + '</td><td>' + (px != null ? coins(px * n) : '-') + '</td><td style="text-align:left;color:#aaa">' + (src === 'bin' ? 'lowest BIN (it only drops from a T4 Voidgloom at 0.075%)' : 'Bazaar / lowest BIN') + '</td></tr>'; }).join('');
    const termBin = RT_LB('TERMINATOR');
    h += '<section><h3>' + tabIcon('item/bow') + 'Slayer path: Voidgloom Seraph to Terminator</h3><p class="hint">Not a money method, so it lives here. <b>DATA</b> = your profile and live prices. <b>GUIDE</b> = wiki: <a href="https://hypixelskyblock.minecraft.wiki/w/Terminator" target="_blank" rel="noopener">Terminator</a>, <a href="https://hypixelskyblock.minecraft.wiki/w/Voidgloom_Seraph" target="_blank" rel="noopener">Voidgloom Seraph</a>, <a href="https://hypixelskyblock.minecraft.wiki/w/Judgement_Core" target="_blank" rel="noopener">Judgement Core</a>, <a href="https://hypixelskyblock.minecraft.wiki/w/Enderman_Slayer" target="_blank" rel="noopener">Enderman Slayer</a> (read 2026-12-09). Whether your gear can kill T4 (210M health) is NOT modelled: no verified damage model exists.</p>';
    const r = (tag, a, b, c) => '<tr><td>' + tag + '</td><td style="text-align:left">' + a + '</td><td style="text-align:left">' + b + '</td><td style="text-align:left">' + c + '</td></tr>';
    let body = '';
    body += r('DATA', 'Enderman Slayer level', 'Level ' + lvl + ' (' + num(xp) + ' XP)', lvl >= 7 ? 'Terminator can be used' : 'Terminator needs level 7 (100,000 XP); ' + num(need) + ' XP to go');
    body += r('DATA', 'Boss kills', 'T1 ' + k(0) + ', T2 ' + k(1) + ', T3 ' + k(2) + ', T4 ' + k(3), k(2) > 0 ? 'T4 is unlocked' : 'Kill a T3 (20,000 coins to start) to unlock T4 (50,000 to start)');
    body += r('GUIDE', 'T4 kills for level 7', lvl >= 7 ? 'done' : 'about ' + num(t4) + ' (500 XP each)', lvl >= 7 ? '-' : 'about ' + coins(t4 * 50000) + ' in start fees; ignores the T3 and any kill that fails');
    body += r('DATA', 'Judgement Core', has('JUDGEMENT_CORE') ? 'owned' : 'not owned', has('JUDGEMENT_CORE') ? '-' : RT_LB('JUDGEMENT_CORE') != null ? 'lowest BIN ' + coins(RT_LB('JUDGEMENT_CORE')) : 'no listing found');
    body += r('DATA', 'Terminator', has('TERMINATOR') ? 'owned' : 'not owned', has('TERMINATOR') ? '-' : (termBin != null ? 'lowest BIN ' + coins(termBin) : 'no listing found') + (craftOk ? '; crafting it from parts is about ' + coins(craft) : ''));
    h += '<table class="floors lt"><thead><tr><th>Type</th><th>Step</th><th>Status</th><th>Detail</th></tr></thead><tbody>' + body + '</tbody></table>';
    h += '<h4 style="margin:12px 0 4px">Terminator recipe (GUIDE) at current prices (DATA)</h4>' + tbl(['Part', 'Qty', 'Each', 'Total', 'Price source'], prow) + '<p class="hint">Crafting total ' + (craftOk ? coins(craft) : 'incomplete (a part has no price)') + ' vs buying the finished item ' + (termBin != null ? coins(termBin) : '-') + '. Your purse: ' + coins(s.me.currencies?.coin_purse ?? 0) + '. Buying early ties the coins up, since Terminator cannot be used before Enderman Slayer 7.</p></section>';
    return h;
}
function tabSetup(s) { return setupHtml(s) + slayerPathHtml(s); } // not in the tab bar since 2026-12-09 (Caleb: no separate tab); the content now shows inside Money Methods
const setupLean = (s) => { if (!s._lean) setupHtml(s); return s._lean; };

function tabMisc(s) {
    const pm = s.me.player_stats?.pets?.milestone || {};
    const tt = (n, lines) => '<div style="color:#fa0;font-weight:700">' + esc(n) + '</div>' + lines.map((l) => '<div style="color:#aaa">' + l + '</div>').join('');
    const stat = (k, v, tip, ic) => '<div class="stat"' + (tip ? ' data-tip="' + esc(tip) + '"' : '') + '><div class="k">' + (ic ? tabIcon(ic) : '') + esc(k) + '</div><div class="v">' + v + '</div></div>';
    let h = '<section><h3>' + tabIcon('item/bone') + 'Pet milestones</h3><div class="statgrid">';
    for (const [k, label, ic, next] of PET_MILESTONES) {
        const v = pm[k]; const have = v != null;
        const left = have ? Math.max(0, next - v) : null;
        const val = have ? Math.round(v).toLocaleString() + (left > 0 ? ' <small>(' + left.toLocaleString() + ' to next pet)</small>' : ' <small>(target reached)</small>') : '-';
        h += stat(label, val, tt(label, ['player_stats.pets.milestone.' + k, have ? 'Exact: ' + v.toLocaleString() : 'Not in API data for this profile', 'Next-pet target ' + next.toLocaleString() + ' is implied by the SkyHelper bot output, not read from a source file.']), ic);
    }
    h += '</div></section>';
    return h + cakeBagHtml(s) + playerStatusHtml(s);
}
// ---- New Year Cake Bag (Miscellaneous). Source: the bag item in the accessory bag (or any container); its new_year_cake_bag_data holds the cakes, each with ExtraAttributes.new_years_cake = the SkyBlock year. The lore says each unique cake in the bag gives +1 Health. The current SkyBlock year is computed from the calendar epoch (year 1 started 2019-06-11 17:55 UTC, 1 SkyBlock year = 372 days x 20 real minutes); this matches the year on his own cake (525, timestamp inside year 525).
const SB_EPOCH = 1560275700000, SB_YEAR_MS = 372 * 1200 * 1000;
const sbYear = (ms) => Math.floor((ms - SB_EPOCH) / SB_YEAR_MS) + 1;
function cakeBagHtml(s) {
    const lists = [s.armor, s.equip, s.main, s.ender, s.talis, s.potion, s.quiver, s.vault, s.fbag, ...(s.bps || []).map((b) => b.items)];
    const bags = []; for (const l of lists) for (const it of (l || [])) if (it?.tag?.ExtraAttributes?.id === 'NEW_YEAR_CAKE_BAG') bags.push(it);
    let h = '<section><h3>' + tabIcon('item/cake') + 'New Year Cake Bag</h3>';
    if (!bags.length) return h + '<p class="hint">No New Year Cake Bag found in this profile (checked inventory, ender chest, accessory bag, backpacks, vault, fishing bag).</p></section>';
    const bag = bags[0]; const years = [...new Set(bag.tag.ExtraAttributes.new_year_cake_bag_years || [])].sort((a, b) => a - b);
    const cur = sbYear(Date.now());
    const loreBonus = (bag.tag?.display?.Lore || []).map((l) => /Current Bonus: .*?\+(\d+)/.exec(strip(l))).find(Boolean);
    h += '<div class="statgrid" style="display:flex;flex-wrap:wrap;gap:12px;align-items:stretch">';
    h += '<div class="slot has" style="display:inline-block;vertical-align:top;width:56px;height:56px" data-r="' + (() => { const id = ++regN; REG.set(id, bag); return id; })() + '">' + visual(bag) + '</div>';
    h += '<div class="stat"><div class="k">Unique cakes in the bag</div><div class="v">' + years.length + ' <small>= +' + years.length + ' Health</small></div></div>';
    h += '<div class="stat"><div class="k">Current SkyBlock year (computed)</div><div class="v">Year ' + cur + '</div></div>';
    h += '</div>';
    h += '<div style="margin:8px 0">' + (years.length ? years.map((y) => '<span class="chip" data-tip="' + esc('<div style="color:#f55;font-weight:700">New Year Cake (Year ' + y + ')</div><div style="color:#aaa">new_years_cake = ' + y + '</div>') + '">' + tabIcon('item/cake') + 'Year ' + y + '</span>').join(' ') : '<span class="hint">The bag is empty.</span>') + '</div>';
    const notes = ['Data: item NEW_YEAR_CAKE_BAG, field new_year_cake_bag_data (read from the profile). Each unique year is +1 Health per the item lore.'];
    if (loreBonus && +loreBonus[1] !== years.length) notes.push('Warning: the item lore says +' + loreBonus[1] + ' Health but the decoded bag has ' + years.length + ' unique years; the lore text is stale or the decode is incomplete.');
    if (bags.length > 1) notes.push(bags.length + ' bags found; showing the first.');
    notes.push('Current year is computed from the SkyBlock calendar epoch (not read from the API). Which past years exist as cakes is not checked here.');
    return h + '<p class="hint">' + notes.map(esc).join(' ') + '</p></section>';
}
// ---- Player status (Miscellaneous). Hypixel /v2/player (needs the API key) gives firstLogin, lastLogin, lastLogout, rank, karma, achievementPoints and network XP; /v2/status gives online or not. The API honours the player's own privacy settings: login times or online state can be missing or false even when the player is online. The profile gives first_join of this SkyBlock profile.
const NET_LVL = (xp) => 1 + (-3.5) + Math.sqrt(12.25 + 0.0008 * xp);
const PL = { for: null, state: 'idle', pl: null, st: null, err: '' };
function plLoad(s) {
    if (PL.for === s.uuid && PL.state !== 'idle') return; PL.for = s.uuid; PL.state = 'loading'; PL.pl = PL.st = null; PL.err = '';
    const key = getKey(); if (!key) { PL.state = 'nokey'; return; }
    Promise.all([j('https://api.hypixel.net/v2/player?uuid=' + s.uuid, key).catch((e) => ({ _err: String(e.message || e) })), j('https://api.hypixel.net/v2/status?uuid=' + s.uuid, key).catch((e) => ({ _err: String(e.message || e) }))]).then(([pl, st]) => {
        if (PL.for !== s.uuid) return; PL.pl = pl._err ? null : pl.player; PL.st = st._err ? null : st.session; PL.err = [pl._err && 'player: ' + pl._err, st._err && 'status: ' + st._err].filter(Boolean).join('; '); PL.state = 'done';
        const el = document.getElementById('plstatus'); if (el && STATE === s) el.innerHTML = playerStatusInner(s);
    });
}
const agoTxt = (ms) => { const d = Date.now() - ms; if (d < 0) return 'in the future?'; const m = Math.round(d / 60000); if (m < 60) return m + ' min ago'; const h = m / 60; if (h < 48) return h.toFixed(1) + ' h ago'; const dd = Math.floor(h / 24); return dd < 730 ? dd + ' days ago' : (dd / 365.25).toFixed(1) + ' years ago'; };
const dtTxt = (ms) => new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
function playerStatusInner(s) {
    const stat = (k, v, tip) => '<div class="stat"' + (tip ? ' data-tip="' + esc('<div style="color:#aaa">' + tip + '</div>') + '"' : '') + '><div class="k">' + esc(k) + '</div><div class="v">' + v + '</div></div>';
    const t = (ms, why) => ms ? esc(dtTxt(ms)) + ' <small>(' + agoTxt(ms) + ')</small>' : '<span class="hint">not in API' + (why ? ' (' + why + ')' : '') + '</span>';
    let h = '<div class="statgrid">';
    const pj = s.me.profile?.first_join; const pr = s.p.members ? Object.keys(s.p.members).length : 0;
    if (PL.state === 'nokey') h += '<p class="hint" style="grid-column:1/-1">Login times and online state need your Hypixel API key (the API Key button). Profile-level facts below do not.</p>';
    if (PL.state === 'loading') h += '<p class="hint" style="grid-column:1/-1">Loading player data...</p>';
    const pl = PL.pl, st = PL.st;
    if (pl) {
        h += stat('First login (Hypixel)', t(pl.firstLogin), 'player.firstLogin');
        h += stat('Last login', t(pl.lastLogin), 'player.lastLogin. Hidden if the player turned off the API online-status setting.');
        h += stat('Last logout', t(pl.lastLogout), 'player.lastLogout. Same privacy setting as above.');
        const rank = pl.rank && pl.rank !== 'NORMAL' ? pl.rank : pl.monthlyPackageRank === 'SUPERSTAR' ? 'MVP++' : (pl.newPackageRank || pl.packageRank || 'none').replace('_PLUS', '+');
        h += stat('Hypixel rank', esc(rank), 'player.rank / monthlyPackageRank / newPackageRank');
        if (pl.networkExp != null) h += stat('Network level (computed)', NET_LVL(pl.networkExp).toFixed(2), 'From player.networkExp = ' + Math.round(pl.networkExp).toLocaleString() + ' with the community level formula (not read from the API).');
        if (pl.karma != null) h += stat('Karma', Math.round(pl.karma).toLocaleString(), 'player.karma');
        if (pl.achievementPoints != null) h += stat('Achievement points', Math.round(pl.achievementPoints).toLocaleString(), 'player.achievementPoints');
    }
    if (st) h += stat('Online right now', st.online ? '<span style="color:#5f5">Yes</span>' + (st.gameType ? ' <small>' + esc(st.gameType + (st.mode ? ' / ' + st.mode : '')) + '</small>' : '') : 'No <small>(or hidden)</small>', 'status.session.online. Reads "No" when the player is offline OR has the online-status API setting off.');
    h += stat('This profile created (first join)', t(pj), 'member.profile.first_join');
    h += stat('Profile', esc(s.p.cute_name || '') + ' <small>(' + pr + ' member' + (pr === 1 ? '' : 's') + ')</small>', 'profile.cute_name, members');
    h += stat('SkyBlock level', s.me.leveling?.experience != null ? (s.me.leveling.experience / 100).toFixed(2) : '-', 'leveling.experience / 100');
    h += stat('Booster cookie', s.me.profile?.cookie_buff_active ? '<span style="color:#5f5">Active</span>' : 'Not active', 'member.profile.cookie_buff_active');
    h += stat('Purse', Math.round(s.me.currencies?.coin_purse || 0).toLocaleString() + ' <small>coins</small>', 'member.currencies.coin_purse');
    h += stat('Deaths', (s.me.player_data?.death_count ?? '-').toLocaleString?.() ?? '-', 'member.player_data.death_count');
    h += '</div>';
    if (PL.err) h += '<p class="hint">Not loaded: ' + esc(PL.err) + '</p>';
    return h;
}
function playerStatusHtml(s) { setTimeout(() => plLoad(s), 0); return '<section><h3>' + tabIcon('item/name_tag') + 'Player status</h3><div id="plstatus">' + playerStatusInner(s) + '</div></section>'; }

// ---- Dailies tab. Every daily in one place with a clear DONE / NOT DONE. AUTO rows are read from the profile (field names in each hover); MANUAL rows are things the API does not expose, so you tick them yourself (saved in this browser, cleared automatically at the next reset). Task list and reset rules: community wiki "Tutorial: Periodic Tasks" (hypixelskyblock.minecraft.wiki/w/Tutorial:Periodic_Tasks), Fetchur: same wiki + skykings.net/tools/fetchur.
// Reset time: the wiki and skykings say Hypixel server time = US Eastern midnight (4 or 5 AM UTC). The profile counters carry a day number (days since 1970); which timezone that number uses is NOT documented, so a counter is trusted only when its day equals today's day in Eastern time, otherwise it counts as 0 today.
const ET = 'America/New_York';
function etParts(ms) { const f = new Intl.DateTimeFormat('en-US', { timeZone: ET, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }); const o = {}; for (const x of f.formatToParts(new Date(ms))) o[x.type] = +x.value; return o; }
function etInfo(ms) { const o = etParts(ms); const day = Math.round(Date.UTC(o.year, o.month - 1, o.day) / 864e5); const sec = o.hour * 3600 + o.minute * 60 + o.second; return { dom: o.day, month: o.month, year: o.year, day, key: o.year + '-' + o.month + '-' + o.day, nextReset: ms + (86400 - sec) * 1000 - (ms % 1000) }; }
const FETCHUR = [['yellow and see through', '20 Yellow Stained Glass', 'block/yellow_stained_glass'], ['circular and sometimes moves', '1 Compass', 'item/compass_00'], ['expensive minerals', '20 Mithril', 'item/prismarine_crystals'], ['useful during celebrations', '1 Firework Rocket', 'item/firework_rocket'], ['hot and gives energy', '1 Cheap, Decent or Black Coffee', 'item/potion'], ['tall and can be opened', '1 Iron Door or Wood Door', 'item/iron_door'], ['brown and fluffy', '3 Rabbit\'s Foot', 'item/rabbit_foot'], ['explosive but more than usual', '1 Superboom TNT', 'block/tnt_side'], ['wearable and grows', '1 Pumpkin', 'block/carved_pumpkin'], ['shiny and makes sparks', '1 Flint and Steel', 'item/flint_and_steel'], ['green and some dudes trade stuff for it', '50 Emerald', 'item/emerald'], ['red and soft', '50 Red Wool', 'block/red_wool']];
// Own-clock rows: Heavy Pearls reset 8 PM US Eastern, Bachelor's Roses midnight UTC. Their ticks are stored per row with the period they were ticked in, so they clear at their own reset.
const DY_EX = { pearls: (ms) => { const o = etParts(ms + 4 * 36e5); return 'p' + o.year + '-' + o.month + '-' + o.day; }, rose: (ms) => 'u' + new Date(ms).toISOString().slice(0, 10) };
// Per-player timer rows: ticking the box starts the row's own 24h timer from that moment (the API does not show these, so the tick is the only signal). The box clears itself when the 24h are up.
const DY_TIMER = { puz: 864e5, exp: 864e5 };
const dyTmLoad = () => { try { return JSON.parse(localStorage.getItem('dy_tm')) || {}; } catch { return {}; } };
const dyTmLeft = (id, now) => { const t = dyTmLoad()[id]; const left = t ? t + DY_TIMER[id] - now : 0; return left > 0 ? left : 0; };
const dyTmFmt = (ms) => Math.floor(ms / 36e5) + 'h ' + String(Math.floor((ms % 36e5) / 6e4)).padStart(2, '0') + 'm';
// Mod sync (Dec 9, he approved): the QoL mod catches daily-completion chat messages and POSTs them to the worker's /daily route; the site reads them back here and applies them exactly like local ticks. Value shape: { id: [ms timestamps, ...] }.
let DY_REMOTE = null, DY_REMOTE_T = 0, DY_REMOTE_OK = false;
async function dyRemoteLoad() { if (Date.now() - DY_REMOTE_T < 6e4) return; DY_REMOTE_T = Date.now(); try { const r = await fetch(WORKER + '/daily'); if (!r.ok) throw 0; DY_REMOTE = await r.json(); DY_REMOTE_OK = true; } catch { DY_REMOTE_OK = false; } }
function dySyncApply(now) {
    if (!DY_REMOTE) return;
    for (const id of Object.keys(DY_TIMER)) { const t = (DY_REMOTE[id] || []).reduce((a, b) => Math.max(a, b), 0); if (t) { const x = dyTmLoad(); if (t > (x[id] || 0)) { x[id] = t; lsSet('dy_tm', x); } } }
    const exm = dyExLoad(); let ch = false;
    for (const id of Object.keys(DY_EX)) { const arr = DY_REMOTE[id] || []; if (!arr.length) continue; const pk = DY_EX[id](now); const n = arr.filter((t) => DY_EX[id](t) === pk).length; const need = id === 'pearls' ? 3 : 1; if (n >= need && exm[id] !== pk) { exm[id] = pk; ch = true; } }
    if (ch) lsSet('dy_ex', exm);
    const k = etInfo(now).key; const cur = dyLoad()[k] || {}; let ch2 = false;
    for (const id of Object.keys(DY_REMOTE)) { if (DY_TIMER[id] || DY_EX[id] || id === 'mini') continue; if ((DY_REMOTE[id] || []).some((t) => etInfo(t).key === k) && !cur[id]) { cur[id] = 1; ch2 = true; } }
    if (ch2) { const out = {}; out[k] = cur; lsSet('dy_manual', out); }
}
const dyExLoad = () => { try { return JSON.parse(localStorage.getItem('dy_ex')) || {}; } catch { return {}; } };
const dyLoad = () => { try { return JSON.parse(localStorage.getItem('dy_manual')) || {}; } catch { return {}; } };
document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-dy]'); if (!b || !STATE) return; if (DY_TIMER[b.dataset.dy]) { const x = dyTmLoad(), id = b.dataset.dy; if (dyTmLeft(id, Date.now()) > 0) delete x[id]; else x[id] = Date.now(); lsSet('dy_tm', x); render(); return; } if (DY_EX[b.dataset.dy]) { const x = dyExLoad(), pk = DY_EX[b.dataset.dy](Date.now()); if (x[b.dataset.dy] === pk) delete x[b.dataset.dy]; else x[b.dataset.dy] = pk; lsSet('dy_ex', x); render(); return; } const k = etInfo(Date.now()).key; const m = dyLoad(); const cur = m[k] || {}; if (cur[b.dataset.dy]) delete cur[b.dataset.dy]; else cur[b.dataset.dy] = 1; const out = {}; out[k] = cur; lsSet('dy_manual', out); render(); });
function dyRows(s) {
    const now = Date.now(), E = etInfo(now); const me = s.me; dySyncApply(now); const man = dyLoad()[E.key] || {};
    const cnt = (v, stamp) => { if (v == null) return { n: 0, note: 'no counter in API' }; if (stamp === E.day) return { n: v, note: 'day stamp ' + stamp + ' = today' }; const u = Math.floor(now / 864e5); return { n: 0, note: 'stamp ' + stamp + ' is not today (' + E.day + ' in Eastern time), so 0 today' + (stamp === u && u !== E.day ? '; matches the UTC day, timezone of the stamp is uncertain' : '') }; };
    const R = []; const add = (r) => R.push(r);
    // Combat
    const dr = me.dungeons?.daily_runs; const d1 = cnt(dr?.completed_runs_count, dr?.current_day_stamp);
    add({ g: 'Combat', id: 'dung', name: 'Dungeon runs with +40% Catacombs XP', icon: 'item/netherite_sword', auto: true, done: d1.n >= 5, prog: Math.min(d1.n, 5) + ' / 5 runs', src: 'dungeons.daily_runs.completed_runs_count (' + d1.note + '). The 5-run, +40% rule is from the wiki (first 5 completions each day, failed runs excluded).' });
    add({ g: 'Combat', id: 'kuudra', name: 'Kuudra (1 run per tier for daily reputation)', icon: 'item/magma_cream', auto: false, src: 'Not in the API. Wiki: 1 per tier, +10/20/30/40/50 reputation for Basic to Infernal.' });
    add({ g: 'Combat', id: 'fac', name: 'Faction quests (5)', icon: 'item/map', auto: false, src: 'Not in the API. Wiki: 5 daily, +30 to 125 reputation each.' });
    const mb = me.nether_island_player_data?.quests?.miniboss_daily || {};
    add({ g: 'Combat', id: 'mini', name: 'Crimson Isle minibosses (Ashfang, Barbarian Duke X, Bladesoul, Magma Boss, Mage Outlaw)', icon: 'item/blaze_rod', auto: false, prog: 'API flag set for: ' + (Object.keys(mb).filter((k) => mb[k]).join(', ') || 'none'), src: 'Not trusted: quests.miniboss_daily has flags, but how they reset is not documented, so they are shown for reference only. Wiki: +20 reputation each, once a day.' });
    add({ g: 'Combat', id: 'pearls', name: 'Heavy Pearls (3, Matriarch)', icon: 'item/ender_pearl', auto: false, src: 'Not in the API. Own clock: the Matriarch resets at 8 PM US Eastern, not midnight (wiki, The Matriarch). 3 per day, up to 4 more resets with Matriarch\'s Perfume. Its checkbox clears at that same time.' });
    // Mining
    const mc = me.mining_core || {}; const m1 = cnt(mc.daily_ores_mined_mithril_ore, mc.daily_ores_mined_day_mithril_ore), m2 = cnt(mc.daily_ores_mined_gemstone, mc.daily_ores_mined_day_gemstone), m3 = cnt(mc.daily_ores_mined_glacite, mc.daily_ores_mined_day_glacite), mt = cnt(mc.daily_ores_mined, mc.daily_ores_mined_day);
    add({ g: 'Mining', id: 'pmith', name: 'Daily Powder: Mithril', icon: 'item/prismarine_crystals', auto: true, done: m1.n > 0, prog: m1.n.toLocaleString() + ' mined today', src: 'mining_core.daily_ores_mined_mithril_ore (' + m1.note + '). Done = at least one counted. The wiki task is "once per powder type"; matching this counter to it is my inference.' });
    add({ g: 'Mining', id: 'pgem', name: 'Daily Powder: Gemstone', icon: 'item/amethyst_shard', auto: true, done: m2.n > 0, prog: m2.n.toLocaleString() + ' mined today', src: 'mining_core.daily_ores_mined_gemstone (' + m2.note + '). Same inference as above.' });
    add({ g: 'Mining', id: 'pgla', name: 'Daily Powder: Glacite', icon: 'item/snowball', auto: true, done: m3.n > 0, prog: m3.n.toLocaleString() + ' mined today', src: 'mining_core.daily_ores_mined_glacite (' + m3.note + '). Same inference as above.' });
    add({ g: 'Mining', id: 'front', name: 'Front Loaded (first 2,500 gemstones)', icon: 'item/diamond', auto: true, done: m2.n >= 2500, prog: Math.min(m2.n, 2500).toLocaleString() + ' / 2,500', src: 'Counter mining_core.daily_ores_mined_gemstone (' + m2.note + '). The 2,500 target is from the wiki; that this counter is the one it uses is my inference.' });
    add({ g: 'Mining', id: 'grind', name: 'Daily Grind (Dwarven Mines, Crystal Hollows, Glacite zones, once each)', icon: 'item/diamond_pickaxe', auto: false, prog: mt.n.toLocaleString() + ' ores counted today (all zones)', src: 'The API only has one total counter, not per zone, so tick it yourself. (' + mt.note + ')' });
    add({ g: 'Mining', id: 'comm', name: 'Commission bonuses (4)', icon: 'item/emerald', auto: false, src: 'Not in the API (commissions are not exposed). Wiki: 4 per day, +900 HotM XP each.' });
    add({ g: 'Mining', id: 'puz', name: 'The Puzzler (24h cooldown, +2,500 Mithril Powder)', icon: 'item/book', auto: false, src: 'Not in the API. Wiki: a 24-hour cooldown, not a fixed-time reset.' });
    add({ g: 'Mining', id: 'fossil', name: 'Fossil Muncher (+25,000 Glacite Powder, 100 Fossil Essence)', icon: 'item/bone', auto: false, src: 'Not in the API. Wiki: once per day.' });
    // Fetchur
    const fi = (E.dom - 1) % 12, ti = E.dom % 12; const f = FETCHUR[fi];
    add({ g: 'Mining', id: 'fetch', name: "Fetchur: " + f[1], icon: f[2], auto: false, prog: '"' + f[0] + '". Tomorrow (day-of-month rule): ' + FETCHUR[ti][1] + (E.dom >= 28 ? ' (month end: the cycle restarts on the 1st with Yellow Stained Glass)' : ''), src: 'Completion is not in the API. Item: 12-item cycle by day of the month, restarting each month with Yellow Stained Glass (wiki + skykings.net/tools/fetchur, both state it; I have not confirmed today in-game). Reward 20,000 coins + 2,500 Mithril Powder. Day is Eastern time.' });
    // Foraging
    const fc = me.foraging_core || {}; const g1 = cnt(fc.daily_gifts, fc.daily_trees_cut_day); const lg = fc.daily_log_cut_day === E.day ? (fc.daily_log_cut || []) : [];
    add({ g: 'Foraging', id: 'free', name: 'Free Trial (1 Tree Gift)', icon: 'block/oak_sapling', auto: true, done: g1.n >= 1, prog: g1.n + ' gift(s) today', src: 'foraging_core.daily_gifts (' + g1.note + '). Which day stamp belongs to the gift counter is my inference (daily_trees_cut_day).' });
    add({ g: 'Foraging', id: 'g250', name: '250 Tree Gifts', icon: 'block/oak_sapling', auto: true, done: g1.n >= 250, prog: g1.n + ' / 250', src: 'foraging_core.daily_gifts (' + g1.note + '). Same inference.' });
    add({ g: 'Foraging', id: 'wish', name: 'Daily Wishes (Fig, Mangrove and Helix log, once each)', icon: 'item/stick', auto: true, done: lg.length >= 3, prog: lg.length + ' / 3 log types listed', src: 'foraging_core.daily_log_cut (' + (fc.daily_log_cut_day === E.day ? 'day stamp is today' : 'stamp ' + fc.daily_log_cut_day + ' is not today, so 0') + '). Whether this list is the Daily Wishes tracker is my inference; entries seen: ' + (lg.join(', ') || 'none') + '.' });
    // Enchanting
    add({ g: 'Enchanting', id: 'exp', name: 'Experimentation Table (free charge + bit renewals)', icon: 'item/experience_bottle', auto: false, src: 'Not trusted from the API: experimentation has claimed flags and attempt counters but the daily meaning is undocumented. Wiki: free charges reset 24h after the last one is used; Bits charges reset at midnight GMT.' });
    // Misc
    add({ g: 'Garden & misc', id: 'rose', name: "Bachelor's Roses (5)", icon: 'block/poppy', auto: false, src: 'Not in the API. Own clock: resets at midnight UTC, not midnight Eastern (wiki, Bachelor\'s Rose). Its checkbox clears at that same time.' });
    add({ g: 'Garden & misc', id: 'kiara', name: 'Kiara (shard trade)', icon: 'item/prismarine_shard', auto: false, src: 'Not in the API. Wiki: 1 daily trade.' });
    add({ g: 'Garden & misc', id: 'sanger', name: 'Sanger (shard trade)', icon: 'item/prismarine_shard', auto: false, src: 'Not in the API. Wiki: 1 daily trade.' });
    const exm = dyExLoad(); for (const r of R) { if (!r.auto) { r.done = DY_TIMER[r.id] ? dyTmLeft(r.id, now) > 0 : DY_EX[r.id] ? exm[r.id] === DY_EX[r.id](now) : !!man[r.id]; if (DY_TIMER[r.id]) r.prog = r.done ? 'timer running: ready again in ' + dyTmFmt(dyTmLeft(r.id, now)) : 'tick when you do it to start its 24h timer'; r.manual = true; } }
    return { R, E };
}
// ---- Bits Shop deals ----
// Costs: community wiki hypixelskyblock.minecraft.wiki/w/Bits_Shop (fetched 2026-12-06; the Hypixel API has no Bits Shop data, so these are NOT read from the game). Prices: SkyCofl /item/price/{tag}/current (bazaar instant sell for bazaar items, lowest BIN for AH items), refreshed at most every 2 minutes while this tab renders; fallbacks are the Hypixel bazaar API and lb.tricked.pro.
const BITS_SHOP = [
    ['KISMET_FEATHER', 1350, 'bz'], ['MATRIARCH_PARFUM', 1200, 'ah'], ['HOLOGRAM', 2000, 'ah'], ['DITTO_BLOB', 600, 'ah'], ['BUILDERS_WAND', 12000, 'ah'], ['BLOCK_ZAPPER', 5000, 'ah'], ['BITS_TALISMAN', 15000, 'ah'], ['PORTALIZER', 4800, 'ah'], ['AUTOPET_RULES_2', 21000, 'ah'],
    ['INFERNO_FUEL_BLOCK', 75, 'bz'], ['SHARD_BITBUG', 5000, 'bz'], ['ACCESSORY_ENRICHMENT', 5000, 'ah'], ['KAT_FLOWER', 500, 'ah'], ['KAT_BOUQUET', 2500, 'ah'], ['HEAT_CORE', 3000, 'ah'], ['HYPER_CATALYST_UPGRADE', 300, 'ah'], ['ULTIMATE_CARROT_CANDY_UPGRADE', 8000, 'ah'],
    ['COLOSSAL_EXP_BOTTLE_UPGRADE', 1200, 'ah'], ['JUMBO_BACKPACK_UPGRADE', 4000, 'ah'], ['MINION_STORAGE_EXPANDER', 1500, 'ah'], ['POCKET_SACK_IN_A_SACK', 8000, 'ah'], ['TRIO_CONTACTS_ADDON', 6450, 'ah'],
    ['DYE_PURE_WHITE', 250000, 'ah'], ['DYE_PURE_BLACK', 250000, 'ah'],
    ['ENCHANTMENT_EXPERTISE_1', 4000, 'bz'], ['ENCHANTMENT_COMPACT_1', 4000, 'bz'], ['ENCHANTMENT_CULTIVATING_1', 4000, 'bz'], ['ENCHANTMENT_ABSORB_1', 4000, 'bz'], ['ENCHANTMENT_CHAMPION_1', 4000, 'bz'], ['ENCHANTMENT_HECATOMB_1', 6000, 'bz'], ['ENCHANTMENT_TOXOPHILITE_1', 4000, 'bz'],
];
const BITS_NOPRICE = [['God Potion', 1500, 'Two item ids (GOD_POTION and GOD_POTION_2) show very different lowest BINs, so I cannot tell which one is the shop item'], ['Dungeon / Rune / Flower / Dwarven / Crystal Hollows Sack', 14000, 'Cannot be traded, so there is no market price'], ['Abicases (Sumsung, Rezar, Blue variants)', 15000, 'All Abicase variants share one item id with different models, so lowest BIN cannot tell them apart']];
const BITS_C = {}; let BITS_T = 0, BITS_LOADING = false;
function bitsCoflLoad() { // SkyCofl current prices for every Bits Shop item, at most one refresh per 2 minutes
    if (BITS_LOADING || Date.now() - BITS_T < 120000) return;
    BITS_LOADING = true;
    const ids = BITS_SHOP.map((x) => x[0]); let i = 0;
    const one = async () => { while (i < ids.length) { const id = ids[i++]; try { const r = await fetch(COFL + '/item/price/' + encodeURIComponent(id) + '/current'); if (!r.ok) throw 0; const d = await r.json(); BITS_C[id] = { sell: d.sell > 0 ? d.sell : null, isAh: !!d.isAh, at: d.updatedAt || null }; } catch { if (!(id in BITS_C)) BITS_C[id] = null; } } };
    Promise.all([one(), one(), one(), one()]).then(() => { BITS_T = Date.now(); BITS_LOADING = false; if (STATE && STATE.tab === 'bits') refreshRender(); });
}
function tabBits(s) {
    bitsCoflLoad();
    const rows = BITS_SHOP.map(([id, bits, src]) => {
        let p = null, vol = null, psrc = '';
        const c = BITS_C[id];
        if (c && c.sell) { p = c.sell; psrc = c.isAh ? 'SkyCofl lowest BIN' : 'SkyCofl bazaar sell'; }
        if (p == null && src === 'bz') { const q = s.bazaar.products[id]?.quick_status; if (q && q.sellPrice > 0) { p = q.sellPrice; vol = q.sellMovingWeek; psrc = 'Hypixel bazaar sell (fallback)'; } }
        if (p == null && src === 'ah' && LB && LB[id] > 0) { p = LB[id]; psrc = 'lb.tricked.pro lowest BIN (fallback)'; }
        if (src === 'bz' && vol == null) { const q = s.bazaar.products[id]?.quick_status; if (q) vol = q.sellMovingWeek; }
        return { id, bits, src, p, vol, psrc, cpb: p == null ? null : p / bits };
    });
    const ok = rows.filter((r) => r.cpb != null).sort((a, b) => b.cpb - a.cpb), none = rows.filter((r) => r.cpb == null);
    let h = '<section><h3>' + tabIcon('item/cookie') + 'Bits Shop deals</h3>';
    h += '<p class="hint"><b>How to read this.</b> Coins per bit = what the item sells for divided by its bit cost, best first. Prices come from SkyCofl for every item and refresh at most every 2 minutes while this tab is open' + (BITS_T ? ' (last refreshed ' + new Date(BITS_T).toLocaleTimeString() + ')' : ' (loading...)') + '. Bazaar items use the instant-sell price. Auction House items use the lowest BIN, which is a floor on a listing that may not sell at all, so thin items (Dyes, Hologram and similar) are less reliable than Bazaar rows. No tax or fees are subtracted. <b>Unverified:</b> bit costs come from the community wiki table (hypixelskyblock.minecraft.wiki/w/Bits_Shop), because the Hypixel API has no Bits Shop data. Check a cost in game before buying. The Inferno Fuel Block quantity per purchase (1 vs a stack) is also not confirmed. This tab has no purchase limits or stock data.</p>';
    h += '<div class="statgrid" style="margin-bottom:10px"><div class="stat"><div class="k">Best coins per bit</div><div class="v">' + (ok[0] ? num(Math.round(ok[0].cpb)) : '-') + '</div></div><div class="stat"><div class="k">Median coins per bit</div><div class="v">' + (ok.length ? num(Math.round(ok[Math.floor(ok.length / 2)].cpb)) : '-') + '</div></div></div>';
    h += '<div class="hscroll" data-hscroll="bits"><table class="bztable"><tr><th>#</th><th>Item</th><th>Bits</th><th>Coins per bit</th><th>Value</th><th>Price source</th><th>Bazaar weekly sells</th></tr>';
    ok.forEach((r, i) => { h += '<tr data-bzp="' + (r.src === 'bz' ? r.id : '') + '"><td>' + (i + 1) + '</td><td><span class="bzico">' + productVisual(r.id) + '</span>' + esc(prettyName(r.id)) + '</td><td>' + num(r.bits) + '</td><td style="color:' + (i < 3 ? '#5f5' : '#fff') + '"><b>' + num(Math.round(r.cpb)) + '</b></td><td>' + bzPrice(r.p) + '</td><td>' + esc(r.psrc) + '</td><td>' + (r.vol == null ? '-' : num(r.vol)) + '</td></tr>'; });
    h += '</table></div>';
    const miss = none.map((r) => [prettyName(r.id), r.bits, 'No price found right now (neither SkyCofl nor the fallback sources have one)']).concat(BITS_NOPRICE);
    h += '<h4>Not ranked</h4><ul class="hint">' + miss.map((m) => '<li><b>' + esc(m[0]) + '</b> (' + num(m[1]) + ' bits): ' + esc(m[2]) + '</li>').join('') + '</ul>';
    return h + '</section>';
}
function tabDaily(s) {
    const { R, E } = dyRows(s); const now = Date.now();
    const done = R.filter((r) => r.done).length; const left = E.nextReset - now; const hh = Math.floor(left / 36e5), mm = Math.floor((left % 36e5) / 6e4);
    let h = '<section><h3>' + tabIcon('item/clock_00') + 'Dailies</h3>';
    h += '<div class="statgrid" style="margin-bottom:10px"><div class="stat"><div class="k">Done today</div><div class="v">' + done + ' / ' + R.length + '</div></div><div class="stat"><div class="k">Resets in (US Eastern midnight)</div><div class="v">' + hh + 'h ' + mm + 'm</div></div><div class="stat"><div class="k">Reset at (your time)</div><div class="v">' + esc(new Date(E.nextReset).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })) + '</div></div></div>';
    setTimeout(() => dyRemoteLoad().then(() => { if (STATE?.tab === 'daily') render(); }), 0);
    h += '<p class="hint">Mod sync: ' + (DY_REMOTE_OK ? 'connected, completions the QoL mod catches in chat are applied here automatically (worker /daily).' : 'no data from the worker yet; the /daily route needs to be deployed for mod auto-detect.') + '</p>';
    h += '<p class="hint">AUTO rows are read from your profile. MANUAL rows are not in the API, so click the box to mark them (saved in this browser, cleared at the reset). Not every daily resets at midnight ET: the Puzzler is a 24h cooldown from completion, Experimentation free charges reset 24h after the last one (Bits charges at midnight GMT), Heavy Pearls reset 8 PM ET, and Bachelor\'s Roses reset midnight UTC.</p>';
    const groups = []; for (const r of R) if (!groups.includes(r.g)) groups.push(r.g);
    for (const g of groups) {
        h += '<h4 style="margin:14px 0 6px">' + esc(g) + '</h4><div class="dyl">';
        for (const r of R.filter((x) => x.g === g)) {
            const pill = r.manual ? '<button class="dypill ' + (r.done ? 'ok' : 'no') + '" data-dy="' + r.id + '">' + (r.done ? '&#10003; DONE' : '&#9744; NOT DONE') + '</button>' : '<span class="dypill ' + (r.done ? 'ok' : 'no') + '">' + (r.done ? '&#10003; DONE' : '&#10007; NOT DONE') + '</span>';
            h += '<div class="dyrow" data-tip="' + esc('<div style="color:#fa0;font-weight:700">' + esc(r.name) + '</div><div style="color:#aaa;max-width:420px">' + esc(r.src) + '</div>') + '">' + tabIcon(r.icon) + '<div class="dyn"><div>' + esc(r.name) + '</div>' + (r.prog ? '<small>' + esc(r.prog) + '</small>' : '') + '</div><span class="dytag ' + (r.manual ? 'man' : 'auto') + '">' + (r.manual ? 'MANUAL' : 'AUTO') + '</span>' + pill + '</div>';
        }
        h += '</div>';
    }
    return h + '</section>';
}

// ---- Calendar popup (button at the top). Pure calendar maths, nothing fetched except the current mayor. Verified rules (wiki Time Systems page): SkyBlock epoch = 1st of Early Spring, Year 1, 00:00 = 2019-06-11 17:55:00 UTC (unix 1560275700); 1 SkyBlock day = 20 real minutes, 1 month = 31 days, 1 year = 12 months = 372 days = 124 real hours. Event dates: wiki Events/Yearly_Events_Table. Dark Auction: every 3rd SkyBlock day, starting at XX:55 real time; Jacob's Farming Contest: every 3rd day, XX:15 to XX:35 (wiki Events/Calendar_Events_Table). Which days those are follows from the epoch (day 1 starts at :55, so Dark Auction days are the days where (day of year - 1) is divisible by 3, Jacob's the days that start at :15); I derived that and it agrees with the :55 and :15 rule. Jacob's crops are not known in advance here. Season of Jerry: the wiki says Late Winter 24-26, skyblock.events says all of Late Winter; the wiki is used. Mayor events depend on the mayor's perks, so they are not drawn.
const SB_DAY_MS = 20 * 60 * 1000, SB_MONTHS = ['Early Spring', 'Spring', 'Late Spring', 'Early Summer', 'Summer', 'Late Summer', 'Early Autumn', 'Autumn', 'Late Autumn', 'Early Winter', 'Winter', 'Late Winter'];
const CAL_EV = [
    { n: "Hoppity's Hunt", a: [0, 1], b: [2, 31], ic: 'item/egg', c: '#ff8ad0' }, { n: 'Election over, new mayor', a: [2, 27], b: [2, 27], ic: 'item/paper', c: '#9cf' }, { n: 'Traveling Zoo', a: [3, 1], b: [3, 3], ic: 'item/bone', c: '#fa0' }, { n: 'Election booth opens', a: [5, 27], b: [5, 27], ic: 'item/paper', c: '#9cf' },
    { n: 'Harvest Feast', a: [6, 1], b: [8, 31], ic: 'item/pumpkin_pie', c: '#e8a050' }, { n: 'Spooky Festival', a: [7, 29], b: [7, 31], ic: 'block/carved_pumpkin', c: '#f80' }, { n: 'Traveling Zoo', a: [9, 1], b: [9, 3], ic: 'item/bone', c: '#fa0' }, { n: 'Season of Jerry', a: [11, 24], b: [11, 26], ic: 'item/snowball', c: '#8cf' }, { n: 'New Year Celebration', a: [11, 29], b: [11, 31], ic: 'item/cake', c: '#f55' },
];
const CAL = { open: false, y: null, m: null, mayor: undefined };
const sbDate = (ms) => { const d = Math.floor((ms - SB_EPOCH) / SB_DAY_MS), y = Math.floor(d / 372) + 1, doy = d - (y - 1) * 372; return { y, m: Math.floor(doy / 31), dom: (doy % 31) + 1, doy: doy + 1, ms: SB_EPOCH + d * SB_DAY_MS }; };
const sbMs = (y, m, dom) => SB_EPOCH + ((y - 1) * 372 + m * 31 + dom - 1) * SB_DAY_MS;
const calTime = (ms) => new Date(ms).toLocaleString(undefined, { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const calIn = (ms) => { const d = ms - Date.now(); if (d <= 0) return 'now'; const m = Math.round(d / 60000); return m < 60 ? 'in ' + m + ' min' : m < 2880 ? 'in ' + (m / 60).toFixed(1) + ' h' : 'in ' + (m / 1440).toFixed(1) + ' days'; };
function calDayEvents(y, m, dom) {
    const out = []; const v = m * 31 + dom;
    for (const e of CAL_EV) { if (v >= e.a[0] * 31 + e.a[1] && v <= e.b[0] * 31 + e.b[1]) out.push(e); }
    const n = (y - 1) * 372 + m * 31 + dom - 1; const min = (55 + 20 * (n % 3)) % 60; // start minute of this day
    if (min === 55) out.push({ n: 'Dark Auction (at :55 real time)', ic: 'block/gold_block', c: '#fd5', k: 'da' });
    if (min === 15) out.push({ n: "Jacob's Farming Contest (:15 to :35 real time)", ic: 'item/wheat', c: '#9d5', k: 'jc' });
    return out;
}
function calNext() {
    const now = Date.now(), cur = sbDate(now), L = [];
    const nextDay = (want) => { let d = Math.floor((now - SB_EPOCH) / SB_DAY_MS) + 1; while ((55 + 20 * (d % 3)) % 60 !== want) d++; return SB_EPOCH + d * SB_DAY_MS; };
    L.push({ t: nextDay(55), n: 'Dark Auction', ic: 'block/gold_block' }); L.push({ t: nextDay(15), n: "Jacob's Farming Contest", ic: 'item/wheat' });
    for (const e of CAL_EV) { for (const yy of [cur.y, cur.y + 1]) { const st = sbMs(yy, e.a[0], e.a[1]), en = sbMs(yy, e.b[0], e.b[1]) + SB_DAY_MS; if (en > now) { L.push({ t: st > now ? st : now, running: st <= now, end: en, n: e.n, ic: e.ic }); break; } } }
    return L.sort((a, b) => a.t - b.t);
}
function calLoadMayor() { if (CAL.mayor !== undefined) return; CAL.mayor = null; fetch('https://api.hypixel.net/v2/resources/skyblock/election').then((r) => r.json()).then((d) => { CAL.mayor = d?.mayor || null; if (CAL.open) calRender(); }).catch(() => {}); }
function calHtml() {
    const now = Date.now(), cur = sbDate(now); if (CAL.y == null) { CAL.y = cur.y; CAL.m = cur.m; }
    const { y, m } = CAL; const start = sbMs(y, m, 1), end = sbMs(y, m, 32);
    let h = '<div class="calbox"><div class="calhead"><button class="tab" data-cal="py">&laquo; Year</button><button class="tab" data-cal="pm">&lsaquo; Prev</button><b class="caltitle">' + SB_MONTHS[m] + ', Year ' + y + '</b><button class="tab" data-cal="nm">Next &rsaquo;</button><button class="tab" data-cal="ny">Year &raquo;</button><button class="tab" data-cal="today">Today</button><button class="tab" data-cal="close" style="margin-left:auto">&#10005; Close</button></div>';
    h += '<div class="hint">Month runs ' + esc(calTime(start)) + ' to ' + esc(calTime(end)) + ' (your time). Now: ' + SB_MONTHS[cur.m] + ' ' + cur.dom + ', Year ' + cur.y + '. Hover a day for its real time and events.</div><div class="calgrid">';
    for (let d = 1; d <= 31; d++) {
        const ev = calDayEvents(y, m, d), t0 = sbMs(y, m, d), isNow = y === cur.y && m === cur.m && d === cur.dom;
        const tip = '<div style="color:#fa0;font-weight:700">' + SB_MONTHS[m] + ' ' + d + ', Year ' + y + '</div><div style="color:#aaa">' + esc(calTime(t0)) + ' to ' + esc(new Date(t0 + SB_DAY_MS).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })) + '</div>' + (ev.length ? ev.map((e) => '<div style="color:' + e.c + '">' + esc(e.n) + '</div>').join('') : '<div style="color:#777">No events</div>');
        h += '<div class="calday' + (isNow ? ' now' : '') + '" data-tip="' + esc(tip) + '"><div class="cdn">' + d + '</div><div class="cdi">' + ev.slice(0, 4).map((e) => tabIcon(e.ic)).join('') + '</div></div>';
    }
    h += '</div><div class="calside"><h4>Next up (your time)</h4>';
    h += calNext().slice(0, 9).map((e) => '<div class="calrow">' + tabIcon(e.ic) + '<span>' + esc(e.n) + '</span><small>' + (e.running ? 'running, ends ' + esc(calTime(e.end)) : esc(calTime(e.t)) + ' (' + calIn(e.t) + ')') + '</small></div>').join('');
    const my = CAL.mayor; h += '<div class="hint" style="margin-top:8px">' + (my ? 'Mayor: <b>' + esc(my.name) + '</b> (elected Year ' + (my.election?.year ?? my.election) + (my.minister?.name ? ', minister ' + esc(my.minister.name) : '') + '). Perks: ' + esc((my.perks || []).map((p) => p.name).join(', ')) + '. Source: Hypixel election resource.' : 'Loading mayor...') + '</div>';
    h += '<div class="hint" style="margin-top:6px">Dates: community wiki Events pages and the wiki Time Systems page. Jacob\'s crops are not shown. Season of Jerry is Late Winter 24-26 on the wiki but "all of Late Winter" on skyblock.events; the wiki is used.</div></div></div>';
    return h;
}
function calRender() { let el = document.getElementById('calov'); if (!CAL.open) { el?.remove(); return; } if (!el) { el = document.createElement('div'); el.id = 'calov'; el.className = 'calov'; document.body.appendChild(el); } el.innerHTML = calHtml(); }
function calSave() { lsSet('cal_ui', { open: CAL.open, y: CAL.y, m: CAL.m }); }
document.addEventListener('click', (e) => {
    const b = e.target.closest?.('[data-cal]'), bg = e.target.id === 'calov', open = e.target.closest?.('#calbtn');
    if (open) { CAL.open = !CAL.open; calLoadMayor(); calRender(); calSave(); return; }
    if (bg) { CAL.open = false; calRender(); calSave(); return; }
    if (!b) return; const a = b.dataset.cal; const mi = (CAL.y - 1) * 12 + CAL.m;
    const set = (i) => { CAL.y = Math.floor(i / 12) + 1; CAL.m = ((i % 12) + 12) % 12; };
    if (a === 'close') CAL.open = false; else if (a === 'pm') set(mi - 1); else if (a === 'nm') set(mi + 1); else if (a === 'py') CAL.y = Math.max(1, CAL.y - 1); else if (a === 'ny') CAL.y++; else if (a === 'today') { const c = sbDate(Date.now()); CAL.y = c.y; CAL.m = c.m; }
    calRender(); calSave(); tt.style.display = 'none';
});
document.addEventListener('keydown', (e) => { if (!CAL.open || e.target.matches?.('input,select,textarea')) return; if (e.key === 'Escape') { CAL.open = false; } else if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { const mi = (CAL.y - 1) * 12 + CAL.m + (e.key === 'ArrowRight' ? 1 : -1); CAL.y = Math.floor(mi / 12) + 1; CAL.m = ((mi % 12) + 12) % 12; } else return; calRender(); calSave(); });
setInterval(() => { if (CAL.open) calRender(); }, 30000);
try { const u = JSON.parse(localStorage.getItem('cal_ui')); if (u) { CAL.y = u.y; CAL.m = u.m; if (u.open) { CAL.open = true; calLoadMayor(); setTimeout(calRender, 300); } } } catch {}

// ---- Reload persistence. The whole viewed state is captured as small JSON: player, profile and tab in the query string, every filter/sort/page/search/selection in the URL hash (#u=...), and the scroll position plus a copy of everything in localStorage ('last_view', 'last_ui'). A bare reload restores from localStorage; a shared link carries the hash.
const UI_KEYS = ['kat', 'enderPage', 'bpSel', 'nwView', 'accSort', 'petSort', 'musSt', 'bz', 'ah', 'mm', 'route'];
const MK_KEYS = ['mode', 'q', 'tag', 'name', 'f', 'order', 'page', 'range', 'bq', 'bTag', 'bRange'];
function slim(o, d = 0) { if (o == null || typeof o === 'number' || typeof o === 'boolean') return o; if (typeof o === 'string') return o.length > 300 ? o.slice(0, 300) : o; if (d > 2) return undefined; if (Array.isArray(o)) return o.length > 50 ? undefined : o.map((x) => slim(x, d + 1)).filter((x) => x !== undefined); if (typeof o === 'object') { const r = {}; for (const [k, v] of Object.entries(o)) { const x = slim(v, d + 1); if (x !== undefined) r[k] = x; } return r; } return undefined; }
function captureUI() {
    const s = STATE; if (!s) return null; const ui = {};
    for (const k of UI_KEYS) if (s[k] !== undefined && s[k] !== null) { const v = slim(s[k]); if (v !== undefined) ui[k] = v; }
    const mk = {}; for (const k of MK_KEYS) { const v = slim(MK[k]); if (v !== undefined && v !== '' && !(typeof v === 'object' && !Object.keys(v).length)) mk[k] = v; } if (Object.keys(mk).length) ui.mk = mk;
    const ci = document.getElementById('cmpign'); const cmp = ci ? { ign: ci.value.trim(), prof: (document.getElementById('cmpprof')?.value || '').trim() } : s.cmp?.ign ? { ign: s.cmp.ign, prof: s.cmp.prof || '' } : null; if (cmp && cmp.ign) ui.cmp = cmp;
    return ui;
}
function saveUI(scrollOnly) {
    try {
        const s = STATE; if (!s) return; const v = { player: s.ign, profile: s.p.cute_name, tab: s.tab };
        const prev = (() => { try { return JSON.parse(localStorage.getItem('last_ui')) || {}; } catch { return {}; } })();
        const ui = scrollOnly ? prev.ui || {} : captureUI(); const y = Math.round(window.scrollY);
        lsSet('last_view', v); lsSet('last_ui', { player: v.player, profile: v.profile, ui, y });
        const hash = Object.keys(ui || {}).length ? '#u=' + encodeURIComponent(JSON.stringify(ui)) : '';
        history.replaceState(null, '', '?' + new URLSearchParams(v).toString() + (hash.length < 3000 ? hash : ''));
    } catch {}
}
let uiT = 0; const saveSoon = (so) => { clearTimeout(uiT); uiT = setTimeout(() => saveUI(so), 250); };
['input', 'change', 'click', 'keyup'].forEach((ev) => document.addEventListener(ev, () => saveSoon(false), true));
window.addEventListener('scroll', () => { clearTimeout(saveSoon.st); saveSoon.st = setTimeout(() => saveUI(true), 300); }, { passive: true });
window.addEventListener('pagehide', () => saveUI(false));
function applyUI(ui, y) {
    const s = STATE; ui = ui || {};
    for (const k of UI_KEYS) if (ui[k] !== undefined) s[k] = ui[k];
    if (ui.mk) for (const k of MK_KEYS) if (ui.mk[k] !== undefined) MK[k] = ui.mk[k];
    if (ui.cmp) s.cmp = { ign: ui.cmp.ign, prof: ui.cmp.prof };
    if (ui.ah) s.ah = ui.ah;
    setTimeout(() => {
        if (s !== STATE) return;
        if (s.tab === 'mk') { if (MK.mode === 'ah' && (MK.tag || MK.q)) { mkLoadOpts().then(() => mkSearch(true)); } else if (MK.mode === 'bz' && MK.bTag) mkBzPick(MK.bTag); }
        if (s.tab === 'cmp' && ui.cmp?.ign) { const i = document.getElementById('cmpign'); if (i) { i.value = ui.cmp.ign; const p = document.getElementById('cmpprof'); if (p) p.value = ui.cmp.prof || ''; cmpGo(); } }
    }, 50);
    if (y) for (const t of [100, 600, 1500, 3000]) setTimeout(() => { if (document.documentElement.scrollHeight > y + 100 && Math.abs(window.scrollY - y) > 5 && !applyUI.moved) window.scrollTo(0, y); }, t);
}
window.addEventListener('wheel', () => { applyUI.moved = true; }, { passive: true, once: true }); window.addEventListener('touchmove', () => { applyUI.moved = true; }, { passive: true, once: true });

// ---- Auction House: active auctions of one seller (from the same public auctions pages; matched on the auctioneer UUID, so the name is resolved to a UUID first).
async function ahSellerGo() {
    const a = STATE?.ah; if (!a) return; const v = (document.getElementById('ahseller')?.value || '').trim(); if (!v) return;
    a.sellerErr = ''; a.sellerIn = v;
    try { const { uuid, name } = await resolveIgn(v); a.seller = { ign: name, uuid }; a.sellerIn = undefined; a.type = 'all'; a.sort = 'end'; a.page = 0; a.cat = ''; a.rar = 'ALL'; if (AH.lim && AH.lim < AH.total && !AH.all) { AH.all = true; AH.items = []; AH.loaded = 0; AH.started = false; ahLoad(); } }
    catch (e) { a.seller = null; a.sellerErr = String(e.message || e); }
    render();
}
document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-ahs]'); if (!b || !STATE?.ah) return; if (b.dataset.ahs === 'go') ahSellerGo(); else { STATE.ah.seller = null; STATE.ah.sellerIn = undefined; STATE.ah.sellerErr = ''; STATE.ah.page = 0; render(); } });
document.addEventListener('keydown', (e) => { if (e.target.id === 'ahseller' && e.key === 'Enter') ahSellerGo(); });

// ---- Route menu (the pathway to the best setup for one money method). Click "Route" next to a method in Money Methods.
// Every step carries a source label. DATA = read from the profile, live prices (lowest BIN / Bazaar) or the SkyCofl task entry. GUIDE = community guidance, with the exact source named; those are judgement, not measurement.
// Ordering rule (stated in the menu too): requirements first, then by the Kuudra tier each item is needed for (lowest first), and inside a tier by what is still missing, cheapest first. There is no verified damage-per-coin model, so this is NOT an optimiser: it is a checklist in the order the guides need the pieces, cheapest first.
// Kuudra sources: S1 = skyblockopedia.com/guides/kuudra-gear-guide.html (Aug 2026), F1 = hypixel.net/threads/infernal-kuudra-bare-minimum-setup-help.5858038/ (post by Tony1048576, 17 Feb 2025, quoting a "kuudra gang" list), F2 = hypixel.net/threads/infernal-kuudra-reqs.5835585/ (Jan 2025), F3 = hypixel.net/threads/t5-kuudra-gear-reqs.5830881/ (Jan 2025). Forum posts are individual players' opinions and are dated.
const ROUTE_SRC = { S1: ['skyblockopedia Kuudra gear guide (Aug 2026)', 'https://skyblockopedia.com/guides/kuudra-gear-guide.html'], F1: ['Hypixel forum, bare minimum list (Feb 2025)', 'https://hypixel.net/threads/infernal-kuudra-bare-minimum-setup-help.5858038/'], F2: ['Hypixel forum, infernal reqs thread (Jan 2025)', 'https://hypixel.net/threads/infernal-kuudra-reqs.5835585/'], F3: ['Hypixel forum, T5 gear reqs thread (Jan 2025)', 'https://hypixel.net/threads/t5-kuudra-gear-reqs.5830881/'], F4: ['Hypixel forum, full T1-T5 Kuudra guide (Feb 2023)', 'https://hypixel.net/threads/full-guide-t1-t5-kuudra-guide.5283574/'], W1: ['Hypixel SkyBlock wiki: Terminator (game mechanics)', 'https://hypixelskyblock.minecraft.wiki/w/Terminator'], W2: ['Hypixel SkyBlock wiki: Kuudra Guide tutorial', 'https://hypixelskyblock.minecraft.wiki/w/Tutorial:Kuudra_Guide'], CF: ['SkyCofl task entry', 'https://sky.coflnet.com/api/tasks'], W3: ['Hypixel SkyBlock wiki: Glacite Mineshafts (game mechanics)', 'https://hypixelskyblock.minecraft.wiki/w/Glacite_Mineshafts'], P1: ['SkyProgression Mineshaft Gemstones guide (marked outdated by its author 28 Oct 2026; a replacement is announced)', 'https://skyprogression.dev/guides/mineshaft-gemstones/'], F5: ['Hypixel forum, mineshaft rates thread (Mar 2026)', 'https://hypixel.net/threads/mineshaft-mining-still-good.6077475/'] };
function ownedItems(s) { const lists = [s.armor, s.equip, s.main, s.ender, s.talis, s.vault, s.potion, ...(s.bps || []).map((b) => b.items), ...Object.values(s.ward || {}), ...Object.values(s.eqs || {})]; const out = []; for (const l of lists) for (const it of (l || [])) { const ea = it?.tag?.ExtraAttributes; if (ea?.id) out.push(ea); } return out; }
const RT_TIERS = ['', 'HOT_', 'BURNING_', 'FIERY_', 'INFERNAL_'];
function armorLevel(id, fam) { const m = new RegExp('^((?:HOT|BURNING|FIERY|INFERNAL)_)?' + fam + '_(HELMET|CHESTPLATE|LEGGINGS|BOOTS)$').exec(id); return m ? RT_TIERS.indexOf(m[1] || '') : -1; }
const RT_LB = (id) => (LB && LB[id] != null ? LB[id] : null);
function kuudraRoute(s, tn) {
    const own = ownedItems(s), st = myStats(s), me = s.me, R = [];
    const has = (id) => own.filter((e) => e.id === id);
    const enchOf = (e, k) => (e?.enchantments || {})[k] || 0;
    const add = (r) => R.push(r);
    const task = (TASKS || []).find((t) => t.slug === 'kuudra-t' + tn);
    for (const q of (task?.requirements || [])) { const ok = reqCheck(q, st); add({ stage: 0, cat: 'Requirement', title: q.label, done: ok === true, status: ok === true ? 'Done' : ok === false ? 'Not yet' : 'Cannot check from the API', cost: null, type: 'DATA', src: ['CF'], note: q.kind === 'kuudra_reputation' ? 'Your best faction reputation is ' + num(st.rep) + '.' : q.kind === 'skill_level' ? 'Your ' + q.key + ' level is ' + st.skill[q.key] + '.' : '' }); }
    const mpNow = me.accessory_bag_storage?.highest_magical_power || 0, mpTarget = tn <= 2 ? 900 : tn <= 4 ? 1000 : 1200;
    add({ stage: tn <= 2 ? 1 : tn <= 4 ? 3 : 5, cat: 'Magical power', title: 'Reach ' + num(mpTarget) + ' magical power', done: mpNow >= mpTarget, status: num(mpNow) + ' now, ' + (mpNow >= mpTarget ? 'target met' : num(mpTarget - mpNow) + ' to go'), cost: null, costNote: 'see the cheapest accessories in the Accessories tab (Missing accessories and upgrades)', type: 'GUIDE', src: tn <= 2 ? ['S1'] : tn <= 4 ? ['F1'] : ['F1', 'F2', 'F3'], note: tn <= 2 ? 'S1 asks for 900+ at T1 to T2.' : tn <= 4 ? 'S1 gives no magical power number for T3 to T4. The 1,000 here is F1\'s "bare minimum before starting T5" list (1000+ MP), used as a preparation target, not a stated T3/T4 requirement.' : 'Sources differ: F3 posters give 1.2k MP as a starting point (1,200 is used here), F2 says 1.3k or most decent parties kick you, F1 lists 1000+ as bare minimum and moves the recommended power stone at 1,200 and 1,550. Forum posts are individual opinions.' });
    const sel = me.accessory_bag_storage?.selected_power, unl = me.accessory_bag_storage?.unlocked_powers || [];
    const want = mpNow < 1200 ? 'fortuitous' : mpNow < 1550 ? 'warrior' : 'hurtful';
    if (tn >= 3) add({ stage: 3, cat: 'Power stone', title: 'Power stone: ' + want + ' at your magical power (F1 table)', done: sel === want, status: 'selected: ' + (sel || 'none') + '; unlocked: ' + (unl.join(', ') || 'none'), cost: null, type: 'GUIDE', src: ['F1'], note: 'F1: under 1,200 MP fortuitous, 1,200 to 1,550 warrior, 1,550+ hurtful. Which stones you have unlocked is DATA; which one is best is that poster\'s judgement.' });
    const pr = petRows(s) || [];
    const bestPet = (type) => pr.filter((x) => x.pd.type === type).sort((a, b) => b.lvl - a.lvl)[0];
    const sheep = bestPet('SHEEP'), gd = bestPet('GOLDEN_DRAGON'), bl = bestPet('BLAZE');
    add({ stage: 1, cat: 'Pet', title: 'Level 100 Legendary Sheep', done: !!sheep && sheep.lvl >= 100 && sheep.pd.tier === 'LEGENDARY', status: sheep ? 'level ' + sheep.lvl + ' ' + sheep.pd.tier.toLowerCase() : 'none', cost: sheep && sheep.lvl >= 100 ? 0 : RT_LB('PET-SHEEP-LEGENDARY'), costNote: 'lowest BIN for a Legendary Sheep, not leveled', type: 'GUIDE', src: ['S1'], note: 'S1 lists it for T1 to T2.' });
    if (tn >= 3) add({ stage: 3, cat: 'Pet', title: 'Golden Dragon (with about 1B bank) or Blaze', done: !!gd || !!bl, status: gd ? 'Golden Dragon level ' + gd.lvl : bl ? 'Blaze level ' + bl.lvl : 'none', cost: gd || bl ? 0 : RT_LB('PET-GOLDEN_DRAGON-LEGENDARY-100'), costNote: 'lowest BIN of a level 100 Legendary Golden Dragon. Its bank bonus needs coins in the bank.', type: 'GUIDE', src: ['S1', 'F3', 'F1'], note: 'S1 lists the Golden Dragon with a 1B bank from T3. Posters in F3 and F1 say a Blaze pet can substitute if you cannot afford one.' });
    const scr = (e) => (e.ability_scroll || []).length;
    const hyp = has('HYPERION')[0], hypOk = hyp && scr(hyp) >= 3;
    add({ stage: 1, cat: 'Weapon', title: 'Hyperion with Wither Impact (3 scrolls)', done: !!hypOk, status: hyp ? 'owned, ' + scr(hyp) + ' of 3 ability scrolls' : 'not owned', cost: hyp ? null : RT_LB('HYPERION'), costNote: hyp ? 'missing scrolls not priced here' : 'lowest BIN of a Hyperion (scrolls may be extra)', type: 'GUIDE', src: ['S1', 'F1'], note: 'Used for clearing. F1 says Wither Impact is required. The SkyCofl entry also says to get a Hyperion first.' });
    const fv = has('FIRE_VEIL_WAND')[0];
    add({ stage: 1, cat: 'Weapon', title: 'Fire Veil Wand', done: !!fv, status: fv ? 'owned' : 'not owned', cost: fv ? 0 : RT_LB('FIRE_VEIL_WAND'), costNote: 'lowest BIN', type: 'GUIDE', src: ['S1', 'F1'], note: 'F1: Ultimate Wise 5, attributes do not matter.' });
    if (tn >= 5) {
        const rag = has('RAGNAROCK_AXE')[0];
        add({ stage: 5, cat: 'Weapon', title: 'Ragnarock Axe (free strength)', done: !!rag, status: rag ? 'owned' : 'not owned', cost: rag ? 0 : RT_LB('RAGNAROCK_AXE'), costNote: 'lowest BIN', type: 'GUIDE', src: ['F1'], note: 'Cheapest weapon on the list. F1 lists it as "free strength".' });
        const term = has('TERMINATOR')[0], dup = enchOf(term, 'ultimate_reiterate'), rend = enchOf(term, 'ultimate_rend');
        add({ stage: 5, cat: 'Weapon', title: 'Terminator with Duplex (or Rend per S1)', done: !!term && (dup > 0 || rend > 0), status: term ? 'owned, Duplex ' + (dup || 'missing') + ', Rend ' + (rend || 'missing') : 'not owned', cost: term ? null : RT_LB('TERMINATOR'), costNote: term ? 'enchant book not priced here' : 'lowest BIN of a Terminator, whatever its enchants', type: 'GUIDE', src: ['S1', 'F1', 'F2', 'F3'], note: 'Duplex is stored as ultimate_reiterate in item data (checked against the NEU item list and Bazaar product names). S1: Duplex or Rend build; F1/F2: Duplex; one F3 poster says Duplex 5. F1: reforge hasty from 1,200 MP (spiritual below that). Done here means any Duplex or Rend level.' });
        const lb = has('LAST_BREATH')[0];
        add({ stage: 5, cat: 'Utility', title: 'Last Breath with Duplex 1 (arrow poison carrier)', done: !!lb, status: lb ? 'owned' : 'not owned', cost: lb ? 0 : RT_LB('LAST_BREATH'), costNote: 'lowest BIN', type: 'GUIDE', src: ['S1', 'F2'], note: 'S1: carried only to apply arrow poison, it is not the DPS weapon (Duplex 1 + Piercing 1). F2 poster: duplex 1 Last Breath.' });
        const rag2 = has('RAGNAROCK_AXE')[0];
        add({ stage: 5, cat: 'Weapon', title: 'Ragnarock Axe Chimera level', done: false, info: true, status: rag2 ? 'Chimera ' + (enchOf(rag2, 'ultimate_chimera') || 'none') : 'not owned', cost: null, type: 'GUIDE', src: ['F2', 'F3'], note: 'F2 posters: Chimera 3+ or decent parties kick you (another says Chimera 1-2); an F3 poster asks whether Chimera matters. The sources disagree and no level is shown as required. This row is information, never marked done.' });
        const ll = [...(s.armor || []), ...(s.equip || [])].reduce((t, it) => t + ((it?.tag?.ExtraAttributes?.attributes || {}).lifeline || 0), 0);
        add({ stage: 5, cat: 'Attributes', title: 'Lifeline levels across worn armor and equipment', done: false, info: true, status: 'your worn total: ' + ll, cost: null, type: 'GUIDE', src: ['F2', 'F3'], note: 'F3 posters: Lifeline total 40 (starting point); F2: at least 50+ total. Only the currently worn armor and equipment are counted (DATA). Information row, never marked done, because the sources give different numbers.' });
    }
    if (tn <= 2) {
        const sp = ['HELMET', 'CHESTPLATE', 'LEGGINGS', 'BOOTS'].map((p) => ({ p, ok: own.some((e) => e.id === 'WISE_WITHER_' + p), px: RT_LB('WISE_WITHER_' + p) })), sn = sp.filter((x) => x.ok).length, sneed = Math.max(0, 3 - sn), sm = sp.filter((x) => !x.ok).sort((a, b) => (a.px ?? Infinity) - (b.px ?? Infinity)).slice(0, sneed);
        add({ stage: 1, cat: 'Armor', title: '3 of 4 Storm armor pieces (item ids WISE_WITHER_*)', done: sn >= 3, status: sn + ' of 4 owned', cost: sneed ? (sm.every((x) => x.px != null) ? sm.reduce((t, x) => t + x.px, 0) : null) : 0, costNote: sneed ? 'cheapest ' + sneed + ' missing, lowest BIN of plain pieces' : '', type: 'GUIDE', src: ['S1'], note: 'S1 (T1 to T2): 3/4 Storm with Wither Goggles, plus a swap set of 2/4 Magma Lord, a Mythal cloak and a Cow Hat or Racing Helmet. Ember armor works before Fishing 45. The swap set is not checked here.' });
    }
    { const kk = tn >= 4 ? 'KUUDRAS_HEART' : tn === 3 ? 'KUUDRAS_LUNG' : 'KUUDRAS_KIDNEY', kh = has(kk)[0]; add({ stage: tn <= 2 ? 1 : 3, cat: 'Kuudra item', title: { KUUDRAS_HEART: "Kuudra's Heart", KUUDRAS_LUNG: "Kuudra's Lung", KUUDRAS_KIDNEY: "Kuudra's Kidney" }[kk], done: !!kh, status: kh ? 'owned' : 'not owned', cost: kh ? 0 : RT_LB(kk), costNote: 'lowest BIN, if one is listed', type: 'GUIDE', src: ['S1'], note: 'S1 names it for this tier (Kidney at T1 to T2, Lung at T3, Heart at T4 and T5). I did not verify what it does. If no price shows, none is listed on the auction house.' }); }
    add({ stage: 0, cat: 'Crimson Essence shop', title: 'Max Strong Arm, Fresh Tools, Head Start and Kuudra Master', done: false, info: true, status: 'cannot check from the API', cost: null, type: 'GUIDE', src: ['S1'], note: 'S1 says to do this before anything else. These shop perks are not in the profile data I could read, so this row is never marked done.' });
    const wg = has('WITHER_GOGGLES')[0];
    add({ stage: 1, cat: 'Armor', title: 'Wither Goggles (S1: Ultimate Wisdom 5, F1: Refrigerate 5)', done: !!wg, status: wg ? 'owned; Wisdom ' + enchOf(wg, 'ultimate_wisdom') + ', Refrigerate ' + enchOf(wg, 'ultimate_refrigerate') : 'not owned', cost: wg ? 0 : RT_LB('WITHER_GOGGLES'), costNote: 'lowest BIN', type: 'GUIDE', src: ['S1', 'F1'], note: 'The sources differ on the enchant: S1 lists Wisdom 5 for T1 to T2 and Refrigerate 5 only as a swap if you keep dying; F1 says Refrigerate 5 gives free defense. Done here means the goggles are owned.' });
    const terrorNeed = tn >= 5 ? 4 : tn >= 3 ? 2 : -1;
    if (terrorNeed >= 0) {
        const pieces = ['HELMET', 'CHESTPLATE', 'LEGGINGS', 'BOOTS'].map((p) => { const m = own.filter((e) => armorLevel(e.id, 'TERROR') >= 0 && e.id.endsWith('_' + p)).map((e) => armorLevel(e.id, 'TERROR')); return { p, lv: m.length ? Math.max(...m) : -1 }; });
        const okN = pieces.filter((x) => x.lv >= terrorNeed).length; const need = 3 - okN;
        const missing = pieces.filter((x) => x.lv < terrorNeed).map((x) => ({ p: x.p, px: RT_LB(RT_TIERS[terrorNeed] + 'TERROR_' + x.p) })).sort((a, b) => (a.px ?? Infinity) - (b.px ?? Infinity));
        const cheap = missing.slice(0, Math.max(0, need)); const cost = cheap.every((x) => x.px != null) ? cheap.reduce((t, x) => t + x.px, 0) : null;
        const fieryN = pieces.filter((x) => x.lv >= 3).length, ancN = own.filter((e) => armorLevel(e.id, 'TERROR') >= 0 && e.reforge === 'ancient').length;
        add({ stage: terrorNeed === 4 ? 5 : 3, cat: 'Armor', title: '3 of 4 ' + (terrorNeed === 4 ? 'Infernal' : 'Burning') + ' Terror pieces', done: okN >= 3, status: okN + ' of 4 at that tier or higher' + (terrorNeed === 4 ? '; ' + fieryN + ' of 4 at Fiery or higher' : '') + '; ' + ancN + ' Terror piece(s) with the Ancient reforge', cost: need > 0 ? cost : 0, costNote: need > 0 ? 'cheapest ' + need + ' missing: ' + cheap.map((x) => x.p.toLowerCase() + ' ' + coins(x.px)).join(', ') + ' (lowest BIN of plain pieces; stars, reforge and attributes extra)' : '', type: 'GUIDE', src: ['S1', 'F1', 'F2', 'F3'], note: terrorNeed === 4 ? 'The sources disagree on the minimum tier for T5. S1: 3/4 Infernal, not Burning. F1 (copied "bare minimum" list): Burning or higher with Ancient reforge, but a reply in the same thread says T4 (Fiery) terror and "NO" to Burning. F2 posters: Burning for the clear phases and at least Fiery for the DPS Terror. F3 poster: Fiery. This row counts Infernal as done (S1).' : 'S1 says 3/4 Burning Terror for T3 and T4, with the Ancient reforge and Loving.' });
    }
    if (tn >= 5) {
        const au = own.filter((e) => armorLevel(e.id, 'AURORA') >= 0 && e.id.endsWith('_HELMET')).map((e) => armorLevel(e.id, 'AURORA')); const al = au.length ? Math.max(...au) : -1;
        add({ stage: 5, cat: 'Armor', title: 'Infernal Aurora helmet (S1)', done: al >= 4, status: al >= 0 ? 'owned at ' + (al === 0 ? 'base' : RT_TIERS[al].replace('_', '').toLowerCase()) + ' tier' : 'not owned', cost: al >= 4 ? 0 : RT_LB('INFERNAL_AURORA_HELMET'), costNote: 'lowest BIN of a plain Infernal Aurora helmet. F1 says Burning or higher is enough, which is far cheaper (Burning helmet ' + coins(RT_LB('BURNING_AURORA_HELMET')) + ').', type: 'GUIDE', src: ['S1', 'F1'], note: 'S1: Infernal Aurora helmet with Strong Mana 9. F1 list: Burning or higher with Necrotic or Loving. An F1 reply says T3 Aurora is enough, an F2 poster says Aurora is not used in top parties (they use Terror for the clear phases) and another recommends Fiery Aurora. The sources disagree.' });
        const lsn = has('LAVA_SHELL_NECKLACE')[0];
        add({ stage: 5, cat: 'Equipment', title: 'Lava Shell Necklace (only if you use lifeline)', done: !!lsn, status: lsn ? 'owned' : 'not owned', cost: lsn ? 0 : RT_LB('LAVA_SHELL_NECKLACE'), costNote: 'lowest BIN', type: 'GUIDE', src: ['F1'], note: 'F1 lists it for lifeline only.' });
    }
    return R;
}
// ---- Interactions between the Kuudra route steps. Mechanics (W1) are from the official wiki item page, so they are game facts, not judgement. W2/F4 rows are community guidance.
function kuudraInteractions(tn) {
    const rows = [
        ['Terminator and your crit chance', 'While held, the Terminator divides your crit chance by 4 (W1). 100% in the menu becomes 25% while holding it; always critting needs 400% before the division. That is what the Fortuitous power, crit chance enrichments and crit chance tuning points are for (W2 lists all three as the Kuudra stats configuration). A Terminator bought before that support underperforms, so that step is really done when your crit chance still works after the division. The API cannot read your crit chance: check it in the SkyBlock menu while holding the bow.', ['W1', 'W2']],
        ['Salvation ignores the division', 'The Salvation beam (left click after landing 3 hits, 1 soulflow) always crits (W1), so it is unaffected by the crit chance division. Each shot also fires 3 arrows that each roll crit separately.', ['W1']],
        ['Hyperion and Terminator are not alternatives', 'W2 lists both as required for Kuudra: the Hyperion (Wither Impact) clears the mob phases and handles Wandering Blazes with the Fire Veil Wand, the Terminator is the damage weapon on Kuudra itself. That is why this route asks for the Hyperion from T1 and the Terminator only at T5.', ['W2']],
        ['Attack speed gates the Terminator', 'Its fire rate reaches the 5 shots/s cap only at 67 to 100 bonus attack speed (W1). The bow itself gives +40; W2 says Terminator plus Golden Dragon reaches 94, with a Beacon V or Legion covering the rest. So the Golden Dragon step above also buys fire rate, not just damage.', ['W1', 'W2']],
        ['Fatal Tempo changes your enrichments', 'F4: if your Terminator has Fatal Tempo, set accessory enrichments to ferocity instead of crit chance. Single-source forum advice, dated Feb 2023.', ['F4']],
    ];
    let h = '<h4 style="margin:12px 0 4px">How these steps interact</h4><p class="hint">' + (tn < 5 ? 'The Terminator enters this route at T5; the interactions below matter once you plan for it. ' : '') + 'Rows marked W1 are game mechanics from the official wiki, not player opinion. W2 is the wiki Kuudra guide (community-written) and F4 is a forum guide.</p>';
    h += '<table class="floors lt"><thead><tr><th>Interaction</th><th>What it means for this route</th><th>Source</th></tr></thead><tbody>' + rows.map((r) => '<tr><td style="text-align:left">' + esc(r[0]) + '</td><td style="text-align:left;white-space:normal">' + esc(r[1]) + '</td><td style="text-align:left">' + r[2].map((k) => '<a href="' + ROUTE_SRC[k][1] + '" target="_blank" rel="noopener" title="' + esc(ROUTE_SRC[k][0]) + '">' + k + '</a>').join(', ') + '</td></tr>').join('') + '</tbody></table>';
    return h;
}
// ---- Deep guides for non-Kuudra methods. Same shape as the Kuudra route: checklist rows (stage/cat/title/done/status/cost/costNote/type/src/note; info rows are never marked done), an interactions block (wiki mechanics are game facts; guide rows are community judgement, dated) and tips. Rows read the profile where the API allows it.
function msNodeLevels(s) { const nodes = s.me.mining_core?.nodes || {}; const out = []; for (const [k, v] of Object.entries(nodes)) out.push([k, v]); return out; }
const DEEP_GUIDE = {};
DEEP_GUIDE['glacite-mineshafts'] = {
    overview: 'Mine ore in the Glacite Tunnels until a mineshaft portal spawns, enter it, loot the frozen corpses and mine the shaft\'s veins before the Cold forces you out. The money is in the corpses, the gemstone veins and Suspicious Scrap; the live SkyCofl rate mostly tracks Shattered Locket, Glossy Gemstone, fine gems and Suspicious Scrap.',
    rows(s, t) {
        const own = ownedItems(s), R = [];
        const has = (id) => own.filter((e) => e.id === id);
        const add = (r) => R.push(r);
        const st = myStats(s);
        const tier = s.me.mining_core?.level?.tier;
        add({ stage: 0, cat: 'Requirement', title: 'Heart of the Mountain 7 (SkyCofl lists it as required)', done: tier == null ? null : tier >= 7, status: tier == null ? 'HotM tier is not in the API response for this profile' : 'tier ' + tier, cost: null, type: 'DATA', src: ['CF'], note: tier == null ? 'The profile has no mining_core.level data. If your HotM is on another profile, switch profiles to check it.' : '' });
        const nodes = msNodeLevels(s);
        const nodeLv = (re) => { const m = nodes.filter(([k]) => re.test(k)); return m.length ? Math.max(...m.map(([, v]) => v)) : null; };
        const core = nodeLv(/core/i);
        add({ stage: 0, cat: 'HotM perks', title: 'Core of the Mountain 10, then Surveyor, Steady Hand, Warm Heart, Rags to Riches, Eager Adventurer, Mining Master maxed', done: core != null ? core >= 10 : null, status: nodes.length ? 'Core of the Mountain level ' + (core == null ? 'not found' : core) : 'no HotM perk data in the API response', cost: null, type: 'GUIDE', src: ['P1'], note: 'P1: max Core of the Mountain before starting (its mineshaft chance and 2 extra tokens), and a spawning tree needs at least 12.1m gemstone and 14.3m glacite powder. Perk max levels are P1\'s list, not verified per perk. W3 confirms the mineshaft chance comes from Core of the Mountain (level 9 listed there, P1 says 10: the sources disagree on the exact level).' });
        const divDr = has('DIVAN_DRILL')[0], t655 = has('TITANIUM_DRILL_4')[0];
        add({ stage: 1, cat: 'Drill', title: 'Titanium Drill DR-X655 (budget) or Divan\'s Drill (max)', done: !!divDr, status: divDr ? 'Divan\'s Drill owned' : t655 ? 'DR-X655 owned (budget tier)' : 'neither owned', cost: divDr ? 0 : RT_LB('TITANIUM_DRILL_4'), costNote: divDr ? '' : 'lowest BIN of a DR-X655 (budget). Divan\'s Drill (max): ' + coins(RT_LB('DIVAN_DRILL')) + ' lowest BIN', type: 'GUIDE', src: ['P1'], note: 'P1 budget: recombobulated, Glacial reforge (Frigid Husk), Perfect Amber/Jade/Topaz, 5 Polarvoid Books, Perfectly-Cut Fuel Tank, Amber-Polished Drill Engine, Blue Cheese Goblin Omelette. Max: Divan\'s Drill with Perfect Jade and Amber and a Divan\'s Powder Coating. Upgrades not priced here.' });
        const pieces = ['HELMET', 'CHESTPLATE', 'LEGGINGS', 'BOOTS'].map((p) => ({ p, ok: has('DIVAN_' + p).length > 0, px: RT_LB('DIVAN_' + p) }));
        const dn = pieces.filter((x) => x.ok).length, dmiss = pieces.filter((x) => !x.ok), dcost = dmiss.every((x) => x.px != null) ? dmiss.reduce((tt, x) => tt + x.px, 0) : null;
        add({ stage: 2, cat: 'Armor', title: '4/4 Armor of Divan, every gemstone slot unlocked', done: dn >= 4, status: dn + ' of 4 owned', cost: dn >= 4 ? 0 : dcost, costNote: dn >= 4 ? '' : 'lowest BIN of plain missing pieces; slots, enchants and coatings extra', type: 'GUIDE', src: ['P1'], note: 'P1 upgrade order: unlock all slots, then Wisdom V, Ice Cold V, and 4 Divan\'s Powder Coatings.' });
        const pend = has('DIVAN_PENDANT')[0], hw = has('DWARVEN_HANDWARMERS')[0];
        add({ stage: 2, cat: 'Equipment', title: 'Pendant of Divan (max) or titanium equipment with Dwarven Handwarmers (budget)', done: !!pend, status: pend ? 'Pendant of Divan owned' : hw ? 'budget: Handwarmers owned, no Pendant' : 'neither owned', cost: pend ? 0 : RT_LB('DIVAN_PENDANT'), costNote: pend ? '' : 'lowest BIN of a Pendant of Divan; the budget set is far cheaper', type: 'GUIDE', src: ['P1'], note: 'P1: budget is titanium necklace, cloak and belt plus Dwarven Handwarmers, all Blazing; max is Pendant of Divan (recombobulated, Blazing, Perfect Jade and Amber, Powder Coating) with gemstone equipment.' });
        const pr = petRows(s) || [];
        const bestPet = (type) => pr.filter((x) => x.pd.type === type).sort((a, b) => b.lvl - a.lvl)[0];
        const gg = bestPet('GLACITE_GOLEM'), sc = bestPet('SCATHA'), mm = bestPet('MAMMOTH');
        add({ stage: 1, cat: 'Pet', title: 'Legendary Glacite Golem 100 with Quick Claw (loot pet)', done: !!gg && gg.lvl >= 100 && gg.pd.tier === 'LEGENDARY', status: gg ? 'level ' + gg.lvl + ' ' + gg.pd.tier.toLowerCase() : 'none', cost: gg && gg.lvl >= 100 ? 0 : RT_LB('PET-GLACITE_GOLEM-LEGENDARY-100'), costNote: 'lowest BIN of a level 100 Legendary; a lower level one is cheaper', type: 'GUIDE', src: ['P1'], note: 'P1: +1 Pristine per looted corpse inside a shaft; use it while looting corpses. Start with a Bejeweled Collar if Quick Claw is too expensive.' });
        add({ stage: 2, cat: 'Pet', title: 'Epic or better Scatha 100 (shafts with no Lapis corpses)', done: !!sc && sc.lvl >= 100, status: sc ? 'level ' + sc.lvl + ' ' + sc.pd.tier.toLowerCase() : 'none', cost: sc && sc.lvl >= 100 ? 0 : RT_LB('PET-SCATHA-EPIC-100'), costNote: 'lowest BIN; Legendary is better per P1', type: 'GUIDE', src: ['P1'], note: 'P1: swap to Scatha for mining the shaft itself when there are no Lapis corpses.' });
        add({ stage: 3, cat: 'Pet', title: 'Legendary Mammoth 100 with Dwarf Turtle Shelmet (optional)', done: !!mm && mm.lvl >= 100, status: mm ? 'level ' + mm.lvl : 'none', cost: mm && mm.lvl >= 100 ? 0 : RT_LB('PET-MAMMOTH-LEGENDARY-100'), costNote: 'lowest BIN', type: 'GUIDE', src: ['P1'], note: 'P1: clears the Glacite Maniacs without gaining Cold. Optional.' });
        const rope = has('ASCENSION_ROPE')[0];
        add({ stage: 1, cat: 'Utility', title: 'Ascension Rope', done: !!rope, status: rope ? 'owned' : 'not owned', cost: rope ? 0 : RT_LB('ASCENSION_ROPE'), costNote: 'lowest BIN', type: 'GUIDE', src: ['W3'], note: 'W3 (wiki tips): the easiest way to leave a mineshaft, and leaving before -100 Cold pays a Glacite Powder bonus instead of dying.' });
        const lant = has('GLACITE_LANTERN')[0];
        add({ stage: 2, cat: 'Cold', title: 'Glacite Lantern and Cold Resistance potions', done: !!lant, status: lant ? 'lantern owned; potions cannot be checked from the API' : 'not owned; potions cannot be checked from the API', cost: lant ? 0 : RT_LB('GLACITE_LANTERN'), costNote: 'lowest BIN', type: 'GUIDE', src: ['F5'], note: 'F5 (forum, Mar 2026): brew Cold Resistance with Enchanted Glacite, add Enchanted Redstone for duration and Enchanted Glowstone for tier, worth about +10 cold resistance. Single forum poster, unverified.' });
        return R;
    },
    interactions: [
        ['Portals are a pity counter, and block choice fills it', 'W3: base chance per block is 1 in 2,000 and every block mined moves a pity counter toward a guaranteed portal at 2,000. Blocks count differently: Titanium 8, Aquamarine/Peridot/Citrine/Onyx gemstones 10, Ruby/Amber/Amethyst/Jade/Sapphire/Topaz 8, Umber/Tungsten/Glacite 4, Mithril 2, Hard Stone 0. Blocks from Mining Spread or Pickobulus count half. So the ore you mine while spawning directly sets how fast portals come. Core of the Mountain (+10%), Surveyor (up to +15.75%) and the Tunnel Vision ability (+30 to 50%) add to the chance.', ['W3']],
        ['30 seconds to enter, then a 1-minute pity lockout', 'W3: the portal closes 30 seconds after spawning, and after entering one, pity does not rise for 1 minute in the same lobby. Chain-mining right next to the portal matters more than long routes.', ['W3']],
        ['Not all shafts are equal', 'W3: 17 types, 29 layouts. Gemstone shafts have a 25% chance to roll their crystal variant (_C) which holds a Gemstone Crystal only you can collect (forges Perfect gemstones); _2 variants have the biggest veins. Fairy (Vanguard) shafts carry Vanguard Corpses and pure gold veins, and the Vanguard Seeker perk raises their weight. P1: skip Onyx, Citrine and Aquamarine shafts (slow blocks, cheap gems) - loot the corpses and leave; in Tungsten shafts mine until you have 5 Suspicious Scrap.', ['W3', 'P1']],
        ['Cold is the run timer', 'W3: Cold rises 25% faster every 150 seconds, and at -100 you freeze to death and cannot re-enter that shaft. Teleports are mostly disabled (the Grappling Hook works). Loot corpses first, veins second, and leave with the Ascension Rope for the powder bonus. F5 adds Cold Resistance potions and the Glacite Lantern to buy time.', ['W3', 'F5']],
        ['Corpses pay for the run', 'W3: 1 to 3 frozen corpses per shaft (up to 4). CF: Lapis corpses open free, Umber, Tungsten and Vanguard corpses need their keys. P1: the Glacite Golem pet adds +1 Pristine per looted corpse, which is why it is the looting pet. F5: after the corpse update, selling your Umber and Tungsten as keys (not ore) paid more - check key vs ore prices on the Bazaar before selling.', ['W3', 'CF', 'P1', 'F5']],
        ['Suspicious Scrap', 'W3: 0.5% base per ore block broken in a shaft, and each find halves the next chance - expect few per shaft. Feeds the Fossil Excavator and adds 500 Glacite Powder each to the leaving bonus.', ['W3']],
        ['What the rate really is', 'CF live: ' + '48.7M/h over 370 contributors. F5 (Mar 2026, players comparing real sessions): about 40M/h constant is realistic; the 60 to 80M/h figures need Jasper shaft luck. P1 claims 50 to 80M/h for a maxed setup but is author-marked outdated (Oct 2026). Treat the SkyCofl number as the current community average, not a promise.', ['CF', 'F5', 'P1']],
    ],
    tips: [
        'The Bal pet swap for ability cooldown no longer works: patch 0.27 (4 Aug 2026) removed the perk it used (P1).',
        'Shaft events (2x Powder, Better Together, Fortunate Freezing) last until everyone leaves; Better Together rewards grouping (W3).',
        'Leaving through the entrance shows the reward list: HotM EXP (currently bugged to double, per W3), 1,000 base powder plus bonuses per scrap, corpse and Cold endured (W3).',
        'Grappling Hook, Jerry-chine Gun, Spring Boots, Bonzo\'s Staff, Leaping Sword and Silk-Edge Sword still work inside shafts; most other teleports do not (W3).',
    ],
};
function deepGuideHtml(s, t, g) {
    const R = g.rows(s, t);
    const infoRows = R.filter((r) => r.info && !r.done), todo = R.filter((r) => !r.done && !r.info).sort((a, b) => a.stage - b.stage || (a.cost ?? 0) - (b.cost ?? 0)), done = R.filter((r) => r.done);
    const total = todo.reduce((tt, r) => tt + (r.cost || 0), 0), unpriced = todo.filter((r) => r.cost == null && r.cat !== 'Requirement' && r.cat !== 'HotM perks').length;
    let h = '<h4 style="margin:14px 0 4px">Guide: ' + esc(t.name) + '</h4><p class="hint">' + esc(g.overview) + '</p>' + (staleMining(t.slug) ? '<p class="hint" style="color:#fa0">' + esc(STALE_028) + '</p>' : '');
    h += '<p><b>Still to get:</b> ' + todo.length + ' of ' + (R.length - infoRows.length) + ' steps. <b>Priced items missing:</b> ' + coins(total) + (unpriced ? ' (plus ' + unpriced + ' step' + (unpriced === 1 ? '' : 's') + ' I could not price)' : '') + '.</p>';
    const row = (r, i) => '<tr style="' + (r.done ? 'opacity:.6' : '') + '"><td>' + (r.done ? '&#10003;' : r.info ? 'i' : i + 1) + '</td><td style="text-align:left"><span style="color:#888">' + esc(r.cat) + '</span><br>' + esc(r.title) + '</td><td style="text-align:left;color:' + (r.done ? '#5f5' : '#fa0') + '">' + esc(r.status) + '</td><td style="text-align:right">' + (r.cost == null ? '<span style="color:#888">-</span>' : coins(r.cost)) + (r.costNote ? '<div style="color:#888;font-size:11px;white-space:normal;max-width:240px;text-align:left">' + esc(r.costNote) + '</div>' : '') + '</td><td style="text-align:left"><span style="color:' + (r.type === 'DATA' ? '#5f5' : '#fa0') + ';font-weight:700">' + r.type + '</span> ' + r.src.map((k) => '<a href="' + ROUTE_SRC[k][1] + '" target="_blank" rel="noopener" title="' + esc(ROUTE_SRC[k][0]) + '">' + k + '</a>').join(', ') + (r.note ? '<div style="color:#888;font-size:11px;white-space:normal;max-width:300px">' + esc(r.note) + '</div>' : '') + '</td></tr>';
    h += '<table class="floors lt"><thead><tr><th>#</th><th>Step</th><th>Your profile</th><th>Missing cost</th><th>Source</th></tr></thead><tbody>' + todo.map(row).join('') + infoRows.map((r) => row(r, 0)).join('') + done.map((r) => row(r, 0)).join('') + '</tbody></table>';
    if (g.interactions?.length) {
        h += '<h4 style="margin:12px 0 4px">Mechanics that change the route</h4><p class="hint">Rows sourced W3 or W1 are game mechanics from the official wiki. CF is SkyCofl. P1 and F5 are community sources with their dates and caveats.</p>';
        h += '<table class="floors lt"><thead><tr><th>Mechanic</th><th>What it means for this method</th><th>Source</th></tr></thead><tbody>' + g.interactions.map((r) => '<tr><td style="text-align:left">' + esc(r[0]) + '</td><td style="text-align:left;white-space:normal">' + esc(r[1]) + '</td><td style="text-align:left">' + r[2].map((k) => '<a href="' + ROUTE_SRC[k][1] + '" target="_blank" rel="noopener" title="' + esc(ROUTE_SRC[k][0]) + '">' + k + '</a>').join(', ') + '</td></tr>').join('') + '</tbody></table>';
    }
    if (g.tips?.length) h += '<h4 style="margin:12px 0 4px">Tips</h4><ul class="hint">' + g.tips.map((x) => '<li>' + esc(x) + '</li>').join('') + '</ul>';
    return h;
}
// ---- Generic route: every method gets one. Requirements are checked against the profile (DATA via reqCheck); the readiness line is the app's own HEURISTIC fit model (unverified, flagged as such); the steps are SkyCofl's own text for the method. Kuudra tiers and the methods in DEEP_GUIDE also have a hand-built guide on top of this.
function genericRouteHtml(s, t, hasDeep) {
    let h = '<p class="hint">' + (hasDeep ? 'The standard blocks first (requirements, readiness, live rate, SkyCofl steps); the hand-built guide follows below.' : 'This is the standard route every method gets: the method\'s requirements checked against your profile, a readiness read from the app\'s own (unverified) model, and SkyCofl\'s step list. Kuudra and a growing set of top methods also have a hand-built guide; this one does not yet.') + '</p>';
    h += '<p class="hint">' + esc(t.description || '') + (t.where ? ' Where: ' + esc(t.where) + (t.warp ? ' (' + esc(t.warp) + ')' : '') + '.' : '') + (t.wikiUrl ? ' <a href="' + t.wikiUrl + '" target="_blank" rel="noopener">Wiki</a>' : '') + '</p>';
    const st = myStats(s);
    const rq = (t.requirements || []).map((r) => ({ r, ok: reqCheck(r, st) }));
    if (rq.length) {
        h += '<h4 style="margin:12px 0 4px">Requirements (DATA)</h4><table class="floors lt"><thead><tr><th style="text-align:left">Requirement</th><th style="text-align:left">Your profile</th></tr></thead><tbody>' + rq.map(({ r, ok }) => { const note = r.kind === 'kuudra_reputation' ? 'Your best faction reputation is ' + num(st.rep) + '.' : r.kind === 'skill_level' && st.skill[r.key] !== undefined ? 'Your ' + r.key + ' level is ' + st.skill[r.key] + '.' : r.kind === 'catacombs_level' ? 'Your catacombs level is ' + st.cata + '.' : r.kind === 'skyblock_level' ? 'Your SkyBlock level is ' + st.sbl + '.' : ''; return '<tr><td style="text-align:left">' + esc(r.label) + (r.hard ? '' : ' <span style="color:#888">(optional)</span>') + '</td><td style="text-align:left;color:' + (ok === true ? '#5f5' : ok === false ? '#f55' : '#fa0') + '">' + (ok === true ? 'Done' : ok === false ? 'Not yet' : 'Cannot check from the API') + (note ? ' <span style="color:#888">' + esc(note) + '</span>' : '') + '</td></tr>'; }).join('') + '</tbody></table>';
    } else h += '<p class="hint">SkyCofl lists no requirements for this method.</p>';
    const miss = rq.filter((x) => x.r.hard && x.ok === false), unk = rq.filter((x) => x.r.hard && x.ok === null);
    const fit = fitFor(s, t, rq, miss, unk);
    h += '<h4 style="margin:12px 0 4px">Readiness (HEURISTIC)</h4><p class="hint">Verdict: <b style="color:' + { ready: '#5f5', close: '#fa0', not: '#f55', unknown: '#fa0' }[fit.verdict] + '">' + fit.verdict + '</b> (confidence ' + fit.conf + '). This is the app\'s own gear/skill tier model, not a measurement: it compares your gear value and the relevant skill level against the tier the community rate implies. Treat it as a rough read, not a gate.</p><ul style="margin:4px 0 0">' + fit.why.map((w) => '<li class="hint">' + esc(w) + '</li>').join('') + '</ul>';
    const lv = liveDropValue(s, t);
    h += '<h4 style="margin:12px 0 4px">Rate</h4><p class="hint">Community average: ' + coins(t.coinsPerHour) + '/h (' + (t.contributors || 0) + ' contributors, ' + (t.communityTrackedHours || 0).toFixed(1) + ' tracked hours). Repriced at live Bazaar sell / lowest BIN: ' + coins(lv.tot) + '/h (' + lv.cov + ' of ' + lv.n + ' drops repriced' + (lv.cov < lv.n ? ', the rest kept SkyCofl\'s own price' : '') + ').</p>';
    h += '<h4 style="margin:12px 0 4px">SkyCofl\'s steps</h4><ol>' + (t.steps || []).map((x) => '<li>' + esc(x.text) + '</li>').join('') + '</ol>';
    return h;
}
// Kuudra route rows grouped by the weapon style of the item named in the step (my reading of the step titles, not a community label).
const KSIDE = (r) => /Hyperion|Storm armor|WISE_WITHER|Wither Goggles|Fire Veil|Wand/i.test(r.title) ? 'mage' : /Terminator|Last Breath|Ragnarock|Rend|Duplex/i.test(r.title) ? 'bow/melee' : '';
const kSide = (r) => KSIDE(r) ? ' <span style="color:' + (KSIDE(r) === 'mage' ? '#5af' : '#f95') + ';font-size:11px">[' + KSIDE(r) + ' side]</span>' : '';
function routeHtml(s) {
    const t = (TASKS || []).find((x) => x.slug === s.route); const close = '<button class="tab" data-route-close="1" style="float:right">&#10005; Close</button>';
    let h = '<div class="routeov" data-route-close="bg"><div class="routebox">' + close;
    if (!t) return h + '<p class="empty">Method not found.</p></div></div>';
    h += '<h3 style="margin-top:0">Route: ' + esc(t.name) + '</h3>';
    try { const L = setupLean(s); h += '<p class="hint">Your detected setup: <b>' + L.lean + '</b> (Intelligence ' + num(L.totI) + ' vs Strength + Crit Damage ' + num(L.totM) + '; a heuristic from your worn gear, evidence in the Your setup box at the top of Money Methods).</p>'; } catch (e) {}
    const m = /^kuudra-t([1-5])$/.exec(t.slug);
    if (!m) { const dg = DEEP_GUIDE[t.slug]; return h + genericRouteHtml(s, t, !!dg) + (dg ? deepGuideHtml(s, t, dg) : '') + '</div></div>'; }
    const tn = +m[1], R = kuudraRoute(s, tn);
    const infoRows = R.filter((r) => r.info && !r.done), todo = R.filter((r) => !r.done && !r.info).sort((a, b) => a.stage - b.stage || (a.cost ?? 0) - (b.cost ?? 0)), done = R.filter((r) => r.done);
    const total = todo.reduce((tt, r) => tt + (r.cost || 0), 0), unpriced = todo.filter((r) => r.cost == null && !['Requirement', 'Magical power', 'Power stone'].includes(r.cat)).length;
    h += '<p class="hint"><b>How this is ordered.</b> Requirements first. Then each piece in the order the guides need it (lowest Kuudra tier first), and inside a tier the cheapest missing piece first. There is no verified damage-per-coin formula for Kuudra, so this is a checklist in guide order, not a damage optimiser. DATA = read from your profile, live prices or SkyCofl. GUIDE = community advice from the named source, which is judgement and can be out of date. Prices are the lowest BIN of the plain item; stars, reforges, enchants, gems and attributes cost extra and are not priced here.</p>';
    { const L = setupLean(s), sideTodo = (k) => todo.filter((r) => KSIDE(r) === k); const ms = sideTodo('mage'), bs = sideTodo('bow/melee'); h += '<p class="hint"><b>Setup fit (my reading of the step names, GUIDE order unchanged):</b> steps are tagged by the weapon style of the item they name. Still missing on the mage side: ' + ms.length + ' (' + coins(ms.reduce((a, r) => a + (r.cost || 0), 0)) + ' priced). Still missing on the bow/melee side: ' + bs.length + ' (' + coins(bs.reduce((a, r) => a + (r.cost || 0), 0)) + ' priced). Your gear leans ' + L.lean + (L.lean === 'mage' ? ', so the mage-side steps are the ones that complete what you already wear.' : L.lean === 'melee' ? ', so the bow/melee-side steps are the ones that complete what you already wear.' : ', so neither side is clearly ahead.') + ' Untagged steps (requirements, pets, power stone, armor not named by style) apply to both.</p>'; }
    h += '<p><b>Still to get:</b> ' + todo.length + ' of ' + (R.length - infoRows.length) + ' steps (' + infoRows.length + ' information rows marked i are not counted). <b>Priced items missing:</b> ' + coins(total) + (unpriced ? ' (plus ' + unpriced + ' step' + (unpriced === 1 ? '' : 's') + ' I could not price, so the real total is higher)' : '') + '.</p>';
    const row = (r, i) => '<tr style="' + (r.done ? 'opacity:.6' : '') + '"><td>' + (r.done ? '&#10003;' : r.info ? 'i' : i + 1) + '</td><td style="text-align:left"><span style="color:#888">' + esc(r.cat) + '</span><br>' + esc(r.title) + kSide(r) + '</td><td style="text-align:left;color:' + (r.done ? '#5f5' : '#fa0') + '">' + esc(r.status) + '</td><td style="text-align:right">' + (r.cost == null ? '<span style="color:#888">-</span>' : coins(r.cost)) + (r.costNote ? '<div style="color:#888;font-size:11px;white-space:normal;max-width:240px;text-align:left">' + esc(r.costNote) + '</div>' : '') + '</td><td style="text-align:left"><span style="color:' + (r.type === 'DATA' ? '#5f5' : '#fa0') + ';font-weight:700">' + r.type + '</span> ' + r.src.map((k) => '<a href="' + ROUTE_SRC[k][1] + '" target="_blank" rel="noopener" title="' + esc(ROUTE_SRC[k][0]) + '">' + k + '</a>').join(', ') + (r.note ? '<div style="color:#888;font-size:11px;white-space:normal;max-width:300px">' + esc(r.note) + '</div>' : '') + '</td></tr>';
    h += '<table class="floors lt"><thead><tr><th>#</th><th>Step</th><th>Your profile</th><th>Missing cost</th><th>Source</th></tr></thead><tbody>' + todo.map(row).join('') + infoRows.map((r) => row(r, 0)).join('') + done.map((r) => row(r, 0)).join('') + '</tbody></table>';
    h += kuudraInteractions(tn);
    const mpRow = R.find((r) => r.cat === 'Magical power');
    if (mpRow && !mpRow.done && REC) {
        const gap = (tn <= 2 ? 900 : tn <= 4 ? 1000 : 1200) - (s.me.accessory_bag_storage?.highest_magical_power || 0);
        const { rows } = accLists(s); const c = rows.map((r) => ({ r, cost: [r.craft, r.bin].filter((x) => x != null && x > 0).sort((a, b) => a - b)[0] })).filter((x) => x.cost != null && x.r.mpPlain > 0).map((x) => ({ ...x, per: x.cost / x.r.mpPlain })).sort((a, b) => a.per - b.per);
        let acc = 0, spent = 0; const pick = []; for (const x of c) { if (acc >= gap) break; pick.push(x); acc += x.r.mpPlain; spent += x.cost; }
        h += '<h4 style="margin:12px 0 4px">Cheapest accessories to close the ' + num(gap) + ' magical power gap (DATA)</h4><p class="hint">Missing accessories ranked by coins per magical power, using the cheaper of crafting and lowest BIN (unrecombed, no enrichment). Magical power comes from the accessory bag only and counts the rarity of each accessory. Taking them in this order reaches the gap for about ' + coins(spent) + ' (' + num(acc) + ' MP). It does not check bag slot capacity, and the MP per item is the wiki rarity table already used in the Accessories tab.</p>';
        h += '<table class="floors lt"><thead><tr><th>#</th><th>Accessory</th><th>Kind</th><th>MP</th><th>Cost</th><th>Coins per MP</th></tr></thead><tbody>' + pick.slice(0, 15).map((x, i) => '<tr><td>' + (i + 1) + '</td><td style="text-align:left">' + esc(x.r.name) + '</td><td style="text-align:left">' + x.r.kind + (x.r.from ? ' (from ' + esc(x.r.from) + ')' : '') + '</td><td>' + x.r.mpPlain + '</td><td>' + coins(x.cost) + '</td><td>' + coins(x.per) + '</td></tr>').join('') + '</tbody></table>' + (pick.length > 15 ? '<p class="hint">First 15 of ' + pick.length + ' accessories needed to close the gap (small accessories give 3 to 8 MP each, so the gap takes many). The totals above cover all ' + pick.length + '.</p>' : '');
    }
    h += '<p class="hint" style="margin-top:8px">Sources: ' + Object.entries(ROUTE_SRC).map(([k, v]) => k + ' = <a href="' + v[1] + '" target="_blank" rel="noopener">' + esc(v[0]) + '</a>').join('; ') + '.</p>';
    return h + '</div></div>';
}
document.addEventListener('click', (e) => { const b = e.target.closest?.('[data-route]'); if (b && STATE) { e.stopPropagation(); tt.style.display = 'none'; STATE.route = b.dataset.route; render(); return; } const c = e.target.closest?.('[data-route-close]'); if (c && STATE?.route && (c.dataset.routeClose === '1' || e.target === c)) { STATE.route = null; render(); } });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && STATE?.route) { STATE.route = null; render(); } });

// ---- Seller names. The auctions API only gives the auctioneer UUID. Names come from playerdb.co (primary) and api.ashcon.app (fallback), both free and CORS-open; Mojang's own session server blocks browsers. Results are cached 7 days in localStorage (name_cache), only the visible page is looked up, at most 2 requests at a time with a 250 ms gap, and a 429 or repeated failure pauses lookups for a while.
const SN = { cache: (() => { try { return JSON.parse(localStorage.getItem('name_cache')) || {}; } catch { return {}; } })(), q: [], busy: 0, bad: {}, pauseUntil: 0, fails: 0, T: 0 };
const SN_TTL = 7 * 864e5;
function sellerName(u) {
    if (!u) return null; const c = SN.cache[u]; if (c && Date.now() - c[1] < SN_TTL) return c[0];
    if (!SN.q.includes(u) && !(SN.bad[u] > Date.now()) && !SN.inflight?.has(u)) { SN.q.push(u); snPump(); } return null;
}
const sellerLabel = (u) => { const n = sellerName(u); return n || (SN.bad[u] > Date.now() ? (u || '').slice(0, 8) + '... (name lookup failed)' : 'looking up seller...'); };
function snPump() {
    if (Date.now() < SN.pauseUntil) { clearTimeout(SN.T); SN.T = setTimeout(snPump, SN.pauseUntil - Date.now() + 50); return; }
    while (SN.busy < 2 && SN.q.length) {
        const u = SN.q.shift(); SN.busy++; (SN.inflight ||= new Set()).add(u);
        snFetch(u).then((n) => { SN.cache[u] = [n, Date.now()]; SN.fails = 0; try { localStorage.setItem('name_cache', JSON.stringify(SN.cache)); } catch {} }).catch((e) => { SN.bad[u] = Date.now() + 60000; if (++SN.fails >= 4 || e?.status === 429) { SN.pauseUntil = Date.now() + 30000; SN.fails = 0; } })
            .finally(() => { SN.busy--; SN.inflight.delete(u); if (STATE?.tab === 'ah') { clearTimeout(SN.R); SN.R = setTimeout(() => { if (STATE?.tab === 'ah') render(); }, 300); } setTimeout(snPump, 250); });
    }
}
async function snFetch(u) {
    const tries = [
        async () => { const r = await fetch('https://playerdb.co/api/player/minecraft/' + u); if (r.status === 429) { const e = new Error('429'); e.status = 429; throw e; } const d = await r.json(); if (d.success) return d.data.player.username; },
        async () => { const r = await fetch('https://api.ashcon.app/mojang/v2/user/' + u); if (r.status === 429) { const e = new Error('429'); e.status = 429; throw e; } const d = await r.json(); if (d.username) return d.username; },
    ];
    let last; for (const t of tries) { try { const n = await t(); if (n) return n; } catch (e) { last = e; if (e?.status === 429) throw e; } }
    throw last || new Error('no name');
}

// Explanations toggle: hides the small gray .hint text blocks on every tab (warnings with their own color stay). Saved in this browser.
(function () { let on = true; try { on = JSON.parse(localStorage.getItem('hints_on')) !== false; } catch {} const paint = () => { document.body.classList.toggle('nohints', !on); const b = document.getElementById('hintbtn'); if (b) b.textContent = 'Explanations: ' + (on ? 'on' : 'off'); }; paint(); document.addEventListener('click', (e) => { if (e.target.id !== 'hintbtn') return; on = !on; try { localStorage.setItem('hints_on', JSON.stringify(on)); } catch {} paint(); }); })();
