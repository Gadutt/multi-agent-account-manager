/* Jembatan halaman MultiMuse <-> extension.
   Halaman kirim window.postMessage({source:"multimuse-web", id, type, cookies?})
   Extension balas {source:"multimuse-ext", id, ...hasil}. */
window.addEventListener("message", (ev) => {
  if (ev.source !== window) return;
  const d = ev.data;
  if (!d || d.source !== "multimuse-web") return;
  chrome.runtime.sendMessage({ type: d.type, cookies: d.cookies, ls: d.ls, accountId: d.accountId }, (resp) => {
    window.postMessage({ source: "multimuse-ext", id: d.id, ...(resp || { ok: false, error: "no-response" }) }, "*");
  });
});
window.postMessage({ source: "multimuse-ext", type: "mm-ready" }, "*");
let _n=0;const _iv=setInterval(()=>{window.postMessage({source:"multimuse-ext",type:"mm-ready"},"*");if(++_n>10)clearInterval(_iv)},500);
