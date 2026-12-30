// Signup for email alerts, on the calendar and on an event page. Search stays on this site.
(function () {
  var form = document.getElementById('alert-form');
  if (!form) return;
  var city = form.querySelector('[name=city]');
  var hits = document.getElementById('alert-hits');
  var radiusWrap = document.getElementById('alert-radius-wrap');
  var msg = document.getElementById('alert-msg');
  var chosen = { kind: '', city: '', lat: '', lon: '' };
  var miles = /-(US|GB|LR|MM)\b/i.test(navigator.language || '');

  function tell(text) { if (msg) msg.textContent = text; }
  function showRadius(on) { if (radiusWrap) radiusWrap.hidden = !on; }

  function pick(kind, name, lat, lon) {
    chosen = { kind: kind, city: name, lat: lat || '', lon: lon || '' };
    city.value = name;
    if (hits) { hits.hidden = true; hits.innerHTML = ''; }
    showRadius(kind === 'city');
  }

  function renderHits(data) {
    if (!hits) return;
    hits.innerHTML = '';
    var rows = [];
    (data.countries || []).forEach(function (name) { rows.push({ kind: 'country', name: name }); });
    (data.states || []).forEach(function (name) { rows.push({ kind: 'state', name: name }); });
    (data.areas || []).forEach(function (name) { rows.push({ kind: 'area', name: name }); });
    (data.cities || []).forEach(function (c) { rows.push({ kind: 'city', name: c.name, lat: c.lat, lon: c.lon }); });
    rows.slice(0, 8).forEach(function (row) {
      var b = document.createElement('button');
      b.type = 'button';
      b.textContent = row.name;
      b.addEventListener('click', function () { pick(row.kind, row.name, row.lat, row.lon); });
      hits.appendChild(b);
    });
    hits.hidden = !rows.length;
  }

  var wait;
  city.addEventListener('input', function () {
    chosen = { kind: '', city: city.value.trim(), lat: '', lon: '' };
    showRadius(true);
    clearTimeout(wait);
    var q = city.value.trim();
    if (q.length < 2) { if (hits) hits.hidden = true; return; }
    wait = setTimeout(function () {
      fetch('/api/cities?q=' + encodeURIComponent(q)).then(function (r) { return r.json(); }).then(renderHits).catch(function () {});
    }, 150);
  });

  form.addEventListener('submit', function (ev) {
    ev.preventDefault();
    var email = form.querySelector('[name=email]').value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { tell('Write your email address, such as name@example.com.'); return; }
    if (!city.value.trim()) { tell('Choose a city, a state or a country.'); city.focus(); return; }
    var types = Array.prototype.map.call(form.querySelectorAll('[name=types]:checked'), function (n) { return n.value; });
    var radius = form.querySelector('[name=radius]');
    var body = {
      email: email,
      city: chosen.city || city.value.trim(),
      kind: chosen.kind,
      lat: chosen.lat,
      lon: chosen.lon,
      radius: radius ? Number(radius.value) : 80,
      types: types,
      online: form.querySelector('[name=online]').value,
      frequency: form.querySelector('[name=frequency]').value,
      source: form.getAttribute('data-source') || 'site',
      website: (form.querySelector('[name=website]') || {}).value || '',
    };
    tell('Saving…');
    fetch('/api/alerts', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
      .then(function (r) { return r.json().then(function (d) { return { ok: r.ok, d: d }; }); })
      .then(function (x) { tell(x.d.message || x.d.error || (x.ok ? 'Check your email and confirm the address.' : 'The signup could not be saved.')); })
      .catch(function () { tell('The signup could not be saved. Try again in a minute.'); });
  });

  if (miles) {
    var sel = form.querySelector('[name=radius]');
    if (sel) Array.prototype.forEach.call(sel.options, function (o) {
      var km = Number(o.value);
      o.textContent = Math.round(km / 1.609) + ' miles';
    });
  }
})();
