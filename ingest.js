#!/usr/bin/env node
const fs = require("fs");
const { execSync } = require("child_process");
const FORCE = process.env.FORCE === "1";
const GH = "https://raw.githubusercontent.com/PokemonTCG/pokemon-tcg-data/master";
const TC = "https://tcgcsv.com/tcgplayer";
const UA = "CardComp-Ingest/3.0";
const SLEEP = 120;
const FLOOR = 1.50;
const INCLUDE_JP = true;
const INCLUDE_LORCANA = true;
const INCLUDE_ONEPIECE = true;
const EN_CAT = 3;

const OVERRIDE = {
  "base1": "Base Set",
  "base4": "Base Set 2",
  "swshp": "SWSH: Sword & Shield Promo Cards",
  "svp": "SV: Scarlet & Violet Promo Cards",
};

const sleep = ms => new Promise(r => setTimeout(r, ms));
const norm = s => (s||"").toLowerCase().replace(/[^a-z0-9]/g,"");
const setTail = n => { const p = n.split(/:\s|\s-\s/); return p[p.length-1].trim(); };
const r2 = c => c == null ? null : Math.round(c * 100) / 100;


async function getJSON(url){
  let err;
  for (let i = 0; i < 3; i++){
    try {
      const res = await fetch(url, { headers: { "User-Agent": UA } });
      if (!res.ok) throw new Error("HTTP " + res.status + " " + url);
      return await res.json();
    } catch (e) { err = e; await sleep(1000 * (i + 1) * 2); }
  }
  throw err;
}
const FIND = process.env.FIND ? new RegExp(process.env.FIND, "i") : null;
function findLog(g, p, ext, px){
  if (!FIND || !FIND.test(p.cleanName || p.name || "")) return;
  const pr = px ? Object.entries(px).map(([k, v]) => `${k} m=${v.m} l=${v.l}`).join("; ") : "NO PRICE ROW (dropped)";
  console.log(`FIND ${g.name} | ${p.cleanName || p.name} | #${ext.Number || "-"} | product ${p.productId} | ${pr}`);
}
const FAILED = [];
const SZ = {};
const GRP = {};
const REL = { en: {}, jp: {} };
const TODAY = new Date().toISOString().slice(0, 10);
let PREV_REL = {}; try { PREV_REL = JSON.parse(fs.readFileSync("data.json", "utf8")).rel || {}; } catch {}
function noteRel(lang, g, setName, today, prev){
  let d = String(g.publishedOn || "").slice(0, 10);
  if (!/^\d{4}-\d\d-\d\d(T00:00:00.*)?$/.test(String(g.publishedOn || "")) || !g.abbreviation || !/^[A-Za-z]{1,4}\d*[a-z]?: /.test(g.name) || /promo|black star|energies|prize pack|trick or trade/i.test(g.name)) return;
  const was = ((prev || {})[lang] || {})[g.name];
  if (was && was <= today && d > was && d <= today) d = was;
  const age = (Date.parse(today) - Date.parse(d)) / 864e5;
  if (age <= 200 && age >= -200) REL[lang][g.name] = REL[lang][setName] = d;
}
const noteGrp = (setName, group) => { if (setName && group && setName !== group) (GRP[setName] || (GRP[setName] = new Set())).add(group); };
function noteSize(setName, number){
  const m = String(number||"").match(/\/\s*0*(\d{1,3})\s*$/); if (!m) return;
  (SZ[setName] || (SZ[setName] = new Set())).add(+m[1]);
}
async function getText(url){
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  return (await res.text()).trim();
}

const GENERIC = new Set(["base","set","the","and","of","cards","series","pokemon","tcg"]);
const toks = s => (s.toLowerCase().match(/[a-z0-9]+/g)) || [];
function score(name, g){
  const Q = toks(name);
  const tailT = toks(setTail(g.name));
  if (Q.length && Q.every(t => tailT.includes(t))){
    const extra = tailT.filter(t => !Q.includes(t) && !GENERIC.has(t));
    if (extra.length === 0) return 100;
    if (extra.length === 1) return 70;
    return 50;
  }
  if (norm(g.name).includes(norm(name))) return 45;
  const G = new Set(toks(g.name)); let i = 0; Q.forEach(t => { if (G.has(t)) i++; });
  return Q.length ? Math.round(i / Q.length * 40) : 0;
}

function priceMap(rows){
  const pm = {};
  for (const row of rows){
    let m = row.marketPrice; if (m == null) m = row.midPrice;
    const l = row.lowPrice;
    if (m == null && l == null) continue;
    (pm[row.productId] || (pm[row.productId] = {}))[row.subTypeName] = { m: r2(m), l: r2(l) };
  }
  return pm;
}
function bestPrice(px){
  let best = 0;
  for (const k in px){ const v = px[k]; const p = (v.m != null ? v.m : v.l) || 0; if (p > best) best = p; }
  return best;
}
function pname(x){
  return String(x||"").normalize("NFD").replace(/[\u0300-\u036f]/g,"")
    .toLowerCase().replace(/[^a-z0-9 ]+/g," ").replace(/\s+/g," ").trim();
}
function num0(s){
  let n = String(s).split("/")[0].trim().replace(/^SVP/i, "");
  if (/^\d+$/.test(n)) n = String(parseInt(n, 10));
  return n;
}

const SEALED_KINDS = [
  ["Pokémon Center ETB", /pok[eé]mon center.*(?:elite trainer box|etb)/i],
  ["ETB",                /elite trainer box|\betb\b/i],
  ["UPC",                /ultra premium collection|\bupc\b/i],
  ["Booster Box",        /booster box/i],
  ["Booster Display",    /booster display/i],
  ["Booster Bundle",     /booster bundle/i],
  ["Sleeved Booster",    /sleeved booster|check\s?lane|blister/i],
  ["Booster Pack",       /booster pack/i],
  ["Build & Battle",     /build\s*&?\s*(?:and\s*)?battle/i],
  ["Premium Collection", /premium collection|premium figure/i],
  ["Special Collection", /special collection|collection box|figure collection|poster collection/i],
  ["Tin",                /\bmini tin\b|\btin\b/i],
  ["Pin Collection",     /pin collection|pin box/i],
  ["Box Set",            /box set|battle deck|theme deck|starter (?:set|deck)|gift (?:box|set)|holiday calendar|advent|trainer'?s toolkit|battle academy/i],
  ["Showcase",           /showcase/i],
  ["Collector Chest",    /collector chest/i],
  ["Tin",                /\btins\b/i],
  ["Booster Display",    /\bdisplay\b/i],
  ["Case",               /\bcase\b/i],
  ["Special Collection", /collection|binder/i],
  ["Box",                /\bbox(?:es)?\b/i],
  ["Kit",                /\bkit\b/i],
  ["Deck",               /\bdecks?\b/i],
  ["Bundle",             /bundle/i],
  ["Booster Pack",       /\bpacks?\b/i],
];
const LOOSE_FROM = SEALED_KINDS.findIndex(([k, re]) => String(re) === "/showcase/i");
const NOT_SEALED = /\bcode card\b|\bdon card\b|\benergy\b/i;
function classifySealed(name){
  for (let i = 0; i < SEALED_KINDS.length; i++){ const [kind, re] = SEALED_KINDS[i]; if (re.test(name)) return i >= LOOSE_FROM && NOT_SEALED.test(name) ? null : kind; }
  return null;
}

async function categoryId(want){
  const cats = (await getJSON(`${TC}/categories`)).results || [];
  const hit = cats.find(c => (c.name||"").toLowerCase() === want.toLowerCase())
           || cats.find(c => (c.name||"").toLowerCase().includes(want.toLowerCase()));
  return hit ? hit.categoryId : null;
}

async function englishCards(){
  const sets = await getJSON(`${GH}/sets/en.json`);
  const byId = {}, byNum = {}; const cards = [];
  for (const sm of sets){
    let raw; try { raw = await getJSON(`${GH}/cards/en/${sm.id}.json`); } catch { FAILED.push("pokemon-tcg-data " + sm.id); continue; }
    if (sm.printedTotal) (SZ[sm.name] || (SZ[sm.name] = new Set())).add(sm.printedTotal);
    const year = parseInt((sm.releaseDate||"0").split("/")[0]) || 0;
    for (const c of raw){
      const atk = [...(c.attacks||[]), ...(c.abilities||[])].map(a => a.name||"").join(" ");
      const card = { id:c.id, n:c.name, s:sm.name, c:sm.ptcgoCode||"", y:year, num:c.number,
        r:c.rarity||"", hp:c.hp||"", t:c.types||[], st:c.subtypes||[],
        atk, img:(c.images||{}).small||"", lang:"en" };
      if (c.level && /^\d{1,3}$/.test(String(c.level))) card.lv = String(c.level);
      cards.push(card); byId[c.id] = card;
      const nk = `${sm.id}|${num0(c.number)}`; (byNum[nk] || (byNum[nk] = [])).push(card);
      if (FIND && FIND.test(c.name)) console.log(`FIND pokemon-tcg-data ${sm.id} "${sm.name}" | ${c.name} | #${c.number} | id ${c.id}`);
    }
  }
  console.log(`EN identity: ${cards.length} cards / ${sets.length} sets`);
  const nameToks = s => new Set(pname(s).replace(/\blv x\b/g, "lvx").split(" ").filter(Boolean));
  const extraWords = (cardName, productName) => { const ct = nameToks(cardName); return [...nameToks(productName)].some(t => !/^\d+$/.test(t) && !ct.has(t)); };
  const joinCard = (setId, num, productName) => {
    const list = setId ? byNum[`${setId}|${num}`] : null;
    if (!list) return null;
    if (list.length === 1) return list[0];
    const pt = nameToks(productName);
    return list.find(c => [...nameToks(c.n)].every(t => pt.has(t))) || null;
  };

  const groups = (await getJSON(`${TC}/${EN_CAT}/groups`)).results;
  const claim = {};
  for (const sm of sets){
    let g = null, sc = -1;
    if (OVERRIDE[sm.id]){
      g = groups.find(x => x.name === OVERRIDE[sm.id]); sc = 1000;
      if (!g){ console.log(`  ! OVERRIDE for ${sm.id} ("${OVERRIDE[sm.id]}") matched NO group — fix the name`); continue; }
    } else {
      let best = null, bs = -1; for (const x of groups){ const s = score(sm.name, x); if (s > bs){ bs = s; best = x; } }
      if (bs >= 35){ g = best; sc = bs; }
    }
    if (!g) continue;
    const cur = claim[g.groupId];
    if (!cur || sc > cur.score) claim[g.groupId] = { setId: sm.id, setName: sm.name, score: sc };
  }

  const standalones = [];
  const sealed = [];
  const report = [];
  let totalEnriched = 0, totalStandalone = 0, totalSealed = 0;
  for (const g of groups){
    noteRel("en", g, claim[g.groupId] ? claim[g.groupId].setName : g.name, TODAY, PREV_REL);
    let products, prices;
    try {
      products = (await getJSON(`${TC}/${EN_CAT}/${g.groupId}/products`)).results; await sleep(SLEEP);
      prices   = (await getJSON(`${TC}/${EN_CAT}/${g.groupId}/prices`)).results;   await sleep(SLEEP);
    } catch { FAILED.push("EN " + g.name); continue; }
    const pm = priceMap(prices);
    const setId = claim[g.groupId] ? claim[g.groupId].setId : null;
    const setName = claim[g.groupId] ? claim[g.groupId].setName : g.name;
    const gyear = parseInt((g.publishedOn||"0").slice(0,4)) || 0;
    const isShadowless = /\(shadowless\)/i.test(g.name);
    let shadowSetId = null;
    if (isShadowless){
      const baseName = g.name.replace(/\s*\(shadowless\)/i,"").trim();
      const bg = groups.find(x => x.name === baseName);
      shadowSetId = (bg && claim[bg.groupId]) ? claim[bg.groupId].setId : null;
      if (bg && claim[bg.groupId]) noteGrp(claim[bg.groupId].setName, g.name);
    }
    if (claim[g.groupId]) noteGrp(setName, g.name);
    let enr = 0, stand = 0, seal = 0;
    const dupNum = {}, byNumP = {};
    for (const p of products){ const d = (p.extendedData||[]).find(x => x.name === "Number"); if (d){ const n = num0(d.value); dupNum[n] = (dupNum[n]||0) + 1; (byNumP[n] = byNumP[n] || []).push(p.cleanName || p.name || ""); } }

    for (const p of products){
      const ext = {}; (p.extendedData||[]).forEach(d => ext[d.name] = d.value);
      const px = pm[p.productId]; findLog(g, p, ext, px); if (!px) continue;
      if (!("Number" in ext)){
        const kind = classifySealed(p.cleanName || p.name || "");
        if (!kind) continue;
        sealed.push({ id:`sl:${p.productId}`, n:(p.cleanName||p.name), s:setName, c:g.abbreviation||"",
          y:gyear, o:g.groupId, kind, sealed:true, r:"", num:"", t:[], st:[], atk:"",
          img:p.imageUrl||"", lang:"en", pid:p.productId, px });
        seal++; continue;
      }
      const num = num0(ext.Number);
      noteSize(setName, ext.Number);
      const name = p.name || "";
      let variant = false;
      if (isShadowless){
        let card = joinCard(shadowSetId, num, p.cleanName || name);
        if (card && dupNum[num] > 1){ const ct = nameToks(card.n); if ([...nameToks(p.cleanName || name)].some(t => !ct.has(t))){ card = null; variant = true; } }
        if (card){ card.px = card.px || {}; for (const k in px) card.px["Shadowless " + k] = Object.assign({}, px[k], { p: p.productId }); if (!card.pid) card.pid = p.productId; if (!card.o) card.o = g.groupId; enr++; continue; }
      }
      let prefix = "";
      if (/master ?ball/i.test(name)) prefix = "Master Ball ";
      else if (/pok[eé] ?ball/i.test(name)) prefix = "Poké Ball ";

      let card = variant ? null : joinCard(setId, num, p.cleanName || name);
      if (card && !prefix && dupNum[num] > 1 && extraWords(card.n, p.cleanName || name) && byNumP[num].some(x => !extraWords(card.n, x))) card = null;
      if (card){
        card.o = g.groupId;
        if (prefix){
          card.px = card.px || {};
          for (const k in px) card.px[prefix + k] = Object.assign({}, px[k], { p: p.productId });
          if (!card.pid) card.pid = p.productId;
        } else {
          const exact = pname(p.cleanName || name) === pname(card.n);
          if (card.pid == null || (exact && !card._pidExact)) { card.pid = p.productId; card._pidExact = exact; }
          card.px = Object.assign(px, card.px || {});
        }
        enr++;
      } else {
        standalones.push({
          id: `tc:${p.productId}`, n: (p.cleanName || name), s: claim[g.groupId] && !variant ? setName : g.name, c: g.abbreviation || "",
          y: gyear, o: g.groupId, num, r: ext.Rarity || "", hp: ext.HP || "", t: [], st: [], atk: "",
          img: p.imageUrl || "", lang: "en", pid: p.productId,
          px: variant ? Object.fromEntries(Object.entries(px).map(([k, v]) => ["Shadowless " + k, Object.assign({}, v, { p: p.productId })])) : px
        });
        stand++;
      }
    }
    totalEnriched += enr; totalStandalone += stand; totalSealed += seal;
    if (stand && !enr) report.push(`${g.name}  (${stand} cards, no pokemon-tcg-data match)`);
  }

  console.log(`\nEN merge: ${totalEnriched} enriched · ${totalStandalone} TCGCSV-standalone · ${totalSealed} sealed`);
  if (report.length){
    console.log(`  groups served entirely from TCGCSV (promos/specials/unmatched):`);
    for (const line of report.slice(0, 40)) console.log(`   - ${line}`);
    if (report.length > 40) console.log(`   …and ${report.length - 40} more`);
  }
  return cards.concat(standalones, sealed);
}

async function japaneseCards(){
  const cat = await categoryId("Pokemon Japan");
  if (!cat){ console.log("JP: category not found, skipping"); return []; }
  const groups = (await getJSON(`${TC}/${cat}/groups`)).results;
  console.log(`\nJP: category ${cat}, ${groups.length} sets`);
  const cards = [];
  for (const g of groups){
    noteRel("jp", g, g.name, TODAY, PREV_REL);
    let products, prices;
    try {
      products = (await getJSON(`${TC}/${cat}/${g.groupId}/products`)).results; await sleep(SLEEP);
      prices   = (await getJSON(`${TC}/${cat}/${g.groupId}/prices`)).results;   await sleep(SLEEP);
    } catch { FAILED.push("JP " + g.name); continue; }
    const pm = priceMap(prices);
    const gyear = parseInt((g.publishedOn||"0").slice(0,4))||0;
    for (const p of products){
      const ext = {}; (p.extendedData||[]).forEach(d => ext[d.name] = d.value);
      const px = pm[p.productId]; findLog(g, p, ext, px); if (!px) continue;
      const isCard = ext.Rarity || ext.HP || ext["Card Type"];
      noteSize(g.name, ext.Number);
      if (!("Number" in ext) && !isCard){
        const kind = classifySealed(p.cleanName || p.name || "");
        if (!kind) continue;
        cards.push({ id:`sl:${p.productId}`, n:(p.cleanName||p.name), s:g.name, c:g.abbreviation||"",
          y:gyear, o:g.groupId, kind, sealed:true, r:"", num:"", t:[], st:[], atk:"",
          img:p.imageUrl||"", lang:"jp", pid:p.productId, px });
        continue;
      }
      cards.push({ id:`jp:${p.productId}`, n:p.cleanName||p.name, s:g.name, c:g.abbreviation||"",
        y:gyear, o:g.groupId, num:ext.Number?num0(ext.Number):"", r:ext.Rarity||"",
        hp:ext.HP||"", t:[], st:[], atk:"", img:p.imageUrl||"", lang:"jp", pid:p.productId, px });
    }
  }
  return cards;
}

async function gameCards(catName, game, idPrefix){
  const cat = await categoryId(catName);
  if (!cat){ console.log(`${catName}: category not found, skipping`); return []; }
  const groups = (await getJSON(`${TC}/${cat}/groups`)).results;
  console.log(`\n${catName}: category ${cat}, ${groups.length} sets`);
  const cards = [];
  for (const g of groups){
    let products, prices;
    try {
      products = (await getJSON(`${TC}/${cat}/${g.groupId}/products`)).results; await sleep(SLEEP);
      prices   = (await getJSON(`${TC}/${cat}/${g.groupId}/prices`)).results;   await sleep(SLEEP);
    } catch { FAILED.push(catName + " " + g.name); continue; }
    const pm = priceMap(prices);
    const gyear = parseInt((g.publishedOn||"0").slice(0,4)) || 0;
    for (const p of products){
      const ext = {}; (p.extendedData||[]).forEach(d => ext[d.name] = d.value);
      const px = pm[p.productId]; findLog(g, p, ext, px); if (!px) continue;
      if (!("Number" in ext)){
        const kind = classifySealed(p.cleanName || p.name || "");
        if (!kind) continue;
        cards.push({ id:`${idPrefix}:${p.productId}`, n:(p.cleanName||p.name), s:g.name, c:g.abbreviation||"",
          y:gyear, o:g.groupId, kind, sealed:true, game, r:"", num:"", t:[], st:[], atk:"",
          img:p.imageUrl||"", lang:"en", pid:p.productId, px });
        continue;
      }
      cards.push({ id:`${idPrefix}:${p.productId}`, n:p.cleanName||p.name, s:g.name, c:g.abbreviation||"",
        y:gyear, o:g.groupId, game, num:num0(ext.Number), r:ext.Rarity||"",
        hp:"", t:ext.Color?[ext.Color]:[], st:[], atk:"", img:p.imageUrl||"", lang:"en", pid:p.productId, px });
    }
  }
  return cards;
}
const lorcanaCards = () => gameCards("Lorcana", "lorcana", "lc");

function snapshot(days){
  try {
    const before = new Date(Date.now() - days * 864e5).toISOString();
    const sha = execSync(`git log -1 --format=%H --before="${before}" -- data.json`, { encoding: "utf8" }).trim();
    if (!sha) return null;
    const date = execSync(`git log -1 --format=%cs ${sha}`, { encoding: "utf8" }).trim();
    const d = JSON.parse(execSync(`git show ${sha}:data.json`, { encoding: "utf8", maxBuffer: 1 << 30 }));
    const m = new Map(); for (const c of d.cards || []) if (c.px) m.set(c.id, c.px);
    m.date = date; return m;
  } catch (e) { console.log("snapshot failed: " + e.message.split("\n")[0]); return null; }
}

function coverageProblems(kept){
  const out = [];
  if (FAILED.length > 3) out.push(`${FAILED.length} sets failed to download: ${FAILED.slice(0, 8).join(", ")}${FAILED.length > 8 ? " ..." : ""}`);
  else if (FAILED.length) console.log(`warning: ${FAILED.length} set(s) failed to download: ${FAILED.join(", ")}`);
  let prev; try { prev = JSON.parse(fs.readFileSync("data.json", "utf8")).cards || []; } catch { return out; }
  if (!prev.length) return out;
  const now = new Set(kept.map(c => c.id));
  const solid = prev.filter(c => !c.ps && bestPrice(c.px || {}) >= 3);
  const lost = solid.filter(c => !now.has(c.id));
  const seg = c => (c.game || "pkmn") === "pkmn" ? "Pokemon " + (c.lang || "en").toUpperCase() + (c.sealed ? " sealed" : "") : c.game;
  const count = (arr, f) => { const m = {}; for (const c of arr){ const k = f(c); m[k] = (m[k] || 0) + 1; } return m; };
  if (lost.length > solid.length * 0.03) out.push(`${lost.length} of ${solid.length} cards worth $3+ disappeared`);
  const sAll = count(solid, seg), sLost = count(lost, seg);
  for (const k in sLost) if (sAll[k] >= 200 && sLost[k] > sAll[k] * 0.2) out.push(`${k}: ${sLost[k]} of ${sAll[k]} cards worth $3+ disappeared`);
  const gAll = count(solid, c => seg(c) + " | " + c.s), gLost = count(lost, c => seg(c) + " | " + c.s);
  const sets = Object.keys(gLost).filter(k => gAll[k] >= 10 && gLost[k] > gAll[k] * 0.5);
  if (sets.length) console.log(`note: ${sets.length} set(s) lost over half their $3+ cards today: ${sets.slice(0, 8).map(k => `${k} (${gLost[k]}/${gAll[k]})`).join("; ")}`);
  return out;
}

(async () => {
  let updated; try { updated = await getText("https://tcgcsv.com/last-updated.txt"); } catch { updated = new Date().toISOString(); }
  console.log("TCGCSV last updated:", updated);

  let all = await englishCards();
  if (INCLUDE_JP) all = all.concat(await japaneseCards());
  if (INCLUDE_LORCANA) all = all.concat(await lorcanaCards());
  if (INCLUDE_ONEPIECE) all = all.concat(await gameCards("One Piece", "onepiece", "op"));

  const kept = all.filter(c => c.px && bestPrice(c.px) >= FLOOR);
  const joined = kept.filter(c => c.pid && !/^(tc|jp|lc|op|sl):/.test(c.id));
  const loose = joined.filter(c => !c._pidExact);
  console.log(`\nlink audit: ${joined.length} joined cards with a product id · ${loose.length} whose product name is not an exact match`);
  for (const c of loose.slice(0, 25)) console.log(`   ? ${c.s} #${c.num} ${c.n} -> product ${c.pid}`);
  if (loose.length > 25) console.log(`   …and ${loose.length - 25} more`);
  for (const c of all) delete c._pidExact;
  const en  = kept.filter(c => (c.game||"pkmn")==="pkmn" && c.lang === "en").length;
  const jp  = kept.filter(c => (c.game||"pkmn")==="pkmn" && c.lang === "jp").length;
  const lor = kept.filter(c => c.game === "lorcana").length;
  const op  = kept.filter(c => c.game === "onepiece").length;
  const sealedN = kept.filter(c => c.sealed).length;

  for (const [key, days] of [["d7", 7], ["d30", 30]]){
    const old = snapshot(days); if (!old) { console.log(`trend ${key}: no snapshot that old in git history, skipped`); continue; }
    const lone = v => !v || v.m == null || (v.l != null && Math.abs(v.m - v.l) < 0.005);
    let n = 0;
    for (const c of kept){
      const o = old.get(c.id); if (!o || !c.px) continue;
      let k = null, top = -1;
      for (const x in c.px){ const m = c.px[x].m; if (o[x] && !lone(c.px[x]) && !lone(o[x]) && m > top){ top = m; k = x; } }
      if (!k) continue;
      const pct = Math.round((c.px[k].m - o[k].m) / o[k].m * 100);
      if (Math.abs(pct) >= 1 && Math.abs(pct) <= 200){ c[key] = pct; n++; }
    }
    console.log(`trend ${key}: vs ${old.date}, ${n} cards moved >= 1%`);
  }

  const problems = coverageProblems(kept);
  if (problems.length){
    console.log(`\n${FORCE ? "FORCED past" : "REFUSING to write data.json:"} ${problems.length} coverage problem(s)`);
    for (const p of problems) console.log("   x " + p);
    if (!FORCE){ console.log("\nIf this drop is real, re-run the Action manually with force = true."); process.exit(1); }
  }

  try {
    const prevOut = JSON.parse(fs.readFileSync("data.json", "utf8"));
    const prevDate = String(prevOut.updated || "").slice(0, 10);
    const priced = all.filter(c => c.px);
    const ids = new Set(priced.map(c => c.id)), pids = new Set(priced.map(c => c.pid).filter(Boolean));
    const cutoff = new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10);
    let carried = 0;
    for (const c of prevOut.cards || []){
      if (ids.has(c.id) || (c.pid && pids.has(c.pid))) continue;
      const ps = c.ps || prevDate;
      if (!ps || ps < cutoff) continue;
      const k = Object.assign({}, c, { ps }); delete k.d7; delete k.d30;
      kept.push(k); carried++;
    }
    console.log(`carried forward ${carried} cards with no price today (kept up to 30 days, flagged in the app)`);
  } catch (e) { console.log("carry-forward skipped: " + e.message.split("\n")[0]); }

  const sz = {}; for (const k in SZ) sz[k] = [...SZ[k]].sort((a,b)=>a-b);
  const imgFor = (c) => { if (/:/.test(c.id)) return c.pid ? `https://tcgplayer-cdn.tcgplayer.com/product/${c.pid}_200w.jpg` : null;
    const i = c.id.lastIndexOf("-"); return `https://images.pokemontcg.io/${c.id.slice(0, i)}/${c.id.slice(i + 1)}.png`; };
  const slim = (c) => {
    const o = Object.assign({}, c);
    if (o.img && o.img === imgFor(o)) delete o.img;
    if (o.lang === "en") delete o.lang;
    for (const k of ["t", "st"]) if (Array.isArray(o[k]) && !o[k].length) delete o[k];
    for (const k of ["atk", "hp"]) if (o[k] === "") delete o[k];
    return o;
  };
  const grp = {}; for (const k in GRP) grp[k] = [...GRP[k]].sort();
  const out = { updated, floor: FLOOR, sz, grp, rel: REL, cards: kept.map(slim) };
  fs.writeFileSync("data.json", JSON.stringify(out));
  console.log(`\nWrote data.json — ${kept.length} entries >= $${FLOOR} (Pkmn EN ${en} / JP ${jp}; Lorcana ${lor}; One Piece ${op}; ${sealedN} sealed) · ${Math.round(JSON.stringify(out).length/1048576*10)/10} MB`);
})();
