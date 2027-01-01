importScripts("store.js");
importScripts("phonereads.js");
importScripts("scanpics.js");
importScripts("purchases.js");
importScripts("bidset.js");
importScripts("tcgfast.js");
try { importScripts("recog/recog-bg.js"); } catch (_) {}
const TO_APP = new Set(["cardcomp-tcg-price", "cardcomp-lot", "cardcomp-lot-end"]);
if (chrome.sidePanel && chrome.sidePanel.setPanelBehavior) {
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {});
}

const WN_URL = "https://*.whatnot.com/*", CC_URL = "https://acidstormy.github.io/cardcomp/*";
const byRecent = (tabs) => tabs.slice().sort((a, b) => ((b.lastAccessed || 0) - (a.lastAccessed || 0)) || (b.active - a.active));
async function toApps(msg, srcTab) {
  if (!srcTab || srcTab.windowId == null) {
    chrome.runtime.sendMessage(msg).catch(() => {});
    chrome.tabs.query({ url: CC_URL }, (tabs) => tabs.forEach((t) => chrome.tabs.sendMessage(t.id, msg).catch(() => {})));
    return;
  }
  const wn = await chrome.tabs.query({ url: WN_URL }), wins = new Set(wn.map((t) => t.windowId));
  const main = byRecent(wn)[0], primary = !main || main.windowId === srcTab.windowId;
  const m = Object.assign({}, msg, { win: srcTab.windowId, primary });
  chrome.runtime.sendMessage(m).catch(() => {});
  const cc = await chrome.tabs.query({ url: CC_URL });
  cc.filter((t) => t.windowId === srcTab.windowId || (primary && !wins.has(t.windowId))).forEach((t) => chrome.tabs.sendMessage(t.id, m).catch(() => {}));
}
async function wnFor(win) {
  const wn = await chrome.tabs.query({ url: WN_URL });
  const here = win != null ? wn.filter((t) => t.windowId === win) : [];
  if (here.length) return here.sort((a, b) => (b.active - a.active) || ((b.lastAccessed || 0) - (a.lastAccessed || 0)))[0];
  return byRecent(wn)[0] || null;
}
const TRACKERS = ["googletagmanager.com", "google-analytics.com", "doubleclick.net", "googlesyndication.com", "googleadservices.com", "facebook.net",
  "connect.facebook.net", "hotjar.com", "segment.io", "segment.com", "nr-data.net", "newrelic.com", "datadoghq.com", "clarity.ms", "bing.com",
  "tiktok.com", "analytics.tiktok.com", "pinterest.com", "snapchat.com", "sc-static.net", "criteo.com", "criteo.net", "quantserve.com", "adsrvr.org",
  "amazon-adsystem.com", "taboola.com", "outbrain.com", "optimizely.com", "fullstory.com", "heap.io", "heapanalytics.com", "impactcdn.com", "rlcdn.com"];
async function lightTab(tabId) {
  if (!(chrome.declarativeNetRequest && tabId > 0)) return;
  const id = 5000 + (tabId % 300000) * 3;
  try {
    await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [id, id + 1, id + 2], addRules: [
      { id, priority: 1, condition: { tabIds: [tabId], resourceTypes: ["image", "font", "media"] }, action: { type: "block" } },
      { id: id + 1, priority: 2, condition: { tabIds: [tabId], resourceTypes: ["image"], urlFilter: "||tcgplayer-cdn.tcgplayer.com/product/" }, action: { type: "allow" } },
      { id: id + 2, priority: 1, condition: { tabIds: [tabId], requestDomains: TRACKERS }, action: { type: "block" } }] });
  } catch (_) {}
}
chrome.tabs.onRemoved.addListener((tabId) => { if (!chrome.declarativeNetRequest) return; const id = 5000 + (tabId % 300000) * 3; chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [id, id + 1, id + 2] }).catch(() => {}); });
const winOf = (msg, sender) => (sender && sender.tab ? sender.tab.windowId : msg && msg.win != null ? msg.win : null);

chrome.runtime.onMessage.addListener((msg, sender, reply) => {
  if (!msg) return;
  if (msg.type === "cardcomp-key-test") {
    chrome.storage.local.get("recogKey", async (x) => {
      const key = x && x.recogKey; if (!key) return reply({ ok: false, why: "no key saved" });
      try {
        const r = await fetch("https://api.anthropic.com/v1/messages", { method: "POST",
          headers: { "content-type": "application/json", "x-api-key": key, "anthropic-version": "2023-06-01", "anthropic-dangerous-direct-browser-access": "true" },
          body: JSON.stringify({ model: "claude-haiku-5-5", max_tokens: 16, messages: [{ role: "user", content: "Reply with: ok" }] }) });
        const t = r.ok ? "" : await r.text();
        reply(r.ok ? { ok: true } : { ok: false, why: r.status === 401 ? "key rejected: check it was pasted whole" : /credit|balance/i.test(t) ? "no credit left on that Anthropic account" : "error " + r.status });
      } catch (e) { reply({ ok: false, why: "network: " + e.message }); }
    });
    return true;
  }
  if (msg.type === "cardcomp-tcg-post") { tcgPostRelay(msg).then(reply); return true; }
  if (msg.type === "cardcomp-tcg-skus") { tcgSkus(msg).then(reply, (e) => reply({ ok: false, skus: {}, errs: [e.message] })); return true; }
  if (msg.type === "cardcomp-tcg-fast") {
    tcgFast(msg).then((r) => {
      r.ok = Object.values(r.conds || {}).some((c) => c.market > 0);
      if (r.ok) { reply(r); return; }
      chrome.storage.local.get("tcgApis", (x) => { r.apis = (x && x.tcgApis) || []; reply(r); });
    }, (e) => reply({ ok: false, errs: [e.message] }));
    return true;
  }
  if (msg.type === "cardcomp-tcg-price" && Array.isArray(msg.apis) && msg.apis.length) {
    chrome.storage.local.get("tcgApis", (x) => { const all = [...new Set(((x && x.tcgApis) || []).concat(msg.apis))].slice(-40); chrome.storage.local.set({ tcgApis: all }); });
  }
  if (TO_APP.has(msg.type)) {
    toApps(msg, sender.tab);
    reply({ ok: true });
    return;
  }
  if (msg.type === "cardcomp-status") {
    chrome.tabs.query({ url: "https://*.whatnot.com/*" }, (tabs) => {
      chrome.storage.local.get("ghToken", (r) => reply({ whatnot: tabs.length > 0, store: !!(r && r.ghToken) }));
    });
    return true;
  }
  if (msg.type === "cardcomp-open-bg") {
    if (!/^https:\/\/www\.tcgplayer\.com\/product\//.test(msg.url || "")) { reply({ ok: false }); return; }
    const win = winOf(msg, sender), k = "tcgTab" + (win != null ? ":" + win : "");
    const create = () => chrome.tabs.create(Object.assign({ url: msg.url, active: false }, win != null ? { windowId: win } : {})).then((t) => { lightTab(t.id); chrome.storage.session.set({ [k]: t.id }); });
    chrome.storage.session.get(k, (r) => {
      if (r && r[k] != null) { lightTab(r[k]); chrome.tabs.update(r[k], { url: msg.url, active: false }).catch(create); }
      else create();
    });
    reply({ ok: true });
    return;
  }
  if (msg.type === "cardcomp-live-save") { queue(msg.key, msg.rec); reply({ ok: true }); return; }
  if (msg.type === "cardcomp-log-save") { queueLog(msg.rec); scanPicSave(msg.rec).catch(() => {}); reply({ ok: true }); return; }
  if (msg.type === "cardcomp-snapshot") {
    wnFor(winOf(msg, sender)).then((t) => {
      if (!t) { reply({ ok: false, why: "no Whatnot tab" }); return; }
      chrome.tabs.sendMessage(t.id, msg).then((r) => reply(r || { ok: false, why: "no reply" })).catch(() => reply({ ok: false, why: "reload the Whatnot tab" }));
    });
    return true;
  }
  if (msg.type === "cardcomp-log-prune") { pruneLog(msg.since, msg.before).then(reply, (e) => reply({ ok: false, why: e.message })); return true; }
  if (msg.type === "cardcomp-log-edit") { editLog(msg.key, msg.card, !!msg.clear, msg.patch, msg.rowPatch).then(reply, (e) => reply({ ok: false, why: e.message })); return true; }
  if (msg.type === "cardcomp-scan-pics") { (msg.count ? scanHas : scanPics)(msg.wins).then(reply, (e) => reply({ ok: false, why: e.message })); return true; }
  if (msg.type === "cardcomp-purchases-save") { purchasesSave(msg.csv, msg.rows).then(reply, (e) => reply({ ok: false, why: e.message })); return true; }
  if (msg.type === "cardcomp-bidset-get") { bidsetGet().then(reply, (e) => reply({ ok: false, why: e.message })); return true; }
  if (msg.type === "cardcomp-bidset-save") { bidsetSave(msg.set).then(reply, (e) => reply({ ok: false, why: e.message })); return true; }
  if (msg.type === "cardcomp-reads-get") { phoneReads(msg.wins).then(reply, (e) => reply({ ok: false, why: e.message })); return true; }
  if (msg.type === "cardcomp-log-read") { readLog(msg.since).then(reply, (e) => reply({ ok: false, why: e.message })); return true; }
  if (msg.type === "cardcomp-log-export") { readLog(msg.since, msg.until, msg.req).then(reply, (e) => reply({ ok: false, why: e.message, req: msg.req })); return true; }
  if (msg.type === "cardcomp-live-test") { test().then(reply); return true; }
  if (msg.type !== "cardcomp-bid") return;
  wnFor(winOf(msg, sender)).then((t) => {
    if (!t) { reply({ ok: false, why: "no Whatnot tab" }); return; }
    chrome.tabs.sendMessage(t.id, msg)
      .then((r) => reply(r || { ok: true }))
      .catch(() => reply({ ok: false, why: "Whatnot tab not ready, reload it" }));
  });
  return true;
});
