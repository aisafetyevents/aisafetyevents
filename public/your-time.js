// On the page of an online event: its time where the visitor is, by the same rules as the calendar (time.js).
(function(){
  var box=document.getElementById('your-time');if(!box||typeof localize!=='function')return;
  var e=localize({start:box.dataset.start,end:box.dataset.end,time:box.dataset.time,city:'',country:'',online:true});
  if(!/ your time \(/.test(e.time))return;   // the same clock, or a time zone that is not clear
  var p=e.start.split('-').map(Number);
  box.textContent=new Intl.DateTimeFormat(undefined,{weekday:'long',day:'numeric',month:'long'}).format(new Date(p[0],p[1]-1,p[2]))+', '+e.time.split(' your time (')[0];
  box.hidden=false;box.previousElementSibling.hidden=false;
})();
