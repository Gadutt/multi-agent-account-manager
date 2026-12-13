/* MultiMuse Companion v1.5.0 — background.
   v1.5: session swap beneran. Login akun lain WAJIB bersihin cookie lama
   dulu (mm-clear-cookies) + verifikasi sisa 0 sebelum tab login dibuka,
   kalau nggak muse.ai auto-masuk akun sebelumnya dan sesi akun lama
   kesimpen ke slot akun baru. Buka akun tersimpan juga clear dulu +
   clear site data (localStorage/IndexedDB/cache) biar sisa akun
   sebelumnya nggak kebawa. Cookie TIDAK dikirim ke mana-mana selain
   balik ke halaman MultiMuse lu. */

const VERSION = "1.5.0";
const DOMAINS = ["muse.ai", "meta.com", "facebook.com", "instagram.com"];
const TOP = "https://gadutt.github.io";
const ORIGINS = [
  "https://muse.ai", "https://www.meta.com", "https://accounts.meta.com",
  "https://www.facebook.com", "https://www.instagram.com"
];

async function getAllRaw() {
  const all = [];
  for (const domain of DOMAINS) {
    try { all.push(...await chrome.cookies.getAll({ domain })); } catch (e) {}
    try { all.push(...await chrome.cookies.getAll({ domain, partitionKey: {} })); } catch (e) {}
  }
  return all;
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
   semua path/subdomain/store. Ulangi sampai beneran kosong, laporkan sisa. */
async function clearCookies() {
  let removed = 0;
  for (let pass = 0; pass < 3; pass++) {
    const cur = await getAllRaw();
    if (!cur.length) break;
    for (const c of cur) {
      const host = String(c.domain || "").replace(/^\./, "");
      const hosts = [...new Set([host, "www." + host])];
      for (const h of hosts) {
        for (const pk of [undefined, { topLevelSite: TOP }]) {
          try {
            const d = { url: "https://" + h + (c.path || "/"), name: c.name };
            if (pk) d.partitionKey = pk;
            if (c.storeId) d.storeId = c.storeId;
            const r = await chrome.cookies.remove(d);
            if (r) removed++;
          } catch (e) {}
        }
      }
    }
  }
  const left = await getCookies();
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
  for (const c of cookies || []) {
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
  }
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
      if (msg.type === "mm-ping") sendResponse({ ok: true, ext: "multimuse", version: VERSION });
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
      } else if (msg.type === "mm-clear-cookies") {
        // Sebelum login akun baru: buang pending + cookie + site data lama,
        // set flag sekali-pakai biar tab muse.ai bersihin LS-nya sendiri.
        try { await chrome.storage.local.remove("mmPendingLS"); } catch (e) {}
        try { await chrome.storage.local.set({ mmClearOnce: { ts: Date.now(), accountId: msg.accountId || "" } }); } catch (e) {}
        const cleared = await clearCookies();
        const sd = await clearSiteData();
        sendResponse({ ok: true, version: VERSION, ...cleared, ...sd });
      } else if (msg.type === "mm-clear-done") {
        try { await chrome.storage.local.remove("mmClearOnce"); } catch (e) {}
        sendResponse({ ok: true, version: VERSION });
      } else if (msg.type === "mm-diag") {
        const cookies = await getCookies();
        sendResponse({ ok: true, version: VERSION, total: cookies.length, counts: counts(cookies) });
      } else sendResponse({ ok: false, error: "unknown" });
    } catch (e) { sendResponse({ ok: false, error: String(e) }); }
  })();
  return true;
});
