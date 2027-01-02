(function () {
  const MECH = new Set(["ex", "v", "vmax", "vstar", "gx", "break", "lvx", "prime", "star", "legend", "tag"]);
  const QUAL = /\b(prime|lvx|legend|star|break|holo|full art|alt art)\b/g;
  const norm = s => String(s || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "")
    .replace(/['’`]/g, "").replace(/[^a-z0-9]+/g, " ").trim().replace(/\blv x\b/g, "lvx");
  const depad = s => String(s == null ? "" : s).toLowerCase().trim().replace(/^0+(?=\d)/, "");
  const dropLevel = s => String(s || "").replace(/\s*\b(?:lv|lvl|level)\s*\.?\s*\d{1,3}\b/gi, "").replace(/\s+/g, " ").trim();
  window.recogDropLevel = dropLevel;
  const levelOf = s => (/\b(?:lv|lvl|level)\s*\.?\s*(\d{1,3})\b/i.exec(String(s || "")) || [])[1] || "";
  const price = c => (typeof bestMarket === "function" ? bestMarket(c) : 0) || 0;
  const ANNIV = (c) => /celebration|30th|25th|classic collection/i.test(c.s);
  const STAMP_STOP = new Set(["logo", "stamp", "stamped", "mark", "set", "symbol", "the", "a", "an", "on", "card", "small", "pikachu", "pokemon", "promo", "anniversary", "edition"]);
  function stampTests(stamp) {
    const t = String(stamp || ""), out = [];
    if (!t.trim()) return out;
    if (/30th/i.test(t)) out.push((c) => /30th/i.test(c.s));
    if (/25th|celebrations/i.test(t)) out.push((c) => /celebrations|25th/i.test(c.s));
    if (/anniversary|30th|25th|celebration/i.test(t)) out.push(ANNIV);
    const words = norm(t).split(" ").filter((w) => w.length > 2 && !STAMP_STOP.has(w) && !/^\d+(st|th)?$/.test(w));
    if (words.length) out.push((c) => /\bstamp(ed)?\b/i.test(c.n) && words.some((w) => norm(c.n).split(" ").includes(w)));
    if (/prerelease/i.test(t)) out.push((c) => /prerelease/i.test(c.n));
    if (/\bstaff\b/i.test(t)) out.push((c) => /\bstaff\b/i.test(c.n));
    if (/pok[eé]mon center/i.test(t)) out.push((c) => /pok[eé]mon center/i.test(c.n + " " + c.s));
    if (/black star|\bpromo\b/i.test(t)) out.push((c) => /promo/i.test(c.s + " " + c.r));
    if (/stamp/i.test(t)) out.push((c) => /\bstamp(ed)?\b/i.test(c.n));
    return out;
  }
  const stampTest = (stamp) => { const ts = stampTests(stamp); return ts.length ? (c) => ts.some((f) => f(c)) : null; };

  function cardTier(r) {
    r = String(r || "").toLowerCase();
    if (/special (illustration|art)|ultra|secret|rainbow|hyper|super rare$|character super|character rare|futuristic|trainer gallery|mega.?attack|black white rare/.test(r)) return "premium";
    if (/^(illustration rare|art rare)$/.test(r)) return "ir";
    if (/^(common|uncommon|rare|double rare|triple rare|holo rare|rare holo|ace spec|shiny rare|rare shiny|classic collection|common holo)/.test(r)) return "plain";
    return null;
  }
  function readTier(s) {
    s = String(s || "").toLowerCase();
    if (!s || /prime|radiant|shining|amazing|promo/.test(s)) return null;
    if (/special|\bsir\b|\bsar\b|hyper|secret|gold|rainbow|full ?art|alt(ernate)? art|ultra|\bur\b|\bsr\b|futuristic/.test(s)) return "premium";
    if (/illustration|art rare|\bir\b|\bar\b/.test(s)) return "ir";
    if (/common|uncommon|rare|holo|double|trainer/.test(s)) return "plain";
    return null;
  }
  function editDist(a, b) {
    if (Math.abs(a.length - b.length) > 2) return 9;
    const d = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      let prev = d[0]; d[0] = i;
      for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
    }
    return d[b.length];
  }

  function byName(name, lang) {
    const pool = CARDS.filter(c => (c.game || "pkmn") === "pkmn" && (c.lang || "en") === lang && !c.sealed);
    const starts = q => pool.filter(c => {
      const n = norm(c.n);
      if (n === q) return true;
      if (!n.startsWith(q + " ")) return false;
      return !MECH.has(n.slice(q.length + 1).split(" ")[0]);
    });
    const q = norm(name);
    if (!q) return { level: 0, cards: [] };
    let cards = starts(q);
    if (cards.length) return { level: 1, cards };
    /*tagteam-patch*/
    if (/&|\band\b|\btag\s*team\b/i.test(String(name || ""))) {
      const tq = q.replace(/\btag\s*team\b/g, " ").replace(/\band\b/g, " ").replace(/\s+/g, " ").trim();
      if (tq) {
        const tqGx = /\bgx\b/.test(tq) ? tq : (tq + " gx");
        cards = starts(tq); if (!cards.length) cards = starts(tqGx);
        if (cards.length) return { level: 1, cards };
        const ttSorted = tqGx.split(" ").filter(t => t.length > 1).sort().join(" ");
        cards = pool.filter(c => c.n.includes("&") && norm(c.n).split(" ").filter(t => t.length > 1).sort().join(" ") === ttSorted);
        if (cards.length) return { level: 1, cards };
      }
    }
    const mark = /\bprism star\b/.test(q) ? /◇/ : /\bstar\b/.test(q) ? /★/ : null;
    if (mark) {
      const base = q.replace(/\bprism star\b|\b(gold )?star\b/g, " ").replace(/\s+/g, " ").trim();
      cards = base ? pool.filter(c => mark.test(c.n) && norm(c.n) === base) : [];
      if (cards.length) return { level: 1, cards };
    }
    const q2 =q.replace(QUAL, " ").replace(/\s+/g, " ").trim();
    if (q2 && q2 !== q) { cards = starts(q2); if (cards.length) return { level: 2, cards }; }
    const toks = q.split(" ").filter(t => t.length > 1);
    if (toks.length > 1) {
      cards = pool.filter(c => { const ct = norm(c.n).split(" "); return ct[0] === toks[0] && toks.every(t => ct.includes(t)); });
      if (cards.length) return { level: 3, cards };
    }
    if (toks.length > 1) {
      cards = pool.filter(c => (" " + norm(c.n) + " ").includes(" " + q + " "));
      if (cards.length) return { level: 3, cards };
    }
    if (q.length >= 6) {
      const k = q.split(" ").length;
      cards = pool.filter(c => editDist(q, norm(c.n).split(" ").slice(0, k).join(" ")) <= 2);
      if (cards.length) return { level: 4, cards };
    }
    return { level: 0, cards: [] };
  }

  const SEALED_STOP = new Set(["pokemon", "tcg", "trading", "card", "game", "the", "and", "of", "with", "a", "an", "pack", "packs", "box", "booster", "collection", "sealed", "product", "english", "japanese", "sv", "swsh", "me"]);
  const sNorm = (t) => " " + norm(t).replace(/\betb\b/g, "elite trainer box").replace(/\bsingle\b|\bone\b/g, "1").replace(/\btwo\b/g, "2").replace(/\bthree\b/g, "3")
    .replace(/\b(\d) ?(pack|pk)\b/g, "$1 pack").replace(/\bcheck ?lane\b/g, "checklane").replace(/\bupc\b/g, "ultra premium collection").replace(/\bbuild (and )?battle\b/g, "build battle") + " ";
  function sealedType(t) {
    const n = sNorm(t);
    const T = [["pcetb", /pokemon center (.* )?elite trainer box/], ["etb", /elite trainer box/], ["upc", /ultra premium collection/], ["bbox", /booster box/], ["display", /booster display/],
      ["bundle", /booster bundle/], ["checklane", /checklane/], ["blister3", / 3 pack (blister)?/], ["blister2", / 2 pack (blister)?/], ["blister1", / 1 pack (blister)?|blister/],
      ["sleeved", /sleeved booster/], ["bnb", /build battle/], ["premium", /premium collection|premium figure/], ["showcase", /showcase/], ["minitin", /mini tin/], ["tin", /\btin\b/],
      ["pack", /booster pack|\bpack\b/], ["coll", /collection|\bbox\b/]];
    for (const [k, re] of T) if (re.test(n)) return k;
    return "";
  }
  const FAMILY = { blister1: "blister", blister2: "blister", blister3: "blister", checklane: "blister", sleeved: "pack", pack: "pack", tin: "tin", minitin: "tin",
    etb: "etb", pcetb: "etb", coll: "coll", premium: "coll", showcase: "coll", upc: "coll", bnb: "coll", bbox: "bbox", display: "bbox", bundle: "bundle" };
  const BULK = /\b(case|display|set of \d+|bundle set|code card|art bundle|lot of|\d+ count)\b/;
  function sealedMatch(read, lang) {
    const why = [];
    const pool = CARDS.filter((c) => c.sealed && (c.game || "pkmn") === "pkmn" && (c.lang || "en") === lang);
    const text = [read.name, read.set].filter(Boolean).join(" ");
    const R = new Set(sNorm(text).trim().split(" ").filter((w) => w && !SEALED_STOP.has(w)));
    const rType = sealedType(read.ptype || "") || sealedType(read.name || "");
    const setQ = norm(read.set).replace(/^(sv|swsh|sm|me)\s?\d+\w?\s/, "");
    const rBulk = BULK.test(sNorm(text));
    const rName = read.name ? sNorm(read.name) : "";
    const scored = pool.map((c) => {
      const P = sNorm(c.n).trim().split(" ").filter((w) => w && !SEALED_STOP.has(w));
      let hit = 0, miss = 0;
      for (const w of new Set(P)) { if (R.has(w)) hit++; else miss++; }
      const pt = sealedType(c.n);
      let sc = 12 * hit - 4 * miss;
      if (rType && pt === rType) sc += 25; else if (rType && FAMILY[pt] && FAMILY[pt] === FAMILY[rType]) sc += 8; else if (rType && pt) sc -= 15;
      if (setQ.length > 2 && (norm(c.s).includes(setQ) || sNorm(c.n).includes(" " + setQ + " "))) sc += 20;
      if (!rBulk && BULK.test(sNorm(c.n))) sc -= 40;
      if (rName && sNorm(c.n) === rName) sc += 15;
      return { c, sc, hit };
    }).filter((x) => x.hit > 0 && x.sc > 0).sort((a, b) => b.sc - a.sc || (price(a.c) - price(b.c)));
    const cards = scored.slice(0, 16).map((x) => x.c), pool80 = scored.slice(0, 80).map((x) => x.c);
    const label = read.name || read.ptype || "sealed product";
    if (!cards.length) return { kind: "none", strength: null, suggestion: null, cards: [], pool: [], note: "no sealed " + label + " in the catalog", why, lang, sealed: true };
    const top = scored[0], next = scored[1];
    const clear = top.sc >= 30 && (!next || top.sc - next.sc >= 10);
    why.push("sealed: " + top.c.n + " scores " + top.sc + (next ? ", next " + next.c.n + " " + next.sc : ""));
    return { kind: "sealed", strength: clear ? "weak" : null, suggestion: clear ? top.c.id : null, cards, pool: pool80,
      note: clear ? "" : cards.length + " sealed products fit " + label + ": pick one", why, lang, sealed: true };
  }

  const sq = (x) => String(x || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]/g, "");
  function opCode(raw) {
    let t = String(raw || "").toUpperCase().replace(/\s+/g, "").replace(/[–—_.]/g, "-");
    t = t.replace(/^0P/, "OP").replace(/^5T/, "ST").replace(/^E8/, "EB").replace(/^PR8/, "PRB");
    let m = /^(OP|ST|EB|PRB)-?(\d{1,2})-?(\d{1,3})$/.exec(t);
    if (m) return m[1] + m[2].padStart(2, "0") + "-" + m[3].padStart(3, "0");
    m = /^P-?(\d{1,3})$/.exec(t);
    return m ? "P-" + m[1].padStart(3, "0") : "";
  }
  function opClass(c) {
    const n = String(c.n || ""), s = String(c.s || "");
    if (/manga/i.test(n)) return "manga";
    if (/\bSP\b/.test(n)) return "sp";
    if (/\bgold\b/i.test(n)) return "gold";
    if (/alternate art|parallel|full art/i.test(n) || /\bTR\b/.test(n) || c.r === "TR") return "alternate art";
    if (/treasure|judge|winner|champion|pre ?release|anniversary|red edition|promo/i.test(n) || /release event|promotion|tournament/i.test(s)) return "promo";
    return "standard";
  }
  const opBase = (c) => sq(String(c.n || "").replace(/\s+(?:(?:OP|ST|EB|PRB)\d+\s+\d{3}|P\s+\d{3}|\d{3})\b.*$/i, "").replace(/\s+(?:alternate art|parallel|full art|manga|sp|gold|silver)\b.*$/i, ""));
  function opMatch(read) {
    const why = [], name = sq(read.name), code = opCode(read.number), art = String(read.art || "").toLowerCase();
    const want = /\bsp\b/i.test(read.stamp || "") ? "sp" : ({ "alternate art": "alternate art", manga: "manga", sp: "sp", gold: "gold", standard: "standard" })[art] || "";
    const stampWords = String(read.stamp || "").toLowerCase().replace(/\bsp\b/g, "").split(/[^a-z0-9]+/).filter((w) => w.length > 2);
    const all = CARDS.filter((c) => c.game === "onepiece" && !c.sealed);
    const nameOK = (c) => !!name && (opBase(c) === name || opBase(c).startsWith(name) || name.startsWith(opBase(c)));
    const rank = (list) => list.map((c) => {
      let sc = 0; const k = opClass(c);
      if (want && k === want) sc += 4;
      else if (want === "standard" && k === "promo") sc += 1;
      else if (!want && k === "standard") sc += 1;
      if (stampWords.length && stampWords.some((w) => (c.n + " " + c.s).toLowerCase().includes(w))) sc += 3;
      if (nameOK(c)) sc += 1;
      return { c, sc };
    }).sort((a, b) => (b.sc - a.sc) || (price(a.c) - price(b.c))).map((x) => x.c);
    const out = (o) => Object.assign({ lang: "en", why, game: "onepiece" }, o);
    const rl = String(read.language || "en").toLowerCase();
    if (rl && rl !== "en") {
      const en = opMatch(Object.assign({}, read, { language: "en" }));
      return Object.assign(en, { kind: "foreign", foreign: rl === "jp" ? "Japanese" : "Non-English", strength: null, suggestion: null,
        note: (rl === "jp" ? "Japanese" : "Non-English") + " One Piece card: CardComp has English prices only. English printings below are for reference" });
    }
    let hits = code ? all.filter((c) => c.num === code) : [];
    if (code) why.push(hits.length ? hits.length + " card" + (hits.length > 1 ? "s" : "") + " with code " + code : "no card with code " + code);
    else if (read.number) why.push("\"" + read.number + "\" is not a One Piece code");
    if (hits.length && name && !hits.some(nameOK)) {
      const byN = all.filter(nameOK);
      if (byN.length) { why.push("the code is " + hits[0].n + "'s, the name read is not: listed by name"); hits = []; }
    }
    if (hits.length) {
      const list = rank(hits), np = hits.length;
      const regMissing = !/^P-/.test(code) && !hits.some((c) => opClass(c) === "standard");
      if (regMissing && want === "standard") {
        why.push("art read: standard; no regular " + code + " in the catalog");
        return out({ kind: "code", strength: null, suggestion: null, cards: list.slice(0, 16), pool: list.slice(0, 80), np, artRead: want,
          note: "the regular " + code + " is not in the catalog (likely under $1.50); its other printings are listed for reference" });
      }
      const regNote = regMissing ? "the regular " + code + " is not in the catalog (likely under $1.50): check the art" : "";
      if (np === 1) {
        const ok = !name || nameOK(list[0]);
        return out({ kind: "exact", strength: ok && !regMissing ? "strong" : "weak", suggestion: list[0].id, cards: list, pool: list,
          note: !ok ? "the name read differs from the code's card" : regNote });
      }
      const top = list[0], k = opClass(top);
      why.push(np + " printings share " + code + (want ? ", art read: " + want : ", art not read") + ": the picture picks");
      return out({ kind: "code", strength: "weak", suggestion: top.id, cards: list.slice(0, 16), pool: list.slice(0, 80), np, artRead: want || "",
        note: regNote || (np + " printings of " + code + (want && k === want ? "" : " (art not matched yet)")) });
    }
    const byN = name ? rank(all.filter(nameOK)) : [];
    if (byN.length) {
      why.push(byN.length + " printing" + (byN.length > 1 ? "s" : "") + " of " + read.name + " by name");
      return out({ kind: byN.length === 1 ? "unique" : "ambiguous", strength: byN.length === 1 ? "weak" : null, suggestion: byN.length === 1 ? byN[0].id : null,
        cards: byN.slice(0, 16), pool: byN.slice(0, 80), note: byN.length > 1 ? byN.length + " printings of " + read.name + (code ? " (code " + code + " not found)" : ", no code read") : "" });
    }
    return out({ kind: "none", strength: null, suggestion: null, cards: [], note: "no " + (read.name || "card") + (code ? " " + code : "") + " in the One Piece catalog (likely under $1.50)" });
  }
  window.opMatch = opMatch; window.opCode = opCode; window.opClass = opClass;

  function autoMatch(read, ctx) {
    read = read || {}; ctx = ctx || {};
    if (read.game === "onepiece") return opMatch(read);
    if (read.name && dropLevel(read.name) !== read.name) read = Object.assign({}, read, { name: dropLevel(read.name), level: read.level || levelOf(read.name) });
    const rl = String(read.language || "").toLowerCase();
    const foreign = /^(zh|ko|other|chinese|korean)/.test(rl) ? (/^(zh|chinese)/.test(rl) ? "Chinese" : /^(ko|korean)/.test(rl) ? "Korean" : "Non-English") : "";
    if (foreign) {
      const en = autoMatch(Object.assign({}, read, { language: "en" }), ctx);
      return Object.assign(en, { kind: "foreign", foreign, strength: null, suggestion: null,
        note: foreign + " card: no " + foreign + " prices in CardComp. English printings below are for reference only, " + foreign + " usually sells for much less" });
    }
    const lang = rl === "jp" ? "jp" : "en";
    if (read.item === "sealed") return sealedMatch(read, lang);
    if (!ctx.noSwap) {
      const n0 = depad(read.number), t0 = parseInt(read.total, 10) || 0;
      if (n0 && t0) {
        const hit = (lg) => byName(read.name, lg).cards.some((c) => depad(c.num) === n0 && ((SET_SIZE[c.s] || []).includes(t0) || new RegExp("\\b0*\\d+ 0*" + t0 + "\\b").test(norm(c.n))));
        const other = lang === "jp" ? "en" : "jp";
        if (!hit(lang) && hit(other)) {
          const m = autoMatch(Object.assign({}, read, { language: other }), Object.assign({}, ctx, { noSwap: true }));
          m.why.unshift("read as " + (lang === "jp" ? "Japanese" : "English") + ", but #" + read.number + "/" + read.total + " is only in the " + (other === "jp" ? "Japanese" : "English") + " catalog");
          m.swapped = other;
          if (m.strength === "strong") { m.strength = "weak"; m.why.push("weak: the language was misread"); }
          return m;
        }
      }
    }
    const why = [];
    const nm = byName(read.name, lang);
    if (nm.level > 1) why.push("name matched loosely (level " + nm.level + ")");
    let num = depad(read.number);
    const total = parseInt(read.total, 10) || 0, lowRes = ctx.short > 0 && ctx.short < 1000;
    const totalOK = c => total && ((SET_SIZE[c.s] || []).includes(total) || new RegExp("\\b0*\\d+ 0*" + total + "\\b").test(norm(c.n)));
    const codes = (norm(read.set).match(/\b[a-z0-9]{2,7}\b/g) || []).filter(t => /[a-z]/.test(t) && /\d/.test(t));
    const codeOK = c => codes.length > 0 && codes.includes(norm(c.c));
    const byNumber = () => {
      if (!num || !(total || codes.length)) return [];
      let hits = CARDS.filter(c => (c.game || "pkmn") === "pkmn" && (c.lang || "en") === lang && !c.sealed && depad(c.num) === num && (totalOK(c) || codeOK(c)));
      if (hits.length > 1 && codes.length) { const h = hits.filter(codeOK); if (h.length) hits = h; }
      if (hits.length > 1 && total) { const h = hits.filter(totalOK); if (h.length) hits = h; }
      return hits.length <= 4 ? hits : [];
    };
    const nameFits = (nameCards) => nameCards.some(c => (total && (SET_SIZE[c.s] || []).includes(total)) || codeOK(c));
    const useHits = (hits) => hits.length > 0 && lang === "jp";
    const numberSays = (hits, nameCards) => {
      const fits = nameFits(nameCards);
      const uniq = (a) => a.filter((c, i) => a.indexOf(c) === i);
      const all = uniq(fits ? nameCards.concat(hits) : hits.concat(nameCards));
      const sug = !fits && hits.length === 1 ? hits[0] : null;
      why.push("#" + read.number + (total ? "/" + read.total : "") + " is " + hits.map(c => c.n + " (" + c.s + ")").join(", ") + (nameCards.length ? ", not a " + (read.name || "card") : "") +
        (fits ? "; the name fits a set of that size, so its printings stay first" : "; the name was likely misread"));
      return { kind: "number", strength: sug ? "weak" : null, suggestion: sug ? sug.id : null, cards: all.slice(0, 16), pool: all.slice(0, 80),
        note: "#" + read.number + (total ? "/" + read.total : "") + " is " + hits[0].n.replace(/\s+\d.*$/, "") + (hits.length > 1 ? " (+" + (hits.length - 1) + ")" : "") + ", name read " + (read.name || "?"), why, lang };
    };
    if (!nm.cards.length) {
      const hits = byNumber();
      if (useHits(hits)) return numberSays(hits, []);
      return { kind: "none", strength: null, suggestion: null, cards: [], note: "no " + (read.name || "card") + " in the catalog (likely under $1.50)", why, lang };
    }
    if (num && total && lowRes) {
      const sized = (c) => (SET_SIZE[c.s] || []).length > 0, withNum = nm.cards.filter(c => depad(c.num) === num);
      const noSet = nm.cards.some(sized) && !nm.cards.some(totalOK);
      const clashes = withNum.length && withNum.every(c => sized(c) && !totalOK(c));
      if (noSet || clashes) { const hits = byNumber(); if (useHits(hits)) return numberSays(hits, nm.cards); }
      if (noSet || clashes) { why.push("number " + read.number + "/" + read.total + " ignored: the catalog has no such " + nm.cards[0].n.replace(/\s+\d.*$/, "")); num = ""; }
    }
    const trustSet = !/haiku/i.test(ctx.model || "");
    const rt = readTier(read.rarity), setQ = trustSet ? norm(read.set) : "", stampTs = stampTests(read.stamp), stampF = stampTs.length ? (c) => stampTs.some((f) => f(c)) : null;
    const rq = norm(read.rarity);
    const isNum = c => num && depad(c.num) === num;
    const isNear = c => num && /^\d+$/.test(num) && /^\d+$/.test(depad(c.num)) && Math.abs(+depad(c.num) - +num) === 1;
    const tierOK = c => rt && cardTier(c.r) === rt;
    const lvRead = /^\d{1,3}$/.test(String(read.level || "")) ? String(+read.level) : "";
    const lvOK = c => !!lvRead && String(c.lv || "") === lvRead;
    const lvHits = lvRead ? nm.cards.filter(lvOK) : [];
    const rarityOK = c => { const r = norm(c.r); return !!(rq && r && (r === rq || (r.length > 4 && rq.includes(r) && cardTier(c.r) === rt))); };
    const setExact = c => setQ.length > 2 && norm(c.s) === setQ;
    const setNear = c => setQ.length > 2 && (norm(c.s).includes(setQ) || setQ.includes(norm(c.s)));
    const stampOK = c => !!(stampF && stampF(c));
    const stampRank = c => { for (let i = 0; i < stampTs.length; i++) if (stampTs[i](c)) return stampTs.length - i; return 0; };
    const readW = new Set(norm(read.name).split(/\s+/).filter(Boolean));
    const extraW = c => norm(c.n).split(/\s+/).filter(w => w && !/^\d+$/.test(w) && !readW.has(w)).length;
    const score = c => (isNum(c) ? 100 : 0) + (lvOK(c) ? 90 : 0) + (isNear(c) ? 50 : 0) + (stampOK(c) ? 30 + stampRank(c) : 0) + (setExact(c) ? 20 : setNear(c) ? 8 : 0) +
      (rarityOK(c) ? 12 : 0) + (tierOK(c) ? 10 : 0) + (totalOK(c) ? 4 : 0);
    const sorted = nm.cards.slice().sort((a, b) => (score(b) - score(a)) || ((b.y || 0) - (a.y || 0)) || ((b.o || 0) - (a.o || 0)));
    const cards = sorted.slice(0, 16), pool = sorted.slice(0, 80);
    const out = (kind, strength, sug, note) => ({ kind, strength, suggestion: sug ? sug.id : null, cards, pool, note: note || "", why, lang });
    const nameSure = nm.level <= 2;
    const byLevel = () => {
      if (!lvHits.length) { if (lvRead && nm.cards.some(c => c.lv)) why.push("LV." + lvRead + " read, but no " + nm.cards[0].n.replace(/\s+\d.*$/, "") + " has that level: ignored"); return null; }
      let p = lvHits;
      if (p.length > 1) p = narrow(p).pool;
      if (p.length === 1) { why.push("LV." + lvRead + (lvHits.length === 1 ? " is only " : " narrowed to ") + p[0].n + " (" + p[0].s + ")"); return out("level", nameSure && lvHits.length === 1 ? "strong" : "weak", p[0]); }
      return out("ambiguous", null, null, lvHits.length + " printings with LV." + lvRead + ": pick one");
    };
    const narrow = (pool) => {
      const pool0 = pool;
      for (const f of stampTs) {
        if (pool.length <= 1) break;
        const p = pool.filter(f);
        if (p.length) { if (p.length < pool.length) { pool = p; } break; }
      }
      const steps = [["set", setQ.length > 2 ? setExact : null], ["set", setQ.length > 2 ? setNear : null], ["rarity", rq ? rarityOK : null], ["tier", rt ? tierOK : null]];
      let by = ""; const used = new Set();
      if (stampTs.length && pool.length < pool0.length) { by = "stamp"; used.add("stamp"); }
      for (const [label, f] of steps) {
        if (!f || pool.length <= 1) continue;
        const p = pool.filter(f);
        if (p.length && p.length < pool.length) { pool = p; by = label; used.add(label); }
      }
      return { pool, by, used };
    };

    if (num) {
      let ex = nm.cards.filter(isNum);
      if (ex.length > 1 && total) { const t = ex.filter(totalOK); if (t.length) ex = t; }
      const joined = c => !/^[a-z]+:/.test(c.id);
      if (ex.length > 1 && !stampTs.length && ex.some(c => joined(c) && !extraW(c))) { const t = ex.filter(c => joined(c) || !extraW(c)); if (t.length < ex.length) { why.push("#" + read.number + " also has " + ex.filter(extraW).map(c => c.n).join(", ") + ": not read"); ex = t; } }
      if (ex.length > 1) { const n = narrow(ex); if (n.pool.length === 1) { why.push("tie on number broken by " + n.by); return out("exact", "weak", n.pool[0]); } }
      if (lvHits.length && ex.length && !ex.some(lvOK)) { const lv = byLevel(); if (lv) { why.push("#" + read.number + " is " + ex[0].n + " (" + ex[0].s + "), which has no LV." + lvRead + ": the level decides"); return lv; } }
      if (ex.length === 1) {
        const sz = SET_SIZE[ex[0].s] || [];
        const clash = total && sz.length && !sz.includes(total);
        if (clash) why.push("set total " + total + " does not fit " + ex[0].s + " (" + sz.join("/") + ")");
        if (lowRes) why.push("small stream (" + ctx.short + "p): number not trusted for a strong pick");
        return out("exact", nameSure && !clash && !lowRes ? "strong" : "weak", ex[0]);
      }
      if (ex.length > 1) return out("ambiguous", null, null, ex.length + " printings with #" + read.number + ": pick one");
      const lv = byLevel(); if (lv) { why.push("#" + read.number + " is not a " + nm.cards[0].n.replace(/\s+\d.*$/, "") + ": the level decides"); return lv; }
      const near = nm.cards.filter(isNear);
      if (near.length === 1 && !lowRes) { why.push("number off by one: read " + read.number + ", catalog " + near[0].num); return out("near", "weak", near[0]); }
      const hits = byNumber();
      if (useHits(hits)) return numberSays(hits, sorted);
      if (!lowRes) return out("number-miss", null, null, "no #" + read.number + " for " + nm.cards[0].n.replace(/\s+\d.*$/, "") + " in the catalog (likely under $1.50, or misread)");
      why.push("number " + read.number + " not in the catalog, read off a small stream: matched on the other clues");
    }
    if (nm.cards.length === 1) return out("unique", "weak", nm.cards[0], "no number read");
    { const lv = byLevel(); if (lv) return lv; }
    const n = narrow(nm.cards);
    if (n.pool.length === 1) {
      const pick = n.pool[0];
      if (!n.used.has("stamp")) {
        const others = nm.cards.filter(c => c !== pick).map(price).filter(p => p > 0);
        const cheapest = others.length ? Math.min(...others) : 0;
        if ((rt === "premium" || n.used.has("set")) && cheapest > 0 && price(pick) >= 5 * cheapest) {
          why.push((n.used.has("set") ? "set" : "premium") + " read would pick a printing " + Math.round(price(pick) / cheapest) + "x the cheapest: no suggestion");
          return out("ambiguous", null, null, "several printings, no number read: pick one");
        }
      }
      why.push(n.by + " leaves one printing");
      return out("unique", "weak", pick, "no number read");
    }
    return out("ambiguous", null, null, (n.pool.length < nm.cards.length ? n.pool.length + " of " : "") + nm.cards.length + " printings, no number read: pick one");
  }

  function finishKey(card, finish) {
    const keys = Object.keys((card && card.px) || {}); if (keys.length < 2) return "";
    const f = String(finish || "").toLowerCase(), plain = (k) => !/ball|reverse|1st|shadowless/i.test(k);
    const pick = (re, ok) => keys.find((k) => re.test(k) && (!ok || ok(k))) || "";
    if (/master/.test(f)) return pick(/master ball/i);
    if (/pok/.test(f)) return pick(/pok[eé] ball/i);
    if (/reverse/.test(f)) return pick(/^reverse holofoil$/i) || pick(/reverse/i, (k) => !/ball/i.test(k));
    if (/^holo|non/.test(f) && keys.some((k) => /1st|shadowless/i.test(k))) return "";
    if (/^holo/.test(f)) return pick(/^holofoil$/i) || pick(/^unlimited holofoil$/i) || pick(/holofoil/i, plain);
    if (/non/.test(f)) return pick(/^normal$/i) || pick(/^unlimited$/i);
    return "";
  }
  const autoMatch0 = autoMatch;
  function megaOnly(m, read, ctx) {
    if (!read || !read.name || read.game === "onepiece" || !m || m.sealed || (m.cards || []).length || m.kind !== "none" || typeof CARDS === "undefined") return m;
    const q = norm(read.name), mm = q.match(/^(mega|m) (.+)$/); if (!mm) return m;
    const altQ = (mm[1] === "m" ? "mega " : "m ") + mm[2];
    const lg = m.lang || (/^(jp|ja)/i.test(read.language || "") ? "jp" : "en");
    const named = (x) => (c) => { if (c.sealed || (c.game || "pkmn") !== "pkmn" || (c.lang || "en") !== lg) return false; const n = norm(c.n); return n === x || n.startsWith(x + " "); };
    if (CARDS.some(named(q)) || !CARDS.some(named(altQ))) return m;
    const a = autoMatch0(Object.assign({}, read, { name: altQ }), ctx), isAlt = named(altQ);
    if (!(a.cards || []).length || (a.lang || lg) !== lg || !a.cards.every(isAlt)) return m;
    const said = mm[1] === "m" ? "M" : "Mega", is = mm[1] === "m" ? "Mega" : "M";
    (a.why = a.why || []).push("read as \"" + said + "\", but only \"" + is + " " + mm[2] + "\" is in the catalog: matched as that");
    a.note = "read as " + said + ", only " + a.cards[0].n.replace(/\s+\d.*$/, "") + " exists" + (a.note ? " · " + a.note : "");
    if (a.strength === "strong") a.strength = "weak";
    if (a.kind !== "exact") { a.kind = "ambiguous"; a.strength = null; a.suggestion = null; }
    a.megaAlt = true;
    return a;
  }
  autoMatch = function (read, ctx) {
    const m = megaOnly(autoMatch0(read, ctx), read, ctx);
    const c = m.suggestion && typeof CARDS !== "undefined" ? CARDS.find((x) => x.id === m.suggestion) : null;
    m.printing = c && read ? finishKey(c, read.finish) : "";
    return m;
  };
  window.autoMatch = autoMatch;
  window.__recog = { finishKey, norm, cardTier, readTier, byName, stampTest, sealedType, sealedMatch };
})();
