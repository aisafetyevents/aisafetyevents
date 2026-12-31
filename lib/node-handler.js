// Turns a Fetch Request into the Node-style (req, res) handlers the API routes already use.

function headersOf(request) {
  const headers = {};
  for (const [key, value] of request.headers) headers[key.toLowerCase()] = value;
  const ip = headers['cf-connecting-ip'] || headers['x-real-ip'] || '';
  if (ip && !headers['x-forwarded-for']) headers['x-forwarded-for'] = ip;
  return headers;
}

function queryOf(url) {
  const query = {};
  for (const [key, value] of url.searchParams) {
    if (query[key] === undefined) query[key] = value;
    else query[key] = [].concat(query[key], value);
  }
  return query;
}

async function bodyOf(request, headers) {
  if (request.method === 'GET' || request.method === 'HEAD') return undefined;
  const text = await request.text();
  if (!text) return {};
  const type = headers['content-type'] || '';
  if (type.includes('application/x-www-form-urlencoded')) return Object.fromEntries(new URLSearchParams(text));
  if (type.includes('application/json') || text.startsWith('{') || text.startsWith('[')) {
    try { return JSON.parse(text); } catch { return text; }
  }
  return text;
}

function collector() {
  const headers = {};
  let status = 200;
  let body = '';
  const res = {
    setHeader(key, value) { headers[String(key).toLowerCase()] = value; return res; },
    status(code) { status = code; return res; },
    json(value) {
      if (!headers['content-type']) headers['content-type'] = 'application/json; charset=utf-8';
      body = JSON.stringify(value);
      return res;
    },
    send(value) { body = value == null ? '' : String(value); return res; },
    end(value) { if (value != null) body = String(value); return res; },
    toResponse() {
      return new Response(status === 204 || status === 304 ? null : body, { status, headers });
    },
  };
  return res;
}

export async function runHandler(handler, request) {
  const url = new URL(request.url);
  const headers = headersOf(request);
  const req = {
    method: request.method,
    headers,
    query: queryOf(url),
    body: await bodyOf(request, headers),
    url: url.pathname + url.search,
  };
  const res = collector();
  await handler(req, res);
  return res.toResponse();
}
