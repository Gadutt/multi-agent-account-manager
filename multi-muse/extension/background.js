/* MultiMuse Companion v1.7.0 — background.
   v1.5: session swap beneran. Login akun lain WAJIB bersihin cookie lama
   dulu + verifikasi sisa 0 sebelum tab login dibuka, kalau nggak
   muse.ai auto-masuk akun sebelumnya dan sesi akun lama kesimpen ke
   slot akun baru.
   v1.6: login nggak macet lagi di about:blank. Dulu halaman web buka
   tab kosong lalu nunggu clear selesai — tapi halaman itu jadi
   background di HP, timer/promise-nya ketahan, tab kosong nggak pernah
   lanjut; clear-nya juga sequential ratusan cookie, lambat. Sekarang:
   clear PARALEL + deadline keras, dan extension SENDIRI yang buka tab
   muse.ai sesudah clear (mm-login-tab), apa pun hasil clear-nya.
   Cookie TIDAK dikirim ke mana-mana selain balik ke halaman MultiMuse. */

const VERSION = "1.7.0";
const DOMAINS = ["muse.ai", "meta.com", "facebook.com", "instagram.com"];
const TOP = "https://gadutt.github.io";
const ORIGINS = [
  "https://muse.ai", "https://www.meta.com", "https://accounts.meta.com",
  "https://www.facebook.com", "https://www.instagram.com"
];


/* v1.7: iframe abu-abu ikon dokumen rusak = header frame-blocker
   (X-Frame-Options/CSP frame-ancestors) nggak kecopot di browser HP.
   Ruleset statis doang rapuh di browser Android (Kiwi/Quetta): kadang
   nggak ke-enable sesudah reinstall. Jadi aturan yang sama didaftarin
   ULANG sebagai dynamic + session rules tiap extension bangun, dan
   ruleset statis dipaksa enable. Host permission initiator
   (gadutt.github.io) juga ditambah di manifest, dan
   declarativeNetRequestWithHostAccess dicabut (itu yang bikin
   modifyHeaders wajib izin initiator; declarativeNetRequest cukup). */
const FRAME_HEADERS = ["x-frame-options","content-security-policy",
  "content-security-policy-report-only","cross-origin-opener-policy",
  "cross-origin-embedder-policy","cross-origin-resource-policy"];
const FRAME_RULE = {
  id: 7101, priority: 1,
  action: { type: "modifyHeaders",
    responseHeaders: FRAME_HEADERS.map(h => ({ header: h, operation: "remove" })) },
  condition: { resourceTypes: ["sub_frame"],
    requestDomains: ["muse.ai","meta.com","facebook.com","instagram.com"] }
};
let frameRulesState = "belum";
async function ensureFrameRules() {
  const dnr = chrome.declarativeNetRequest;
  if (!dnr) { frameRulesState = "dnr-unsupported"; return frameRulesState; }
  const done = [];
  try { await dnr.updateEnabledRulesets({ enableRulesetIds: ["allow_frame"] }); done.push("static"); } catch (e) {}
  try { await dnr.updateDynamicRules({ removeRuleIds: [FRAME_RULE.id], addRules: [FRAME_RULE] }); done.push("dynamic"); } catch (e) {}
  try { await dnr.updateSessionRules({ removeRuleIds: [FRAME_RULE.id], addRules: [FRAME_RULE] }); done.push("session"); } catch (e) {}
  frameRulesState = done.join("+") || "gagal";
  return frameRulesState;
}
ensureFrameRules();
try { chrome.runtime.onInstalled.addListener(() => ensureFrameRules()); } catch (e) {}
try { chrome.runtime.onStartup.addListener(() => ensureFrameRules()); } catch (e) {}

function withTimeout(p, ms, fallback) {
  return Promise.race([p, new Promise(res => setTimeout(() => res(fallback), ms))]);
}

async function getAllRaw() {
  const jobs = [];
  for (const domain of DOMAINS) {
    jobs.push(chrome.cookies.getAll({ domain }).catch(() => []));
    jobs.push(chrome.cookies.getAll({ domain, partitionKey: {} }).catch(() => []));
  }
  return (await Promise.all(jobs)).flat();
}

async function getCookies() {
  const all = await getAllRaw();
  const seen = new Set(), out = [];
  for (const c of all) {
    const k = c.name + "|" + c.domain + "|" + c.path;
    if (seen.has(k)) continue; // salinan pertama menang = unpartitioned tab login
    seen.add(k);
    out.push({
      name: c.name, value: c.value, domain: c.domain, path: c.path,
      secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite,
      expirationDate: c.expirationDate, hostOnly: c.hostOnly
    });
  }
  return out;
}

function counts(cookies) {
  const c = {};
  for (const x of cookies || []) {
    const d = String(x.domain || "").replace(/^\./, "");
    const root = DOMAINS.find(r => d === r || d.endsWith("." + r)) || d;
    c[root] = (c[root] || 0) + 1;
  }
  return c;
}

/* Hapus SEMUA cookie muse/meta/fb/ig: unpartitioned + partitioned,
   semua path/subdomain/store. PARALEL (dulu sequential ratusan remove
   = belasan detik di HP) + deadline keras: lewat deadline, berhenti
   dan laporkan timedOut — pemanggil tetap lanjut, nggak macet. */
async function clearCookies(deadlineMs = 8000) {
  const t0 = Date.now();
  let removed = 0;
  for (let pass = 0; pass < 3; pass++) {
    if (Date.now() - t0 > deadlineMs) return { removed, remaining: null, timedOut: true };
    const cur = await withTimeout(getAllRaw(), Math.max(500, deadlineMs - (Date.now() - t0)), null);
    if (cur === null) return { removed, remaining: null, timedOut: true };
    if (!cur.length) break;
    const seen = new Set(), tasks = [];
    for (const c of cur) {
      const key = [c.name, c.domain, c.path, c.storeId || ""].join("|");
      if (seen.has(key)) continue;
      seen.add(key);
      const host = String(c.domain || "").replace(/^\./, "");
      for (const pk of [undefined, { topLevelSite: TOP }]) {
        const d = { url: "https://" + host + (c.path || "/"), name: c.name };
        if (pk) d.partitionKey = pk;
        if (c.storeId) d.storeId = c.storeId;
        tasks.push(chrome.cookies.remove(d).then(r => { if (r) removed++; }).catch(() => {}));
      }
    }
    const done = await withTimeout(Promise.all(tasks).then(() => true),
      Math.max(500, deadlineMs - (Date.now() - t0)), false);
    if (!done) return { removed, remaining: null, timedOut: true };
  }
  const left = await withTimeout(getCookies(), 2000, null);
  if (left === null) return { removed, remaining: null, timedOut: true };
  return { removed, remaining: left.length, remainingCounts: counts(left) };
}

/* Sisa akun sebelumnya bukan cuma cookie: localStorage/IndexedDB/cache/
   service worker muse.ai juga bisa bawa token akun lama. */
async function clearSiteData() {
  if (!chrome.browsingData || !chrome.browsingData.remove) return { siteData: "unsupported" };
  try {
    await Promise.race([
      chrome.browsingData.remove(
        { origins: ORIGINS },
        { localStorage: true, indexedDB: true, cacheStorage: true, serviceWorkers: true }
      ),
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), 4000))
    ]);
    return { siteData: "cleared" };
  } catch (e) { return { siteData: "failed:" + String(e && e.message || e) }; }
}

async function setCookies(cookies) {
  const cleared = await clearCookies();
  const sd = await clearSiteData();
  let ok = 0, fail = 0, partOk = 0;
  const failNames = [];
  await Promise.all((cookies || []).map(async c => {
    const host = String(c.domain || "muse.ai").replace(/^\./, "");
    const isHostPrefix = /^__Host-/i.test(c.name);
    const details = {
      url: "https://" + host + (isHostPrefix ? "/" : (c.path || "/")),
      name: c.name, value: c.value,
      path: isHostPrefix ? "/" : (c.path || "/"),
      secure: true, httpOnly: !!c.httpOnly, sameSite: "no_restriction"
    };
    if (!isHostPrefix && !c.hostOnly && c.domain) details.domain = c.domain;
    if (c.expirationDate && c.expirationDate > Date.now() / 1000) details.expirationDate = c.expirationDate;
    try { const r = await chrome.cookies.set(details); r ? ok++ : (fail++, failNames.push(c.name)); }
    catch (e) { fail++; failNames.push(c.name); }
    try {
      const r = await chrome.cookies.set({ ...details, partitionKey: { topLevelSite: TOP } });
      if (r) partOk++;
    } catch (e) {}
  }));
  return { ok, fail, partOk, failNames: failNames.slice(0, 8), counts: counts(cookies), cleared, ...sd };
}

async function dumpLocalStorage() {
  try {
    const tabs = await chrome.tabs.query({ url: ["https://muse.ai/*", "https://*.muse.ai/*"] });
    tabs.sort((a, b) => (b.lastAccessed || 0) - (a.lastAccessed || 0));
    for (const t of tabs) {
      try {
        const r = await chrome.tabs.sendMessage(t.id, { type: "mm-dump-ls" });
        if (r && r.ok) return { ls: r.ls || {}, lsKeys: Object.keys(r.ls || {}).length, lsTruncated: !!r.truncated };
      } catch (e) {}
    }
  } catch (e) {}
  return { ls: null, lsKeys: 0, lsError: "tab muse.ai nggak kebuka / belum refresh" };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      if (msg.type === "mm-ping") sendResponse({ ok: true, ext: "multimuse", version: VERSION, frameRules: await ensureFrameRules() });
      else if (msg.type === "mm-get-cookies") {
        const cookies = await getCookies();
        sendResponse({ ok: true, version: VERSION, cookies, counts: counts(cookies) });
      } else if (msg.type === "mm-get-session") {
        const cookies = await getCookies();
        const lsPart = await dumpLocalStorage();
        sendResponse({ ok: true, version: VERSION, cookies, counts: counts(cookies), ...lsPart });
      } else if (msg.type === "mm-set-cookies") {
        // Marker akun selalu disimpan (walau ls kosong) biar iframe tahu
        // ini swap akun dan localStorage akun sebelumnya wajib dibuang.
        try {
          await chrome.storage.local.set({
            mmPendingLS: { ls: (msg.ls && typeof msg.ls === "object") ? msg.ls : null, accountId: msg.accountId || "", ts: Date.now() }
          });
        } catch (e) {}
        sendResponse({ ok: true, version: VERSION, ...(await setCookies(msg.cookies)) });
      } else if (msg.type === "mm-clear-cookies" || msg.type === "mm-login-tab") {
        // Sebelum login akun baru: buang pending + cookie + site data lama,
        // set flag sekali-pakai biar tab muse.ai bersihin LS-nya sendiri.
        try { await chrome.storage.local.remove("mmPendingLS"); } catch (e) {}
        try { await chrome.storage.local.set({ mmClearOnce: { ts: Date.now(), accountId: msg.accountId || "" } }); } catch (e) {}
        const cleared = await clearCookies(8000);
        const sd = await withTimeout(clearSiteData(), 4500, { siteData: "timeout" });
        if (msg.type === "mm-login-tab") {
          // Extension yang buka tab login — halaman web jadi background
          // di HP, timer-nya ketahan, tab kosongnya macet (bug v1.5).
          // Tab dibuka APA PUN hasil clear; kalau sisa cookie masih ada,
          // guard sesi-duplikat di web yang nolak simpan ke slot salah.
          let tabOpened = false, tabError = "";
          try { await chrome.tabs.create({ url: "https://muse.ai/", active: true }); tabOpened = true; }
          catch (e) { tabError = String(e && e.message || e); }
          sendResponse({ ok: tabOpened, version: VERSION, tabOpened, tabError, ...cleared, ...sd });
        } else {
          sendResponse({ ok: true, version: VERSION, ...cleared, ...sd });
        }
      } else if (msg.type === "mm-clear-done") {
        try { await chrome.storage.local.remove("mmClearOnce"); } catch (e) {}
        sendResponse({ ok: true, version: VERSION });
      } else if (msg.type === "mm-diag") {
        const cookies = await getCookies();
        sendResponse({ ok: true, version: VERSION, total: cookies.length, counts: counts(cookies), frameRules: await ensureFrameRules() });
      } else sendResponse({ ok: false, error: "unknown" });
    } catch (e) { sendResponse({ ok: false, error: String(e) }); }
  })();
  return true;
});
