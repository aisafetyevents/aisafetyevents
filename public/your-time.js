// Dates and times on the pages written on the server, as the homepage shows them: "December 24, 7:00 PM" or "24 December, 19:00",
// after the visitor's kind of English. The time of an event in person names its zone, and that of an online event also gets the
// time where the visitor is, by the same rules as the calendar (time.js). Without this script the page keeps what the server wrote.
(function(){
  if(typeof localize!=='function')return;
  var LANG=/^en\b/i.test(navigator.language||'')?navigator.language:'en-GB';
  var date=function(day){var p=day.split('-').map(Number);return new Date(p[0],p[1]-1,p[2])};
  var clocks=function(t){return t.replace(/\b([01]?\d|2[0-3]):([0-5]\d)\b(?!\s*[ap]\.?m)/gi,function(_,h,m){return new Intl.DateTimeFormat(LANG,{hour:'numeric',minute:'2-digit'}).format(new Date(2000,0,1,h,m))})};
  var each=function(what,run){Array.prototype.forEach.call(document.querySelectorAll(what),run)};

  each('[data-day]',function(n){
    var a=date(n.dataset.day),b=n.dataset.last?date(n.dataset.last):a;
    if(+a===+b)n.textContent=new Intl.DateTimeFormat(LANG,{weekday:'long',day:'numeric',month:'long',year:'numeric'}).format(a);
    else try{n.textContent=new Intl.DateTimeFormat(LANG,{day:'numeric',month:'long',year:'numeric'}).formatRange(a,b)}catch(_){}
  });
  each('[data-clock]',function(n){
    var e={start:'2000-01-01',end:'2000-01-01',time:n.textContent,city:'x',country:'',online:false};
    n.textContent=clocks(n.dataset.clock==='place'?localize(e).time:e.time);
  });

  var box=document.getElementById('your-time');if(!box)return;
  var e=localize({start:box.dataset.start,end:box.dataset.end,time:box.dataset.time,city:'',country:'',online:true});
  if(!/ your time \(/.test(e.time))return;   // the same clock, or a time zone that is not clear
  box.textContent=new Intl.DateTimeFormat(LANG,{weekday:'long',day:'numeric',month:'long'}).format(date(e.start))+', '+clocks(e.time.split(' your time (')[0]);
  box.hidden=false;box.previousElementSibling.hidden=false;
})();
