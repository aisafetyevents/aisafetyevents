// Event times are free text such as "19:00–20:00 UK time". localize(event) sets event.clock, the start time to show.
// Events with a place keep that place's time. Online events, unless they also name a city, move to the visitor's time,
// which can change the date. localize(event, 'Asia/Tokyo', 'Tokyo time') names the zone to move them to.
// Where the place's time is kept, event.zone says which that is: "PT", "Vancouver time", or else "local time".
// localize(event, null) leaves an online event at the organizer's time, for a visitor whose zone is not known.
// Anything unclear, such as an online event without a time zone, gets no clock and keeps the text as it was given.
// A browser that protects against tracking gives UTC, or Iceland in Firefox, whatever the clock on the wall says.
function hidesZone(zone){return /^(Etc\/)?(UTC|GMT|UCT|Universal|Zulu)$|^Atlantic\/Reykjavik$/.test(zone||'UTC')&&!/^is\b/i.test(navigator.language||'')}
var localize=(function(){
  var ZONES={
    UTC:'UTC',GMT:'UTC',UK:'Europe/London',BST:'Europe/London',CET:'Europe/Berlin',CEST:'Europe/Berlin',AEST:'Australia/Brisbane',AEDT:'Australia/Sydney',
    ET:'America/New_York',EST:'America/New_York',EDT:'America/New_York','US Eastern':'America/New_York',
    CT:'America/Chicago',CDT:'America/Chicago','US Central':'America/Chicago',   // CST is also China's, and MST Arizona's
    MT:'America/Denver',MDT:'America/Denver','US Mountain':'America/Denver',
    PT:'America/Los_Angeles',PST:'America/Los_Angeles',PDT:'America/Los_Angeles','US Pacific':'America/Los_Angeles'
  };
  var pad=function(n){return String(n).padStart(2,'0')};
  var wall=function(d,tz){return tz?d.toLocaleString('sv-SE',{timeZone:tz}):ymd(d)+' '+pad(d.getHours())+':'+pad(d.getMinutes())};
  var ymd=function(d){return d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate())};
  var addDays=function(day,n){return new Date(Date.parse(day)+n*864e5).toISOString().slice(0,10)};

  // Takes "PT", "GMT+1" or a city such as "Madrid". Returns '' for anything else.
  function zone(name){
    if(ZONES[name])return ZONES[name];
    var m=name.match(/^(?:UTC|GMT) ?([+−-])(\d+)$/);
    var names=m?['Etc/GMT'+(m[1]==='+'?'-':'+')+Number(m[2])]:   // these names have the sign the other way around
      ['Europe','America','Asia','Australia','Africa','Pacific'].map(function(r){return r+'/'+name.replace(/ /g,'_')});
    return names.filter(function(z){
      try{return !!new Intl.DateTimeFormat('en',{timeZone:z})}catch(_){return false}
    })[0]||'';
  }
  function instant(day,time,z){
    var wall=Date.parse(day+'T'+time+':00Z'),t=wall;
    for(var i=0;i<2;i++)t=wall-(Date.parse(new Date(t).toLocaleString('sv-SE',{timeZone:z}).replace(' ','T')+'Z')-t);
    return new Date(t);
  }

  return function(e,tz,zoneName){
    var hm=function(d){return wall(d,tz).slice(11,16)};
    e.clock='';e.zone='';
    var m=e.time.match(/^([01]?\d|2[0-3]):([0-5]\d)(?:\s*[–-]\s*([01]?\d|2[0-3]):([0-5]\d))?(?![\d:])(.*)$/);
    if(!m||/^\s*[ap]\.?m\b/i.test(m[5])||/\d\s*[ap]\.?m\b/i.test(e.time))return e;
    var from=pad(m[1])+':'+m[2],to=m[3]?pad(m[3])+':'+m[4]:'';
    // Running past midnight does not make it an event of two days.
    if(to&&to<from&&to<='06:00'&&e.end===addDays(e.start,1))e.end=e.start;
    var given=m[5].match(/^\s+(US [A-Z][a-z]+|(?:UTC|GMT) ?[+−-]\d{1,2}|[A-Z]{2,4}|[A-Z][\w ]+?(?= time))(?![\w:+\/½−-]|\.\d|\s*\(?[+−-]\s*\d)/),z=given&&zone(given[1]);
    if(e.city||(e.country&&!e.online)){
      e.clock=from;
      e.zone=z||given&&/^[A-Z]{2,3}T$/.test(given[1])?given[1]+(/^ time/.test(m[5].slice(given[0].length))?' time':''):'local time';
      if(!m[5].trim()||m[5].charAt(0)===',')e.time=e.time.slice(0,e.time.length-m[5].length)+' local time'+m[5];
      return e;
    }
    if(!e.online)return e;
    if(!m[5].trim()){e.time+=' (time zone not given)';return e}
    if(!z)return e;
    // null: the visitor's zone is not known. The organizer's day and time stay, under the organizer's zone.
    if(tz===null){e.clock=from;e.zone=given[1]+(/^ time/.test(m[5].slice(given[0].length))?' time':'');return e}
    var start=instant(e.start,from,z),day=wall(start,tz).slice(0,10),days=Math.round((Date.parse(day)-Date.parse(e.start))/864e5);
    e.clock=hm(start);
    if(e.clock!==from||days){
      var on=days?new Date(e.start).toLocaleDateString('en-GB',{day:'numeric',month:'short',timeZone:'UTC'}).replace('Sept','Sep')+', ':'';
      e.time=e.clock+(to?'–'+hm(instant(to<from?addDays(e.start,1):e.start,to,z)):'')+' '+(zoneName||'your time')+' ('+on+e.time+')';
    }
    e.start=day;e.end=addDays(e.end,days);
    return e;
  };
})();

// The clock times of a text as the visitor writes them, "18:30-20:00 CET" as "6:30–8:00 PM CET": one dash everywhere, and AM or PM
// once where both times share it. lang is a language tag such as "en-US".
function clockStyle(text,lang){
  return text.replace(/\b([01]?\d|2[0-3]):([0-5]\d)\b(?!\s*[ap]\.?m)/gi,function(_,h,m){return new Intl.DateTimeFormat(lang,{hour:'numeric',minute:'2-digit'}).format(new Date(2000,0,1,h,m))})
    .replace(/(\d:\d\d(?:\s?[ap]\.?m\.?)?)\s*[-–]\s*(?=\d{1,2}:\d\d)/gi,'$1–')
    .replace(/(\d:\d\d)\s?([ap]\.?m\.?)–(\d{1,2}:\d\d\s?\2)/gi,'$1–$3');
}
