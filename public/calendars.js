// "Submit a calendar": tells what kind of calendar an address is, and writes the GitHub issue that proposes it.
// Nothing is sent from here. The visitor submits the issue on GitHub, and a person adds the source.

// Gives { url, kind, label } or { error }. The kinds are those of sources.json.
function calendarSource(text){
  var x;
  try{x=new URL(String(text||'').trim())}catch(_){return {error:'Paste the full address, starting with https://'}}
  if(x.protocol==='webcal:')try{x=new URL(x.href.replace(/^webcal:/,'https:'))}catch(_){}
  if(x.protocol!=='https:'||x.hostname.indexOf('.')<0||x.username||x.password)return {error:'Paste the full address, starting with https://'};
  var host=x.hostname.replace(/^www\./,''),path=x.pathname,ok=function(kind,label){x.hash='';return {url:x.href,kind:kind,label:label}};
  if(/\.ics$|\/ical\/?$/i.test(path)||host==='api.lu.ma'||host==='api2.luma.com')return /private-/.test(path)?{error:'That is the private address of a Google calendar. Use the public one, or anyone could read your calendar.'}:ok('ics','An iCal feed. It gives exact times.');
  if(host==='luma.com'||host==='lu.ma'){
    if(/^\/(event|e)\//.test(path))return {error:'That is one event. Paste the address of the calendar, or choose "One event".'};
    if(path.length<2||/^\/(home|discover|create|signin|user)\b/.test(path))return {error:'Paste the address of your own Luma calendar, such as https://luma.com/your-group'};
    return ok('luma','A Luma calendar. If this is the page of one event, paste the calendar it belongs to.');
  }
  if(host==='meetup.com'){
    var group=path.replace(/^\/[a-z]{2}-[a-z]{2}(?=\/)/i,'').split('/')[1];
    if(!group||/^(find|topics|home|cities)$/.test(group))return {error:'Paste the address of your Meetup group, such as https://www.meetup.com/your-group/'};
    return {url:'https://www.meetup.com/'+group+'/',kind:'meetup',label:'A Meetup group.'};
  }
  if(host==='calendar.google.com'){
    if(x.searchParams.get('src')||x.searchParams.get('cid'))return ok('google','A Google calendar. It has to be public.');
    return {error:'Paste the public address of the calendar: in Google Calendar, Settings, your calendar, "Integrate calendar".'};
  }
  if(/^eventbrite\./.test(host)){
    if(/^\/o\//.test(path))return ok('jsonld','An Eventbrite organizer page.');
    return {error:'Paste your Eventbrite organizer page, such as https://www.eventbrite.com/o/your-group-123'};
  }
  if(/^(partiful\.com|facebook\.com|discord\.gg|discord\.com|t\.me|chat\.whatsapp\.com|instagram\.com|x\.com|twitter\.com)$/.test(host))return {error:'We cannot read events from there. Post each event with "One event", or paste another calendar.'};
  return ok('html','An events page. It is read as text, so please check your first event here.');
}

function calendarIssue(c){
  var line={name:c.name,url:c.url,kind:c.kind};
  if(c.tz)line.home=c.tz;
  var q=new URLSearchParams({template:'calendar.yml',title:'Calendar: '+c.name,name:c.name,url:c.url,place:c.place||'',tz:c.tz||'',line:JSON.stringify(line)});
  return 'https://github.com/aisafetyevents/aisafetyevents/issues/new?'+q.toString();
}

if(typeof module!=='undefined')module.exports={calendarSource:calendarSource,calendarIssue:calendarIssue};
