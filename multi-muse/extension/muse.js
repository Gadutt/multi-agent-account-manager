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

/* Broadcast: parent MultiMuse kirim {source:"multimuse-web",type:"mm-type",id,text}
   ke iframe ini -> ketik ke kotak chat Muse + Enter, balas mm-typed. */
(function () {
  if (window.top === window) return;
  window.addEventListener("message", (ev) => {
    const d = ev.data;
    if (!d || d.source !== "multimuse-web" || d.type !== "mm-type") return;
    const reply = (ok, err) => { try { window.parent.postMessage({ source: "multimuse-ext", type: "mm-typed", id: d.id, ok, err: err || "" }, "*"); } catch (e) {} };
    let tries = 0;
    const iv = setInterval(() => {
      tries++;
      const el = document.querySelector('textarea, [contenteditable="true"], [role="textbox"]');
      if (!el) { if (tries > 60) { clearInterval(iv); reply(false, "kotak chat nggak ketemu (belum login?)"); } return; }
      clearInterval(iv);
      try {
        el.focus();
        if (el.tagName === "TEXTAREA" || el.tagName === "INPUT") {
          const proto = el.tagName === "TEXTAREA" ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(proto, "value").set.call(el, d.text);
        } else {
          document.execCommand("selectAll", false, null);
          document.execCommand("insertText", false, d.text);
        }
        el.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: d.text }));
        setTimeout(() => {
          const btn = [...document.querySelectorAll('button')].find(b => /kirim|send/i.test(b.getAttribute("aria-label") || b.textContent || "") && !b.disabled);
          if (btn) btn.click();
          else ["keydown", "keypress", "keyup"].forEach(t => el.dispatchEvent(new KeyboardEvent(t, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true })));
          setTimeout(() => reply(true), 800);
        }, 600);
      } catch (e) { reply(false, String(e)); }
    }, 500);
  });
})();
