
const COND = { "Near Mint": "NM", "Lightly Played": "LP", "Moderately Played": "MP", "Heavily Played": "HP", "Damaged": "DMG" };
let last = "";
const PHOTOS = /[?&]ListingType=custom\b/i.test(location.search);

function ctx() {
  const pid = (location.pathname.match(/\/product\/(\d+)/) || [])[1];
  const q = new URLSearchParams(location.search);
  const condName = q.get("Condition") || "";
  return { pid, printing: q.get("Printing") || "", condName, cond: COND[condName] || "" };
}
const money = (s) => { const m = /\$\s?([\d,]+\.\d{2})/.exec(s || ""); return m ? parseFloat(m[1].replace(/,/g, "")) : null; };
const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };

function marketPrice(condName) {
  if (condName) {
    const rows = [...document.querySelectorAll("tr,li,div,section")].filter((el) => {
      const t = (el.textContent || "").trim();
      return t.length < 160 && t.includes(condName) && /market/i.test(t) && money(t) != null && !/add to cart|shipping/i.test(t);
    });
    rows.sort((a, b) => a.textContent.length - b.textContent.length);
    if (rows[0]) return money(rows[0].textContent);
  }
  const labels = [...document.querySelectorAll("*")].filter((el) => el.children.length === 0 && /^\s*market price:?\s*$/i.test(el.textContent || ""));
  for (const lab of labels) {
    let el = lab;
    for (let i = 0; i < 4 && el; i++, el = el.parentElement) {
      const v = money(el.textContent.replace(/market price/i, ""));
      if (v != null && el.textContent.length < 400) return v;
    }
  }
  return null;
}

function lowestListing(condName) {
  const btns = [...document.querySelectorAll("button,a,[role=button]")].filter((b) => /add to cart/i.test(b.textContent || "") && visible(b));
  let low = null;
  for (const b of btns) {
    let el = b;
    for (let i = 0; i < 8 && el; i++, el = el.parentElement) {
      const t = el.textContent || "";
      if (t.length > 1500) break;
      if ((!condName || t.includes(condName)) && money(t) != null && /shipping|free/i.test(t)) {
        const v = money(t);
        if (v != null && (low == null || v < low)) low = v;
        break;
      }
    }
  }
  return low;
}

let reported = false;
function apis() {
  try {
    return [...new Set(performance.getEntriesByType("resource").map((e) => e.name)
      .filter((u) => /^https:\/\/[a-z0-9-]+\.tcgplayer\.com\//i.test(u) && !/^https:\/\/(www|tcgplayer-cdn)\./i.test(u))
      .map((u) => u.split("?")[0].replace(/\/\d{3,}(?=\/|$)/g, "/{id}")))].slice(0, 30);
  } catch (_) { return []; }
}
let prevRead = "", stableAt = 0, t0 = Date.now();
function send(extra) {
  if (PHOTOS) return;
  const c = ctx();
  try { chrome.runtime.sendMessage(Object.assign({ type: "cardcomp-tcg-price", pid: c.pid, printing: c.printing, cond: c.cond, href: location.href, apis: apis() }, extra)); } catch (_) {}
}
function report() {
  const c = ctx();
  if (!c.pid) return false;
  const market = marketPrice(c.condName), low = lowestListing(c.condName);
  if (market == null && low == null) return false;
  const key = [c.pid, c.printing, c.cond, market, low].join("|");
  if (key !== prevRead) { prevRead = key; stableAt = Date.now(); return true; }
  if (Date.now() - stableAt < 600) return true;
  if (market == null && Date.now() - t0 < 6000) return true;
  if (key === last) return true;
  last = key;
  send({ market, low });
  reported = true;
  return true;
}

let href = location.href, tries = 0;
const tick = () => {
  if (location.href !== href) { href = location.href; last = ""; tries = 0; reported = false; prevRead = ""; stableAt = 0; t0 = Date.now(); }
  report();
  tries++;
  if (tries === 27 && !reported) send({ none: true });
  setTimeout(tick, tries < 34 ? 300 : 2000);
};
let moT = null;
new MutationObserver(() => { clearTimeout(moT); moT = setTimeout(report, 120); }).observe(document.documentElement, { childList: true, subtree: true, characterData: true });
if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", tick); else tick();
