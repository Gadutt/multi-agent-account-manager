document.getElementById('open').onclick=()=>{
  chrome.tabs.create({url:'https://gadutt.github.io/multi-agent-account-manager/multi-muse/'});
};
chrome.cookies.getAll({domain:'muse.ai'},c=>{
  document.getElementById('st').textContent='Cookie muse.ai kedeteksi: '+(c?c.length:0);
});
