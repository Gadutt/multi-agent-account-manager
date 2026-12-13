/* MultiMuse Companion — background.
   Tugas: baca cookie muse.ai yang lagi login (buat disimpan per akun di web),
   dan tanam cookie akun pilihan sebelum iframe muse.ai dibuka.
   Cookie TIDAK dikirim ke mana-mana selain balik ke halaman MultiMuse lu sendiri. */

const DOMAINS = ["muse.ai", ".muse.ai"];

async function getCookies() {
  const all = [];
  for (const domain of DOMAINS) {
    try { all.push(...await chrome.cookies.getAll({ domain, partitionKey: {} })); } catch (e) {}
  }
  const seen = new Set(), out = [];
  for (const c of all) {
    const k = c.name + "|" + c.domain + "|" + c.path;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({
      name: c.name, value: c.value, domain: c.domain, path: c.path,
      secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite,
      expirationDate: c.expirationDate, hostOnly: c.hostOnly, partitionKey: c.partitionKey
    });
  }
  return out;
}

async function clearCookies() {
  const cur = await getCookies();
  for (const c of cur) {
    const host = c.domain.replace(/^\./, "");
    for (const pk of [undefined, { topLevelSite: "https://gadutt.github.io" }, c.partitionKey]) {
      try { const d={ url: "https://" + host + (c.path || "/"), name: c.name }; if(pk) d.partitionKey=pk; await chrome.cookies.remove(d); } catch (e) {}
    }
  }
}

async function setCookies(cookies) {
  await clearCookies();
  let ok = 0, fail = 0;
  for (const c of cookies || []) {
    const host = String(c.domain || "muse.ai").replace(/^\./, "");
    const details = {
      url: "https://" + host + (c.path || "/"),
      name: c.name, value: c.value, path: c.path || "/",
      secure: c.secure !== false, httpOnly: !!c.httpOnly
    };
    if (!c.hostOnly && c.domain) details.domain = c.domain;
    details.sameSite = "no_restriction"; details.secure = true; // iframe lintas situs: Lax/Strict nggak terkirim -> "sesi habis"
    if (c.expirationDate && c.expirationDate > Date.now() / 1000) details.expirationDate = c.expirationDate;
    try { const r = await chrome.cookies.set(details); r ? ok++ : fail++; }
    catch (e) { fail++; }
    // Salinan partitioned (CHIPS) buat konteks iframe di github.io
    try { await chrome.cookies.set({ ...details, partitionKey: { topLevelSite: "https://gadutt.github.io" } }); } catch (e) {}
  }
  return { ok, fail };
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  (async () => {
    try {
      if (msg.type === "mm-ping") sendResponse({ ok: true, ext: "multimuse", version: "1.2.0" });
      else if (msg.type === "mm-get-cookies") sendResponse({ ok: true, cookies: await getCookies() });
      else if (msg.type === "mm-set-cookies") sendResponse({ ok: true, ...(await setCookies(msg.cookies)) });
      else if (msg.type === "mm-clear-cookies") { await clearCookies(); sendResponse({ ok: true }); }
      else sendResponse({ ok: false, error: "unknown" });
    } catch (e) { sendResponse({ ok: false, error: String(e) }); }
  })();
  return true; // async
});
