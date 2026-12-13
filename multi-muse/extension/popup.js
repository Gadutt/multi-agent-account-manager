document.getElementById('open').onclick=()=>{
  chrome.tabs.create({url:'https://gadutt.github.io/multi-agent-account-manager/multi-muse/'});
};
chrome.runtime.sendMessage({type:'mm-diag'},r=>{
  const el=document.getElementById('st');
  if(!r||!r.ok){el.textContent='Extension v1.7.0 — diag gagal';return}
  const parts=Object.entries(r.counts||{}).map(([d,n])=>d+': '+n).join(' · ');
  el.textContent='Extension v'+r.version+' · cookie kedeteksi: '+r.total+(parts?' ('+parts+')':'')+' · frame: '+(r.frameRules||'?');
});
