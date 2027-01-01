// "Save my scans": one file with the last 30 days of card scans, to send to a friend by hand. Nothing is sent from here.
// It reads this browser's scans and, from your own private repo, the phone's. What goes in is only what the two functions
// below copy, field by field. Left out on purpose: lot titles, links, winners, other bidders, your bids and maximum, what
// you won or paid, and every picture that is not cut to the card.
const SS_DAYS = 30, SS_PICS = 400;
const ssText = (v, n) => String(v == null ? "" : v).replace(/@\S+/g, "@…").slice(0, n || 60);
const ssId = (v) => (/^[\w:.-]{1,60}$/.test(String(v || "")) ? String(v) : "");
const ssNum = (v) => (v != null && Number.isFinite(+v) ? Math.round(+v * 1000) / 1000 : null);
const ssPad = (n) => String(n).padStart(2, "0");
const ssDay = (t) => { const d = new Date(t); return `${d.getFullYear()}-${ssPad(d.getMonth() + 1)}-${ssPad(d.getDate())}`; };
function ssHash(s) { let a = 2166136261, b = 5381; for (const c of s) { a = Math.imul(a ^ c.charCodeAt(0), 16777619) >>> 0; b = (Math.imul(b, 33) + c.charCodeAt(0)) >>> 0; } return a.toString(36) + b.toString(36); }
function ssRead(r) {   // what one reader answered
  const x = r && r.read || {};
  return { by: r && r.src === "cardsight" ? "cardsight" : ssText(r && r.model), zoom: !!(r && r.zoom), ms: ssNum(r && r.ms), failed: !!(r && (r.error || r.err)), seen: x.card_visible !== false,
    name: ssText(x.name), number: ssText(x.number, 20), total: ssText(x.total, 20), set: ssText(x.set), rarity: ssText(x.rarity), finish: ssText(x.finish, 30), stamp: ssText(x.stamp, 40),
    lang: ssText(x.language || x.lang, 8), item: ssText(x.item, 12), conf: ssNum(x.confidence != null ? x.confidence : x.conf) };
}
function ssScan(o) {   // one scan; first = the card CardComp put on top
  const m = o.match || {}, p = o.pic || {}, sug = ssId(m.sug && m.sug.id || m.suggestion && m.suggestion.id), ids = (m.ids || (m.cards || []).map((c) => c && c.id)).map(ssId).filter(Boolean).slice(0, 12);
  const first = (m.strength && m.strength !== "weak" && sug) || ssId(p.top) || sug || ids[0] || "", picked = ssId(o.picked);
  return { id: ssHash(o.src + "|" + o.key + "|" + o.n), day: ssDay(o.at), hour: new Date(o.at).getHours(), from: o.src, seller: ssText(o.seller), reads: o.reads.map(ssRead),
    match: ssText(m.kind, 20), strength: ssText(m.strength, 12), shown: ids, pic: p.top ? { top: ssId(p.top), score: ssNum(p.s), sure: !!p.sure } : null,
    first, picked, right: picked && first ? picked === first : null, rescanned: !!o.rescanned };
}
const ssWrong = (s) => s.right === false || (!s.first && s.reads.some((r) => r.name));   // these get a picture
const ssBox = (b) => Array.isArray(b) && b.length === 4 && b.every((v) => Number.isFinite(+v)) && b[2] - b[0] >= 30 && b[3] - b[1] >= 30;
function ssDesktop(rec) {   // one lot of this browser -> its scans, each with the frame its picture would be cut from
  const frames = (rec.frames || []).filter((f) => f && f.trigger !== "zoom"), ns = [...new Set(frames.map((f) => f.n))], last = ns[ns.length - 1];
  return ns.map((n) => {
    const reads = (rec.reads || []).filter((r) => r && r.n === n); if (!reads.length) return null;
    const of = (a) => (a || []).filter((x) => x && x.n === n).pop();
    const main = reads.find((r) => r.src !== "cardsight" && !r.zoom && r.read && ssBox(r.read.box)), fr = frames.find((f) => f.n === n && f.img);
    const card = rec.outcome && rec.outcome.card;
    return { scan: ssScan({ src: "desktop", key: rec.key, n, at: rec.at || rec.key, seller: rec.seller, reads, match: of(rec.matches), pic: of(rec.pics), picked: n === last && card && !card.multi ? card.id : "", rescanned: n !== last }),
      cut: main && fr ? { img: fr.img, box: main.read.box } : null };
  }).filter(Boolean);
}
function ssPhone(e, name) {   // one journal entry of the phone app
  const reads = [{ read: e.read, model: e.model, ms: e.ms, err: e.err }];
  return ssScan({ src: "phone", key: name, n: 1, at: e.at, seller: e.seller, reads, match: e.match, pic: e.pic, picked: e.tapped && e.tapped.id || (e.picked && e.shown) || "", rescanned: !!e.retook });
}
function ssLocal(from) {
  return new Promise((res, rej) => {
    const r = indexedDB.open("cardcomp-recog");
    r.onupgradeneeded = () => { try { r.transaction.abort(); } catch (_) {} };   // no scans in this browser yet
    r.onerror = () => res([]);
    r.onsuccess = () => {
      const db = r.result; if (!db.objectStoreNames.contains("lots")) { db.close(); res([]); return; }
      const out = [], tx = db.transaction("lots", "readonly"), c = tx.objectStore("lots").openCursor(IDBKeyRange.lowerBound(from));
      c.onsuccess = () => { const k = c.result; if (!k) return; for (const x of ssDesktop(k.value || {})) { if (x.cut && !ssWrong(x.scan)) x.cut = null; out.push(x); } k.continue(); };
      tx.oncomplete = () => { db.close(); res(out); }; tx.onerror = () => { db.close(); rej(new Error("could not read this browser's scans")); };
    };
  });
}
async function ssPhoneAll(tok, now, say, get) {   // a day's scans in one request
  const out = [], h = { Authorization: "Bearer " + tok, "Content-Type": "application/json" };
  const query = "query($o:String!,$r:String!,$e:String!){repository(owner:$o,name:$r){object(expression:$e){... on Tree{entries{name object{... on Blob{text}}}}}}}";
  for (let i = 0; i < SS_DAYS; i++) {
    const day = ssDay(now - i * 864e5); say("reading your phone's scans: " + day);
    const r = await get("https://api.github.com/graphql", { method: "POST", headers: h, body: JSON.stringify({ query, variables: { o: LOG.owner, r: LOG.repo, e: LOG.branch + ":phone-reads/" + day } }) });
    const j = r.ok ? await r.json() : null;
    if (!j || j.errors || !j.data || !j.data.repository) throw new Error("could not read your phone's scans from GitHub (" + (r.ok ? "no access" : r.status) + ")");
    const t = j.data.repository.object; for (const f of t && t.entries || []) {
      let e = null; try { e = JSON.parse(f.object.text); } catch (_) {} if (!e || !(e.at > 0)) continue;
      out.push({ scan: ssPhone(e, day + "/" + f.name), path: "phone-crops/" + day + "/" + f.name.replace(/\.json$/, ".jpg") });
    }
  }
  return out;
}
async function shareScans(say, deps) {
  deps = deps || {}; say = say || (() => {});
  const now = Date.now(), get = deps.fetch || fetch, tok = await token();
  say("reading this computer's scans");
  const all = (await ssLocal(now - SS_DAYS * 864e5)).concat(tok ? await ssPhoneAll(tok, now, say, get) : []);
  const want = all.filter((x) => ssWrong(x.scan) && (x.cut || x.path)).reverse(); let pics = 0;
  for (const x of want) {
    if (pics >= SS_PICS) break; if (pics % 20 === 0) say(`adding pictures of scans that went wrong: ${pics}`);
    try {
      if (x.cut) x.scan.img = (await suCut(x.cut.img, x.cut.box)).img;
      else { const r = await get(`https://api.github.com/repos/${LOG.owner}/${LOG.repo}/contents/${x.path}?ref=frames`, { headers: { Authorization: "Bearer " + tok, Accept: "application/vnd.github.raw" } }); if (!r.ok) continue; x.scan.img = suB64(new Uint8Array(await r.arrayBuffer())); }
      pics++;
    } catch (_) {}
  }
  return { file: { v: 1, kind: "cardcomp-scans", made: ssDay(now), days: SS_DAYS, scans: all.map((x) => x.scan) }, n: all.length, pics, phone: !!tok };
}
if (typeof document !== "undefined" && document.getElementById("ssgo")) {
  const b = document.getElementById("ssgo"), st = document.getElementById("ssst");
  b.onclick = async () => {
    b.disabled = true;
    try {
      const r = await shareScans((t) => { st.textContent = t + "…"; });
      if (!r.n) { st.textContent = "No scans in the last 30 days."; return; }
      const gz = await new Response(new Blob([JSON.stringify(r.file)]).stream().pipeThrough(new CompressionStream("gzip"))).blob();
      const a = document.createElement("a"); a.href = URL.createObjectURL(gz); a.download = "CardComp scans " + r.file.made + ".json.gz"; document.body.appendChild(a); a.click();
      setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 5000);
      st.textContent = `Saved ${r.n} scans and ${r.pics} card pictures to your downloads (${(gz.size / 1048576).toFixed(1)} MB). Nothing was sent.` + (r.phone ? "" : " Phone scans are not in it: no GitHub token saved.");
    } catch (e) { st.textContent = "Not saved: " + (e && e.message || e); }
    finally { b.disabled = false; }
  };
}
if (typeof module !== "undefined") module.exports = { ssDesktop, ssPhone, ssScan, ssWrong };
