
let pending = null;
const ARM_MS = 120000;

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== "cardcomp-bid") return;
  const amt = String(Math.max(0, Math.floor(Number(msg.amount) || 0)));
  if (amt === "0") { reply({ ok: false, why: "no amount" }); return; }
  let now0 = null; try { now0 = readLot(); } catch (_) {}
  const st0 = now0 || lotLastState;
  if (st0 && (st0.ended || st0.waiting)) {
    toast(`Lot already sold. $${amt}${msg.name ? " for " + msg.name : ""} was not entered.`, "wait");
    reply({ ok: false, why: "sold" });
    return;
  }
  pending = { amt, name: msg.name || "", at: Date.now(), e: econ(msg) };
  const min0 = minBid();
  if (min0 != null && +amt < min0) {
    toast(`Pass: your max $${amt}${pending.name ? " for " + pending.name : ""} is under the next bid $${min0}.`, "bad");
    pending = null;
    reply({ ok: false, why: "under", min: min0 });
    return;
  }
  take(pending).then((how) => {
    setTimeout(() => {
      const min = minBid();
      if (min != null && +amt < min) {
        toast(`Pass: your max $${amt}${pending && pending.name ? " for " + pending.name : ""} is under the next bid $${min}.`, "bad");
        reply({ ok: false, why: "under", min });
      } else reply({ ok: true, how });
    }, 200);
  });
  return true;
});
function minBid() {
  for (const el of document.querySelectorAll("*")) {
    if (el.children.length) continue;
    const m = /enter an amount of \$([\d,]+) or more/i.exec(el.textContent || "");
    if (m) return +m[1].replace(/,/g, "");
  }
  return lotLastState && lotLastState.next != null && !lotLastState.ended ? lotLastState.next : null;
}

async function take(p) {
  let inp = findBidInput();
  if (inp) { fill(inp, p); return "filled"; }
  const btn = findCustomButton();
  if (btn) {
    btn.click();
    inp = await waitFor(findBidInput, 2500);
    if (inp) { fill(inp, p); return "opened+filled"; }
  }
  toast(`$${p.amt} ready${p.name ? " for " + p.name : ""}. Tap Whatnot's Custom bid box.`, "wait");
  return "armed";
}

document.addEventListener("focusin", (e) => {
  if (!pending || Date.now() - pending.at > ARM_MS) return;
  const el = e.target;
  if (!(el instanceof HTMLInputElement) || isChat(el) || pbInput(el)) return;
  if (el.dataset.cardcompFilled === pending.amt) return;
  const p = pending; setTimeout(() => { if (pending === p) fill(el, p); }, 0);
}, true);

function visible(el) {
  if (!el || !el.isConnected) return false;
  const r = el.getBoundingClientRect();
  if (r.width < 20 || r.height < 10) return false;
  const cs = getComputedStyle(el);
  return cs.visibility !== "hidden" && cs.display !== "none";
}
function text(el) { return ((el.getAttribute("aria-label") || "") + " " + (el.placeholder || "") + " " + (el.name || "") + " " + (el.id || "")).toLowerCase(); }
function isChat(el) { return /chat|message|comment|search|say something|email|password|code/i.test(text(el)); }

const pbInput = (el) => typeof pbOwns === "function" && pbOwns(el);

function findBidInput() {
  const inputs = [...document.querySelectorAll("input")].filter((el) => visible(el) && !el.disabled && !el.readOnly && !isChat(el) && !pbInput(el));
  let best = null, bestScore = 0;
  for (const el of inputs) {
    const t = text(el), type = (el.type || "text").toLowerCase(), im = (el.inputMode || "").toLowerCase();
    if (!["text", "number", "tel", ""].includes(type)) continue;
    let s = 0;
    if (/bid|amount|max/.test(t)) s += 5;
    if (/\$/.test(el.placeholder || "") || /^\$?\s*\d*$/.test(el.value || "")) s += 1;
    if (type === "number" || im === "decimal" || im === "numeric") s += 3;
    if (el.closest("[role=dialog],[aria-modal=true]")) s += 2;
    if (s > bestScore) { bestScore = s; best = el; }
  }
  return bestScore >= 3 ? best : null;
}

function findCustomButton() {
  const els = [...document.querySelectorAll("button,[role=button],a")].filter(visible);
  return els.find((el) => /^\s*custom(\s+bid)?\s*$/i.test(el.textContent || "")) ||
         els.find((el) => /custom\s+bid/i.test(el.textContent || "") && (el.textContent || "").trim().length < 30) || null;
}

function waitFor(fn, ms) {
  return new Promise((res) => {
    const t0 = Date.now();
    const tick = () => { const v = fn(); if (v) return res(v); if (Date.now() - t0 > ms) return res(null); setTimeout(tick, 100); };
    tick();
  });
}

function fill(el, p) {
  const v = p.amt;
  el.focus();
  try { el.select(); } catch (_) {}
  let ok = false;
  try { ok = document.execCommand("insertText", false, v) && el.value === v; } catch (_) {}
  if (!ok) {
    const proto = Object.getPrototypeOf(el);
    const desc = Object.getOwnPropertyDescriptor(proto, "value") || Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value");
    desc.set.call(el, "");
    el.dispatchEvent(new Event("input", { bubbles: true }));
    desc.set.call(el, v);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }
  el.dataset.cardcompFilled = v;
  const landed = el.value.replace(/[^0-9]/g, "") === v;
  const r0 = landed ? readOf(+v, p.e) : null;
  toast(landed ? `$${v} entered${p.name ? " for " + p.name : ""}${r0 ? " (" + r0.txt + ")" : ""}. Place the bid when ready.` : `Could not enter $${v}. Type it: ${v}`, landed ? "ok" : "bad");
  if (landed) { pending = null; if (p.e) readShow(el, p.e); }
}

function econ(msg) {
  const m = Number(msg.mkt), n = Number(msg.np);
  return isFinite(m) && isFinite(n) && m > 0 && m < 1e6 && Math.abs(n) < 1e6 ? { mkt: m, np: n } : null;
}
function readOf(v, e) {
  if (!(v > 0) || !e) return null;
  const pm = Math.round(v / e.mkt * 100), net = e.np - v, nm = Math.round(net / v * 100);
  return { pm, net, nm, txt: `${pm}% of mkt, ${nm > 0 ? "+" : nm < 0 ? "−" : ""}${Math.abs(nm)}% net` };
}
let rdBox = null, rdState = null, rdTimer = null;
function readShow(el, e, pre) {
  if (!rdBox) {
    rdBox = document.createElement("div");
    rdBox.style.cssText = "position:fixed;z-index:2147483646;pointer-events:none;padding:3px 8px;border-radius:6px;background:rgba(11,13,16,.92);" +
      "font:600 12px/1.3 system-ui,sans-serif;color:#e8ecf1;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,.35);display:none";
    document.documentElement.appendChild(rdBox);
  }
  if (rdState && rdState.el !== el) rdState.el.removeEventListener("input", readPaint);
  rdState = { el, e, lot, pre };
  el.addEventListener("input", readPaint);
  clearInterval(rdTimer); rdTimer = setInterval(readPaint, 400);
  readPaint();
}
function readHide() { if (rdBox) rdBox.style.display = "none"; if (rdState) rdState.el.removeEventListener("input", readPaint); rdState = null; clearInterval(rdTimer); }
function readPaint() {
  const s = rdState; if (!s) return readHide();
  const st = lotLastState;
  if (!s.el.isConnected || !visible(s.el) || (!s.pre && (s.lot !== lot || (lot && lot.ended) || (st && (st.ended || st.waiting))))) return readHide();
  const o = readOf(parseFloat(String(s.el.value).replace(/[^0-9.]/g, "")), s.e);
  if (!o) { rdBox.style.display = "none"; return; }
  rdBox.textContent = "";
  const a = document.createElement("span"); a.textContent = o.pm + "% mkt · ";
  const b = document.createElement("span"); b.textContent = `${o.nm > 0 ? "+" : o.nm < 0 ? "−" : ""}${Math.abs(o.nm)}% net (${o.net >= 0 ? "+" : "−"}$${Math.abs(o.net).toFixed(2)})`;
  b.style.color = o.net > 0.005 ? "#5fd6a0" : o.net < -0.005 ? "#ff6b6b" : "#c9d1da";
  rdBox.append(a, b);
  rdBox.style.display = "block";
  const r = s.el.getBoundingClientRect(), w = rdBox.offsetWidth || 160, h = rdBox.offsetHeight || 22;
  if (r.width >= w + 70) {
    rdBox.style.left = Math.round(r.right - w - 6) + "px"; rdBox.style.top = Math.round(r.top + (r.height - h) / 2) + "px";
  } else {
    rdBox.style.left = Math.max(4, Math.round(r.left)) + "px"; rdBox.style.top = Math.round(r.top - h - 4 >= 4 ? r.top - h - 4 : r.bottom + 4) + "px";
  }
}

let toastEl = null, toastTimer = null;
function toast(msg, kind, sticky) {
  if (!toastEl) {
    toastEl = document.createElement("div");
    toastEl.style.cssText = "position:fixed;top:12px;left:50%;transform:translateX(-50%);z-index:2147483647;padding:8px 14px;border-radius:8px;" +
      "font:600 14px/1.3 system-ui,sans-serif;color:#0b0d10;box-shadow:0 4px 16px rgba(0,0,0,.4);pointer-events:none;max-width:80vw";
    document.documentElement.appendChild(toastEl);
  }
  toastEl.textContent = "CardComp: " + msg;
  toastEl.style.background = kind === "ok" ? "#5fd6a0" : kind === "bad" ? "#ff6b6b" : "#f5b301";
  toastEl.style.display = "block";
  clearTimeout(toastTimer);
  if (!sticky) toastTimer = setTimeout(() => { toastEl.style.display = "none"; }, kind === "wait" ? 8000 : 3500);
}

const LOT_RX = {
  bids: /(\d+)\s+bids?\b/i, money: /^\$\s?([\d,]+(?:\.\d{2})?)$/, timer: /^\d{1,2}:\d{2}$/,
  ship: /shipping is (?:\$([\d.]+)|(free))/i, win: /^(\S+)\s+is\s+winning!?$/i, winTail: /^is\s+winning!?$/i,
  me: /you(?:'re| are)\s+winning/i, next: /^bid:?\s*\$([\d,]+)/i, sold: /^sold to\s+(\S+)|^(\S+)\s+won\b/i, meWon: /^you won/i,
  joined: /^(\S+)\s+joined\b/i, giveaway: /giveaway with (\d+) entr/i, viewers: /^\d{1,6}$/,
  skip: /shipping|\bbids?$|^\$\s?[\d,.]+$|^\d{1,2}:\d{2}$|winning|^won!?$|won the auction|^you won|^\S+\s+is$|^sold$|^qty\.|^bid\b|^custom|^follow(ing)?$|^awaiting next item|^pre-bid|^max bid|^set max/i
};
const members = new Map();
function seen(user, how) {
  if (!user || user.length > 32 || user === "me") return;
  const m = members.get(user) || { first: Date.now(), last: 0, joins: 0, leads: 0, chats: 0, lastJoin: 0 };
  if (how === "joins" && Date.now() - m.lastJoin < 5 * 60000) { m.last = Date.now(); return; }
  if (how === "joins") m.lastJoin = Date.now();
  m.last = Date.now(); m[how]++; members.set(user, m);
}
function roomSnapshot() { const cut = Date.now() - 30 * 60000, now = Date.now(); const out = {}; for (const [u, m] of members) if (m.last >= cut) out[u] = { leads: m.leads, joins: m.joins, chats: m.chats, min: Math.round((now - m.first) / 60000), ago: Math.round((now - m.last) / 60000) }; return out; }
const chatSeen = new WeakSet();
function chatRootEl() {
  const box = document.querySelector('[data-testid="chat-input"],input[placeholder^="Say something" i],textarea[placeholder^="Say something" i]');
  if (!box || !box.parentElement) return null;
  let root = box.parentElement;
  for (let i = 0; i < 6 && root.parentElement; i++) { if (root.querySelectorAll("*").length > 60) break; root = root.parentElement; }
  return root;
}
function readChat() {
  const root = chatRootEl();
  if (!root) return;
  const ls = leaves(root);
  for (let i = 0; i + 1 < ls.length; i++) {
    const u = ls[i].textContent.trim(), next = ls[i + 1].textContent.trim();
    if (!userLike(u) || chatSeen.has(ls[i + 1])) continue;
    if (/^joined\b/i.test(next)) { chatSeen.add(ls[i + 1]); seen(u, "joins"); i++; }
    else if (next.length && !userLike(next) && ls[i].getBoundingClientRect().left <= ls[i + 1].getBoundingClientRect().left + 4) { chatSeen.add(ls[i + 1]); seen(u, "chats"); i++; }
  }
}
const textShown = (el) => { const r = el.getBoundingClientRect(); if (r.width <= 0 || r.height <= 0) return false; const cs = getComputedStyle(el); return cs.visibility !== "hidden" && cs.display !== "none"; };
const leaves = (root) => [...root.querySelectorAll("*")].filter((el) => el.children.length === 0 && (el.textContent || "").trim().length && textShown(el));
function ownTexts(root) {
  const out = [];
  for (const el of [root, ...root.querySelectorAll("*")]) {
    let t = ""; for (const n of el.childNodes) if (n.nodeType === 3) t += n.nodeValue;
    t = t.replace(/\s+/g, " ").trim();
    if (t && textShown(el)) out.push({ el, t });
  }
  return out;
}
const NOT_NAME = /^(entries|giveaway|follow|following|custom|chat|watching|shop|bid|bids|sold|winning|won|joined|pre-bid|products)$/i;
const userLike = (s) => /^[A-Za-z0-9_.-]{2,32}$/.test(s || "") && /[A-Za-z]/.test(s) && !NOT_NAME.test(s);
const NOT_WINNER = /^(i|it|we|he|she|they|you|me|my|who|someone|somebody|nobody|everyone|finally|just|already|never|also|still|and|but|so|lol|omg|yay|yes|no|nice|wow|bro|dude|guess|almost|actually|totally)$/i;
const winnerLike = (s) => userLike(s) && s.length >= 3 && !NOT_WINNER.test(s);
const GIVEAWAY_RX = /^(selecting winner|giveaway winner|randomizing spot\b)|won the giveaway/i;
const GIVEAWAY_TXT = /giveaway|randomizing spot|selecting winner/i;
const near = (a, b) => { for (let x = a, i = 0; i < 4 && x; i++, x = x.parentElement) if (x.contains(b)) return true; return false; };
const SELLER_AT = new Map();
function sellerName(all) {
  const path = location.pathname, known = SELLER_AT.get(path);
  if (known) return known;
  const pick = (i, back) => { for (let j = i - 1; j >= Math.max(0, i - back); j--) if (userLike(all[j].t) && !isMe(all[j].t) && near(all[j].el, all[i].el)) return all[j].t; return ""; };
  let u = "";
  for (let i = 0; i < all.length && !u; i++) if (/^follow(ing)?$/i.test(all[i].t)) u = pick(i, 4);
  for (let i = 0; i < all.length && !u; i++) if (/^★?\s*[0-5]\.\d$/.test(all[i].t)) { const r = all[i].el.getBoundingClientRect(); if (r.top < 200) u = pick(i, 3); }
  if (u) SELLER_AT.set(path, u);
  return u;
}
let ME = "";
try { chrome.storage.local.get("wnUser", (r) => { ME = String((r && r.wnUser) || "").trim().toLowerCase(); }); } catch (_) {}
const isMe = (u) => !!ME && String(u || "").trim().toLowerCase() === ME;
const COND_TXT = { "near mint": "NM", "lightly played": "LP", "moderately played": "MP", "heavily played": "HP", "damaged": "DMG" };
const COND_WORD = { light: "LP", lightly: "LP", moderate: "MP", moderately: "MP", heavy: "HP", heavily: "HP", damaged: "DMG" };
function condOf(sub) {
  const s = (String(sub || "").split(/[·∙•|]/)[0] || "").trim().toLowerCase();
  if (COND_TXT[s]) return COND_TXT[s];
  const w = s.split(/\s+/);
  if (w.length > 3) return "";
  if (w[0] === "near" && w[1] === "mint") return "NM";
  return COND_WORD[w[0]] || "";
}
let lastRow = null;
chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg || msg.type !== "cardcomp-snapshot") return;
  let root = lastRow; for (let i = 0; i < 2 && root && root.parentElement; i++) root = root.parentElement;
  let html = "";
  if (root) {
    const c = root.cloneNode(true);
    c.querySelectorAll("script,style,path,img,video,canvas").forEach((e) => e.remove());
    c.querySelectorAll("*").forEach((e) => { for (const at of [...e.attributes]) if (!/^(class|role|aria-label|data-testid|href)$/.test(at.name)) e.removeAttribute(at.name); });
    html = c.outerHTML.replace(/\s+/g, " ").slice(0, 20000);
  }
  let st = {}; try { st = readLot(); } catch (_) {}
  reply({ ok: true, snap: { at: new Date().toISOString(), url: location.href, read: { title: st.title, sub: st.sub, cur: st.cur, bids: st.bids, timer: st.timer, lead: st.lead, seller: st.seller, sold: st.sold }, texts: root ? ownTexts(root).map((x) => x.t).slice(0, 80) : [], html } });
});
function readLot() {
  const all = ownTexts(document.body);
  const st = { title: "", sub: "", cond: "", cur: null, next: null, bids: null, timer: "", lead: "", me: false, ship: null, sold: "", ended: false, waiting: false, seller: sellerName(all), url: location.href, viewers: null, giveaway: null };
  const bareMoney = (el) => LOT_RX.money.test(el.textContent.trim()) && !el.closest("button");
  let card = null, bidsEl = null, best = -99;
  for (const b of all.filter((x) => LOT_RX.bids.test(x.t)).map((x) => x.el)) {
    let row = null; for (let el = b.parentElement, i = 0; i < 8 && el; i++, el = el.parentElement) { if ((el.textContent || "").length > 800) break; if (leaves(el).some(bareMoney)) { row = el; break; } }
    const t = (row || b.parentElement || b).textContent || "";
    const score = (/shipping is/i.test(t) ? 3 : 0) + (/\d{1,2}:\d{2}|\bsold\b/i.test(t) ? 3 : 0) + (row ? 1 : 0) - (/qty\.|pre-bid/i.test(t) ? 6 : 0);
    if (score > best) { best = score; card = row; bidsEl = b; }
  }
  if (best < 0) { card = null; bidsEl = null; }
  if (!card && bidsEl) card = bidsEl.parentElement && bidsEl.parentElement.parentElement;
  lastRow = card;
  const inBtn = (el) => { const b = el.closest("button"); return !!b && !(bidsEl && b.contains(bidsEl)); };
  const texts = [];
  for (const { el, t } of (card ? ownTexts(card) : [])) {
    let m;
    if ((m = LOT_RX.bids.exec(t))) st.bids = +m[1];
    else if (LOT_RX.money.test(t) && !el.closest("button")) { if (st.cur == null) st.cur = parseFloat(LOT_RX.money.exec(t)[1].replace(/,/g, "")); }
    else if (LOT_RX.timer.test(t)) st.timer = t;
    else if ((m = LOT_RX.ship.exec(t))) st.ship = m[2] ? 0 : parseFloat(m[1]);
    else if (/^sold$/i.test(t)) st.ended = true;
    else if (t.length > 1 && t.length < 120 && /[A-Za-z0-9]/.test(t) && !LOT_RX.skip.test(t) && !inBtn(el)) texts.push(t);
  }
  for (let up = card && card.parentElement, k = 0; !texts.length && up && k < 2; up = up.parentElement, k++)
    for (const { el, t } of ownTexts(up)) if (!card.contains(el) && /\s/.test(t) && t.length < 120 && /[A-Za-z]/.test(t) && !LOT_RX.skip.test(t) && !el.closest("button")) texts.push(t);
  st.title = texts[0] || ""; st.sub = texts[1] || "";
  const tEl = document.querySelector('[data-testid="show-product-title"]');
  if (tEl && textShown(tEl) && tEl.textContent.trim()) {
    st.title = tEl.textContent.replace(/\s+/g, " ").trim().slice(0, 119);
    const nx = tEl.nextElementSibling, sub = nx && nx.textContent.replace(/\s+/g, " ").trim();
    if (sub && !LOT_RX.bids.test(sub)) st.sub = sub.slice(0, 119);
  }
  st.cond = condOf(st.sub);
  st.giveawayScreen = GIVEAWAY_RX.test(st.title) || GIVEAWAY_RX.test(st.sub);
  const cRoot = chatRootEl();
  const cRootOK = !!cRoot && !(card && cRoot.contains(card)) && !(bidsEl && cRoot.contains(bidsEl)) && !cRoot.querySelector("video");
  const inChat = (el) => !!el.closest('[data-testid="chat-message"]') || (cRootOK && cRoot.contains(el));
  let wonBy = "", meWon = false, wonUser = "";
  for (let i = 0; i < all.length; i++) {
    const t = all[i].t; let m;
    if (inChat(all[i].el) || GIVEAWAY_TXT.test(t)) {
      if ((m = LOT_RX.joined.exec(t)) && userLike(m[1])) { if (!chatSeen.has(all[i].el)) { chatSeen.add(all[i].el); seen(m[1], "joins"); } }
      else if ((m = LOT_RX.giveaway.exec(t))) st.giveaway = +m[1];
      continue;
    }
    const prev = i > 0 && near(all[i].el, all[i - 1].el) && !inChat(all[i - 1].el) ? all[i - 1].t : "";
    if (LOT_RX.me.test(t)) st.me = true;
    else if ((m = LOT_RX.win.exec(t))) st.lead = m[1];
    else if (LOT_RX.winTail.test(t) && userLike(prev)) st.lead = prev;
    else if (/^winning!?$/i.test(t) && (m = /^(\S+)\s+is$/i.exec(prev)) && userLike(m[1])) st.lead = m[1];
    else if (/^won!?$/i.test(t) && winnerLike(prev)) { wonBy = prev; wonUser = prev; }
    else if (/^awaiting next item$/i.test(t)) st.waiting = true;
    else if ((m = /^max bid added:?\s*\$([\d,]+)/i.exec(t))) st.placedMax = +m[1].replace(/,/g, "");
    else if ((m = LOT_RX.next.exec(t)) && all[i].el.closest("button,[role=button]")) st.next = parseFloat(m[1].replace(/,/g, ""));
    else if (LOT_RX.meWon.test(t)) { meWon = true; st.me = true; }
    else if ((m = LOT_RX.sold.exec(t))) { if (winnerLike(m[1] || m[2])) wonBy = wonBy || m[1] || m[2]; }
    else if ((m = LOT_RX.joined.exec(t)) && userLike(m[1])) { if (!chatSeen.has(all[i].el)) { chatSeen.add(all[i].el); seen(m[1], "joins"); } }
    else if ((m = LOT_RX.giveaway.exec(t))) st.giveaway = +m[1];
    else if (/^entries$/i.test(t) && /^\d{1,6}$/.test(prev)) st.giveaway = +prev;
    else if (st.viewers == null && LOT_RX.viewers.test(t) && !(card && card.contains(all[i].el))) {
      const r = all[i].el.getBoundingClientRect(); if (r.top < 220 && r.top >= 0) st.viewers = +t;
    }
  }
  if (isMe(st.lead)) st.me = true;
  if (meWon && wonUser && !ME && lot && (lot.leaders.has(wonUser) || lot.lastLead === wonUser || st.lead === wonUser)) { ME = wonUser.toLowerCase(); try { chrome.storage.local.set({ wnUser: wonUser }); } catch (_) {} }
  if (meWon) wonBy = "me";
  if (wonBy || st.ended) { st.ended = true; st.sold = (wonBy && wonBy !== "me" && isMe(wonBy)) ? "me" : (wonBy || "?"); if (st.sold === "me") st.me = true; }
  return st;
}
let lotLast = "", lot = null;
let orphan = false;
function orphaned() {
  if (orphan) return true;
  let gone = false; try { gone = !chrome.runtime || !chrome.runtime.id; } catch (_) { gone = true; }
  if (gone) markOrphan();
  return orphan;
}
function markOrphan() {
  if (orphan) return;
  orphan = true;
  try { lotObserver.disconnect(); } catch (_) {}
  try { clearInterval(lotIv); } catch (_) {}
  toast("CardComp extension updated: reload this tab to keep logging", "bad", true);
}
function sendApp(msg) {
  if (orphaned()) return;
  try { chrome.runtime.sendMessage(msg, () => chrome.runtime.lastError); }
  catch (e) { if (/context invalidated/i.test((e && e.message) || "") || orphaned()) markOrphan(); }
}
function endLot(st) {
  if (!lot || lot.ended) return;
  lot.ended = true;
  if (st.cur == null && st.bids == null) { sendApp({ type: "cardcomp-lot-end", rec: { empty: true, at: Date.now() } }); return; }
  sendApp({ type: "cardcomp-lot-end", rec: {
    v: 3, title: lot.title, sub: st.sub || lot.sub, sellerCond: st.cond || lot.cond, start: lot.start, final: st.cur, bids: st.bids,
    winner: st.sold && st.sold !== "me" && st.sold !== "?" ? st.sold : (st.me ? "me" : (st.lead || lot.lastLead || "")), me: !!(st.me || st.sold === "me"),
    sold: !!st.ended,
    iLed: lot.iLed,
    placedMax: lot.placedMax != null ? lot.placedMax : null,
    prebid: lot.prebid != null ? lot.prebid : null,
    leaders: [...lot.leaders], hist: lot.hist,
    ship: st.ship, seller: st.seller, url: st.url, viewers: st.viewers, viewers0: lot.viewers0, giveaway: st.giveaway,
    room: roomSnapshot(), startedAt: lot.startedAt, at: Date.now(), hour: new Date().getHours(), dow: new Date().getDay()
  } });
}
const secs = (t) => { const m = /^(\d{1,2}):(\d{2})$/.exec(t || ""); return m ? +m[1] * 60 + +m[2] : null; };
function lotTick() {
  try { readChat(); } catch (_) {}
  let st; try { st = readLot(); } catch (_) { return; }
  if (st.giveawayScreen) return;
  const tSec = secs(st.timer);
  const lkey = st.title || (lot ? lot.title : ((st.cur != null || st.bids != null) ? "(untitled lot)" : ""));
  const rolled = lot && lkey === lot.title && (
    (st.bids != null && lot.maxBids > 0 && st.bids < lot.maxBids) ||
    (lot.ended && !st.sold && tSec != null && lot.lastSec != null && tSec > lot.lastSec + 5));
  if (lkey && lot && lkey !== lot.title && !rolled && !lot.ended && !lot.maxBids) lot.title = lkey;
  if ((lkey && (!lot || lkey !== lot.title)) || rolled) {
    if (lot && lotLastState) endLot(lotLastState);
    lot = { title: lkey, sub: st.sub, cond: st.cond, leaders: new Set(), hist: [], start: st.cur, viewers0: st.viewers, startedAt: Date.now(), ended: false, maxBids: 0, lastSec: null, iLed: false, lastLead: "" };
  }
  if (lot) {
    if (st.lead) lot.lastLead = st.lead;
    if (st.bids != null && st.bids > lot.maxBids) lot.maxBids = st.bids;
    if (tSec != null) lot.lastSec = tSec;
    if (st.me) lot.iLed = true;
    if (st.placedMax != null) lot.placedMax = st.placedMax;
  }
  if (lot && st.lead) {
    lot.leaders.add(st.lead);
    const h = lot.hist, last = h[h.length - 1];
    if (!last || last.u !== st.lead || last.a !== st.cur) {
      h.push({ t: Math.round((Date.now() - lot.startedAt) / 1000), u: st.lead, a: st.cur });
      if (!last || last.u !== st.lead) seen(st.lead, "leads");
    }
    if (h.length > 400) h.shift();
  }
  if (lot && st.sold && !lot.ended) endLot(st);
  if (typeof pbLot === "function") try { pbLot(st, lot); } catch (_) {}
  st.endSent = !!(lot && lot.ended);
  st.lotStart = lot ? lot.startedAt : null;
  lotLastState = st;
  if (window.__recogTick) try { window.__recogTick(st, lot); } catch (_) {}
  const key = JSON.stringify(st);
  if (key !== lotLast) { lotLast = key; sendApp(Object.assign({ type: "cardcomp-lot" }, st)); }
}
let lotLastState = null;
let lotBusy = false, lotQueued = false, lotLastRun = 0;
function lotRun() {
  if (orphaned()) return;
  if (lotBusy) { lotQueued = true; return; }
  lotBusy = true; lotLastRun = Date.now();
  try { lotTick(); } finally { lotBusy = false; }
  if (lotQueued) { lotQueued = false; setTimeout(lotRun, 250); }
}
const lotObserver = new MutationObserver(() => { if (Date.now() - lotLastRun > 300) lotRun(); else { lotQueued = true; if (!lotBusy) setTimeout(lotRun, 300); } });
lotObserver.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
const lotIv = setInterval(lotRun, 2000);
