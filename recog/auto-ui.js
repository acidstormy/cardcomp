(function () {
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const post = (m) => { try { if (window.parent !== window) window.parent.postMessage(m, "*"); else window.postMessage(m, location.origin); } catch (_) {} };
  const fromExt = (e) => (e.source === window && e.origin === location.origin) || (window.parent !== window && e.source === window.parent);
  const MODELS = { haiku: "Haiku", sonnet: "Sonnet", opus: "Opus" };
  const RANK = { exact: 5, near: 4, unique: 3, number: 3, foreign: 2, ambiguous: 2, "number-miss": 1, none: 0 };
  let EXT = false, STATE = { on: false, mode: "off", model: "sonnet", hasKey: false }, TOUCH = 0, LATEST = 0, MSG = "", SHOW = null, WATCH = null, HOVER = 0;
  let ENGAGED = 0, LOT_RESET = 0;
  const engaged = () => ENGAGED > LOT_RESET && Date.now() - ENGAGED < 90000;
  const AUTO = {};
  const ADOPT = {};

  const css = document.createElement("style");
  css.textContent = "#autoline{display:none;font-family:'JetBrains Mono',monospace;font-size:12px;line-height:1.4;color:var(--dim);padding:4px 9px;margin-top:4px;box-sizing:border-box;min-height:42px}" +
    "@media (max-width:600px){#autoline:not(.all){max-height:66px;overflow:hidden;cursor:pointer}}body.phone #autoline:not(.all){max-height:66px;overflow:hidden;cursor:pointer}" +

    "#autoline .modes{display:inline-flex;margin-right:6px;border:1px solid var(--line);border-radius:6px;overflow:hidden;vertical-align:middle}" +
    "#autoline .modes span{cursor:pointer;padding:3px 8px;color:var(--faint)}#autoline .modes span+span{border-left:1px solid var(--line)}" +
    "#autoline .modes span.on{color:#000;background:var(--green)}#autoline .modes span.on[data-m=off]{background:var(--line);color:var(--ink)}#autoline .modes span.on[data-m=manual]{background:var(--gold)}" +
    "#autoline select{background:var(--panel2);color:var(--dim);border:1px solid var(--line);border-radius:5px;font:inherit;margin-right:6px}" +
    "#autoline .rn{cursor:pointer;border:1px solid var(--gold);color:var(--gold);border-radius:5px;padding:0 6px;margin-right:6px}#autoline .wt{color:var(--faint)}" +
    "#autoline a{color:var(--blue);cursor:pointer}#autoline .bad{color:var(--red)}#autoline .gold{color:var(--gold)}" +
    ".autobadge{display:inline-block;margin-left:6px;padding:0 5px;border-radius:4px;font-size:11px;font-weight:700;vertical-align:middle}" +
    ".autobadge.strong{background:var(--gold);color:#000}.autobadge.weak{border:1px solid var(--gold);color:var(--gold)}.card.autosug{border-color:var(--gold)}" +
    ".card.autosug{box-shadow:0 0 0 1px var(--gold)}.card.autosug.bypic{border-color:var(--blue);box-shadow:0 0 0 1px var(--blue)}.card.autosug.byboth{border-color:var(--green);box-shadow:0 0 0 1px var(--green)}" +
    ".autobadge.zh{border:1px solid var(--red);color:var(--red)}.autobadge.pic{border:1px solid var(--blue);color:var(--blue)}.autobadge.both{background:var(--green);color:#000}.autobadge.claude{border:1px solid var(--red);color:var(--red)}";
  document.head.appendChild(css);

  function lineEl() {
    let el = $("#autoline");
    if (!el) { const ls = $("#lotstrip"); if (!ls) return null; el = document.createElement("div"); el.id = "autoline"; ls.insertAdjacentElement("afterend", el); }
    return el;
  }
  function paint() {
    const el = lineEl(); if (!el || !EXT) return;
    el.style.display = "block";
    const sel = `<select id="automodel" title="model that reads the card">${Object.keys(MODELS).map((k) => `<option value="${k}"${k === STATE.model ? " selected" : ""}>${MODELS[k]}</option>`).join("")}</select>`;
    let msg = MSG;
    if (!STATE.on) msg = "reads the card on stream (experiment): manual = only when you press read, auto = every lot";
    else if (STATE.mode === "manual" && !msg) msg = document.body.classList.contains("phone") ? "tap READ for each card" : "press read (or right-click) for each card";
    else if (!STATE.hasKey) msg = '<span class="bad">add your API key on the extension\'s Options page</span>';
    else if (!msg) msg = "waiting for the next lot";
    const w = STATE.mode === "auto" && WATCH && Date.now() - WATCH.at < 30000 ? ` <span class="wt" title="what auto is doing between lots (picture change ${WATCH.mean} / ${WATCH.peak})">&middot; ${esc(WATCH.why)}</span>` : "";
    const modes = [["off", "off", "no reading"], ["manual", "manual", "reads only when you press read / right-click"], ["auto", "auto", "reads every lot by itself, plus read now"]];
    el.innerHTML = `<span class="modes" id="automodes">${modes.map(([m, l, t]) => `<span data-m="${m}" class="${STATE.mode === m ? "on" : ""}" title="${t}">${l}</span>`).join("")}</span>${STATE.on ? sel : ""}<span id="automsg">${msg}</span>${w}`;
    el.querySelectorAll("#automodes span").forEach((b) => b.onclick = () => { if (b.dataset.m !== STATE.mode) post({ type: "cardcomp-auto-config", mode: b.dataset.m }); });
    {
      const mis = el.querySelector(".langbig.mis"), rs = document.querySelector("#results"), f = rs && rs.querySelector(".card"), fc = f && typeof BY_ID !== "undefined" && BY_ID && BY_ID.get ? BY_ID.get(f.dataset.id) : null;
      const phone = document.body.classList.contains("phone");
      if (mis && fc && fc.lang === "jp" && !phone) { mis.className = "langbig"; mis.textContent = "JAPANESE"; }
      const on = !!el.querySelector(".langbig.mis") && !LANG_OFF && !phone && !!f;
      if (rs) { if (on) rs.dataset.langmis = mis.textContent; else delete rs.dataset.langmis; }
      document.body.classList.toggle("langmis", on);
    }
    paintRead();
    const zb = $("#autoline .zhauto"); if (zb && ZH_SHOWN && typeof window.zhWire === "function") window.zhWire(zb, ZH_SHOWN);
    const ms = $("#automodel"); if (ms) ms.onchange = () => post({ type: "cardcomp-auto-config", model: ms.value });
    const cl = $("#autoclaude"); if (cl && VS_FILL) cl.onclick = () => { TOUCH = ENGAGED = Date.now(); fill(VS_FILL.m, VS_FILL.r); paint(); };
    const sh = $("#autoshow"); if (sh && SHOW) sh.onclick = () => { fill(SHOW.m, SHOW.r); const a = Object.values(AUTO).find((x) => x.best && x.best.m === SHOW.m); if (a) zhBadges(a.zh); };
  }

  const queryText = (r) => [window.recogDropLevel ? window.recogDropLevel(r.name) : r.name, r.number ? r.number + (r.total ? "/" + r.total : "") : ""].filter(Boolean).join(" ");
  const VS_LANG = { en: "English", jp: "Japanese", zh: "Chinese", ko: "Korean" };
  const vsLang = (r) => { const l = String((r || {}).language || (r || {}).lang || "").toLowerCase().slice(0, 2); return l === "ja" ? "jp" : VS_LANG[l] ? l : "en"; };
  let LANG_KEY = null, LANG_OFF = false;
  function langTag(m, r, d) {
    if (document.body.classList.contains("phone")) return "";
    const lk = d.key + "|" + (d.n || 1); if (lk !== LANG_KEY) { LANG_KEY = lk; LANG_OFF = false; }
    const a = AUTO[ADOPT[d.key] || d.key], alt = a && a.best && a.best.d === d && a.altM && a.altM.r;
    if (vsLang(r) !== "jp" && !(alt && vsLang(alt) === "jp")) return "";
    const c = (m.suggestion && m.cards.find((x) => x.id === m.suggestion)) || m.cards[0];
    if (c && (c.lang || "en") !== "jp" && m.swapped) return '<span class="langbig">JAPANESE?</span> ';
    if (c && (c.lang || "en") !== "jp") return `<span class="langbig mis">\u26a0 JAPANESE CARD \u00b7 these are ${esc((VS_LANG[c.lang || "en"] || "other").toUpperCase())} prices</span>`;
    return '<span class="langbig">JAPANESE</span> ';
  }
  document.addEventListener("click", (e) => { if (e.target && e.target.closest && e.target.closest("#langbtn")) setTimeout(paint, 200); });
  document.addEventListener("input", (e) => { if (e.isTrusted && e.target && e.target.id === "q" && !LANG_OFF) { LANG_OFF = true; paint(); } }, true);
  function describe(m, r, d) {
    const read = esc(queryText(r)) + (r.rarity ? ` <span style="color:var(--faint)">${esc(r.rarity)}${r.stamp ? " · " + esc(r.stamp) : ""}</span>` : "");
    const sug = m.suggestion && m.cards.find((c) => c.id === m.suggestion);
    let what;
    if (m.kind === "foreign") what = `<span class="bad">&#9888; ${esc(m.note)}</span>`;
    else if (!sug) what = esc(m.note || "no match");
    else if ((m.kind === "exact" || m.kind === "level") && m.strength === "strong") what = `<span class="gold">&#10003; ${esc(sug.n)} &middot; ${esc(sug.s)} #${esc(sug.num)}${m.kind === "level" ? " (by its level)" : ""}</span>`;
    else if (m.kind === "sealed") what = `best guess ${esc(sug.n)} <span style="color:var(--faint)">(sealed)</span>`;
    else if (sug) what = `best guess ${esc(sug.n)} &middot; ${esc(sug.s)} #${esc(sug.num)}` + (m.kind === "near" ? " (number read one off)" : m.kind === "unique" ? " (no number read)" : m.kind === "number" ? " (by the number: the name read differs)" : m.kind === "code" ? ` (${m.np} printings share ${esc(sug.num)}: the picture picks)` : "") + (m.game === "onepiece" && m.note && /not in the catalog/.test(m.note) ? ` <span class="bad">&middot; ${esc(m.note)}</span>` : "");
    if (sug && m.printing) {
      const c = typeof CARDS !== "undefined" && CARDS.find((x) => x.id === sug.id), top = c && typeof openPrint === "function" ? openPrint(c) : c && typeof topPrint === "function" ? topPrint(c) : "";
      const pm = (k) => { const v = c && c.px && c.px[k]; return v ? (v.m != null ? v.m : v.l) || 0 : 0; };
      what += ` &middot; <b>${esc(m.printing)}</b>`;
      if (top && top !== m.printing) what += ` <span class="bad">&middot; tile bid is ${esc(top)} $${pm(top).toFixed(2)}, read ${esc(m.printing)} $${pm(m.printing).toFixed(2)}: open the card</span>`;
    }
    const t = `${d.src === "cardsight" ? "CardSight" : MODELS[Object.keys(MODELS).find((k) => (d.model || "").includes(k))] || d.model || ""} ${((d.ms || 0) / 1000).toFixed(1)}s`;
    return langTag(m, r, d) + `${d.pre ? "before start: " : d.manual ? "read now: " : ""}${d.zoom ? "zoomed " + d.zoom + "x: " : ""}read <span title="${esc(JSON.stringify(Object.assign({}, r, { why: m.why })))}">${read}</span> &rarr; ${what} <span style="color:var(--faint)">&middot; ${esc(t)}</span>${vsNote(m, d)}`;
  }
  let READING = 0;
  css.textContent += ".langbig{display:inline-block;background:#8e44d6;color:#fff;font:800 13px/1.2 inherit;letter-spacing:.05em;padding:2px 8px;border-radius:5px;margin-right:4px}" +
    ".langbig.mis{display:none}body.phone .langbig{display:none}@keyframes langpulse{from{background:#e23b3b}to{background:#ff6a5a}}" +
    "body.langmis #results{position:relative;box-shadow:0 0 0 3px #e23b3b;border-radius:8px}body.langmis.wide #results .card.open .detail{border-color:#e23b3b;box-shadow:0 0 0 3px #e23b3b}" +
    "body.langmis #results::before{content:attr(data-langmis);position:absolute;top:-3px;right:12px;z-index:6;pointer-events:none;background:#e23b3b;color:#fff;font:800 12px/1.2 inherit;letter-spacing:.05em;padding:2px 9px;border-radius:5px;animation:langpulse .6s ease-in-out infinite alternate;white-space:nowrap;max-width:calc(100% - 24px);overflow:hidden;box-sizing:border-box}";
  css.textContent += "#readbig{flex:none;align-self:stretch;width:66px;max-height:56px;overflow:hidden;border-radius:9px;border:2px solid var(--gold);background:rgba(245,179,1,.12);" +
    "color:var(--gold);font:700 12px/1 'JetBrains Mono',monospace;cursor:pointer;display:none;flex-direction:column;align-items:center;justify-content:center;gap:1px;padding:2px}" +
    "#readbig .ico{font-size:15px;line-height:1}#readbig .k{font-size:8px;font-weight:400;color:var(--dim)}#readbig:active{transform:scale(.96)}" +
    "#readbig.busy{background:var(--gold);color:#000;animation:rbpulse .8s ease-in-out infinite alternate}#readbig.busy .k{color:#000}" +
    "#readbig.bad{border-color:var(--red);color:var(--red)}@keyframes rbpulse{from{opacity:1}to{opacity:.55}}";
  function readBtn() {
    let b = $("#readbig");
    if (!b) {
      const q = $("#q"), box = q && q.parentElement, row = box && box.parentElement; if (!row) return null;
      b = document.createElement("button"); b.id = "readbig"; b.type = "button";
      b.title = "read the card on stream now. Also: right-click anywhere in CardComp, the mouse's thumb back button, or the ` key";
      b.addEventListener("click", (e) => { e.preventDefault(); readNow(); });
      row.insertBefore(b, box);
    }
    return b;
  }
  function paintRead(state) {
    const b = readBtn(); if (!b) return;
    const show = EXT && STATE.on && STATE.hasKey;
    b.style.display = show ? "flex" : "none";
    const busy = READING && Date.now() - READING < 12000;
    b.classList.toggle("busy", !!busy); b.classList.toggle("bad", state === "bad");
    b.innerHTML = busy ? '<span class="ico">&#9673;</span>reading' : state === "bad" ? '<span class="ico">!</span>retry<span class="k">right-click</span>' : '<span class="ico">&#9673;</span>read<span class="k">right-click</span>';
  }
  function readNow() {
    if (!(EXT && STATE.on && STATE.hasKey)) return;
    if (READING && Date.now() - READING < 1500) return;
    READING = window.LAST_SCAN_AT = Date.now(); MSG = "reading the card on stream..."; paint();
    post({ type: "cardcomp-auto-read" });
    setTimeout(() => { if (READING && Date.now() - READING >= 12000) { READING = 0; paintRead(); } }, 12100);
  }
  css.textContent += ".readring{position:fixed;z-index:2147483646;width:34px;height:34px;margin:-17px 0 0 -17px;border:3px solid var(--gold);border-radius:50%;" +
    "pointer-events:none;animation:readring .7s ease-out forwards}@keyframes readring{from{transform:scale(.4);opacity:1}to{transform:scale(1.6);opacity:0}}";
  function ring(x, y) { const r = document.createElement("div"); r.className = "readring"; r.style.left = x + "px"; r.style.top = y + "px"; document.body.appendChild(r); setTimeout(() => r.remove(), 750); }
  const armed = () => EXT && STATE.on && STATE.hasKey;
  const typingField = (t) => t && t.closest && t.closest("input,textarea,select,[contenteditable],#cq");
  document.addEventListener("contextmenu", (e) => {
    if (!armed() || typingField(e.target) || e.shiftKey) return;
    e.preventDefault(); ring(e.clientX, e.clientY); readNow();
  }, true);
  const thumb = (e) => e.button === 3 || e.button === 4;
  for (const ev of ["mousedown", "mouseup", "auxclick"]) document.addEventListener(ev, (e) => {
    if (!armed() || !thumb(e)) return;
    e.preventDefault(); e.stopPropagation();
    if (ev === "mouseup") { ring(e.clientX, e.clientY); readNow(); }
  }, true);
  document.addEventListener("keydown", (e) => {
    if (e.key !== "`" || e.ctrlKey || e.metaKey || e.altKey || typeof cqIsOn === "function" && cqIsOn()) return;
    if (!(EXT && STATE.on && STATE.hasKey)) return;
    e.preventDefault(); readNow();
  }, true);

  let HOLD_H = 0;
  function holdLine() { const el = $("#autoline"); if (!el || el.style.display === "none") return; el.style.minHeight = ""; const h = el.getBoundingClientRect().height; if (h > HOLD_H) HOLD_H = h; el.style.minHeight = HOLD_H + "px"; }
  function releaseLine() { HOLD_H = 0; holdLine(); }
  document.addEventListener("click", (e) => { const al = e.target && e.target.closest && e.target.closest("#autoline"); if (al && !e.target.closest("a,button,select,.modes,.zhauto,.rn,#autoshow")) { al.classList.toggle("all"); if (!al.classList.contains("all")) releaseLine(); } }, true);
  new MutationObserver(() => holdLine()).observe(document.body, { childList: true, subtree: true, characterData: true });
  function fill(m, r) {
    const q = $("#q"); if (!q || typeof render !== "function") return;
    releaseLine();
    q.value = queryText(r);
    const qc = $("#qclear"); if (qc) qc.style.display = "block";
    try { if (typeof LANG !== "undefined" && m.lang && m.lang !== LANG && typeof setLang === "function") setLang(m.lang, true); } catch (_) {}
    try { if (typeof PRINT_HINT !== "undefined") PRINT_HINT = (m.printing || "").toLowerCase(); } catch (_) {}
    render(m.cards.map((c, i) => Object.assign({}, c, { score: 1000 - i })), false, false);
    const rd = $("#read"); if (rd) rd.textContent = "";
    const st = $("#status");
    if (st) {
      st.textContent = (m.kind === "foreign" ? "⚠ " : "") + (m.cards.length ? (m.note || (m.cards.length + " match" + (m.cards.length > 1 ? "es" : ""))) : (m.note || "no match")) + " · auto";
      st.style.color = m.kind === "foreign" ? "var(--red)" : "";
      if (m.kind === "foreign") { const q = $("#q"); if (q) q.addEventListener("input", () => { st.style.color = ""; }, { once: true }); }
    }
    if (m.suggestion) {
      const el = document.querySelector(`#results .card[data-id="${CSS.escape(m.suggestion)}"]`);
      if (el) {
        el.classList.add("autosug");
        if (m.pic === "pick") el.classList.add("bypic"); else if (m.pic === "agree") el.classList.add("byboth");
        const nm = el.querySelector(".nm");
        if (nm) nm.insertAdjacentHTML("beforeend", m.strength === "strong" ? '<span class="autobadge strong">&#10003; auto</span>' :
          m.pic === "agree" ? '<span class="autobadge both">auto + picture</span>' : m.pic === "pick" ? '<span class="autobadge pic">picture</span>' : '<span class="autobadge weak">auto?</span>');
      }
    }
    if (document.activeElement === q) q.select();
  }

  function onPartial(d) {
    const at = d.capAt || d.key || 0; if (at < LATEST) return;
    const ak = ADOPT[d.key] || d.key, a = AUTO[ak];
    if (!d.manual && a && a.best) return;
    const r = d.read; if (!r || !r.name || typeof window.autoMatch !== "function") return;
    if (/^(zh|ko|other)/.test(String(r.language || ""))) return;
    if (!d.manual && (engaged() || TOUCH > at - 1500)) return;
    const m = window.autoMatch(r, { short: d.short || 0, model: d.model || "" });
    if (!m.cards.length) return;
    LATEST = Math.max(LATEST, at);
    fill(m, r);
    MSG = `${d.pre ? "before start: " : d.manual ? "read now: " : ""}reading <b>${esc(queryText(r))}</b> <span style="color:var(--faint)">&middot; ${((d.ms || 0) / 1000).toFixed(1)}s, rest coming</span>`;
    paint();
  }

  const ctxOf = (d) => ({ short: d.src === "cardsight" ? 0 : d.short || 0, model: d.model || "" });
  let VS_FILL = null;
  const nameKey = (x) => String(x || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  function judge(a) {
    const b = a.best, c = a.altM;
    if (!b || b.d.src !== "cardsight" || !c || c.forKey !== b.d.key + "|" + (b.d.n || 1)) return false;
    const was = a.vs && a.vs.v, cs = b.m.suggestion, sum = a.alt || {}, cl = sum.sug && sum.sug.id;
    if (!c.m) a.vs = { v: "none" };
    else if (cs && cl === cs) { a.vs = { v: "agree" }; if (b.m.csSure && b.m.strength !== "strong") b.m = Object.assign({}, b.m, { strength: "strong" }); }
    else if (cl && cl !== cs) a.vs = { v: "disagree", sug: sum.sug, m: c.m, r: c.r };
    else if (cs && !(sum.ids || []).includes(cs) && c.r && nameKey(c.r.name) !== nameKey((b.r || {}).name)) a.vs = { v: "disagree", name: c.r.name, m: c.m, r: c.r };
    else if (cs && !(sum.ids || []).includes(cs) && c.r && vsLang(c.r) !== vsLang(b.r)) a.vs = { v: "disagree", name: c.r.name + " in " + VS_LANG[vsLang(c.r)], m: c.m, r: c.r };
    else a.vs = { v: "unsure" };
    return was !== a.vs.v;
  }
  function vsNote(m, d) {
    if (d.src !== "cardsight") return "";
    const a = AUTO[ADOPT[d.key] || d.key]; if (!a || !a.best || a.best.d !== d) return "";
    const v = a.vs;
    if (!v) return m.csSure ? ' <span style="color:var(--faint)">&middot; sure once Claude agrees</span>' : "";
    if (v.v === "agree") return ' &middot; <span class="gold">Claude agrees</span>';
    if (v.v === "disagree") VS_FILL = { m: v.m, r: v.r };
    if (v.v === "disagree") return ` &middot; <span class="bad">&#9888; Claude reads ${v.sug ? `<b>${cardTxt(v.sug)}</b>` : `<b>${esc(v.name)}</b>`}</span> <a id="autoclaude">show Claude's</a>`;
    if (v.v === "none") return ' <span style="color:var(--faint)">&middot; Claude: no answer</span>';
    return "";
  }
  function markVs(a) {
    if (!a.vs || !a.best) return;
    const tile = (id) => id && document.querySelector(`#results .card[data-id="${CSS.escape(id)}"] .nm`);
    if (a.vs.v === "agree" && a.best.m.strength === "strong") { const t = tile(a.best.m.suggestion), w = t && t.querySelector(".autobadge.weak"); if (w) w.outerHTML = '<span class="autobadge strong">&#10003; auto</span>'; }
    if (a.vs.v === "disagree" && a.vs.sug) { const t = tile(a.vs.sug.id); if (t && !t.querySelector(".autobadge.claude")) t.insertAdjacentHTML("beforeend", '<span class="autobadge claude" title="Claude read this card">Claude</span>'); }
  }
  function repaintVs(a) {
    const bd = a.best.d; if ((bd.capAt || bd.key) < LATEST) return;
    if (a.filledAt) markVs(a);
    MSG = describe(a.best.m, a.best.r, bd) + (a.picNote || "") + (SHOW ? ' &middot; <a id="autoshow">show</a>' : "");
    paint();
  }
  function onShadow(d) {
    const ak = ADOPT[d.key] || d.key, a = AUTO[ak] = AUTO[ak] || {}, r = d.read;
    const sum = { src: d.src || "claude", model: (d.model || "").replace("claude-", ""), ms: d.ms || 0, zoom: d.zoom || 0, err: d.error || "", cs: d.cs || null };
    if (r && r.name && r.card_visible !== false && typeof window.autoMatch === "function") {
      const m = window.autoMatch(r, ctxOf(d)), sg = m.suggestion && m.cards.find((x) => x.id === m.suggestion);
      Object.assign(sum, { read: { name: r.name || "", number: r.number || "", total: r.total || "", rarity: r.rarity || "", set: r.set || "", lang: r.language || "", conf: r.confidence },
        kind: m.kind, strength: m.strength || null, sug: sg ? { id: sg.id, n: sg.n, s: sg.s, num: sg.num, r: sg.r || "" } : null, ids: m.cards.slice(0, 8).map((x) => x.id) });
      if (!a.alt || !a.alt.kind || (RANK[m.kind] || 0) >= (RANK[a.alt.kind] || 0)) { a.alt = sum; a.altM = { forKey: d.key + "|" + (d.n || 1), m, r }; }
    } else if (!a.alt) { a.alt = Object.assign(sum, { kind: r ? "no-card" : "error" }); a.altM = { forKey: d.key + "|" + (d.n || 1), m: null, r: null }; }
    if (d.src === "claude" && judge(a)) repaintVs(a);
    post({ type: "cardcomp-auto-match", key: d.key, n: d.n, shadow: true, src: sum.src, kind: sum.kind || "", strength: sum.strength || null, suggestion: sum.sug ? sum.sug.id : null, filled: false });
  }
  function onAuto(d) {
    if (d.partial) { onPartial(d); return; }
    if (d.shadow) { onShadow(d); return; }
    if (d.manual) { READING = 0; paintRead(d.error ? "bad" : ""); }
    const at = d.capAt || d.key || 0;
    LATEST = Math.max(LATEST, at);
    if (at < LATEST) return;
    const ak = ADOPT[d.key] || d.key, a = AUTO[ak] = AUTO[ak] || {};
    if (d.error) { if (!a.best) { MSG = `<span class="bad">${esc(d.error)}</span>`; paint(); } return; }
    const r = d.read;
    if (!r || r.card_visible === false || !r.name) {
      if (!a.best) { MSG = d.n === 1 ? "no card in view, looking again" : "no card in view"; paint(); }
      post({ type: "cardcomp-auto-match", key: d.key, n: d.n, kind: "no-card", filled: false });
      return;
    }
    if (typeof window.autoMatch !== "function") return;
    let m = window.autoMatch(r, ctxOf(d));
    if (d.src === "cardsight" && m.strength === "strong") m = Object.assign({}, m, { strength: "weak", csSure: true });
    const cards = m.cards.slice(0, 8).map((c) => ({ id: c.id, n: c.n, s: c.s, num: c.num, r: c.r, m: typeof bestMarket === "function" ? bestMarket(c) : 0 }));
    const zoomWorse = d.zoom && a.best && !((RANK[m.kind] || 0) > (RANK[a.best.m.kind] || 0) || (m.suggestion && !a.best.m.suggestion));
    if (zoomWorse || (!d.manual && a.best && (RANK[m.kind] || 0) < (RANK[a.best.m.kind] || 0))) {
      post({ type: "cardcomp-auto-match", key: d.key, n: d.n, kind: m.kind, strength: m.strength, suggestion: m.suggestion, printing: m.printing || "", note: m.note, why: m.why, cards, filled: false });
      return;
    }
    a.best = { m, r, d }; a.vs = null; a.picNote = "";
    judge(a); m = a.best.m;
    const touched = d.zoom ? TOUCH > (d.capAt || d.key) - 1500 : !d.manual && (engaged() || TOUCH > (d.capAt || d.key) - 1500);
    if (!touched) fill(m, r);
    a.filledAt = touched ? 0 : Date.now(); a.pic = null;
    if (!touched) markVs(a);
    askPic(d, m, a);
    askZh(d, m, a, ctxOf(d));
    if (d.manual) ENGAGED = Date.now();
    SHOW = touched ? { m, r } : null;
    MSG = describe(m, r, d) + (a.zhAsk && a.zhAsk.key === d.key ? ' &middot; <span style="color:var(--gold)">中 open the right card for its Chinese price</span>' : "") + (touched ? ' &middot; <a id="autoshow">show</a>' : "") + (a.picAsk && a.picAsk.key === d.key && !a.pic ? ' &middot; <span class="wt" id="picwait">' + picWaitTxt() + '</span>' : "");
    paint();
    post({ type: "cardcomp-auto-match", key: d.key, n: d.n, kind: m.kind, strength: m.strength, suggestion: m.suggestion, printing: m.printing || "", note: m.note, why: m.why, cards, filled: !touched });
  }

  const picUrl = (c) => c.pid ? `https://tcgplayer-cdn.tcgplayer.com/product/${c.pid}_200w.jpg` : (typeof imgOf === "function" ? imgOf(c) : "");
  function askPic(d, m, a) {
    if (m.kind === "foreign" || m.kind === "none" || m.kind === "sealed" || ((m.kind === "exact" || m.kind === "level") && m.strength === "strong")) return;
    const pool = (m.pool || m.cards).filter((c) => picUrl(c));
    if (pool.length < 2) return;
    a.picAsk = { key: d.key, n: d.n || 1 };
    if (!picExt()) return;
    post({ type: "cardcomp-auto-img", key: d.key, n: d.n || 1, cands: pool.map((c) => ({ id: c.id, u: picUrl(c) })) });
    const ask = a.picAsk;
    setTimeout(() => {
      if (a.picAsk !== ask || a.pic || !a.best || a.best.d.key !== ask.key) return;
      a.pic = { err: "no reply" };
      if ((a.best.d.capAt || a.best.d.key) >= LATEST) { MSG = describe(a.best.m, a.best.r, a.best.d) + ' &middot; <span class="bad">picture: no reply from the extension, reload it at chrome://extensions</span>'; paint(); }
    }, 12000);
  }
  const dn = (x) => String(x || "").replace(/^0+/, "");
  function askZh(d, m, a, ctx) {
    if (m.kind !== "foreign" || m.foreign !== "Chinese" || typeof window.zhLookup !== "function") return;
    const r = d.read || {}, num = dn(r.number);
    let jp = { cards: [] }; try { jp = window.autoMatch(Object.assign({}, r, { language: "jp" }), Object.assign({ noSwap: true }, ctx)); } catch (_) {}
    const hasNum = (c) => num && dn(c.num) === num;
    const nb = String(r.name || "").toLowerCase().replace(/\s+/g, " ").trim();
    const base = (c) => (typeof zhBase === "function" ? zhBase(c.n) : String(c.n || "").toLowerCase());
    const named = (c) => !!nb && (base(c) === nb || base(c).includes(nb));
    const en0 = m.pool || m.cards || [], jp0 = jp.pool || jp.cards || [];
    const anyNamed = en0.some(named) || jp0.some(named);
    const en = anyNamed ? en0.filter(named) : en0, jpc = anyNamed ? jp0.filter(named) : jp0;
    const leads = [jpc.find(hasNum), en.find(hasNum)].filter(Boolean);
    const extra = jpc.filter(hasNum).concat(en.filter(hasNum), en, jpc);
    const cands = window.zhCands(leads.length ? leads : en.slice(0, 1), extra);
    if (!cands.length) return;
    a.zhAsk = { key: d.key, at: Date.now() }; a.zh = null;
    window.ZH_LAST = { key: d.key, at: Date.now(), ids: cands.map((c) => c.id), num: String(r.number || ""), total: String(r.total || "") }; window.dispatchEvent(new Event("cardcomp-zh"));
  }
  function zhBadges(z) {
    if (!z || !z.hits) return;
    const lo = new Map(); for (const h of z.hits) if (!lo.has(h.id)) lo.set(h.id, h.p);
    for (const [id, p] of lo) {
      const nm = document.querySelector(`#results .card[data-id="${CSS.escape(id)}"] .nm`);
      if (nm && !nm.querySelector(".autobadge.zh")) nm.insertAdjacentHTML("beforeend", `<span class="autobadge zh" title="cheapest TCGplayer listing on this product that says Chinese">CN $${(+p).toFixed(2)}</span>`);
    }
  }
  let ZH_SHOWN = null;
  const zhLog = (z) => { if (!z || !z.ok) return null; const s = window.zhSummary(z.hits);
    return { n: z.hits.length, est: s ? +s.est.toFixed(2) : null, low: s ? s.all : [], id: (z.hits[0] || {}).id || null, checked: z.checked, ids: z.ids }; };
  function onZh(key, res) {
    const ak = ADOPT[key] || key, a = AUTO[ak];
    if (!a || !a.best) return;
    a.zh = res;
    zhBadges(res);
    if (window.ZH_LAST && window.ZH_LAST.key === key) { window.ZH_LAST = Object.assign({}, window.ZH_LAST, { at: Date.now(), ids: res.ids || window.ZH_LAST.ids, res }); window.dispatchEvent(new Event("cardcomp-zh")); }
    const bd = a.best.d; if ((bd.capAt || bd.key) < LATEST) return;
    ZH_SHOWN = res;
    MSG = describe(a.best.m, a.best.r, bd) + '<div class="zhauto" style="margin-top:3px">' + window.zhHTML(res, { compact: true }) + "</div>";
    paint();
  }
  const picExt = () => { const v = String(STATE.ver || "").split(".").map(Number); return v.length > 1 && (v[0] > 0 || v[1] >= 7); };
  const picWaitTxt = () => picExt() ? "picture: matching..." : '<span class="bad">picture match needs extension 0.7: reload it at chrome://extensions</span>';
  const cardTxt = (c) => c ? `${esc(c.n)} &middot; ${esc(c.s)} #${esc(c.num)}` : "";
  function onPic(d) {
    const ak = ADOPT[d.key] || d.key, a = AUTO[ak];
    if (!a || !a.best || !a.picAsk || a.picAsk.key !== d.key || (d.cands != null && a.picAsk.n !== (d.n || 1))) return;
    const { m, r } = a.best, bd = a.best.d;
    if (!d.ok) { a.pic = { err: d.why || "failed" }; MSG = describe(m, r, bd) + ` <span style="color:var(--faint)">&middot; picture: ${esc(d.why || "failed")}</span>`; paint(); return; }
    const v = d.v, S = new Map(d.ranked.map((x) => [x.id, x.s])), grp = new Set(v.group), pool = m.pool || m.cards;
    const ti = new Map(pool.map((c, i) => [c.id, i])), sc = (c) => (S.has(c.id) ? S.get(c.id) : -9);
    const textSug = m.suggestion, numPick = !!(textSug && (m.kind === "exact" || m.kind === "near" || m.kind === "level"));
    let ordered = pool.slice().sort((x, y) => (grp.has(y.id) - grp.has(x.id)) || (grp.has(x.id) ? ti.get(x.id) - ti.get(y.id) : sc(y) - sc(x)));
    let sug = textSug, pic = "unsure";
    if (v.sure) {
      const inGrp = !!(textSug && grp.has(textSug));
      if (numPick && !inGrp) pic = "disagree";
      else { sug = inGrp ? textSug : ordered[0].id; pic = inGrp ? "agree" : "pick"; }
    }
    const t0 = !v.sure && !numPick && m.cards[0];
    if (t0 && ordered[0] && ordered[0].id !== t0.id) ordered = [ordered[0], t0].concat(ordered.slice(1).filter((c) => c.id !== t0.id));
    if (sug && (numPick || !ordered.slice(0, 16).some((c) => c.id === sug))) ordered = [pool.find((c) => c.id === sug)].concat(ordered.filter((c) => c.id !== sug));
    const m2 = Object.assign({}, m, { cards: ordered.slice(0, 16), suggestion: sug, pic });
    const topC = pool.find((c) => c.id === v.top);
    a.pic = { top: v.top, s: v.s, sure: v.sure, next: v.next, ns: v.ns, group: v.group.slice(0, 4), sug, pic, pics: d.pics, box: d.box, ms: d.ms };
    const tip = esc(`picture ${v.s} vs next different ${v.ns == null ? "none" : v.ns} · ${d.pics} pictures · ${d.ms} ms${d.box ? "" : " · whole frame"}`);
    const note = pic === "pick" ? `picture: <b>${cardTxt(topC)}</b>` : pic === "agree" ? "picture agrees" :
      pic === "disagree" ? `<span class="bad">picture looks like ${cardTxt(topC)}</span>` : "picture unsure, sorted by likeness";
    const fresh = (bd.capAt || bd.key) >= LATEST, canFill = fresh && a.filledAt && TOUCH < a.filledAt && HOVER < a.filledAt;
    if (canFill) { fill(m2, r); a.filledAt = Date.now(); SHOW = null; }
    else if (fresh) SHOW = { m: m2, r };
    if (!fresh) return;
    a.best.m = Object.assign({}, m2, { strength: a.best.m.strength });
    a.picNote = ` &middot; <span title="${tip}">${note}</span>`;
    if (canFill) markVs(a);
    MSG = describe(a.best.m, r, bd) + a.picNote + (!canFill ? ' &middot; <a id="autoshow">show</a>' : "");
    paint();
  }

  let LAST_END = 0, PREV_END = 0;
  window.recogLotDone = (rec) => {
    let key = rec && rec.startedAt; if (!key) return;
    if (!AUTO[key]) {
      const to = rec.at || Date.now();
      key = Object.keys(AUTO).map(Number).filter((k) => AUTO[k].best && k > PREV_END && k <= to).sort((a, b) => b - a)[0];
      if (!key) return;
    }
    const c = rec.card || null, b = AUTO[key].best;
    if (b) try {
      const sg = b.m.suggestion && b.m.cards.find((x) => x.id === b.m.suggestion), rd = b.r || {};
      rec.recog = { at: +key || 0, src: b.d.src || "claude", model: (b.d.model || "").replace("claude-", ""), ms: b.d.ms || 0, pre: !!b.d.pre, manual: !!b.d.manual, zoom: b.d.zoom || 0, short: b.d.short || 0,
        read: { name: rd.name || "", number: rd.number || "", total: rd.total || "", rarity: rd.rarity || "", finish: rd.finish || "", stamp: rd.stamp || "", set: rd.set || "", lang: rd.language || "", conf: rd.confidence },
        kind: b.m.kind, strength: b.m.strength || null, printing: b.m.printing || "",
        sug: sg ? { id: sg.id, n: sg.n, s: sg.s, num: sg.num, r: sg.r || "" } : null, ids: b.m.cards.slice(0, 8).map((x) => x.id),
        pic: AUTO[key].pic || null, zh: zhLog(AUTO[key].zh), cs: b.d.cs || null, alt: AUTO[key].alt || null, vs: AUTO[key].vs ? AUTO[key].vs.v : "" };
    } catch (_) {}
    post({ type: "cardcomp-auto-outcome", key, outcome: { card: c ? { id: c.id, n: c.n, s: c.s, num: c.num, r: c.r || "", label: c.label, cond: c.cond, printing: c.printing || "", multi: !!c.multi, myMax: c.myMax || null } : null, placedMax: rec.placedMax != null ? rec.placedMax : null,
      final: rec.final, winner: rec.winner || "", me: !!rec.me, bids: rec.bids, title: rec.title || "", at: rec.at || Date.now() } });
    delete AUTO[key];
    for (const k of Object.keys(AUTO)) if (+k < Date.now() - 15 * 60e3) delete AUTO[k];
  };

  document.addEventListener("input", (e) => { if (e.target && e.target.id === "q") { TOUCH = ENGAGED = Date.now(); releaseLine(); } }, true);
  document.addEventListener("pointermove", (e) => { if (e.target && e.target.closest && e.target.closest("#results")) HOVER = Date.now(); }, true);
  document.addEventListener("pointerdown", (e) => { if (e.target && e.target.closest && e.target.closest("#results,#sug")) TOUCH = ENGAGED = Date.now(); }, true);
  const postGame = () => { try { if (EXT && typeof GAME !== "undefined") post({ type: "cardcomp-auto-config", game: GAME }); } catch (_) {} };
  window.addEventListener("cardcomp-game", postGame);
  window.addEventListener("message", (e) => {
    const d = e.data; if (!d || typeof d.type !== "string" || !fromExt(e)) return;
    if (d.type === "cardcomp-lot-end") { LOT_RESET = Date.now(); if (!(d.rec && d.rec.empty)) { PREV_END = LAST_END; LAST_END = Date.now(); } return; }
    if (d.type === "cardcomp-ext-ready") { EXT = true; post({ type: "cardcomp-auto-hello" }); postGame(); paint(); }
    else if (d.type === "cardcomp-auto-state") { EXT = true; const m0 = STATE.mode; STATE = { on: !!d.on, mode: d.mode || (d.on ? "auto" : "off"), model: d.model || "sonnet", hasKey: !!d.hasKey, ver: d.ver || "" }; if (!STATE.on || STATE.mode !== m0) MSG = ""; paint(); }
    else if (d.type === "cardcomp-auto") { EXT = true; if (STATE.on) onAuto(d); }
    else if (d.type === "cardcomp-auto-watch") { WATCH = { why: d.phase === "watching" || d.phase === "live" || d.phase === "paused" || d.phase === "off" ? d.why : d.phase, mean: d.mean, peak: d.peak, at: Date.now() }; if (STATE.mode === "auto") { const m = $("#autoline .wt"); if (m) m.innerHTML = "&middot; " + esc(WATCH.why); else paint(); } }
    else if (d.type === "cardcomp-auto-img-ack") onPic(d);
    else if (d.type === "cardcomp-auto-zh-ack") onZh(d);
    else if (d.type === "cardcomp-auto-readack" && !d.ok) { READING = 0; MSG = `<span class="bad">read now: ${esc(d.why || "failed")}</span>`; paint(); paintRead("bad"); }
    else if (d.type === "cardcomp-auto-adopt") {
      ADOPT[d.from] = d.to;
      if (AUTO[d.from]) { AUTO[d.to] = AUTO[d.from]; delete AUTO[d.from]; }
    }
  });
})();
