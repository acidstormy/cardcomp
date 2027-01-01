const GH = { owner: "acidstormy", repo: "cardcomp", branch: "live", path: "live.json" };
const API = `https://api.github.com/repos/${GH.owner}/${GH.repo}/contents/${GH.path}`;
let pending = {}, timer = null;

function token() {
  return new Promise((res) => {
    try { chrome.storage.local.get("ghToken", (r) => { try { void chrome.runtime.lastError; } catch (_) {} res((r && r.ghToken) || ""); }); }
    catch (_) { res(""); }
  });
}
const b64enc = (s) => btoa(unescape(encodeURIComponent(s)));
const b64dec = (s) => decodeURIComponent(escape(atob(s.replace(/\n/g, ""))));

async function ghGet(tok) {
  const r = await fetch(`${API}?ref=${GH.branch}&t=${Date.now()}`, { headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" }, cache: "no-store" });
  if (r.status === 404) return { sha: null, data: {} };
  if (!r.ok) throw new Error("GitHub GET " + r.status);
  const j = await r.json();
  let data = {}; try { data = JSON.parse(b64dec(j.content)) || {}; } catch (_) {}
  return { sha: j.sha, data };
}

async function flush() {
  timer = null;
  const batch = pending; pending = {};
  const n = Object.keys(batch).length; if (!n) return;
  const tok = await token();
  if (!tok) { console.warn("CardComp: no GitHub token, live prices not stored"); return; }
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const { sha, data } = await ghGet(tok);
      Object.assign(data, batch);
      const body = { message: `Live prices: ${n} verified`, branch: GH.branch, content: b64enc(JSON.stringify(data)) };
      if (sha) body.sha = sha;
      const r = await fetch(API, { method: "PUT", headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json", "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (r.status === 409 || r.status === 422) continue;
      if (!r.ok) throw new Error("GitHub PUT " + r.status);
      return;
    } catch (e) { console.warn("CardComp live store:", e.message); if (attempt) Object.assign(pending, batch); }
  }
}

function queue(key, rec) {
  pending[key] = rec;
  if (!timer) timer = setTimeout(flush, 20000);
}

const LOG = { owner: "acidstormy", repo: "cardcomp-data", branch: "main" };
let pendingLog = [], logTimer = null, inflight = [];
const LOG_KEY = "cardcomp_pendingLog", LOG_CAP = 1500;
let logRestored = null;
function restoreLog() {
  if (!logRestored) logRestored = new Promise((res) => {
    try {
      chrome.storage.local.get(LOG_KEY, (r) => {
        const saved = r && Array.isArray(r[LOG_KEY]) ? r[LOG_KEY] : [];
        if (saved.length) pendingLog = mergeRows(saved.concat(pendingLog)).slice(-LOG_CAP);
        res();
      });
    } catch (_) { res(); }
  });
  return logRestored;
}
function saveLog() {
  return restoreLog().then(() => {
    try { chrome.storage.local.set({ [LOG_KEY]: inflight.concat(pendingLog).slice(-LOG_CAP) }, () => { try { void chrome.runtime.lastError; } catch (_) {} }); } catch (_) {}
  });
}
function logApi(day) { return `https://api.github.com/repos/${LOG.owner}/${LOG.repo}/contents/log-${day}.json`; }
async function flushLog() {
  logTimer = null;
  await restoreLog();
  if (inflight.length) { if (!logTimer) logTimer = setTimeout(flushLog, 60000); return; }
  if (!pendingLog.length) return;
  const batch = pendingLog; pendingLog = []; inflight = batch;
  const tok = await token();
  let done = false;
  if (!tok) console.warn("CardComp: no GitHub token, auction log kept until one is saved");
  else {
    const month = new Date().toISOString().slice(0, 10), api = logApi(month);
    const hdr = { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" };
    for (let attempt = 0; attempt < 2 && !done; attempt++) {
      try {
        const { sha, rows } = await logFile(api, hdr);
        const body = { message: `Auction log: ${batch.length} lots`, branch: LOG.branch, content: b64enc(JSON.stringify(mergeRows(rows.concat(batch)))) };
        if (sha) body.sha = sha;
        const r = await fetch(api, { method: "PUT", headers: Object.assign({ "Content-Type": "application/json" }, hdr), body: JSON.stringify(body) });
        if (r.status === 409 || r.status === 422) continue;
        if (!r.ok) throw new Error("GitHub PUT " + r.status);
        done = true;
      } catch (e) { console.warn("CardComp auction log:", e.message); }
    }
  }
  inflight = [];
  if (!done) {
    pendingLog = mergeRows(batch.concat(pendingLog)).slice(-LOG_CAP);
    if (tok && !logTimer) logTimer = setTimeout(flushLog, 60000);
  }
  await saveLog();
}
const logDayApi = (name) => `https://api.github.com/repos/${LOG.owner}/${LOG.repo}/contents/${name}`;
async function logDays(hdr, fromDay) {
  const list = await fetch(`https://api.github.com/repos/${LOG.owner}/${LOG.repo}/contents/?ref=${LOG.branch}&t=${Date.now()}`, { headers: hdr, cache: "no-store" });
  if (!list.ok) throw new Error("GitHub list " + list.status);
  return (await list.json()).filter((f) => /^log-\d{4}-\d{2}-\d{2}\.json$/.test(f.name) && f.name.slice(4, 14) >= fromDay).map((f) => ({ name: f.name, day: f.name.slice(4, 14) }));
}
async function rewriteDay(api, hdr, j, mutate, message, del) {
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt || !j) { try { j = await logFile(api, hdr); } catch (e) { return { ok: false, why: e.message }; } }
    const n0 = j.rows.length, rows = j.sha ? mutate(j.rows) : null;
    if (!rows) return { ok: true, changed: false, n0, n1: n0 };
    const gone = del && !rows.length, body = { message, branch: LOG.branch, sha: j.sha };
    if (!gone) body.content = b64enc(JSON.stringify(rows));
    const r = await fetch(api, { method: gone ? "DELETE" : "PUT", headers: Object.assign({ "Content-Type": "application/json" }, hdr), body: JSON.stringify(body) });
    if (r.status === 409 || r.status === 422) continue;
    return r.ok ? { ok: true, changed: true, n0, n1: rows.length } : { ok: false, why: `GitHub ${gone ? "DELETE" : "PUT"} ${r.status}` };
  }
  return { ok: false, why: "the file kept changing (3 sha conflicts)" };
}
async function pruneLog(since, before) {
  since = +since || 0; before = before == null ? Infinity : +before;
  const inRange = (r) => (r.at || 0) >= since && (r.at || 0) < before;
  const single = before - since <= 1000;
  await restoreLog();
  const tok = await token();
  const hdr = tok ? { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" } : null;
  const failed = [], files = [];
  let listErr = "";
  if (tok) {
    try {
      for (const f of await logDays(hdr, new Date(Math.max(0, single ? since - 120000 : since)).toISOString().slice(0, 10))) {
        const api = logDayApi(f.name);
        try { files.push({ name: f.name, api, j: await logFile(api, hdr) }); } catch (e) { failed.push(f.name + ": " + e.message); }
      }
    } catch (e) { listErr = e.message; }
  }
  const targets = inflight.concat(pendingLog, ...files.map((f) => f.j.rows)).filter(inRange);
  const gone = (r) => inRange(r) || (single && targets.some((t) => t !== r && sameLotAcross(t, r)));
  const queued = pendingLog.length;
  pendingLog = pendingLog.filter((r) => !gone(r));
  let removed = queued - pendingLog.length, nFiles = 0;
  if (removed) await saveLog();
  if (!tok) return { ok: false, why: "no GitHub token", removed, failed };
  if (listErr) return { ok: false, why: listErr, removed, failed };
  for (const f of files) {
    if (!f.j.rows.some(gone)) continue;
    const res = await rewriteDay(f.api, hdr, f.j, (rows) => { const keep = rows.filter((r) => !gone(r)); return keep.length === rows.length ? null : keep; },
      "Clear logged lots", true);
    if (!res.ok) { failed.push(f.name + ": " + res.why); continue; }
    if (res.changed) { removed += res.n0 - res.n1; nFiles++; }
  }
  const out = { ok: !failed.length, removed, files: nFiles, failed };
  if (failed.length) out.why = `${removed} removed, but not written: ${failed.join("; ")}`;
  return out;
}
async function editLog(key, card, clear, patch, rowPatch) {
  const k = lotKey(key); if (!k || (!card && !clear && !patch && !rowPatch)) return { ok: false, why: "bad request" };
  if (clear) card = null;
  else if (card && !patch && !rowPatch) card = Object.assign({}, card, { label: "fixed", fixedAt: card.fixedAt || Date.now() });
  await restoreLog();
  const tok = await token();
  const hdr = tok ? { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" } : null;
  const at = +key.at, days = [...new Set([at - 120000, at, at + 864e5, at + 864e5 + 120000].map((t) => new Date(t).toISOString().slice(0, 10)))];
  const files = [];
  let readErr = "";
  if (tok) for (const day of days) { const api = logApi(day); try { files.push({ day, api, j: await logFile(api, hdr) }); } catch (e) { readErr = e.message; } }
  const queue = inflight.concat(pendingLog), all = queue.concat(...files.map((f) => f.j.rows));
  const target = all.find((r) => lotKey(r) === k);
  if (!target) return { ok: false, why: readErr || (tok ? "lot not found in the log" : "no GitHub token") };
  const ref = Object.assign({}, target);
  const mine = (r) => lotKey(r) === k || sameLotAcross(ref, r);
  const base = target.card || ((all.find((r) => r !== target && sameLotAcross(ref, r) && r.card) || {}).card);
  if (patch && !rowPatch && !base) return { ok: false, why: "that lot has no card in the log" };
  const newCard = rowPatch ? null : patch ? Object.assign({}, base, patch) : card;
  const apply = (r) => {
    if (rowPatch) { Object.assign(r, rowPatch); if (!clear) return; r.card = null; r.cardCleared = Date.now(); return; }
    r.card = newCard ? JSON.parse(JSON.stringify(newCard)) : null;
    if (clear) r.cardCleared = Date.now(); else delete r.cardCleared;
  };
  let inQueue = false;
  queue.forEach((r) => { if (mine(r)) { apply(r); inQueue = true; } });
  if (inQueue) await saveLog();
  const message = rowPatch ? `Lot edited: ${Object.entries(rowPatch).map(([k, v]) => k + " " + v).join(", ")}` : patch ? `Lot card changed: ${(newCard && newCard.n) || "?"} ${patch.cond || ""}`.trim() : card ? `Card added to a lot: ${card.n || "?"}` : "Card removed from a lot";
  let file = "", why = "", twins = 0;
  for (const f of files) {
    if (!f.j.rows.some(mine)) continue;
    const hasTarget = f.j.rows.some((r) => lotKey(r) === k);
    const res = await rewriteDay(f.api, hdr, f.j, (rows) => { let ch = false; rows.forEach((r) => { if (mine(r)) { apply(r); ch = true; } }); return ch ? rows : null; }, message, false);
    if (!res.ok) { why = (why ? why + "; " : "") + "log-" + f.day + ".json: " + res.why; continue; }
    if (hasTarget) file = "log-" + f.day + ".json"; else twins++;
  }
  if (why) return { ok: false, why };
  return file ? { ok: true, file, twins } : { ok: true, queued: true, twins };
}
function readSlim(r) {
  if (!r || typeof r !== "object") return r;
  const o = Object.assign({}, r); delete o.room;
  const g = r.recog; if (g) o.recog = { manual: g.manual, at: g.at, printing: g.printing, sug: g.sug ? { id: g.sug.id, n: g.sug.n } : undefined };
  const qd = r.notMine || r.noCard || r.mineOK || (r.card && r.card.confirmedFrom === "queue");
  if (g && o.recog && (r.me || r.notMine) && !(r.card && r.card.multi) && (qd || !(r.card && (!r.card.label || r.card.label === "tap" || r.card.label === "fixed")))) { const d = g.read || {}, p = g.pic && !g.pic.err ? g.pic : null; Object.assign(o.recog, { read: g.read ? { name: d.name, set: d.set, number: d.number, total: d.total, rarity: d.rarity, finish: d.finish, lang: d.lang } : undefined, ids: (g.ids || []).slice(0, 8), pic: p ? { top: p.top, s: p.s, sure: p.sure, group: (p.group || []).slice(0, 4) } : undefined }); }
  return o;
}
async function readLog(since, until, req) {
  since = +since || 0; until = +until || 0;
  const tok = await token();
  if (!tok) return { ok: false, why: "no GitHub token" };
  await restoreLog();
  const hdr = { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" };
  let days; try { days = await logDays(hdr, ""); } catch (e) { return { ok: false, why: e.message, req }; }
  const first = days.length ? days.reduce((m, f) => (f.day < m ? f.day : m), days[0].day) : "";
  const from = new Date(since).toISOString().slice(0, 10); days = days.filter((f) => f.day >= from);
  if (until) { const last = new Date(until + 86400000).toISOString().slice(0, 10); days = days.filter((f) => f.day <= last); }
  let rows = [], read = 0;
  const failed = [];
  for (const f of days) {
    try { rows = rows.concat((await logFile(logDayApi(f.name), hdr)).rows); read++; }
    catch (e) { failed.push(f.day); console.warn("CardComp auction log read " + f.name + ":", e.message); }
  }
  const out = { ok: read > 0 || !failed.length, rows: mergeRows(rows.concat(inflight, pendingLog)).filter((r) => (r.at || 0) >= since && (!until || (r.at || 0) < until)).map(readSlim), failed, first, req };
  if (!out.ok) out.why = "could not read the log (" + failed.length + " day file" + (failed.length === 1 ? "" : "s") + ")";
  return out;
}
async function logFile(api, hdr) {
  const g = await fetch(`${api}?ref=${LOG.branch}&t=${Date.now()}`, { headers: hdr, cache: "no-store" });
  if (g.status === 404) return { sha: null, rows: [] };
  if (!g.ok) throw new Error("GitHub GET " + g.status);
  const j = await g.json();
  let txt = j.content ? b64dec(j.content) : "";
  if (!txt && j.size > 0) {
    const r = await fetch(`${api}?ref=${LOG.branch}&t=${Date.now()}`, { headers: Object.assign({}, hdr, { Accept: "application/vnd.github.raw" }), cache: "no-store" });
    if (!r.ok) throw new Error("GitHub raw " + r.status);
    txt = await r.text();
  }
  return { sha: j.sha, rows: JSON.parse(txt || "[]") || [] };
}
const lotKey = (r) => r && r.startedAt != null && r.at != null ? `${r.seller || ""}|${r.startedAt}|${r.at}` : null;
const editAt = (r) => Math.max((r && r.cardCleared) || 0, (r && r.card && (r.card.fixedAt || r.card.condFixedAt || (r.card.label === "fixed" ? 1 : 0))) || 0);
const richness = (r) => (editAt(r) ? 20 : 0) + (r.card ? 10 : 0) + (r.card && r.card.label === "tap" ? 5 : 0) + ((r.bidsSent || []).length ? 2 : 0);
const devOf = (r) => (r && r.src === "phone" ? "phone" : "desktop");
const lotTitleKey = (t) => String(t || "").replace(/\s+/g, " ").trim().toLowerCase();
function sameLotAcross(a, b) {
  if (!a || !b || devOf(a) === devOf(b) || !a.seller || a.seller !== b.seller || a.final !== b.final || (a.winner || "") !== (b.winner || "")) return false;
  const dt = Math.abs((a.at || 0) - (b.at || 0));
  return lotTitleKey(a.title) === lotTitleKey(b.title) ? dt < 120000 : dt < 20000;
}
function mergeAcross(a, b) {
  const keep = richness(b) > richness(a) ? b : a, other = keep === a ? b : a, out = Object.assign({}, keep);
  for (const f of ["card", "recog", "placedMax", "ship", "viewers", "giveaway", "sub", "sellerCond", "coupon", "noCard", "notMine", "mineOK"]) if (out[f] == null && other[f] != null) out[f] = other[f];
  const ea = editAt(a), eb = editAt(b);
  if (ea || eb) {
    const w = eb > ea ? b : a;
    out.card = w.card || null;
    if (w.cardCleared) out.cardCleared = w.cardCleared; else delete out.cardCleared;
  }
  if (out.bids == null && other.bids != null) out.bids = other.bids;
  if (!(out.bidsSent || []).length && (other.bidsSent || []).length) out.bidsSent = other.bidsSent;
  if ((other.hist || []).length > (out.hist || []).length) { out.hist = other.hist; out.leaders = other.leaders; }
  out.me = !!(a.me || b.me) && !out.notMine; out.iLed = !!(a.iLed || b.iLed);
  out.seenBy = [...new Set([devOf(a), devOf(b), ...(a.seenBy || []), ...(b.seenBy || [])])];
  return out;
}
function mergeRows(rows) {
  const out = [], at = new Map();
  for (const r of rows) {
    const k = lotKey(r);
    if (k == null || !at.has(k)) {
      const j = out.findIndex((o) => sameLotAcross(o, r));
      if (j >= 0) { const m = mergeAcross(out[j], r); at.set(lotKey(m), j); if (k != null) at.set(k, j); out[j] = m; continue; }
      if (k != null) at.set(k, out.length); out.push(r); continue;
    }
    { const o = out[at.get(k)]; if (!r.recog && o.recog) r.recog = o.recog; else if (r.recog && !o.recog) o.recog = r.recog; }
    { const o = out[at.get(k)]; if (r.coupon == null && o.coupon != null) r.coupon = o.coupon; else if (o.coupon == null && r.coupon != null) o.coupon = r.coupon; }
    { const o = out[at.get(k)]; for (const f of ["noCard", "notMine", "mineOK"]) { if (r[f] == null && o[f] != null) r[f] = o[f]; else if (o[f] == null && r[f] != null) o[f] = r[f]; } if (r.notMine) { r.me = false; o.me = false; } }
    const i = at.get(k); if (richness(r) > richness(out[i])) out[i] = r;
  }
  return out;
}
function queueLog(rec) {
  pendingLog = mergeRows(pendingLog.concat([rec])).slice(-LOG_CAP);
  saveLog();
  if (!logTimer) logTimer = setTimeout(flushLog, 60000);
}
restoreLog().then(() => { if (pendingLog.length && !logTimer) logTimer = setTimeout(flushLog, 5000); });
try { chrome.storage.onChanged.addListener((ch) => { if (ch.ghToken && ch.ghToken.newValue && !logTimer) logTimer = setTimeout(flushLog, 2000); }); } catch (_) {}

async function test() {
  const tok = await token();
  if (!tok) return { ok: false, why: "no token saved" };
  const h = { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json", "Content-Type": "application/json" };
  try {
    for (const repo of [LOG.repo, GH.repo]) {
      const u = "https://api.github.com/repos/" + LOG.owner + "/" + repo, r = await fetch(u, { headers: h, cache: "no-store" });
      if (r.status === 401) return { ok: false, why: "GitHub does not accept this token" };
      if (!r.ok) return { ok: false, why: "this token cannot see the repo " + repo };
      if (repo === LOG.repo && !(await r.json()).private) return { ok: false, why: "the repo " + repo + " is PUBLIC. Make it private before you use CardComp: your log goes there" };
      const w = await fetch(u + "/git/blobs", { method: "POST", headers: h, body: JSON.stringify({ content: "CardComp token test", encoding: "utf-8" }) });
      if (!w.ok) return { ok: false, why: "this token cannot save to " + repo + ": give it Contents, read and write" };
    }
    return { ok: true };
  } catch (e) { return { ok: false, why: e.message }; }
}
