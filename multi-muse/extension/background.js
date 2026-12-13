/* MultiMuse Companion v1.3.0 — background.
   v1.2 gagal di HP: cuma cookie muse.ai yang disimpan, padahal login Muse
   lewat Meta (meta.com/facebook.com). Di iframe lintas situs cookie Meta
   SameSite=Lax nggak terkirim -> "Sesi login habis" / pilih akun Meta lagi.
   v1.3: simpan+tanam cookie muse.ai + meta.com + facebook.com + instagram.com
   (SameSite=None;Secure + salinan partitioned CHIPS), plus localStorage
   muse.ai (di iframe, storage kepisah dari tab login).
   Cookie TIDAK dikirim ke mana-mana selain balik ke halaman MultiMuse lu. */

const VERSION = "1.3.0";
const DOMAINS = ["muse.ai", "meta.com", "facebook.com", "instagram.com"];
const TOP = "https://gadutt.github.io";

async function getCookies() {
  const all = [];
  for (const domain of DOMAINS) {
    // Unpartitioned dulu (sesi tab login), lalu partitioned kalau didukung.
    // partitionKey:{} di sebagian browser malah error/kosong -> jangan andalkan satu cara.
    try { all.push(...await chrome.cookies.getAll({ domain })); } catch (e) {}
    try { all.push(...await chrome.cookies.getAll({ domain, partitionKey: {} })); } catch (e) {}
  }
  const seen = new Set(), out = [];
  for (const c of all) {
    const k = c.name + "|" + c.domain + "|" + c.path;
    if (seen.has(k)) continue; // salinan pertama menang = unpartitioned tab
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

async function clearCookies() {
  const cur = await getCookies();
  for (const c of cur) {
    const host = c.domain.replace(/^\./, "");
    for (const pk of [undefined, { topLevelSite: TOP }]) {
      try {
        const d = { url: "https://" + host + (c.path || "/"), name: c.name };
        if (pk) d.partitionKey = pk;
        await chrome.cookies.remove(d);
      } catch (e) {}
    }
  }
}

async function setCookies(cookies) {
  await clearCookies();
  let ok = 0, fail = 0, partOk = 0;
  const failNames = [];
  for (const c of cookies || []) {
    const host = String(c.domain || "muse.ai").replace(/^\./, "");
    const isHostPrefix = /^__Host-/i.test(c.name);
    const details = {
      url: "https://" + host + (isHostPrefix ? "/" : (c.path || "/")),
      name: c.name, value: c.value,
      path: isHostPrefix ? "/" : (c.path || "/"),
      // iframe lintas situs: Lax/Strict nggak terkirim -> "sesi habis"
      secure: true, httpOnly: !!c.httpOnly, sameSite: "no_restriction"
    };
    // __Host- WAJIB tanpa atribut Domain; cookie lain pertahankan domain aslinya.
    if (!isHostPrefix && !c.hostOnly && c.domain) details.domain = c.domain;
    if (c.expirationDate && c.expirationDate > Date.now() / 1000) details.expirationDate = c.expirationDate;
    try { const r = await chrome.cookies.set(details); r ? ok++ : (fail++, failNames.push(c.name)); }
    catch (e) { fail++; failNames.push(c.name); }
    // Salinan partitioned (CHIPS) buat konteks iframe di github.io,
    // lolos blokir cookie pihak ketiga.
    try {
      const r = await chrome.cookies.set({ ...details, partitionKey: { topLevelSite: TOP } });
      if (r) partOk++;
    } catch (e) {}
  }
  return { ok, fail, partOk, failNames: failNames.slice(0, 8), counts: counts(cookies) };
}

/* localStorage muse.ai: tab login dan iframe github.io storage-nya kepisah
   (storage partitioning), jadi token di localStorage tab nggak kebaca iframe.
   Ambil dari tab muse.ai yang lagi kebuka, tanam lagi di iframe (muse.js). */
async function dumpLocalStorage() {
  try {
    const tabs = await chrome.tabs.query({ url: ["https://muse.ai/*", "https://*.muse.ai/*"] });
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
        if (msg.ls && typeof msg.ls === "object") {
          try { await chrome.storage.local.set({ mmPendingLS: { ls: msg.ls, ts: Date.now() } }); } catch (e) {}
        } else {
          try { await chrome.storage.local.remove("mmPendingLS"); } catch (e) {}
        }
        sendResponse({ ok: true, version: VERSION, ...(await setCookies(msg.cookies)) });
      } else if (msg.type === "mm-clear-cookies") { await clearCookies(); sendResponse({ ok: true, version: VERSION }); }
      else if (msg.type === "mm-diag") {
        const cookies = await getCookies();
        sendResponse({ ok: true, version: VERSION, total: cookies.length, counts: counts(cookies) });
      } else sendResponse({ ok: false, error: "unknown" });
    } catch (e) { sendResponse({ ok: false, error: String(e) }); }
  })();
  return true; // async
});
