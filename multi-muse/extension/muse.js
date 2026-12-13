/* MultiMuse — content script di muse.ai (semua frame, document_start).
   1) Di iframe MultiMuse: tanam localStorage akun pilihan SEBELUM app Muse
      jalan (storage iframe kepisah dari tab login).
   2) Di tab muse.ai: jawab permintaan dump localStorage pas user pencet
      "Simpan sesi ini". Nggak ada yang dikirim ke server mana pun. */
(function () {
  try {
    if (window.top !== window) {
      chrome.storage.local.get("mmPendingLS", (r) => {
        try {
          const p = r && r.mmPendingLS;
          if (p && p.ls) {
            for (const k of Object.keys(p.ls)) {
              try { localStorage.setItem(k, p.ls[k]); } catch (e) {}
            }
          }
        } catch (e) {}
      });
    }
  } catch (e) {}

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (!msg || msg.type !== "mm-dump-ls") return;
    if (window.top !== window) return; // cuma frame utama tab login
    try {
      const ls = {};
      let size = 0, truncated = false;
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        const v = localStorage.getItem(k);
        if (k == null || v == null) continue;
        size += k.length + v.length;
        if (size > 400000) { truncated = true; break; }
        ls[k] = v;
      }
      sendResponse({ ok: true, ls, truncated });
    } catch (e) {
      sendResponse({ ok: false, error: String(e) });
    }
  });
})();
