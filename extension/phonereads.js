const PR_MAX_FILES = 600;
const prPad = (n) => String(n).padStart(2, "0");
const prDay = (t) => { const d = new Date(t); return `${d.getFullYear()}-${prPad(d.getMonth() + 1)}-${prPad(d.getDate())}`; };
const prSec = (t) => { const d = new Date(t); return d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds(); };
function prCompact(d) {
  const r = d.read || {}, m = d.match || {}, p = d.pic || {};
  return {
    at: +d.at || 0, src: String(d.src || ""),
    read: r.name ? { n: String(r.name || ""), s: String(r.set || ""), u: String(r.number || ""), t: String(r.total || ""), y: String(r.rarity || ""), f: String(r.finish || ""), l: String(r.language || r.lang || "") } : null,
    sug: m.sug ? String(m.sug) : "",
    ids: (m.ids || []).slice(0, 8).map(String),
    pic: (p.ranked || []).slice(0, 6).map((x) => [String(x[0]), +x[1] || 0]),
    sure: !!p.sure, top: p.top ? String(p.top) : "",
    tapped: d.tapped && d.tapped.id ? String(d.tapped.id) : "",
  };
}
async function phoneReads(wins, deps) {
  deps = deps || {};
  const get = deps.fetch || fetch, tok = deps.token != null ? deps.token : await token();
  if (!tok) return { ok: false, why: "no GitHub token" };
  const hdr = { Authorization: "Bearer " + tok, Accept: "application/vnd.github+json" };
  const base = `https://api.github.com/repos/${LOG.owner}/${LOG.repo}/contents/phone-reads/`;
  wins = (wins || []).filter((w) => w && w.k && +w.from > 0 && +w.to >= +w.from).slice(0, 400);
  const days = new Map();
  const out = {}, failed = [];
  for (const w of wins) out[w.k] = [];
  for (const w of wins) for (const t of [w.from - 60000, w.to + 60000]) days.set(prDay(t), null);
  for (const day of days.keys()) {
    try {
      const r = await get(`${base}${day}?ref=${LOG.branch}`, { headers: hdr, cache: "no-store" });
      if (r.status === 404) { days.set(day, []); continue; }
      if (!r.ok) throw new Error("GitHub list " + r.status);
      days.set(day, (await r.json()).filter((f) => f && f.type === "file" && /^\d{6}-[\w-]*\.json$/.test(f.name)).map((f) => f.name));
    } catch (e) { days.set(day, []); failed.push(day); }
  }
  const want = new Map();
  for (const w of wins) {
    for (const [day, names] of days) {
      for (const name of names || []) {
        const s = +name.slice(0, 2) * 3600 + +name.slice(2, 4) * 60 + +name.slice(4, 6);
        const t = new Date(`${day}T00:00:00`).getTime() + s * 1000;
        if (t < w.from - 60000 || t > w.to + 60000) continue;
        const p = day + "/" + name; if (!want.has(p)) want.set(p, []); want.get(p).push(w);
      }
    }
  }
  const paths = [...want.keys()].slice(0, PR_MAX_FILES);
  let fetched = 0, i = 0;
  async function worker() {
    while (i < paths.length) {
      const p = paths[i++];
      try {
        const r = await get(base + p + `?ref=${LOG.branch}`, { headers: Object.assign({}, hdr, { Accept: "application/vnd.github.raw" }), cache: "no-store" });
        if (!r.ok) throw new Error(String(r.status));
        const d = JSON.parse(await r.text()); fetched++;
        for (const w of want.get(p)) {
          const sameSeller = !d.seller || String(d.seller).toLowerCase() === String(w.seller || "").toLowerCase();
          if (sameSeller && d.at >= w.from && d.at <= w.to) out[w.k].push(prCompact(d));
        }
      } catch (e) { failed.push(p); }
    }
  }
  await Promise.all([worker(), worker(), worker(), worker()]);
  for (const k in out) out[k].sort((a, b) => a.at - b.at);
  return { ok: true, reads: out, fetched, more: want.size > paths.length, failed };
}
if (typeof module !== "undefined") module.exports = { phoneReads, prCompact };
