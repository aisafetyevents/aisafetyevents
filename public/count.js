// Counts that a page was opened, and from which site: no cookie and nothing about the visitor. See lib/usage.js.
(function(){
  if(navigator.webdriver)return;
  var from='';try{from=new URL(document.referrer).hostname}catch(_){}
  var path=location.pathname;
  function send(){try{fetch('/api/count',{method:'POST',keepalive:true,headers:{'content-type':'application/json'},body:JSON.stringify({path:path,from:from})}).catch(function(){})}catch(_){}}
  // Chrome opens some pages before anyone asks for them.
  if(document.prerendering)document.addEventListener('prerenderingchange',send,{once:true});else send();
})();
